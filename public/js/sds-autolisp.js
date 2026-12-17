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
