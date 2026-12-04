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

  function revealHash() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = id && document.getElementById(id);
    if (!target || !article.contains(target)) return;
    if (target.closest('.sign-plan-version[hidden]')) {
      const query = versions.querySelector('#sign-version-query');
      query.value = '';
      query.dispatchEvent(new Event('input'));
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
