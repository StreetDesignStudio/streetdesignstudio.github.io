/* SSS block cart: pick blocks anywhere, review them in a side cart, edit simple blocks, and download one
   combined DWG library (sheet frames per group, title, scale, labels) plus the original files. */
(() => {
  if (window.SSSBlockCart) return;
  const base = '', key = 'sss-block-cart-v1', signKey = 'sss-sign-legends-v2';
  const G = () => window.SSSBlockGenerators;
  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.filter(Boolean));
    return node;
  };
  const defaults = {title: '', scale: 20, sheets: true, labels: true, groupBy: 'group', sort: 'code', dots: false, signs: true, palette: false, folder: ''};
  const customPalette = /^\/(?:signs|markings|signals)\/cad\/(index\.html)?$/.test(location.pathname) && new URLSearchParams(location.search).get('palette') === '1';
  let state = load(), index, busy = false, invoker;
  // Builder intent is local to this page. Leave the ordinary cart's saved export settings alone.
  function persist(strict = false) {
    try {
      const options = {...state.options};
      if (customPalette) {
        const saved = JSON.parse(localStorage.getItem(key) || '{}').options || {};
        options.signs = saved.signs ?? defaults.signs;
        options.palette = saved.palette ?? defaults.palette;
      }
      localStorage.setItem(key, JSON.stringify({items: state.items, options}));
    } catch (error) { if (strict) throw error; }
  }
  function load() {
    let s;
    try { s = JSON.parse(localStorage.getItem(key)) || {}; } catch { s = {}; }
    const options = {...defaults, ...s.options};
    if (customPalette) options.palette = options.signs = true;
    return {items: Array.isArray(s.items) ? s.items : [], options};
  }
  function save() { persist(); render(); }
  const keyOf = item => item.kind === 'custom' ? 'custom:' + item.gen + ':' + JSON.stringify(item.params) : item.code;
  const has = code => state.items.some(i => i.code === code);
  const scopedArea = () => {
    const params = new URL(location.href).searchParams;
    const area = (params.get('area') || params.get('state') || '').toUpperCase();
    return ['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC'].includes(area) ? area : '';
  };
  // Both standalone carts preserve scope by selection across saves and removals.
  function selectionScope(sheet, incoming, area) {
    const map = new Map();
    for (const group of [sheet, incoming]) {
      if (!group) continue;
      for (const id of group.records) {
        const byId = group.issuerById;
        const tags = byId && Object.hasOwn(byId,id) ? byId[id] : group.issuerAreas;
        const areas = [...(map.get(id)||[]), ...(Array.isArray(tags)?tags:[])];
        if (group === incoming && area) areas.push(area);
        map.set(id,[...new Set(areas.filter(a=>['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC'].includes(a)))]);
      }
    }
    sheet.records = [...map.keys()];
    const tags = [...new Set([...map.values()].flat())];
    if (tags.length) {
      sheet.issuerById = Object.fromEntries(map);
      sheet.issuerAreas = tags;
    } else {
      delete sheet.issuerById;
      delete sheet.issuerAreas;
    }
    return sheet;
  }
  function signGroups() {
    if (window.SSSSignCart) return window.SSSSignCart.getGroups();
    const stored = localStorage.getItem(signKey);
    const groups = stored === null ? [{sheetId:'@manual', label:'Sign legend',
      records: JSON.parse(localStorage.getItem('sss-selected-sign-dwgs-v1') || '[]')}] : JSON.parse(stored);
    return groups.map(g => selectionScope({...g, records: g.records.map(r => typeof r === 'string' ? r : r.id)}))
      .filter(g => g.records.length);
  }
  function signIds() {
    try { return [...new Set(signGroups().flatMap(g => g.records).filter(Boolean))]; }
    catch { return []; }
  }
  // Use the published row labels. Preserve source codes and record IDs for search and export.
  const signLabels = new Map();
  for (const input of document.querySelectorAll('.cad-records input[data-cart-select]')) {
    const row = input.closest('li');
    const label = ['cad-code', 'cad-name', 'cad-spec'].map(cls =>
      row?.querySelector(':scope > div > .' + cls)?.textContent.trim()).filter(Boolean).join(' · ');
    if (!label) continue;
    signLabels.set(input.dataset.cartSelect, label);
    input.setAttribute('aria-label', 'Select ' + label);
    row.querySelector(':scope > .cad-preview')?.setAttribute('aria-label', 'Open geometry preview for ' + label);
  }
  let signCatalog;
  function signRecords() {
    return signCatalog ??= fetch(base + '/data/sign-block-options.json').then(async response => {
      if (!response.ok) throw Error('Could not load the sign catalog. Retry the download.');
      return new Map((await response.json()).map(r => [r.id, r]));
    }).catch(error => { signCatalog = undefined; throw error; });
  }
  function signEntry(id, i, tag = 'li') {
    const label = signLabels.get(id);
    const entry = el(tag, {text: label || 'Loading sign drawing…'});
    if (!label) signRecords().then(records => {
      const r = records.get(id);
      entry.textContent = r?.blockName ? [r.blockName, r.name].filter(Boolean).join(' · ')
        : 'Sign drawing ' + (i + 1) + ' unavailable. Check your sign legend.';
    }).catch(() => { entry.textContent = 'Sign drawing ' + (i + 1) + '. Reopen the cart to retry loading labels.'; });
    return entry;
  }
  async function meta() {
    if (index) return index;
    const r = await fetch(base + '/data/cad-block-entities/index.json');
    if (!r.ok) throw Error('The block list could not load. Try again.');
    return (index = await r.json());
  }
  function toggle(code) {
    if (has(code)) state.items = state.items.filter(i => i.code !== code);
    else state.items.push({kind: 'block', code});
    save();
  }
  function addCustom(gen, params) {
    const item = {kind: 'custom', gen, params: G().clean(gen, params)};
    if (!state.items.some(i => keyOf(i) === keyOf(item))) state.items.push(item);
    save(); openCart();
  }

  // ---- launcher and drawer -------------------------------------------------------------------------
  const review = el('button', {type: 'button', 'aria-expanded': 'false', 'aria-controls': 'block-cart', onclick: () => openCart()});
  if (customPalette) {
    (document.querySelector('.cad-find')||document.querySelector('.block-tools')||document.querySelector('.block-grid')||document.querySelector('main .sl-markdown-content'))?.before(el('div', {class: 'lib-build'},
      el('div', {}, el('strong', {text: 'Choose blocks for your palette'}),
        el('small', {text: 'Your sign legend and block cart supply the tools. Selecting a sign also adds it to your legend.'})),
      review, el('a', {href: location.pathname, text: 'Exit builder'})));
  }
  const count = el('span', {class: 'bc-count'});
  const launcher = el('button', {type: 'button', class: 'bc-launch', 'aria-controls': 'block-cart', 'aria-expanded': 'false', onclick: () => openCart()},
    el('span', {text: customPalette ? 'Review palette' : 'Block cart'}), count);
  const list = el('ul', {class: 'bc-items'});
  const status = el('p', {class: 'bc-status', role: 'status', 'aria-live': 'polite'});
  const field = (label, input) => el('label', {class: 'bc-field'}, el('span', {text: label}), input);
  const opt = (name, values) => {
    const s = el('select', {name}, ...values.map(([v, t]) => el('option', {value: v, text: t})));
    s.value = String(state.options[name]);
    s.addEventListener('change', () => { state.options[name] = isNaN(+s.value) || s.value === '' ? s.value : +s.value; save(); });
    return s;
  };
  const check = (name, text) => {
    const c = el('input', {type: 'checkbox', name});
    c.checked = Boolean(state.options[name]);
    c.addEventListener('change', () => { state.options[name] = c.checked; save(); });
    return el('label', {class: 'bc-check'}, c, el('span', {text}));
  };
  const title = el('input', {type: 'text', name: 'title', maxlength: 60, placeholder: 'BLOCK LIBRARY'});
  title.value = state.options.title;
  title.addEventListener('input', () => { state.options.title = title.value; persist(); });
  const signsCheck = check('signs', '');
  const projectsKey = 'sss-block-projects-v1';
  const projectName = el('input', {type:'text', maxlength:60, name:'project', autocomplete:'off'});
  const projectList = el('select', {name:'projects'});
  const projectNote = el('div', {class:'bc-hint', role:'status'});
  const projectId = name => name.normalize('NFC').toLowerCase();
  function projects() {
    const rows = JSON.parse(localStorage.getItem(projectsKey) ?? '[]');
    if (!Array.isArray(rows) || rows.some(p => !p?.name || !Array.isArray(p.items) ||
      !(p.groups === null || Array.isArray(p.groups)))) throw Error('Invalid projects');
    return rows;
  }
  function refreshProjects(selected = projectList.value) {
    try {
      const rows = projects().sort((a,b) => a.name.localeCompare(b.name));
      projectList.replaceChildren(...rows.map(p => el('option', {value:projectId(p.name), text:p.name})));
      if (rows.some(p => projectId(p.name) === selected)) projectList.value = selected;
      projectTools.hidden = !rows.length;
      return !!rows.length;
    } catch {
      projectNote.textContent = 'Cannot read saved projects in this browser.';
      return false;
    }
  }
  function restoreSelection(project, merge) {
    const items = merge ? [...state.items] : [];
    const seen = new Set(items.map(keyOf));
    for (const item of project.items) {
      if (item.kind === 'custom' && !G()?.families?.[item.gen]) throw Error('Unknown edited block');
      const id = keyOf(item);
      if (!seen.has(id)) { items.push(item); seen.add(id); }
    }
    const groups = merge ? signGroups() : [];
    for (const group of project.groups || []) {
      const sheet = groups.find(g => g.sheetId === group.sheetId);
      if (sheet) selectionScope(sheet, group);
      else groups.push(selectionScope({...group}));
    }
    const previous = state, original = localStorage.getItem(key);
    const signs = customPalette || (merge && state.options.signs) || project.groups !== null;
    state = {items, options:{...state.options, signs}};
    try {
      persist(true);
      if (project.groups !== null) {
        if (window.SSSSignCart) window.SSSSignCart.restoreProject(groups);
        else localStorage.setItem(signKey, JSON.stringify(groups));
      }
    } catch (error) {
      state = previous;
      if (original === null) localStorage.removeItem(key);
      else localStorage.setItem(key, original);
      throw error;
    }
    signsCheck.querySelector('input').checked = signs;
    render();
  }
  function projectAction(action) {
    if (busy) { projectNote.textContent = 'Finish the download first.'; return; }
    try {
      const rows = projects(), saveNew = action === 'Save';
      const name = projectName.value.trim().replace(/\s+/g, ' ');
      const id = saveNew ? projectId(name) : projectList.value;
      const found = rows.find(p => projectId(p.name) === id);
      if (saveNew) {
        if (!name) { projectName.focus(); projectNote.textContent = 'Enter a project name.'; return; }
        const groups = state.options.signs ? signGroups() : null;
        if (!state.items.length && !groups?.length) { projectNote.textContent = 'Select signs or blocks first.'; return; }
        if (found && !confirm('Overwrite the saved selection for “' + found.name + '”?')) return;
        rows.push({name:found?.name || name, items:state.items, groups});
      } else if (!found) {
        refreshProjects(); projectNote.textContent = 'Choose a saved project.'; return;
      } else if (action === 'Remove') {
        if (!confirm('Remove “' + found.name + '” from saved projects? The current cart will stay unchanged.')) return;
      } else {
        const target = found.groups === null ? 'blocks' : 'blocks and the entire sign legend, including imported sheets';
        if (action === 'Replace' && !confirm('Replace current ' + target + ' with “' + found.name + '”?')) return;
        restoreSelection(found, action === 'Merge');
        projectNote.textContent = (action === 'Merge' ? 'Merged ' : 'Restored ') + found.name + '.';
        return;
      }
      localStorage.setItem(projectsKey, JSON.stringify(rows.filter(p => p !== found)));
      hasProjects = refreshProjects(id);
      projectName.value = '';
      projectNote.textContent = (saveNew ? 'Saved ' : 'Removed ') + (found?.name || name) + '.';
      render();
    } catch {
      projectNote.textContent = 'Project action failed. Check browser storage and retry after any downloads finish.';
    }
  }
  const projectButton = action => el('button', {type:'button', text:action, onclick:() => projectAction(action)});
  const projectTools = el('div', {}, field('Saved project', projectList),
    el('div', {class:'bc-actions'}, ...['Merge','Replace','Remove'].map(projectButton)));
  const projectBox = el('details', {class:'bc-layout'}, el('summary', {text:'Project selections'}),
    el('div', {class:'bc-hint', text:'Save selected blocks and included sign sheets in this browser.'}),
    field('Project name', projectName), el('div', {class:'bc-actions'}, projectButton('Save')), projectTools, projectNote);
  let hasProjects = refreshProjects();
  const stemOf = t => (String(t || 'BLOCK-LIBRARY').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'BLOCK-LIBRARY');
  const folder = el('input', {type: 'text', name: 'folder', spellcheck: 'false', autocomplete: 'off', placeholder: 'C:\\CAD\\BLOCK-LIBRARY'});
  folder.value = state.options.folder;
  folder.addEventListener('input', () => { state.options.folder = folder.value; persist(); });
  const paletteCheck = check('palette', 'AutoCAD tool palette for this library');
  const paletteBox = el('details', {class: 'bc-layout', open: state.options.palette || undefined}, el('summary', {text: 'Tool palette'}),
    paletteCheck, field('Library folder', folder),
    el('p', {class: 'bc-hint', text: 'Unzip the download to this folder. Each tool inserts its block from there, with its picture and description.'}));
  if (customPalette) {
    paletteCheck.hidden = true;
    signsCheck.hidden = true;
    folder.placeholder = 'C:\\CAD\\' + stemOf(title.value);
    title.addEventListener('input', () => { folder.placeholder = 'C:\\CAD\\' + stemOf(title.value); });
  }
  const download = el('button', {type: 'button', class: 'bc-primary', onclick: build}, customPalette ? 'Download palette ZIP' : 'Download library');
  const drawerTitle = customPalette ? 'Custom tool palette' : 'Block cart';
  const drawer = el('aside', {id: 'block-cart', class: 'bc-drawer', 'aria-label': drawerTitle, hidden: true},
    el('header', {}, el('h2', {text: drawerTitle}), el('button', {type: 'button', class: 'bc-close', 'aria-label': 'Close cart', onclick: () => closeCart()}, '×')),
    projectBox, list,
    signsCheck,
    el('details', {class: 'bc-layout', open: !customPalette}, el('summary', {text: 'Library layout'}),
      field('Title', title),
      field('Plan scale', opt('scale', [[10, '1" = 10\''], [20, '1" = 20\''], [40, '1" = 40\''], [50, '1" = 50\'']])),
      field('Sheets', opt('groupBy', [['group', 'One 24 x 36 sheet per block group'], ['none', 'Fill sheets in cart order']])),
      field('Order', opt('sort', [['code', 'By code (A to Z)'], ['cart', 'Cart order']])),
      check('sheets', 'Sheet frames and title strip'),
      check('labels', 'Code under each block'),
      check('dots', 'Green fields as the LADOT dots hatch')),
    paletteBox,
    el('div', {class: 'bc-actions'}, download,
      customPalette ? null : el('button', {type: 'button', class:'bc-edit', onclick: () => openEditor()}, 'Edit a block…'),
      el('button', {type: 'button', class: 'bc-quiet', onclick: () => { state.items = []; save(); }}, customPalette ? 'Clear other blocks' : 'Clear blocks')),
    status);
  document.body.append(launcher, drawer);
  let showLauncher = true;
  if (review.isConnected && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      showLauncher = !entry.isIntersecting;
      render();
    }, {rootMargin: '-95px 0px 0px 0px'}).observe(review);
  }
  function openCart() {
    invoker = document.activeElement;
    drawer.hidden = false;
    for (const b of [launcher, review]) b.setAttribute('aria-expanded', 'true');
    render();
    drawer.querySelector('.bc-close').focus();
  }
  function closeCart() {
    drawer.hidden = true;
    for (const b of [launcher, review]) b.setAttribute('aria-expanded', 'false');
    (invoker?.isConnected && invoker !== document.body ? invoker : (customPalette ? review : launcher)).focus();
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) closeCart(); });

  function paletteRow(id, i, manualIds, sheetIds) {
    if (!customPalette) return signEntry(id, i);
    const row = el('li', {class:'bc-palette-row'});
    const text = signEntry(id, i, 'span');
    text.className = 'bc-name';
    row.append(text);
    if (sheetIds.has(id)) row.append(el('small', {text:'Imported sheet'}));
    if (manualIds.has(id)) row.append(el('button', {type:'button', class:'bc-remove', disabled:busy,
      'aria-label':'Remove manual sign ' + (i+1), onclick:() => {
        if (busy) return;
        try {
          const stored = localStorage.getItem(signKey);
          const groups = window.SSSSignCart || stored === null ? signGroups() : JSON.parse(stored);
          const next = groups.map(g => g.sheetId === '@manual' ? {...g, records:g.records.filter(r => (typeof r === 'string' ? r : r.id) !== id)} : g);
          if (window.SSSSignCart) window.SSSSignCart.restoreProject(next);
          else localStorage.setItem(signKey, JSON.stringify(next.map(g=>selectionScope({...g,records:g.records.map(r=>typeof r === "string"?r:r.id)}))));
          status.textContent = sheetIds.has(id) ? 'Manual copy removed. The imported sheet still includes this sign.' : 'Sign removed from the manual legend and palette.';
          render();
          drawer.querySelector('.bc-close')?.focus();
        } catch { status.textContent = 'Unable to update the legend. Check storage and finish active exports.'; }
      }}, '×'));
    return row;
  }
  let revision = 0;
  async function render() {
    const current = ++revision;
    const signs = signIds();
    const total = state.items.length + (state.options.signs ? signs.length : 0);
    count.textContent = String(total);
    review.textContent = 'Review palette (' + total + ')';
    launcher.hidden = !showLauncher || (!total && !hasProjects && !document.querySelector('[data-block-add]'));
    signsCheck.hidden = customPalette || !signs.length;
    signsCheck.querySelector('span').textContent = 'Include the ' + signs.length + ' sign' + (signs.length === 1 ? '' : 's') + ' in your sign legend';
    for (const b of document.querySelectorAll('[data-block-add]')) {
      const on = has(b.dataset.blockAdd);
      b.textContent = on ? 'In cart ✓' : (b.dataset.addLabel || 'Add');
      b.setAttribute('aria-pressed', String(on));
    }
    if (drawer.hidden) return;
    drawer.querySelector('.bc-quiet').hidden = !state.items.length;
    download.disabled = busy || !total;
    let m = {};
    try { if (state.items.length) m = await meta(); } catch (e) { status.textContent = e.message; }
    if (current !== revision || drawer.hidden) return;
    list.replaceChildren(...state.items.map((item, i) => {
      const remove = el('button', {type: 'button', class: 'bc-remove', 'aria-label': 'Remove', onclick: () => { state.items.splice(i, 1); save(); }}, '×');
      if (item.kind === 'custom') {
        const made = G().make(item.gen, item.params), pic = el('span', {class: 'bc-thumb'});
        pic.innerHTML = G().svg(made);
        return el('li', {}, pic, el('span', {class: 'bc-name'}, el('strong', {text: made.name}), el('small', {text: 'Edited · ' + made.label})), remove);
      }
      const info = m[item.code] || {};
      return el('li', {}, el('span', {class: 'bc-thumb'}, el('img', {src: base + '/' + (info.preview || ''), alt: ''})),
        el('span', {class: 'bc-name'}, el('strong', {text: (info.name || item.code).split(' · ')[0]}), info.route === 'markings/cad' ? null : el('small', {text: item.code})), remove);
    }));
    if (state.options.signs && signs.length) {
      const manualIds = new Set(), sheetIds = new Set();
      if (customPalette) for (const g of signGroups()) {
        for (const id of g.records) (g.sheetId === '@manual' ? manualIds : sheetIds).add(id);
      }
      list.prepend(el('li', {class: 'bc-signs'},
        el('strong', {text: 'Sign drawings (' + signs.length + ')'}),
        el('ul', {}, ...signs.map((id,i) => paletteRow(id,i,manualIds,sheetIds))),
        el('small', {text: customPalette ? 'Removing a manual sign updates the legend. Imported sheets stay intact.' : 'Edit selections in your sign legend.'})));
    }
    if (!total) list.append(el('li', {class: 'bc-empty', text: customPalette ? 'Add signs, markings or signal blocks, then review your palette here.' : 'Select signs or add blocks from the CAD catalogs.'}));
  }

  async function build() {
    if (busy) return;
    const items = [...state.items];
    if (state.options.signs) for (const id of signIds()) items.push({kind: 'sign', id});
    if (!items.length) return;
    busy = true; render(); status.textContent = 'Building the library…';
    const options = {...state.options, title: title.value};
    if (items.some(item=>item.kind==='sign')) {
      options.issuerAreas = [...new Set([scopedArea(), ...signGroups().flatMap(g=>g.issuerAreas || [])].filter(Boolean))];
    }
    let images = {}, missing = [];
    if (options.palette) {
      const where = (options.folder || '').trim() || 'C:\\CAD\\' + stemOf(options.title);
      if (!/^(?:[A-Za-z]:\\|\\\\[^\\/:*?"<>|]+\\[^\\/:*?"<>|]+)[^/:*?"<>|]*$/.test(where.replace(/\//g, '\\'))) { busy = false; render(); status.textContent = 'Type the library folder as a Windows path, such as C:\\CAD\\' + stemOf(title.value) + '.'; return; }
      status.textContent = 'Drawing the palette pictures…';
      try {
        ({images, missing} = await pictures(items));
      } catch (e) {
        busy = false; render();
        status.textContent = 'Palette unavailable. ' + e.message + ' Your selections are saved.';
        return;
      }
      options.folder = where;
    }
    const worker = new Worker(base + '/js/block-library-worker.js?v=a0a1c8c48d07');
    worker.onerror = () => {
      worker.terminate(); busy = false; render();
      status.textContent = 'Download failed. Reload the page and try again. Your selections are saved.';
    };
    worker.onmessage = ({data}) => {
      if (data.progress) { status.textContent = 'Adding original drawings · ' + data.progress + ' of ' + data.total; return; }
      worker.terminate(); busy = false;
      if (data.error) { status.textContent = 'Download failed. ' + data.error; render(); return; }
      const name = stemOf(options.title) + '.zip';
      const url = URL.createObjectURL(new Blob([data.buffer], {type: 'application/zip'})), a = el('a', {href: url, download: name});
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = 'Downloaded ' + name + ': the library DWG, the original files and ASSEMBLE.scr' + (options.palette ? ', and a tool palette for ' + options.folder + '.' : '.');
      if (missing.length) {
        const names = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ' and ' + (missing.length - 3) + ' more' : '');
        status.textContent += ' Tools without pictures: ' + names + '. See README.txt for the full list. Download again to retry.';
      }
      render();
    };
    worker.postMessage({items, options: {...options, images}});
  }

  // 64 px palette pictures, drawn here because workers cannot draw SVG. Keys match the worker's block names.
  async function pictures(items) {
    const images = Object.create(null), requests = [], seen = new Set();
    let signs, m;
    async function raster(src) {
      if (!src) return null;
      try {
        const img = new Image();
        img.src = src;
        const timeout = setTimeout(() => img.removeAttribute('src'), 15000);
        try { await img.decode(); } finally { clearTimeout(timeout); }
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64);
        const k = Math.min(60 / (img.naturalWidth || 60), 60 / (img.naturalHeight || 60));
        const w = (img.naturalWidth || 60) * k, h = (img.naturalHeight || 60) * k;
        g.drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
        const blob = await new Promise(done => c.toBlob(done, 'image/png'));
        return blob?.size ? new Uint8Array(await blob.arrayBuffer()) : null;
      } catch { return null; }
    }
    for (const item of items) {
      let name, src;
      if (item.kind === 'custom') {
        const made = G().make(item.gen, item.params);
        name = made.name; src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(G().svg(made));
      } else if (item.kind === 'sign') {
        signs ??= await signRecords();
        const r = signs.get(item.id);
        if (!r?.blockName) throw Error('A sign drawing is unavailable. Refresh the catalog and check your sign legend.');
        name = 'SN-' + r.blockName; src = r.preview && base + r.preview;
      } else {
        m ??= await meta();
        name = item.code; src = m[item.code]?.preview && base + '/' + m[item.code].preview;
      }
      if (seen.has(name.toUpperCase())) throw Error('Two selections use block name ' + name + '. Export them separately.');
      seen.add(name.toUpperCase());
      requests.push({name, src});
    }
    // Bound concurrent image decodes and keep the missing list in cart order.
    let next = 0;
    async function draw() {
      while (next < requests.length) {
        const {name, src} = requests[next++];
        const png = await raster(src);
        if (png) images[name] = png;
      }
    }
    await Promise.all(Array.from({length: Math.min(6, requests.length)}, draw));
    return {images, missing: requests.filter(r => !images[r.name]).map(r => r.name)};
  }

  // ---- block editor --------------------------------------------------------------------------------
  let editor;
  function openEditor(kind = 'crosswalk') {
    if (!G()) return;
    editor ??= makeEditor();
    editor.show(kind);
  }
  // Common pavement legends offered in the text field; / starts the next line along travel.
  const LEGENDS = ['ONLY', 'BUS/ONLY', 'BIKE/ONLY', 'BUS/LANE', 'BIKE/LANE', 'KEEP/CLEAR', 'STOP', 'XING', 'PED/XING', 'SLOW', 'YIELD', 'STOP/AHEAD', 'LEFT/ONLY', 'RIGHT/ONLY', 'TURN/ONLY', 'TAXI/ONLY', 'FIRE/LANE', 'NO/PARK', 'LOAD/ZONE', 'TOW/AWAY', 'HOV/LANE'];
  function downloadOne(gen, params, status) {
    const made = G().make(gen, params);
    status.textContent = 'Building ' + made.name + '.dwg…';
    const worker = new Worker(base + '/js/block-library-worker.js?v=a0a1c8c48d07');
    worker.onmessage = ({data}) => {
      worker.terminate();
      if (data.error) { status.textContent = 'Download failed. ' + data.error; return; }
      const url = URL.createObjectURL(new Blob([data.dwg], {type: 'application/acad'})), a = el('a', {href: url, download: made.name + '.dwg'});
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      status.textContent = 'Downloaded ' + made.name + '.dwg: one block, inserted at 0,0 on P-PMARK (AutoCAD 2000).';
    };
    worker.postMessage({single: {kind: 'custom', gen, params}, options: {dots: state.options.dots}});
  }
  function makeEditor() {
    const dialog = el('dialog', {class: 'bc-editor', 'aria-label': 'Block editor'});
    const pick = el('select', {'aria-label': 'Block type'}, ...Object.entries(G().families).map(([k, f]) => el('option', {value: k, text: f.label})));
    const form = el('form', {class: 'bc-form', method: 'dialog'});
    const preview = el('div', {class: 'bc-preview'}), note = el('p', {class: 'bc-note'}), name = el('p', {class: 'bc-made'}), done = el('p', {class: 'bc-note', role: 'status'});
    let params = {};
    function draw() {
      let made;
      try { made = G().make(pick.value, params); } catch (error) {
        name.textContent = ''; preview.replaceChildren(); note.textContent = error.message; note.classList.add('bc-error');
        for (const b of acts) b.disabled = true;
        return;
      }
      note.classList.remove('bc-error');
      for (const b of acts) b.disabled = false;
      preview.innerHTML = G().svg(made, frame());
      name.textContent = made.name;
      note.textContent = made.note;
    }
    // the drawing area holds the largest block the fields allow, so every change shows at true relative size
    let frameKind = '', frameBox = null;
    function frame() {
      if (frameKind === pick.value) return frameBox;
      frameKind = pick.value; frameBox = null;
      const big = {...G().defaults(pick.value)};
      for (const [k, , type, , range] of G().families[pick.value].fields) if (type === 'number' && k !== 'skew') big[k] = range[1];
      try { frameBox = G().make(pick.value, big).bounds; } catch (error) { frameBox = null; }
      const base = G().make(pick.value, G().defaults(pick.value)).bounds;
      if (frameBox) {                                   // no more than one and a half times the default, so small blocks stay readable
        const limit = 1.5 * Math.max(base[2] - base[0], base[3] - base[1], 1);
        frameBox = [Math.max(frameBox[0], base[0] - limit), Math.max(frameBox[1], base[1] - limit),
                    Math.min(frameBox[2], base[2] + limit), Math.min(frameBox[3], base[3] + limit)];
      }
      return frameBox;
    }
    function fields() {
      params = G().defaults(pick.value);
      form.replaceChildren(...G().families[pick.value].fields.map(([k, label, type, d, range]) => {
        const input = type === 'select'
          ? el('select', {name: k}, ...range.map(v => el('option', {value: v, text: v})))
          : type === 'text'
            ? el('input', {type: 'text', name: k, maxlength: range[0] * 4, list: 'bc-legends', autocomplete: 'off', spellcheck: 'false', style: 'text-transform:uppercase'})
            : el('input', {type: 'number', name: k, min: range[0], max: range[1], step: range[2]});
        input.value = d;
        input.addEventListener('input', () => { params[k] = type === 'number' ? Number(input.value) : input.value; draw(); });
        if (type === 'text') { const f = field(label, input); f.append(el('datalist', {id: 'bc-legends'}, ...LEGENDS.map(v => el('option', {value: v})))); return f; }
        return field(label, input);
      }));
      draw();
    }
    const acts = [el('button', {type: 'button', class: 'bc-primary', onclick: () => { addCustom(pick.value, params); dialog.close(); }}, 'Add to cart'),
      el('button', {type: 'button', onclick: () => downloadOne(pick.value, {...params}, done)}, 'Download DWG')];
    pick.addEventListener('change', fields);
    form.addEventListener('submit', e => e.preventDefault());
    dialog.append(el('header', {}, el('h2', {text: 'Block editor'}), el('button', {type: 'button', class: 'bc-close', 'aria-label': 'Close editor', onclick: () => dialog.close()}, '×')),
      el('div', {class: 'bc-editor-body'}, el('div', {}, field('Block', pick), form), el('div', {}, preview, name, note, done)),
      el('div', {class: 'bc-actions'}, ...acts));
    document.body.append(dialog);
    return {show(kind) { pick.value = kind; done.textContent = ''; fields(); dialog.showModal(); }};
  }

  // A picture opens a larger view; only the DWG link downloads.
  let viewer;
  // Quick view, like a product page: the drawing (insertion point marked), its visibility states as
  // switchable options, base point, filled area per color for the chosen state, size, Add and DWG.
  const num = v => (+v).toFixed(2).replace(/\.?0+$/, '');
  function areaCells(list, unit) {
    if (!list || !list.length) return [el('span', {class: 'bv-none'}, 'No filled area (line work)')];
    const out = list.map(([name, hex, a]) => el('span', {class: 'bv-area'},
      el('i', {class: 'bv-swatch', style: `background:${hex}`}), `${name} ${num(a)} sq ${unit}`));
    if (list.length > 1) out.push(el('span', {class: 'bv-area bv-total'}, `Total ${num(list.reduce((t, c) => t + c[2], 0))} sq ${unit}`));
    return out;
  }
  function openViewer(card) {
    if (!viewer) {
      const img = el('img', {alt: ''}), title = el('h2', {class: 'bv-title'}), name = el('p', {class: 'bv-name'});
      const states = el('div', {class: 'bv-states', role: 'radiogroup', 'aria-label': 'Visibility state'});
      const add = el('button', {type: 'button', class: 'bc-primary'}), dwg = el('a', {download: true, class: 'bv-dwg'}, 'Download DWG');
      const close = el('button', {type: 'button', 'aria-label': 'Close', class: 'bv-close'}, '×');
      const spec = el('table', {class: 'bv-spec'});
      const plot = el('div', {class: 'catalog-view'}), label = el('p', {class: 'bv-drawing-label'}, 'CAD block');
      const editor = el('a', {hidden:true}, 'Open in BlockLab');
      const original = el('a', {}, 'Source preview');
      const source = el('details', {class:'bv-details'}, el('summary', {}, 'Insertion point and state diagrams'));
      const legend = el('p', {class: 'bv-legend'}, el('i', {class: 'bv-base-mark', 'aria-hidden': 'true'}), 'Insertion point');
      source.append(states, el('div', {class:'bv-pic'}, img, legend), original);
      const box = el('dialog', {class: 'block-viewer', 'aria-label': 'Block details'},
        close, el('div', {class:'bv-pic'}, plot),
        el('div', {class: 'bv-text'}, title, name, label, spec, el('div', {class:'bc-actions'}, add, dwg, editor), source));
      close.addEventListener('click', () => box.close());
      box.addEventListener('click', e => { if (e.target === box) box.close(); });
      add.addEventListener('click', () => { toggle(add.dataset.code); add.textContent = has(add.dataset.code) ? 'In cart · remove' : 'Add to cart'; });
      document.body.append(box);
      viewer = {box, img, title, name, states, spec, legend, add, dwg, plot, label, source, original, editor};
      box.addEventListener('close', () => { viewer.generation++; viewer.drawing?.remove(); viewer.drawing = null; });
    }
    const v = viewer, thumb = card.querySelector('img');
    const button = [...card.querySelectorAll('[data-block-add]')].find(node =>
      node.dataset.blockAdd === card.querySelector('[data-catalog-hand]')?.value) || card.querySelector('[data-block-add]');
    const code = button?.dataset.blockAdd || '';
    let info = {};
    try { info = JSON.parse(card.dataset.info || '{}'); } catch (e) { info = {}; }
    const unit = info.unit || 'ft';
    const stem = thumb.src.replace(/\.svg(\?.*)?$/, '').replace('/block-previews/', '/block-details/');
    const names = info.states && info.states.length ? info.states : [''];
    const areaOf = i => info.areaByState ? info.areaByState[i]?.[1] : info.area;
    function show(i) {
      v.img.src = info.views ? `${stem}/${i}.svg` : thumb.src;
      v.legend.hidden = !info.views;
      for (const [k, b] of [...v.states.children].entries()) b.setAttribute('aria-checked', String(k === i));
      const rows = [];
      const row = (label, ...cells) => rows.push(el('tr', {}, el('th', {scope: 'row'}, label), el('td', {}, el('div', {class: 'bv-cell'}, ...cells))));
      if (info.base) row('Insertion point', el('span', {}, info.base), ...(info.placement ? [el('small', {}, info.placement)] : []));
      row(names[i] ? `Filled area, ${names[i].toLowerCase()}` : 'Filled area', ...areaCells(areaOf(i), unit));
      if (info.size) row('Size', `${num(info.size[0])} × ${num(info.size[1])} ${unit}`);
      v.spec.replaceChildren(...rows);
    }
    v.title.textContent = (card.querySelector('figcaption strong')?.textContent || code).replace(/[;,]\s*(?:with\s+)?(?:existing|proposed|remove)\b.*states?$/i, '');
    v.name.textContent = card.querySelector('.block-code')?.textContent || '';
    v.name.hidden = !v.name.textContent;
    v.img.alt = thumb.alt;
    v.states.replaceChildren(...(names[0] ? names.map((n, i) => el('button', {type: 'button', role: 'radio', onclick: () => show(i)}, n)) : []));
    v.states.hidden = !names[0];
    v.add.dataset.code = code;
    v.add.hidden = !code;
    v.add.textContent = has(code) ? 'In cart · remove' : 'Add to cart';
    v.dwg.href = button?.nextElementSibling?.href || '#';
    v.original.href = thumb.src;
    v.source.open = false;
    // The handed card's source diagram annotates the originally drawn hand only.
    v.source.hidden = button !== card.querySelector('[data-block-add]');
    v.spec.hidden = v.source.hidden;
    v.label.textContent = 'CAD block · ' + code;
    v.editor.hidden = true;
    v.drawing?.remove();
    const current = v.generation = (v.generation || 0) + 1;
    import('/js/catalog-drawing.js').then(api => {
      if (current === v.generation) v.drawing = api.plot(v.plot, {id:code}, v.label, v.editor);
    });
    const first = Math.max(0, names.findIndex(n => /proposed/i.test(n)));
    show(first);
    v.box.showModal();
  }

  document.addEventListener('click', e => {
    const zoom = e.target.closest('.block-zoom');
    if (zoom) { e.preventDefault(); e.stopImmediatePropagation(); openViewer(zoom.closest('.block-card')); return; }
    const b = e.target.closest('[data-block-add]');
    if (b) { e.preventDefault(); toggle(b.dataset.blockAdd); }
    const ed = e.target.closest('[data-block-editor]');
    if (ed) { e.preventDefault(); openEditor(ed.dataset.blockEditor || 'crosswalk'); }
  }, true);
  window.addEventListener('pageshow', e => {
    if (e.persisted) { state = load(); hasProjects = refreshProjects(); render(); }
  });
  window.addEventListener('sds-legend-change', render);
  window.addEventListener('storage', e => {
    if (!e.key || e.key === key) state = load();
    if (!e.key || e.key === projectsKey) hasProjects = refreshProjects();
    if (!e.key || [key, signKey, projectsKey].includes(e.key)) render();
  });
  window.SSSBlockCart = {open: openCart, add: toggle, edit: openEditor};
  if (new URLSearchParams(location.search).get('cart')) openCart();     // the CAD Store band's Cart link from pages without the cart
  render();
  const wanted = new URLSearchParams(location.search).get('edit');      // links such as ?edit=pavetext open the editor
  if (wanted && G()?.families?.[wanted]) openEditor(wanted);
})();
