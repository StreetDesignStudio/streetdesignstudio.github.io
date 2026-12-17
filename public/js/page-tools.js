// The title owns page navigation. Authored headings stay open; catalog filters,
// sheet controls and deliberate disclosures retain their own controls.
(() => {
  const article = document.querySelector('.sl-markdown-content');
  if (!article) return;
  const agencies = article.querySelector('.sds-workbench-home .studio-agency-directory');
  if (agencies && matchMedia('(min-width: 48rem)').matches) agencies.open = true;

  const versions = article.querySelector('#plan-versions');
  const groups = [...(versions?.querySelectorAll(':scope > .sign-plan-version') || [])];
  if (groups.length > 1 && versions.querySelector('a.cad-download')) {
    const filter = document.createElement('div');
    filter.className = 'dl-filter';
    const label = document.createElement('label');
    label.htmlFor = 'sign-version-query';
    label.textContent = 'Filter plan versions';
    const input = document.createElement('input');
    input.type = 'search';
    input.id = label.htmlFor;
    input.placeholder = 'Code, size or source';
    const count = document.createElement('output');
    count.className = 'dl-count';
    count.htmlFor.add(input.id);
    filter.append(label, input, count);
    groups[0].before(filter);

    const normalize = text => text.toLowerCase().replace(/×/g, 'x');
    const texts = groups.map(group => normalize([
      group.textContent,
      ...Array.from(group.querySelectorAll('[aria-label]'), control => control.getAttribute('aria-label'))
    ].join(' ')));
    function applyFilter() {
      const words = normalize(input.value).trim().split(/\s+/);
      let matches = 0;
      groups.forEach((group, i) => {
        group.hidden = !words.every(word => texts[i].includes(word));
        if (!group.hidden) matches++;
      });
      count.value = matches + ' of ' + groups.length + ' plan versions';
    }
    input.addEventListener('input', applyFilter);
    applyFilter();
  }

  // All other routes keep their author's heading and disclosure structure.
  const catalog = location.pathname.replace(/\/$/, '');
  const fileCatalog = ['/cad', '/markings/cad', '/signals/cad'].includes(catalog);
  const compactCatalog = fileCatalog || ['/signs', '/markings', '/markings/line-types', '/topics/bikeways'].includes(catalog);
  if (compactCatalog) prepareCatalog();

  function prepareCatalog() {
    const sections = [];
    let current;
    const pending = [];
    for (const el of [...article.children]) {
      if (el.matches('link, script, style')) continue;
      const heading = el.matches('h2') ? el : el.matches('.sl-heading-wrapper, section') ? el.querySelector(':scope > h2') : null;
      if (heading) {
        const group = document.createElement('details');
        group.className = 'page-sec';
        const summary = document.createElement('summary');
        if (el.matches('section')) {
          el.append(group);
          summary.append(heading);
          group.append(summary, ...[...el.childNodes].filter(node => node !== group));
          current = null;
        } else {
          el.before(group);
          summary.append(el);
          group.append(summary);
          current = group;
        }
        sections.push(group);
        pending.length = 0;
      } else if (el.matches('section, .studio-visual-related, .studio-visual-home')) {
        current = null;
        pending.length = 0;
      } else if (current) {
        if (!el.textContent.trim() && el.querySelector('.anchor, [id]') && !el.querySelector('img, input, button')) pending.push(el);
        else current.append(...pending.splice(0), el);
      }
    }
    const compact = matchMedia('(max-width: 48rem)').matches;
    sections.forEach((group, index) => { group.open = !compact || index === 0; });
    const printGroups = [...sections];
    if (compact && catalog === '/topics/bikeways') {
      const facilities = document.getElementById('facility-types-and-applications')?.closest('details.page-sec');
      if (facilities) {
        facilities.open = true;
        const alternatives = facilities.querySelector('.treatment-comparison');
        function disclose(first, label, content) {
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          first.before(details);
          summary.append(label);
          details.append(summary, ...content);
          printGroups.push(details);
        }
        if (alternatives) disclose(alternatives, 'Compare bikeway types and treatments', [alternatives]);
        for (const figure of [...facilities.querySelectorAll('.studio-inline-comparison')].slice(1)) {
          const explanation = figure.previousElementSibling;
          const heading = explanation?.previousElementSibling;
          if (heading?.matches('h3') && explanation.matches('.studio-treatment-explanation')) {
            disclose(heading, heading, [explanation, figure]);
          }
        }
      }
    }
    if (sections.length > 1) {
      // Keep a single contents menu. Its section selector already owns the jumps.
      const tools = document.createElement('div');
      tools.className = 'page-nav';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      const update = () => { toggle.textContent = sections.every(s => s.open) ? 'Close all catalog sections' : 'Open all catalog sections'; };
      toggle.onclick = () => {
        const open = !sections.every(s => s.open);
        sections.forEach(s => { s.open = open; });
        update();
      };
      tools.append(toggle);
      const menu = document.querySelector('.page-navigation .nav-dropdown');
      if (menu) menu.append(tools);
      else sections[0].before(tools);
      article.addEventListener('toggle', update, true);
      update();
      let beforePrint;
      addEventListener('beforeprint', () => { beforePrint = printGroups.map(s => s.open); printGroups.forEach(s => { s.open = true; }); });
      addEventListener('afterprint', () => { if (beforePrint) printGroups.forEach((s, i) => { s.open = beforePrint[i]; }); });
    }

    let previous;
    function showMatches(active, matching) {
      if (active && !previous) previous = sections.map(s => s.open);
      sections.forEach((s, i) => {
        s.hidden = active && matching && !matching.has(s);
        if (active) s.open = !s.hidden;
        else if (previous) s.open = previous[i];
      });
      if (!active) previous = null;
    }

    if (fileCatalog) {
      const file = /\.(dwg|zip|lin|dwt|ctb|lsp|csv|dxf|pdf|xlsx|kmz|gpkg)(?:[?#]|$)/i;
      const rows = new Map();
      for (const link of article.querySelectorAll('a[href]')) {
        const href = link.getAttribute('href');
        if (!link.hasAttribute('download') && (!file.test(href) || href.includes('#page='))) continue;
        const item = link.closest('.block-card, .cad-local-row, .mcard, tr, li, figure') || link.parentElement;
        if (!rows.has(item)) rows.set(item, item.textContent.toLowerCase());
        rows.set(item, rows.get(item) + ' ' + href.split('/').pop().toLowerCase());
      }
      if (!rows.size) return;
      const bar = document.createElement('div');
      bar.className = 'dl-filter not-content';
      const query = document.createElement('input');
      query.type = 'search';
      query.placeholder = 'Filter files by name, code or type';
      query.setAttribute('aria-label', 'Filter files');
      const count = document.createElement('output');
      count.className = 'dl-count';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'ai-btn ghost';
      clear.textContent = 'Clear filters';
      bar.append(query, count, clear);
      const first = sections[0] || rows.keys().next().value;
      let top = first;
      while (top.parentElement !== article) top = top.parentElement;
      top.before(bar);
      function search() {
        const words = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const matching = new Set();
        let shown = 0;
        for (const [row, text] of rows) {
          row.hidden = !words.every(word => text.includes(word));
          if (!row.hidden) { shown++; matching.add(row.closest('details.page-sec')); }
        }
        const active = words.length > 0;
        showMatches(active, matching);
        document.documentElement.toggleAttribute('data-slide-off', active);
        count.value = active ? shown+' of '+rows.size+' files' : rows.size+' files';
        clear.disabled = !active;
      }
      query.addEventListener('input', search);
      clear.onclick = () => { query.value = ''; search(); query.focus(); };
      search();
    } else {
      // The illustrated sign chart controls both its tiles and its section headings.
      if (catalog === '/signs') return;
      const input = article.querySelector('#sq, #mq, #ltq');
      if (!input) return;
      const sync = () => {
        const params = new URLSearchParams(location.search);
        const active = Boolean(input.value.trim() || ['q','cat','ca','origin','fn','col','sp','ty'].some(key => params.get(key)));
        showMatches(active);
      };
      for (const type of ['input', 'change', 'click']) article.addEventListener(type, (event) => {
        if (event.target.closest('.sfilter, .lt-filter')) requestAnimationFrame(sync);
      });
      addEventListener('popstate', sync);
      sync();
    }
  }

  function revealHash() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = id && document.getElementById(id);
    if (!target || !article.contains(target)) return;
    if (target.closest('[hidden]')) {
      const query = article.querySelector('.dl-filter input');
      if (query?.value) {
        query.value = '';
        query.dispatchEvent(new Event('input', {bubbles: true}));
      }
    }
    for (let detail = target.closest('details'); detail; detail = detail.parentElement?.closest('details')) detail.open = true;
    const gallery = target.closest('.slide-wrap');
    if (gallery) {
      gallery.classList.add('open');
      const button = gallery.querySelector('.slide-all');
      if (button) { button.setAttribute('aria-expanded', 'true'); button.textContent = 'Show one row'; }
    }
    requestAnimationFrame(() => target.scrollIntoView({block: 'start'}));
  }
  if (location.hash) revealHash();
  addEventListener('hashchange', revealHash);
})();
