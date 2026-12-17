// Keep the existing gallery, zoom, pan and keyboard controls. Add context only
// when the displayed image identifies exactly one figure in the chapter.
(() => {
  function attach(viewer) {
    const image = viewer.querySelector('.sss-lb-img');
    const close = viewer.querySelector('[data-lb="close"]');
    const title = viewer.querySelector('.sss-lb-title');
    if (!image || !close || !title || viewer.querySelector('.sds-reading')) return;

    const chapter = document.createElement('span');
    chapter.className = 'sds-reading-chapter';
    title.append(chapter);
    const strip = document.createElement('div');
    strip.className = 'sds-reading';
    strip.setAttribute('aria-live', 'polite');
    strip.hidden = true;
    viewer.append(strip);

    viewer.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || strip.hidden) return;
      const controls = [...viewer.querySelectorAll('a[href],button:enabled')].filter(el => el.getClientRects().length);
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.target !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });

    function update() {
      const hadFocus = strip.contains(document.activeElement);
      strip.replaceChildren();
      strip.hidden = true;
      viewer.classList.remove('has-reading');
      if (viewer.hidden || image.hidden || !image.hasAttribute('src')) return;
      if (hadFocus) close.focus();

      const matches = [...document.querySelectorAll('main figure:is(.mfig,.dfig) img')].filter(img => {
        const link = img.closest('a[href]');
        return (link ? link.href : img.currentSrc || img.src) === image.src;
      });
      if (matches.length !== 1) return;
      const original = matches[0];
      const figure = original.closest('figure');
      const caption = figure.querySelector('figcaption')?.cloneNode(true);
      if (!caption || figure.closest('[data-illustration-id],.studio-visual-card,dialog')) return;

      caption.querySelectorAll('button,.detail-description').forEach(el => el.remove());
      const sources = [...caption.querySelectorAll('a[href]')].filter(a =>
        /^https?:$/.test(a.protocol) && /\.pdf$/i.test(a.pathname));
      const pdf = sources.length === 1 ? sources[0] : null;
      sources.forEach(a => a.remove());
      caption.querySelectorAll('.sheet-source-actions,.reference-actions,.action-menu').forEach(el => el.remove());
      const label = document.createElement('strong');
      label.textContent = caption.textContent.replace(/\s+/g, ' ').replace(/[\s·|]+$/, '').trim() || original.alt;
      if (!label.textContent) return;
      strip.append(label);
      if (pdf) {
        const source = document.createElement('a');
        source.href = pdf.href;
        const page = /^#page=(\d+)(?:&|$)/i.exec(pdf.hash);
        source.textContent = page ? 'PDF · p. ' + page[1] : 'Source PDF';
        source.target = '_blank';
        source.rel = 'noopener';
        strip.append(source);
      }
      if (figure.getClientRects().length && !figure.closest('[hidden],[inert]')) {
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = 'Show in chapter';
        back.onclick = () => {
          close.click();
          const target = original.closest('a[href]') || figure;
          if (target === figure && !target.hasAttribute('tabindex')) target.tabIndex = -1;
          target.focus({preventScroll: true});
          figure.scrollIntoView({block: 'center'});
        };
        strip.append(back);
      }
      chapter.textContent = document.querySelector('main h1')?.textContent.trim() || document.title;
      image.alt = original.alt || label.textContent;
      strip.hidden = false;
      strip.scrollTop = 0;
      viewer.classList.add('has-reading');
    }
    const changes = new MutationObserver(update);
    changes.observe(image, {attributeFilter: ['src', 'hidden']});
    changes.observe(viewer, {attributeFilter: ['hidden']});
    update();
  }
  function start() {
    const viewer = document.querySelector('.sss-lb');
    if (viewer) return attach(viewer);
    const pending = new MutationObserver(() => {
      const added = document.querySelector('.sss-lb');
      if (!added) return;
      pending.disconnect();
      attach(added);
    });
    pending.observe(document.body, {childList: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
  else start();
})();
