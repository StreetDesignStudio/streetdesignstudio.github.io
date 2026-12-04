/* One common, keyboard-accessible display switch for the small CAD studios. */
(() => {
  'use strict';
  const nav = document.querySelector('body > nav.sds-nav');
  const layout = document.querySelector('body > .layout');
  if (!nav || !layout || document.getElementById('sdsStudioFullscreen')) return;
  const group = document.createElement('div');
  group.className = 'sds-studio-view';
  group.setAttribute('role','group');
  group.setAttribute('aria-label','Studio workspace display');
  const full = document.createElement('button');
  full.id = 'sdsStudioFullscreen';
  full.type = 'button';
  full.className = 'btn btn-sm sds-studio-view-button';
  full.textContent = 'Full screen';
  full.title = 'Use the entire display for this CAD tool; press Escape to exit';
  full.setAttribute('aria-pressed','false');
  const focus = document.createElement('button');
  focus.id = 'sdsStudioFocus';
  focus.type = 'button';
  focus.className = 'btn btn-sm sds-studio-view-button';
  focus.textContent = 'Focus canvas';
  focus.title = 'Maximize the preview and editor; toggle to restore all panels';
  focus.setAttribute('aria-pressed','false');
  group.append(focus, full);
  const spacer = nav.querySelector('.spacer');
  if (spacer) spacer.insertAdjacentElement('afterend',group);
  else nav.append(group);
  const redraw = () => requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  focus.addEventListener('click', () => {
    const active = document.body.classList.toggle('sds-studio-focus');
    focus.textContent = active ? 'Show panels' : 'Focus canvas';
    focus.setAttribute('aria-pressed',String(active));
    redraw();
  });
  const sync = () => {
    const active = !!document.fullscreenElement || document.body.classList.contains('sds-studio-maximized');
    full.textContent = active ? 'Exit full screen' : 'Full screen';
    full.setAttribute('aria-pressed',String(active));
  };
  full.addEventListener('click', async () => {
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch (_) {}
      sync(); redraw(); return;
    }
    if (document.body.classList.contains('sds-studio-maximized')) {
      document.body.classList.remove('sds-studio-maximized');
      sync(); redraw(); return;
    }
    if (document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen({navigationUI:'hide'});
        sync(); redraw(); return;
      } catch (_) {}
    }
    document.body.classList.add('sds-studio-maximized');
    sync(); redraw();
  });
  document.addEventListener('fullscreenchange',()=>{sync();redraw()});
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('sds-studio-maximized')) {
      document.body.classList.remove('sds-studio-maximized');
      sync(); redraw();
    }
  });
  sync();
})();
