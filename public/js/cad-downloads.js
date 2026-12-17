(() => {
  const library = document.querySelector('[data-cad-downloads]');
  if (!library) return;
  const form = library.querySelector('.cad-find');
  const count = library.querySelector('.cad-count');
  const paging = library.querySelector('.cad-paging');
  const prev = paging.querySelector('[data-prev]');
  const next = paging.querySelector('[data-next]');
  const clear = form.querySelector('button[type=reset]');
  const filters = form.querySelector('.cad-filter-options');
  const rows = [...library.querySelectorAll('.cad-records > li')];
  const versions = new Map(rows.map(row => [row, [row, ...row.querySelectorAll('[data-cad-version]')]]));
  const pageSize = 36;
  const fields = ['q', 'source', 'size', 'kind'];
  const normalize = value => value.normalize('NFKD').toLowerCase().replace(/[–—−]/g, '-');
  const words = value => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\btrucks\b/g,'truck').trim();
  const designation = window.SSSSearch?.designation || (text => text.trim().toUpperCase());
  const variantIndex = new Map(), codes = new Map(), published = new Map();
  for (const [row, items] of versions) {
    for (const item of items) {
      // A parent row's aggregate keys include its children. Resolve each
      // control separately, using its own aliases and actual DWG name.
      const name = item.querySelector(':scope > div > .cad-code')?.textContent.trim() || '';
      const keys = new Set((item.dataset.ownKeys ?? item.dataset.keys ?? '').split('|'));
      keys.add(designation(name));
      keys.add(designation(item.dataset.code || ''));
      if (/^R2-1\(\d+\)$/.test(name)) keys.add('R2-1');
      if (name) published.set(name.toUpperCase(), item);
      for (const key of keys) {
        if (!key) continue;
        if (!codes.has(key)) codes.set(key, new Set());
        codes.get(key).add(item);
      }
      variantIndex.set(item, {
        row, name,
        words: words([name, item.dataset.ownQuery ?? item.dataset.query, item.dataset.kind,
          item.dataset.kind === 'Temporary traffic control' ? 'work zone construction ttc' : ''].join(' ')),
        sources: new Set((item.dataset.ownSources ?? item.dataset.sources ?? item.dataset.source ?? '').split('|'))
      });
    }
  }
  let page = 1;
  function writeURL() {
    const url = new URL(location.href);
    for (const name of fields) {
      const val = form.elements.namedItem(name).value.trim();
      if (val) url.searchParams.set(name, val);
      else url.searchParams.delete(name);
    }
    if (page > 1) url.searchParams.set('page', String(page));
    else url.searchParams.delete('page');
    url.hash = '';
    history.replaceState(history.state, '', url);
  }
  function render({anchor = false, updateURL = false} = {}) {
    const search = form.elements.namedItem('q');
    if (anchor && location.hash && !search.value) {
      // Links from global search open the exact DWG control, even inside a family.
      const target = variantIndex.get(document.getElementById(location.hash.slice(1)));
      if (target?.name) search.value = target.name;
    }
    const input = search.value.trim();
    const dimensions=input.match(/(^|\s)(\d+(?:\.\d+)?)\s*(?:in\b|")?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:in\b|")?(?=\s|$)/i);
    const phrase=dimensions?input.replace(dimensions[0],' ').trim():input;
    const tokens = words(phrase).split(/\s+/).filter(term => term && !['dwg','cad','block'].includes(term));
    const request = window.SSSSearch?.signRequest?.(phrase, phrase, codes, 'all');
    const key = request?.id || designation(phrase);
    const literal = published.get(request?.typed || phrase.toUpperCase());
    const exact = literal ? [literal] : codes.get(key);
    // A missing qualified designation must not silently return a different
    // jurisdiction, direction, posted value, or a modified drawing.
    const qualified = /^[A-Z]{1,5}\d[\dA-Z-]*(?:CA|-MOD|-LEFT|-RIGHT|-[LR])$/.test(key)
      || /^R2-1-\d{2}$/.test(key);
    const prefix = /^[A-Z]{1,5}\d+(?:-\d+[A-Z]?)?$/.test(key);
    const source = form.elements.namedItem('source').value;
    const size = form.elements.namedItem('size').value;
    const kind = form.elements.namedItem('kind').value;
    const active = [source,size,kind].filter(Boolean).length;
    filters.querySelector('summary').textContent = active ? 'Filters ('+active+')' : 'Filters';
    clear.hidden = false;clear.disabled = !active && !input && page === 1;clear.textContent='Clear filters';
    const matchVariant = item => {
      const data = variantIndex.get(item);
      return (
        (!dimensions || [[item.dataset.width,item.dataset.height],[item.dataset.publishedWidth,item.dataset.publishedHeight]]
          .some(([w,h])=>Number(w)===Number(dimensions[2]) && Number(h)===Number(dimensions[3]))) &&
        (!size || item.dataset.status === size) &&
        (!source || data.sources.has(source)) &&
        (!kind || item.dataset.kind === kind) &&
        (exact || (!qualified && tokens.every(term => data.words.includes(term))))
      );
    };
    const matchedVariants = new Map();
    const collect = item => {
      if (!matchVariant(item)) return;
      const {row} = variantIndex.get(item);
      if (!matchedVariants.has(row)) matchedVariants.set(row, new Set());
      matchedVariants.get(row).add(item);
    };
    if (!exact && prefix) {
      for (const [code, items] of codes) if (code.startsWith(key)) items.forEach(collect);
    } else {
      for (const item of exact || variantIndex.keys()) collect(item);
    }
    const matches = [...matchedVariants.keys()];
    if (anchor && location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      const owner = target?.closest('.cad-records > li');
      const at = matches.indexOf(owner);
      if (at !== -1) page = Math.floor(at / pageSize) + 1;
    }
    const last = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.max(1, Math.min(last, page));
    const start = (page - 1) * pageSize;
    const visible = new Set(matches.slice(start, start + pageSize));
    for (const row of rows) {
      const hidden = !visible.has(row);
      if (row.hidden !== hidden) row.hidden = hidden;
      if (hidden) continue;
      const choices = row.querySelector('details[data-sign-versions]');
      if (!choices) continue;
      const filtered = Boolean(input || active), matched = matchedVariants.get(row);
      for (const child of row.children) {
        if (child !== choices) child.hidden = !matched.has(row);
      }
      const variants = [...choices.querySelectorAll('[data-cad-version]')];
      for (const item of variants) item.hidden = !matched.has(item);
      const remaining = matched.size - Number(matched.has(row));
      choices.hidden = !remaining;
      const summary = choices.querySelector('summary');
      summary.hidden = filtered;
      summary.textContent = 'Variants (' + remaining + ')';
      choices.open = !!remaining && (filtered || (anchor && variants.some(item => '#' + item.id === location.hash)));
    }
    const total = [...matchedVariants.values()].reduce((n, items) => n + items.size, 0);
    const label = total.toLocaleString() + (total === 1 ? ' drawing' : ' drawings');
    count.textContent = !total ? 'No matches. Try another code or clear the filters.'
      : last === 1 ? label : label + ' · Page ' + page + ' of ' + last;
    prev.disabled = page <= 1;
    next.disabled = page >= last;
    paging.hidden = last <= 1;
    if (updateURL) writeURL();
    if (anchor && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
  function restore() {
    const params = new URL(location.href).searchParams;
    for (const name of fields) form.elements.namedItem(name).value = params.get(name) || '';
    page = Math.max(1, parseInt(params.get('page'), 10) || 1);
    if (fields.some(name => name !== 'q' && form.elements.namedItem(name).value)) filters.open = true;
    render({anchor: true});
  }
  function filter() {
    page = 1;
    render({updateURL: true});
  }
  form.elements.namedItem('q').addEventListener('input', filter);
  form.addEventListener('change', event => {if (event.target.tagName==='SELECT') filter();});
  form.addEventListener('submit', event => {event.preventDefault(); filter();});
  form.addEventListener('reset', event => {
    event.preventDefault();for(const field of fields)form.elements.namedItem(field).value='';filters.open=false;filter();form.elements.namedItem('q').focus();
  });
  function turn(direction) {
    page += direction;
    render({updateURL: true});
    count.scrollIntoView({block: 'start'});
    count.focus({preventScroll: true});
  }
  prev.addEventListener('click', () => turn(-1));
  next.addEventListener('click', () => turn(1));
  window.addEventListener('popstate', restore);
  window.addEventListener('hashchange', restore);
  count.tabIndex = -1;
  form.hidden = false;
  restore();
})();
