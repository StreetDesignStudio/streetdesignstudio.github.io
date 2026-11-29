// Slider rows: a long card grid becomes one row that slides sideways, with a button that opens the
// whole set. One list of targets for the site; a grid that already fits on one row is left alone.
(() => {
  const TARGETS = [
    '.sseries .sgrid',            // sign chart, one row per series
    '.mcat-sec .mgrid',           // pavement markings, one row per category
    '.vis-strip',                 // agency landing: key drawings
    '.authority-books',           // agency profile: publications
    '.type-gallery',              // topic pages: facility types
    '.rel-grid',                  // topic pages: related tools and pages
    '.tsigns',                    // drawing pages: signs on the drawing
    '.block-grid',                // CAD libraries: one row per block group
    '.sl-markdown-content > .mgrid',   // city hub: sample sheets
    '.project-gallery',           // topic pages: built examples
    '.cad-hub-grid', '.home-cad-grid', '.agency-cards', '.guide-list', '.thumbgrid'
  ];
  const article = document.querySelector('.sl-markdown-content');
  if (!article) return;
  const rows = [];
  for (const grid of article.querySelectorAll(TARGETS.join(','))) {
    if (grid.children.length < 4 || grid.closest('.slide-wrap')) continue;
    grid.classList.add('slide-row');
    rows.push(grid);
  }
  if (!rows.length) return;
  const root = document.documentElement;
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
  // measure once after the row style applies, then build controls only where a row overflows
  const overflowing = rows.filter(grid => grid.scrollWidth > grid.clientWidth + 8);
  for (const grid of rows) if (!overflowing.includes(grid)) grid.classList.remove('slide-row');
  for (const grid of overflowing) {
    const wrap = make('div', 'slide-wrap not-content');
    grid.before(wrap);
    const bar = make('div', 'slide-bar');
    const prev = make('button', 'slide-step', '‹'), next = make('button', 'slide-step', '›');
    const all = make('button', 'slide-all', 'Show all ' + grid.children.length);
    for (const b of [prev, next, all]) b.type = 'button';
    prev.setAttribute('aria-label', 'Previous cards'); next.setAttribute('aria-label', 'More cards');
    all.setAttribute('aria-expanded', 'false');
    bar.append(all, prev, next);
    wrap.append(bar, grid);
    const step = dir => grid.scrollBy({left: dir * Math.max(160, grid.clientWidth * .85), behavior: 'smooth'});
    prev.onclick = () => step(-1); next.onclick = () => step(1);
    const ends = () => {
      prev.disabled = grid.scrollLeft < 4;
      next.disabled = grid.scrollLeft + grid.clientWidth > grid.scrollWidth - 4;
    };
    grid.addEventListener('scroll', ends, {passive: true});
    all.onclick = () => {
      const open = wrap.classList.toggle('open');
      all.setAttribute('aria-expanded', String(open));
      all.textContent = open ? 'Show one row' : 'Show all ' + grid.children.length;
    };
    ends();
  }
  // a search or filter shows every match as a grid again
  const filterBox = article.querySelector('#sq, #mq');
  if (filterBox) {
    const sync = () => {
      const params = new URLSearchParams(location.search);
      const busy = Boolean(filterBox.value.trim()) || ['cat', 'ca', 'origin'].some(k => params.get(k));
      root.toggleAttribute('data-slide-off', busy);
    };
    article.addEventListener('input', () => requestAnimationFrame(sync));
    article.addEventListener('change', () => requestAnimationFrame(sync));
    article.addEventListener('click', () => requestAnimationFrame(sync));
    sync();
  }
})();
