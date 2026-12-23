/* Federal / Washington / Oregon view toggle for Federal MUTCD pages.
 * - Remembers choice across MUTCD pages via localStorage.
 * - Syncs ?state=fed|wa|or in the URL so any view can be shared directly.
 * - Without JavaScript (or before any choice is made), all state blocks remain visible.
 */
(() => {
  const STORAGE_KEY = 'sds-mutcd-state';
  const ALIASES = {
    fed: 'fed',
    federal: 'fed',
    us: 'fed',
    wa: 'wa',
    washington: 'wa',
    or: 'or',
    oregon: 'or',
  };

  function normalizeState(raw) {
    if (!raw) return '';
    return ALIASES[String(raw).trim().toLowerCase()] || '';
  }

  function isMutcdPath(pathname) {
    return /^\/mutcd(?:\/|$)/.test(pathname || '');
  }

  function readStorage() {
    try {
      return normalizeState(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return '';
    }
  }

  function writeStorage(value) {
    try {
      if (value) window.localStorage.setItem(STORAGE_KEY, value);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
  }

  function hashTargetState(hash) {
    if (!hash) return '';
    const id = hash.replace(/^#/, '').toLowerCase();
    if (id.startsWith('wa-') || id.startsWith('in-wa-')) return 'wa';
    if (id.startsWith('or-') || id === '8b28' || id.startsWith('fig-or-')) return 'or';
    return '';
  }

  function syncUrl(state) {
    if (!state || !window.history || typeof window.history.replaceState !== 'function') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('state') === state) return;
      url.searchParams.set('state', state);
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history update failures.
    }
  }

  function syncButtons(state) {
    document.querySelectorAll('.mutcd-state-bar .msb-btn[data-state-choice]').forEach((btn) => {
      const active = Boolean(state) && btn.getAttribute('data-state-choice') === state;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('on', active);
    });
  }

  function applyState(state, { persist = true, updateUrl = true } = {}) {
    const clean = normalizeState(state);
    if (clean) {
      document.documentElement.dataset.mutcdState = clean;
      if (persist) writeStorage(clean);
      if (updateUrl) syncUrl(clean);
    } else {
      delete document.documentElement.dataset.mutcdState;
    }
    syncButtons(clean);
  }

  if (!isMutcdPath(window.location.pathname)) return;

  // Apply before first paint so switching between chapters never flashes hidden blocks.
  const params = new URLSearchParams(window.location.search);
  const urlState = normalizeState(params.get('state'));
  const hashState = hashTargetState(window.location.hash);
  const savedState = readStorage();

  let initial = '';
  if (urlState) {
    initial = urlState;
    writeStorage(urlState);
    if (params.get('state') !== urlState) syncUrl(urlState);
  } else if (hashState) {
    initial = hashState;
    writeStorage(hashState);
    syncUrl(hashState);
  } else if (savedState) {
    initial = savedState;
    syncUrl(savedState);
  }

  if (initial) {
    document.documentElement.dataset.mutcdState = initial;
  }

  function initControls() {
    const bar = document.querySelector('.mutcd-state-bar');
    if (!bar) return;

    syncButtons(document.documentElement.dataset.mutcdState || '');

    bar.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('.msb-btn[data-state-choice]') : null;
      if (!btn) return;
      const choice = btn.getAttribute('data-state-choice') || '';
      applyState(choice, { persist: true, updateUrl: true });
    });

    // Clicking a WA/OR section badge or Oregon-new TOC entry reveals that state if currently hidden.
    document.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      if (!link) return;
      const needed = hashTargetState(link.getAttribute('href') || '');
      if (!needed) return;
      const current = document.documentElement.dataset.mutcdState || '';
      if (current && current !== needed) {
        applyState(needed, { persist: true, updateUrl: true });
      }
    });

    window.addEventListener('hashchange', () => {
      const needed = hashTargetState(window.location.hash);
      if (!needed) return;
      const current = document.documentElement.dataset.mutcdState || '';
      if (current && current !== needed) {
        applyState(needed, { persist: true, updateUrl: true });
      }
    });

    window.addEventListener('popstate', () => {
      const p = new URLSearchParams(window.location.search);
      const st = normalizeState(p.get('state')) || readStorage();
      applyState(st, { persist: Boolean(st), updateUrl: false });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initControls, { once: true });
  } else {
    initControls();
  }
})();
