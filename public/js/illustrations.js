/* Contextual street design figures and their accessible image viewer. */
(() => {
  'use strict';
  const redirect = document.querySelector('[data-illustration-redirect]');
  const manifestURL = redirect?.dataset.manifest || '/data/design-illustrations.json';
  const params = new URLSearchParams(location.search);
  let collectionPromise, byId = new Map(), dialog, returnFocus, previousOverflow = '';
  let modalIds = [], modalIndex = 0, lastURL = '';
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const source = (row, key) => row[key + '_url'] || row[key];
  const safeLink = (url, text, external=false) => {
    const a = el('a', '', text);
    if (/^(https:\/\/|\/(?!\/))/.test(url)) a.href = url;
    if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return a;
  };
  function data() {
    if (!collectionPromise) collectionPromise = fetch(manifestURL, {cache:'no-cache'}).then(response => {
      if (!response.ok) throw new Error('The illustration could not be loaded.');
      return response.json();
    }).then(payload => {
      if (!Array.isArray(payload.images)) throw new Error('The illustration index is unavailable.');
      byId = new Map(payload.images.map(row => [row.id, row]));
      return payload;
    }).catch(error => { collectionPromise = null; throw error; });
    return collectionPromise;
  }
  function figureFor(id) {
    return Array.from(document.querySelectorAll('[data-illustration-id]')).find(node => node.dataset.illustrationId === id);
  }
  function selectCase(group, id) {
    if (!group) return;
    const cases = Array.from(group.querySelectorAll('[data-illustration-id]'));
    if (!cases.some(node => node.dataset.illustrationId === id)) return;
    for (const node of cases) node.hidden = node.dataset.illustrationId !== id;
    const selector = group.querySelector('[data-illustration-select]');
    if (selector) selector.value = id;
    group.dataset.enhanced = 'true';
  }
  function revealFigure(figure) {
    if (!figure) return;
    selectCase(figure.closest('[data-illustration-group]'),figure.dataset.illustrationId);
    for(let parent=figure.parentElement;parent;parent=parent.parentElement) {
      if(parent.tagName==='DETAILS') parent.open=true;
    }
    // A fetched reader figure can arrive below the viewport after the modal
    // locks page scrolling. Keep its selected case visible for return focus.
    if(dialog?.open) figure.scrollIntoView({block:'center',behavior:'instant'});
  }
  function groupIds(figure) {
    const group=figure?.closest('[data-illustration-group]');
    return group ? Array.from(group.querySelectorAll('[data-illustration-id]'))
      .map(node=>node.dataset.illustrationId).filter(id=>byId.has(id)) : [];
  }
  function setImageURL(id, figure) {
    const url=new URL(location.href);
    const page=figure?.closest('.publication-window')?.dataset.publicationPage;
    url.searchParams.set('image',id);
    // The reader needs its page anchor when this URL is reloaded. The query
    // identifies the figure; its DOM ID remains unchanged inside that page.
    if(page) url.hash='p'+page;
    else if(!/^#(?:p|publication-p)\d+(?:-fig\d+)?$/.test(url.hash)) url.hash='illustration-'+id;
    history.replaceState(null,'',url);
  }
  function enhanceFigures(root) {
    const groups = [...(root.matches?.('[data-illustration-group]') ? [root] : []),
                    ...root.querySelectorAll('[data-illustration-group]')];
    for (const group of groups) {
      const selector = group.querySelector('[data-illustration-select]');
      if (selector && group.dataset.enhanced !== 'true') selectCase(group, selector.value);
    }
    const id=dialog?.open ? modalIds[modalIndex] :
      (new URLSearchParams(location.search).get('image') ||
       (location.hash.startsWith('#illustration-') ? decodeURIComponent(location.hash.slice(14)) : ''));
    if(!id) return;
    const figures=[...(root.matches?.('[data-illustration-id]') ? [root] : []),
                   ...root.querySelectorAll('[data-illustration-id]')];
    const figure=figures.find(node=>node.dataset.illustrationId===id);
    if(!figure) return;
    revealFigure(figure);
    if(dialog?.open) {
      const ids=groupIds(figure);
      if(ids.includes(id)) {modalIds=ids;modalIndex=ids.indexOf(id);}
      for(const key of ['previous','next']) dialog.querySelector('[data-action="'+key+'"]').disabled=modalIds.length<2;
      if(!returnFocus || returnFocus===document.body || !returnFocus.isConnected) returnFocus=figure.querySelector('a');
      setImageURL(id,figure);
    }
  }
  enhanceFigures(document);
  document.addEventListener('change', event => {
    const selector = event.target.closest?.('[data-illustration-select]');
    if(selector) selectCase(selector.closest('[data-illustration-group]'),selector.value);
  });
  // Publication readers append fetched pages after initial load. Enhance those
  // comparisons too, without attaching duplicate listeners or stacking cases.
  new MutationObserver(records => {
    for(const record of records) for(const node of record.addedNodes) {
      if(node.nodeType===Node.ELEMENT_NODE) enhanceFigures(node);
    }
  }).observe(document.body,{childList:true,subtree:true});
  const fragmentId = location.hash.startsWith('#illustration-') ? decodeURIComponent(location.hash.slice(14)) : '';
  const requested = params.get('image') || fragmentId;
  if (requested) {
    const figure = figureFor(requested);
    if (figure) {
      revealFigure(figure);
      requestAnimationFrame(() => figure.scrollIntoView({block:'center'}));
    }
  }
  if (redirect) {
    data().then(() => {
      const row = byId.get(params.get('image'));
      location.replace(row?.context_url || '/topics/');
    }).catch(() => { location.replace('/topics/'); });
    return;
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
        } else if (modalIds.length) {
          modalIndex = (modalIndex + (key==='next'?1:-1) + modalIds.length) % modalIds.length;
          showCurrent();
        }
      });
      toolbar.append(button);
    }
    const stage=el('div','studio-visual-dialog-stage');
    stage.tabIndex=0;
    stage.setAttribute('aria-label','Illustration; use arrow keys to pan at 100 percent zoom');
    stage.append(el('img'));
    dialog.append(toolbar,stage,el('div','studio-visual-dialog-caption'));
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      document.body.style.overflow = previousOverflow;
      if (lastURL) {
        const url = new URL(lastURL, location.origin);
        const page=figureFor(modalIds[modalIndex])?.closest('.publication-window')?.dataset.publicationPage;
        if(page) url.hash='p'+page;
        else if(url.hash.startsWith('#illustration-')) url.hash='illustration-'+modalIds[modalIndex];
        history.replaceState(null,'',url.pathname+url.search+url.hash);
      }
      if (returnFocus?.isConnected && !returnFocus.closest('[hidden]')) returnFocus.focus({preventScroll:true});
      else figureFor(modalIds[modalIndex])?.querySelector('a')?.focus({preventScroll:true});
    });
    dialog.addEventListener('click', event => { if(event.target===dialog) dialog.close(); });
    dialog.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key) || modalIds.length < 2) return;
      const stage=dialog.querySelector('.studio-visual-dialog-stage');
      if(stage.dataset.zoom==='true' && stage.contains(document.activeElement)) return;
      event.preventDefault();
      modalIndex = (modalIndex + (event.key==='ArrowRight'?1:-1) + modalIds.length) % modalIds.length;
      showCurrent();
    });
  }
  function showCurrent() {
    const row=byId.get(modalIds[modalIndex]); if(!row) return;
    const figure=figureFor(row.id);
    revealFigure(figure);
    const stage=dialog.querySelector('.studio-visual-dialog-stage');
    stage.dataset.zoom='false'; stage.style.setProperty('--image-width',row.width+'px');
    const image=stage.querySelector('img');
    image.src=source(row,'src'); image.alt=row.alt; image.width=row.width; image.height=row.height;
    stage.scrollTop=0;stage.scrollLeft=0;
    dialog.querySelector('[data-action="zoom"]').textContent='100%';
    dialog.querySelector('[data-action="previous"]').disabled=modalIds.length<2;
    dialog.querySelector('[data-action="next"]').disabled=modalIds.length<2;
    const caption=dialog.querySelector('.studio-visual-dialog-caption'); caption.replaceChildren();
    const title=el('h2','',row.title); title.id='studio-visual-modal-title';
    caption.append(title,el('p','',row.description));
    const links=el('div','studio-visual-dialog-links');
    const download=safeLink(source(row,'src'),'Download image'); download.download=row.id+'.webp'; links.append(download);
    if(row.vector) {
      const vector=safeLink(row.vector,'Download SVG'); vector.download=row.id+'.svg'; links.append(vector);
    }
    const references = (row.source_urls||[]).slice(0,2);
    references.forEach((url,index) => links.append(safeLink(url,index?'Additional reference':'Design reference',true)));
    const copy=el('button','','Copy image link'); copy.type='button';
    const status=el('p','studio-visual-dialog-status',''); status.setAttribute('role','status');
    copy.addEventListener('click',async()=> {
      const url=new URL(row.context_url || location.pathname, location.origin);
      url.searchParams.set('image',row.id);url.hash='illustration-'+row.id;
      try{await navigator.clipboard.writeText(url.href);status.textContent='Image link copied.';}
      catch{status.replaceChildren(safeLink(url.href,'Open the link to this illustration'));}
    });
    links.append(copy);caption.append(links);
    const qualification=row.dimensioned
      ? 'Dimensioned explanation. Apply the cited guidance, including its requirements, recommendations, and exceptions. '
      : 'Illustrative example. Dimensions apply to the drawn allocation. ';
    caption.append(el('small','',qualification+(row.credit||'')),status);
    setImageURL(row.id,figure);
  }
  async function open(id, trigger) {
    await data();
    if(!byId.has(id)) throw new Error('This illustration is not available.');
    const figure=figureFor(id);
    revealFigure(figure);
    buildDialog();
    // A bookmarked figure may not exist until its reader page arrives.
    // Do not capture unrelated page focus as its invoking control.
    returnFocus=trigger || figure?.querySelector('a') || null;
    const group=(trigger || figure)?.closest('[data-illustration-group]');
    modalIds = group ? Array.from(group.querySelectorAll('[data-illustration-id]')).map(node=>node.dataset.illustrationId).filter(key=>byId.has(key)) : [id];
    if(!modalIds.includes(id)) modalIds.unshift(id);
    modalIndex=modalIds.indexOf(id);
    const clean=new URL(location.href);clean.searchParams.delete('image');
    lastURL=clean.pathname+clean.search+clean.hash;
    if(!dialog.open) previousOverflow=document.body.style.overflow;
    showCurrent();
    if(!dialog.open)dialog.showModal();
    document.body.style.overflow='hidden';
    dialog.querySelector('[data-action="close"]').focus();
  }
  document.addEventListener('click',event=> {
    const trigger=event.target.closest?.('[data-illustration-open]');
    if(!trigger||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
    event.preventDefault();event.stopImmediatePropagation();
    open(trigger.dataset.illustrationOpen,trigger).catch(()=>{location.href=trigger.href;});
  },true);
  // A copied link reveals the exact case before opening it, including when the
  // page initially shows another member of the comparison.
  if(params.get('image')) open(params.get('image')).catch(() => {});
  window.addEventListener('hashchange', () => {
    const id=location.hash.startsWith('#illustration-')?decodeURIComponent(location.hash.slice(14)):'';
    const figure=id && figureFor(id);
    if(figure) {revealFigure(figure);figure.scrollIntoView({block:'center'});}
  });
})();
