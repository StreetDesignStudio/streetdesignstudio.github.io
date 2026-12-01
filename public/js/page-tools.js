// Page tools, the same on every page: a files filter wherever a page offers downloads, sections that
// open and close, a section bar for moving around the page, and the layout controls (rows or grid,
// card size). Runs after sliders.js.
(() => {
  const article = document.querySelector('.sl-markdown-content');
  if (!article || article.querySelector('.home-columns, .atlas, .standards-search, #standards-results, .studio-visual-library')) return;
  const root = document.documentElement;
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const top = node => { while (node && node.parentElement !== article) node = node.parentElement; return node; };

  // ---- 1. files filter ------------------------------------------------------------------------
  const FILE = /\.(dwg|zip|lin|dwt|ctb|lsp|csv|dxf|pdf|xlsx|kmz|gpkg)(?:[?#]|$)/i;
  const links = [...article.querySelectorAll('a[href]')].filter(a => a.hasAttribute('download') || (FILE.test(a.getAttribute('href')) && !/#page=/.test(a.href)));
  const hasFilter = article.querySelector('#sq, #mq, #dx-q, #ltq, #kq, #dwq, .cad-library input[type=search], .agency-browser input');
  let files = null;
  if (links.length >= 4 && !hasFilter) {
    const items = new Map();
    for (const a of links) {
      const item = a.closest('.block-card, .cad-local-row, .mcard, tr, li, figure') || a.parentElement;
      const type = ((a.getAttribute('href').match(FILE) || [])[1] || (a.textContent.match(/\b(DWG|ZIP|PDF|CSV)\b/i) || [])[1] || 'file').toUpperCase();
      if (!items.has(item)) items.set(item, {types: new Set(), text: ''});
      items.get(item).types.add(type);
    }
    for (const [item, rec] of items) rec.text = item.textContent.toLowerCase() + ' ' + [...item.querySelectorAll('a[href]')].map(a => a.getAttribute('href').split('/').pop().toLowerCase()).join(' ');
    const types = [...new Set([...items.values()].flatMap(r => [...r.types]))].sort();
    const bar = make('div', 'dl-filter not-content');
    const input = make('input');
    input.type = 'search'; input.placeholder = 'Filter files by name, code or type'; input.setAttribute('aria-label', 'Filter files');
    const count = make('span', 'dl-count');
    const clear = make('button', 'ai-btn ghost', 'Clear filters');clear.type='button';
    bar.append(input);
    let chosen = '';
    const chips = make('span', 'dl-types');
    if (types.length > 1) for (const t of ['All', ...types]) {
      const b = make('button', '', t); b.type = 'button'; b.dataset.type = t === 'All' ? '' : t;
      b.setAttribute('aria-pressed', String(t === 'All'));
      b.onclick = () => { chosen = b.dataset.type; for (const c of chips.children) c.setAttribute('aria-pressed', String(c === b)); run(); };
      chips.append(b);
    }
    bar.append(chips, count, clear);
    const first = top(links[0]);
    const firstHeading = [...article.children].find(el => el.matches('h2, .sl-heading-wrapper, section'));
    const anchor = firstHeading && (firstHeading.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) ? firstHeading : first;
    anchor.before(bar);
    function run() {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const [item, rec] of items) {
        const ok = (!chosen || rec.types.has(chosen)) && words.every(w => rec.text.includes(w));
        item.hidden = !ok;
        if (ok) shown++;
      }
      const busy = Boolean(words.length || chosen);
      clear.disabled=!busy;
      count.textContent = busy ? shown + ' of ' + items.size + ' files' : items.size + ' files';
      root.toggleAttribute('data-slide-off', busy);
      for (const sec of article.querySelectorAll('details.page-sec')) {
        const own = [...items.keys()].filter(i => sec.contains(i));
        sec.hidden = busy && own.length > 0 && own.every(i => i.hidden);
        if (busy && !sec.hidden) sec.open = true;
      }
    }
    input.addEventListener('input', run);
    input.addEventListener('search', run);
    clear.addEventListener('click',()=>{input.value='';chosen='';for(const button of chips.children)button.setAttribute('aria-pressed',String(!button.dataset.type));run();input.focus();});
    files = {run};
    run();
  }

  // ---- 2. sections that open and close ------------------------------------------------------------
  const headingOf = el => el.matches('h2') ? el : el.matches('.sl-heading-wrapper') ? el.querySelector(':scope > h2') : null;
  const KEEP_OPEN = '.sss-ms-wrap, .publication, .operator-book, .reg-controls, .agency-browser, .calc, canvas, .dx, .legend-frame';
  const sections = [];
  const long = document.documentElement.scrollHeight > innerHeight * 2.2;      // measured before anything closes
  const reading = Boolean(article.querySelector('.reading-pages'));          // a page-by-page reading stays open
  let current = null;
  const pending = [];
  for (const el of [...article.children]) {
    if (el.matches('.page-nav, .dl-filter')) continue;
    if (el.matches('.studio-visual-related, .studio-visual-home')) {
      current = null;
      pending.length = 0;
      continue;
    }
    const h = headingOf(el);
    if (h || el.matches('section')) pending.length = 0;
    if (h) {
      current = make('details', 'page-sec');
      const summary = make('summary');
      el.before(current);
      summary.append(el);
      current.append(summary);
      sections.push({details: current, heading: h});
    } else if (el.matches('section') && el.firstElementChild?.matches('h2')) {
      current = null;                                    // a section element that carries its own heading
      const d = make('details', 'page-sec'), summary = make('summary');
      const h2 = el.firstElementChild;
      summary.append(h2);
      d.append(summary, ...el.childNodes);
      el.append(d);
      sections.push({details: d, heading: h2});
    } else if (current && !el.matches('script, link, style')) {
      // an empty anchor just before the next heading belongs to that heading: it waits outside
      if (!el.textContent.trim() && el.querySelector('.anchor, [id]') && !el.querySelector('img, input, button')) { pending.push(el); continue; }
      current.append(...pending.splice(0), el);
    }
  }
  sections.forEach((s, i) => {
    s.details.open = reading || !long || sections.length < 3 || i === 0 || Boolean(s.details.querySelector(KEEP_OPEN));
  });
  const reveal = id => {
    const target = id && document.getElementById(id);
    if (!target) return;
    for (let d = target.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
    if (!target.closest('details.page-sec')) {            // an anchor placed just before a section heading
      let next = top(target)?.nextElementSibling;
      for (let i = 0; next && i < 3 && !next.matches('details.page-sec'); i++) next = next.nextElementSibling;
      if (next?.matches('details.page-sec')) next.open = true;
    }
    const row = target.closest('.slide-row');
    requestAnimationFrame(() => {
      if (row) row.scrollLeft = Math.max(0, target.offsetLeft - row.offsetLeft - 12);
      target.scrollIntoView({block: 'start'});
    });
  };
  if (location.hash) reveal(decodeURIComponent(location.hash.slice(1)));
  addEventListener('hashchange', () => reveal(decodeURIComponent(location.hash.slice(1))));
  addEventListener('beforeprint', () => sections.forEach(s => { s.details.open = true; }));
  // a search or category filter on the page opens every section that still has matches
  const pageFilter = article.querySelector('#sq, #mq, #ltq');
  if (pageFilter && sections.length) {
    const sync = () => requestAnimationFrame(() => {
      // The chart's deferred script can restore its input after sliders.js runs.
      // Read the URL too, so an initial filtered link never hides matches inside
      // a section that was collapsed before the input acquired its query.
      const params = new URLSearchParams(location.search);
      const busy = Boolean(pageFilter.value.trim()) || ['q', 'cat', 'ca', 'origin', 'fn', 'col', 'sp', 'ty'].some(key => params.get(key));
      root.toggleAttribute('data-slide-off', busy);
      if (busy) sections.forEach(s => { s.details.open = true; });
    });
    article.addEventListener('input', sync); article.addEventListener('change', sync); article.addEventListener('click', sync); article.addEventListener('search', sync);
    addEventListener('popstate', sync);
    sync();
  }

  // the files filter sits with its files: inside the one section that holds them, else under the section bar
  function placeFilter(nav) {
    const bar = article.querySelector('.dl-filter');
    if (!bar) return;
    const holders = sections.filter(sec => links.some(a => sec.details.contains(a)));
    if (holders.length === 1 && links.every(a => holders[0].details.contains(a))) {
      holders[0].details.querySelector('summary').after(bar);
      bar.classList.add('in-section');
    } else if (nav) nav.after(bar);
  }

  // ---- 3. section bar and layout tools ------------------------------------------------------------
  const hasRows = Boolean(article.querySelector('.slide-wrap'));
  if (sections.length < 2 && !hasRows) { placeFilter(null); return; }
  const nav = make('nav', 'page-nav not-content');
  nav.setAttribute('aria-label', 'On this page');
  if (sections.length >= 2) {
    const jump = make('div', 'page-nav-links');
    sections.forEach((s, i) => {
      if (!s.heading.id) s.heading.id = 'section-' + (i + 1);
      const a = make('a', '', s.heading.textContent.replace(/\s*[·(]?\s*\d[\d,]*\)?\s*$/, '').trim().slice(0, 42));
      a.href = '#' + s.heading.id;
      a.onclick = e => { e.preventDefault(); history.replaceState(history.state, '', a.href); reveal(s.heading.id); };
      jump.append(a);
    });
    nav.append(jump);
  }
  const tools = make('div', 'page-nav-tools');
  if (sections.length >= 2) {
    const all = make('button', '', 'Open all'); all.type = 'button';
    const label = () => { const open = sections.every(s => s.details.open); all.textContent = open ? 'Close all' : 'Open all'; all.setAttribute('aria-pressed', String(open)); };
    all.onclick = () => { const open = !sections.every(s => s.details.open); sections.forEach(s => { s.details.open = open; }); label(); };
    article.addEventListener('toggle', label, true);
    label();
    tools.append(all);
  }
  if (hasRows) {
    const prefs = read('sss-layout', {});
    const grid = make('button', '', ''); grid.type = 'button';
    const sizes = [.75, 1, 1.3, 1.7];
    let size = sizes.includes(prefs.scale) ? prefs.scale : 1;
    const smaller = make('button', 'page-size', '−'), larger = make('button', 'page-size', '+');
    smaller.type = larger.type = 'button';
    smaller.setAttribute('aria-label', 'Smaller cards'); larger.setAttribute('aria-label', 'Larger cards');
    const explicitColumns=()=>['1','2','3'].includes(root.dataset.readergrid);
    const gridEnabled=()=>Boolean(prefs.grid)||explicitColumns();
    const apply = () => {
      root.toggleAttribute('data-grid', gridEnabled());
      grid.textContent = gridEnabled() ? 'Rows' : 'Grid';
      grid.title = gridEnabled() ? 'Show each group as one sliding row' : 'Show every card';
      root.style.setProperty('--card-scale', String(size));
      smaller.disabled = size === sizes[0]; larger.disabled = size === sizes.at(-1);
    };
    grid.onclick = () => {
      const enabled=!gridEnabled();
      if(!enabled&&explicitColumns())window.SSSDisplay?.set('grid','auto');
      prefs.grid=enabled;save('sss-layout',prefs);apply();
    };
    const step = d => { size = sizes[Math.min(sizes.length - 1, Math.max(0, sizes.indexOf(size) + d))]; prefs.scale = size; save('sss-layout', prefs); apply(); };
    smaller.onclick = () => step(-1); larger.onclick = () => step(1);
    window.addEventListener('sss:display-change',event=>{
      if(event.detail.reset){for(const key of Object.keys(prefs))delete prefs[key];size=1;}
      apply();
    });
    apply();
    const group = make('span', 'page-size-group');
    group.append(make('span', 'page-size-label', 'Cards'), smaller, larger);
    tools.append(grid, group);
  }
  nav.append(tools);
  const firstSection = sections[0]?.details.closest('section') || sections[0]?.details || article.querySelector('.slide-wrap');
  top(firstSection).before(nav);
  placeFilter(nav);
  // the sheet size control is a page tool too: it stays with the section bar, in reach of every section
  const sheetSize = article.querySelector('.loose-size');
  if (sheetSize) nav.after(sheetSize);
})();
