/* Accessible progressive enhancement for the original illustration collection. */
(() => {
  'use strict';
  const library = document.querySelector('[data-illustration-gallery]');
  const manifestURL = library?.dataset.manifest || '/data/design-illustrations.json';
  let collectionPromise, images = [], byId = new Map(), dialog, returnFocus;
  let modalIds = [], modalIndex = 0, lastURL;
  let filtered = [], page = 1;
  const pageSize = 24;
  const viewNames = {section:'Section',plan:'Plan',detail:'Detail',axonometric:'Axonometric',perspective:'Street view'};
  const params = new URLSearchParams(location.search);
  let topic = params.get('topic') || '';
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const safeLink = (url, text, external=false) => {
    const a = el('a', '', text);
    if (/^(https:\/\/|\/(?!\/))/.test(url)) a.href = url;
    if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return a;
  };
  function data() {
    if (!collectionPromise) collectionPromise = fetch(manifestURL).then(response => {
      if (!response.ok) throw new Error('The illustration library could not be loaded.');
      return response.json();
    }).then(payload => {
      if (!Array.isArray(payload.images)) throw new Error('The illustration index is unavailable.');
      images = payload.images;
      byId = new Map(images.map(row => [row.id, row]));
      return payload;
    }).catch(error => { collectionPromise = null; throw error; });
    return collectionPromise;
  }
  function makeCard(row) {
    const figure = el('figure', 'studio-visual-card');
    figure.dataset.illustrationId = row.id;
    const a = safeLink(row.src, ''); a.className = 'studio-visual-image';
    a.dataset.illustrationOpen = row.id;
    a.setAttribute('aria-label', 'Open illustration: ' + row.title);
    const img = el('img'); img.src = row.thumb; img.alt = row.alt;
    img.srcset = row.thumb+' 480w, '+row.src+' '+row.width+'w';
    img.sizes = '(max-width: 640px) 92vw, (max-width: 1100px) 45vw, 420px';
    img.width = row.width; img.height = row.height; img.loading = 'lazy'; img.decoding = 'async';
    a.append(img);
    const caption = el('figcaption');
    caption.append(el('span', 'studio-visual-kind', viewNames[row.view] || row.view), el('strong', '', row.title), el('p', '', row.description));
    const open = safeLink('/illustrations/?image=' + encodeURIComponent(row.id), 'View illustration');
    open.dataset.illustrationOpen = row.id;
    caption.append(open); figure.append(a, caption);
    return figure;
  }
  function updateURL() {
    if (!library) return;
    const form = library.querySelector('form');
    const search = new URLSearchParams();
    for (const name of ['q','category','view']) {
      const value = form.elements[name].value.trim();
      if (value) search.set(name, value);
    }
    if (topic) search.set('topic', topic);
    if (page > 1) search.set('page', String(page));
    history.replaceState(null, '', location.pathname + (search.size ? '?' + search : ''));
  }
  function filter(reset=true) {
    const form = library.querySelector('form');
    const query = form.elements.q.value.toLowerCase().trim();
    const words = query.split(/\s+/).filter(Boolean);
    const category = form.elements.category.value, view = form.elements.view.value;
    filtered = images.filter(row => {
      if (category && row.category !== category) return false;
      if (view && row.view !== view) return false;
      if (topic && !row.topics?.includes(topic)) return false;
      const hay = [row.title, row.description, row.category, row.view, ...(row.keywords || [])].join(' ').toLowerCase();
      return words.every(word => hay.includes(word));
    });
    // Interleave visual types for the unfiltered overview. A family never
    // monopolizes the first page simply because of manifest file order.
    if (!query && !category && !view && !topic) {
      const pools = Object.keys(viewNames).map(v => filtered.filter(row => row.view === v));
      filtered = [];
      for (let i=0; pools.some(pool => i < pool.length); i++) for (const pool of pools) if (pool[i]) filtered.push(pool[i]);
    }
    if (reset) page = 1;
    page = Math.min(Math.max(1,page),Math.max(1,Math.ceil(filtered.length/pageSize)));
    render(); updateURL();
  }
  function render() {
    const grid = library.querySelector('[data-illustration-grid]');
    grid.replaceChildren(...filtered.slice((page-1)*pageSize,page*pageSize).map(makeCard));
    const totalPages = Math.max(1, Math.ceil(filtered.length/pageSize));
    library.querySelector('[data-illustration-count]').textContent = filtered.length + (filtered.length === 1 ? ' illustration' : ' illustrations');
    library.querySelector('[data-visual-page]').textContent = 'Page ' + page + ' of ' + totalPages;
    library.querySelector('[data-visual-prev]').disabled = page <= 1;
    library.querySelector('[data-visual-next]').disabled = page >= totalPages;
    library.querySelector('[data-illustration-empty]').hidden = filtered.length > 0;
    const chip = library.querySelector('[data-clear-topic]');
    chip.hidden = !topic;
    chip.textContent = topic ? 'Topic: ' + topic.replaceAll('-', ' ') + ' · Clear' : '';
  }
  function resetFilters() {
    library.querySelector('form').reset(); topic = ''; filter();
  }
  function buildDialog() {
    if (dialog) return;
    dialog = el('dialog', 'studio-visual-dialog');
    dialog.setAttribute('aria-labelledby','studio-visual-modal-title');
    const toolbar = el('div','studio-visual-dialog-toolbar');
    toolbar.append(el('strong','','Design illustration'));
    for (const [key, label] of [['previous','Previous'],['next','Next'],['zoom','100%'],['close','Close']]) {
      const button = el('button','',label); button.type='button'; button.dataset.action=key;
      button.addEventListener('click', () => {
        if (key==='close') dialog.close();
        else if (key==='zoom') {
          const stage=dialog.querySelector('.studio-visual-dialog-stage');
          stage.dataset.zoom = stage.dataset.zoom === 'true' ? 'false' : 'true';
          button.textContent = stage.dataset.zoom === 'true' ? 'Fit image' : '100%';
          if(stage.dataset.zoom==='true') stage.focus({preventScroll:true});
        } else {
          modalIndex = (modalIndex + (key==='next'?1:-1) + modalIds.length) % modalIds.length;
          showCurrent();
        }
      }); toolbar.append(button);
    }
    const stage=el('div','studio-visual-dialog-stage');
    stage.tabIndex=0; stage.setAttribute('aria-label','Illustration; use arrow keys to pan at 100 percent zoom');
    stage.append(el('img'));
    const caption=el('div','studio-visual-dialog-caption');
    dialog.append(toolbar,stage,caption); document.body.append(dialog);
    dialog.addEventListener('close', () => {
      document.body.style.overflow = '';
      if (lastURL) history.replaceState(null,'',lastURL);
      returnFocus?.focus({preventScroll:true});
    });
    dialog.addEventListener('click',event=> { if(event.target===dialog) dialog.close(); });
    dialog.addEventListener('keydown',event=> {
      if (['ArrowLeft','ArrowRight'].includes(event.key)) {
        const stage=dialog.querySelector('.studio-visual-dialog-stage');
        if(stage.dataset.zoom==='true' && stage.contains(document.activeElement)) return;
        event.preventDefault();
        modalIndex = (modalIndex+(event.key==='ArrowRight'?1:-1)+modalIds.length)%modalIds.length;
        showCurrent();
      }
    });
  }
  function showCurrent() {
    const row=byId.get(modalIds[modalIndex]); if(!row) return;
    const stage=dialog.querySelector('.studio-visual-dialog-stage');
    stage.dataset.zoom='false'; stage.style.setProperty('--image-width',row.width+'px');
    const image=stage.querySelector('img'); image.src=row.src; image.alt=row.alt; image.width=row.width; image.height=row.height;
    stage.scrollTop=0;stage.scrollLeft=0;
    dialog.querySelector('[data-action="zoom"]').textContent='100%';
    dialog.querySelector('[data-action="previous"]').disabled=modalIds.length<2;
    dialog.querySelector('[data-action="next"]').disabled=modalIds.length<2;
    const caption=dialog.querySelector('.studio-visual-dialog-caption'); caption.replaceChildren();
    const title=el('h2','',row.title);title.id='studio-visual-modal-title';
    caption.append(title,el('p','',row.description));
    const links=el('div','studio-visual-dialog-links');
    const download=safeLink(row.src,'Download image');download.download=row.id+'.webp';links.append(download);
    for(const url of (row.related||[]).slice(0,2)) links.append(safeLink(url,'Read '+url.split('/').filter(Boolean).pop().replaceAll('-',' ')+' guidance'));
    for(const [index,url] of (row.source_urls||[]).slice(0,2).entries()) links.append(safeLink(url,index?'Additional reference':'Design reference',true));
    const copy=el('button','','Copy image link');copy.type='button';
    const status=el('p','studio-visual-dialog-status','');status.setAttribute('role','status');
    copy.addEventListener('click',async()=> {
      const url=new URL('/illustrations/',location.origin);url.searchParams.set('image',row.id);
      try{await navigator.clipboard.writeText(url.href);status.textContent='Image link copied.';}
      catch{status.replaceChildren(safeLink(url.href,'Open the link to this illustration'));}
    });links.append(copy);caption.append(links);
    caption.append(el('small','','Concept example. Dimensions apply to the illustrated allocation. '+(row.credit||'')),status);
    if(library){const url=new URL(location.href);url.searchParams.set('image',row.id);history.replaceState(null,'',url);}
  }
  async function open(id, trigger) {
    await data();
    if(!byId.has(id)) throw new Error('This illustration is not available.');
    buildDialog();returnFocus=trigger||document.activeElement;
    const group=trigger?.closest('.studio-visual-related');
    modalIds=group?Array.from(group.querySelectorAll('[data-illustration-id]')).map(node=>node.dataset.illustrationId):
      (filtered.length?filtered:images).map(row=>row.id);
    if(!modalIds.includes(id)) modalIds.unshift(id);
    modalIndex=modalIds.indexOf(id);lastURL=location.pathname+location.search;
    showCurrent();if(!dialog.open)dialog.showModal();document.body.style.overflow='hidden';
    dialog.querySelector('[data-action="close"]').focus();
  }
  document.addEventListener('click',event=> {
    const trigger=event.target.closest?.('[data-illustration-open]');
    if(!trigger||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
    event.preventDefault();event.stopImmediatePropagation();
    open(trigger.dataset.illustrationOpen,trigger).catch(()=>{location.href=trigger.href;});
  },true);
  if(library){
    const form=library.querySelector('form');
    for(const name of ['q','category','view']) if(params.has(name))form.elements[name].value=params.get(name);
    const requestedPage=Number(params.get('page'));
    page=Number.isFinite(requestedPage)?Math.max(1,Math.floor(requestedPage)):1;
    data().then(()=>{
      filter(false);
      form.addEventListener('submit',event=>{event.preventDefault();filter();});
      form.addEventListener('input',()=>filter());
      form.addEventListener('change',()=>filter());
      form.addEventListener('reset',()=>{topic='';requestAnimationFrame(()=>filter());});
      library.querySelector('[data-reset-illustrations]').addEventListener('click',resetFilters);
      library.querySelector('[data-clear-topic]').addEventListener('click',()=>{topic='';filter();});
      for(const [selector,delta] of [['[data-visual-prev]',-1],['[data-visual-next]',1]])library.querySelector(selector).addEventListener('click',()=>{
        page+=delta;render();updateURL();library.querySelector('[data-illustration-count]').scrollIntoView({block:'start'});
      });
      if(params.get('image'))open(params.get('image')).catch(error=>{library.querySelector('[data-visual-status]').textContent=error.message;});
    }).catch(error=>{library.querySelector('[data-visual-status]').textContent=error.message+' Please reload to try again.';});
  }
})();
