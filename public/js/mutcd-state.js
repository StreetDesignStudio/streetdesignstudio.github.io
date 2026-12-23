/* Federal / California / Washington / Oregon view toggle, Oregon Marked / Clean text
 * mode, sticky bar offset tracking, changed-section stepping, phone figure-viewer
 * enhancement (reusing site.js .sss-lb), and print rule-history expansion.
 *
 * - Remembers state choice via localStorage ('sds-mutcd-state') and ?state=fed|ca|wa|or.
 * - Remembers Oregon Marked / Clean text via localStorage ('sds-mutcd-or-text') and ?text=clean|marked.
 * - Without JavaScript (or before any choice is made), all state notices/chips/blocks show
 *   and Oregon text displays in Marked (official Table I-1) presentation.
 */
(() => {
  const STATE_KEY = 'sds-mutcd-state';
  const OR_TEXT_KEY = 'sds-mutcd-or-text';

  const STATE_ALIASES = {
    fed: 'fed',
    federal: 'fed',
    us: 'fed',
    ca: 'ca',
    california: 'ca',
    caltrans: 'ca',
    wa: 'wa',
    washington: 'wa',
    or: 'or',
    oregon: 'or',
  };

  const TEXT_ALIASES = {
    marked: 'marked',
    official: 'marked',
    clean: 'clean',
  };

  function normalizeState(raw) {
    if (!raw) return '';
    return STATE_ALIASES[String(raw).trim().toLowerCase()] || '';
  }

  function normalizeOrText(raw) {
    if (!raw) return '';
    return TEXT_ALIASES[String(raw).trim().toLowerCase()] || '';
  }

  function isMutcdPath(pathname) {
    return /^\/mutcd(?:\/|$)/.test(pathname || '');
  }

  function isOrReaderPath(pathname) {
    return /^\/or-mutcd(?:\/|$)/.test(pathname || '');
  }

  function isWaReaderPath(pathname) {
    return /^\/wa-mutcd(?:\/|$)/.test(pathname || '');
  }

  function readStorage(key, normalizer) {
    try {
      return normalizer(window.localStorage.getItem(key));
    } catch {
      return '';
    }
  }

  function writeStorage(key, value) {
    try {
      if (value) window.localStorage.setItem(key, value);
      else window.localStorage.removeItem(key);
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

  function syncUrlParam(param, value) {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    try {
      const url = new URL(window.location.href);
      const current = url.searchParams.get(param);
      if (value) {
        if (current === value) return;
        url.searchParams.set(param, value);
      } else {
        if (current === null) return;
        url.searchParams.delete(param);
      }
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history update failures.
    }
  }

  const pathname = window.location.pathname;
  const onMutcd = isMutcdPath(pathname);
  const onOrReader = isOrReaderPath(pathname);
  const onWaReader = isWaReaderPath(pathname);
  if (!onMutcd && !onOrReader && !onWaReader) return;

  document.documentElement.classList.add('mutcd-js');

  // --- Synchronous pre-paint initialization (avoids flash of hidden blocks/markup) ---
  const params = new URLSearchParams(window.location.search);

  if (onMutcd) {
    const urlState = normalizeState(params.get('state'));
    const hashState = hashTargetState(window.location.hash);
    const savedState = readStorage(STATE_KEY, normalizeState);
    let initialState = '';
    if (urlState) {
      initialState = urlState;
      writeStorage(STATE_KEY, urlState);
      if (params.get('state') !== urlState) syncUrlParam('state', urlState);
    } else if (hashState) {
      initialState = hashState;
      writeStorage(STATE_KEY, hashState);
      syncUrlParam('state', hashState);
    } else if (savedState) {
      initialState = savedState;
      syncUrlParam('state', savedState);
    }
    if (initialState) {
      document.documentElement.dataset.mutcdState = initialState;
    }
  }

  if (onMutcd || onOrReader) {
    const urlText = normalizeOrText(params.get('text'));
    const savedText = readStorage(OR_TEXT_KEY, normalizeOrText);
    let initialText = 'marked';
    if (urlText) {
      initialText = urlText;
      writeStorage(OR_TEXT_KEY, urlText);
      if (urlText === 'clean' && params.get('text') !== 'clean') syncUrlParam('text', 'clean');
    } else if (savedText) {
      initialText = savedText;
      if (savedText === 'clean') syncUrlParam('text', 'clean');
    }
    if (initialText === 'clean') {
      document.documentElement.dataset.orText = 'clean';
    } else {
      delete document.documentElement.dataset.orText;
    }
  }

  // --- Interactive controls after DOM ready ---
  function syncStateButtons(state) {
    document.querySelectorAll('.mutcd-state-bar .msb-btn[data-state-choice]').forEach((btn) => {
      const active = Boolean(state) && btn.getAttribute('data-state-choice') === state;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('on', active);
    });
  }

  function syncOrTextButtons(mode) {
    const clean = mode === 'clean';
    document.querySelectorAll('.or-mode-btn[data-or-text-choice]').forEach((btn) => {
      const choice = btn.getAttribute('data-or-text-choice');
      const active = clean ? choice === 'clean' : choice === 'marked';
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('on', active);
    });
  }

  function getChangedIds(bar, state) {
    if (!bar || !state || state === 'fed') return [];
    const raw = bar.getAttribute(`data-changed-${state}`) || '';
    return raw ? raw.split(',').filter(Boolean) : [];
  }

  function syncStepControls(bar, state) {
    if (!bar) return;
    const stepBox = bar.querySelector('[data-msb-step]');
    if (!stepBox) return;
    const ids = getChangedIds(bar, state);
    stepBox.hidden = ids.length < 2;
  }

  function measureStickyChrome() {
    const root = document.documentElement;
    // Measure actual fixed top chrome (header + Starlight mobile TOC if present and fixed).
    let chromeBottom = 0;
    const header = document.querySelector('header.header');
    if (header) {
      const hs = getComputedStyle(header);
      if (hs.position === 'fixed' || hs.position === 'sticky') {
        chromeBottom = Math.max(chromeBottom, header.getBoundingClientRect().bottom);
      }
    }
    const mobileToc = document.querySelector('mobile-starlight-toc nav, .mobile-starlight-toc');
    if (mobileToc) {
      const ms = getComputedStyle(mobileToc);
      const mr = mobileToc.getBoundingClientRect();
      if ((ms.position === 'fixed' || ms.position === 'sticky') && mr.height > 0 && mr.bottom > 0) {
        chromeBottom = Math.max(chromeBottom, mr.bottom);
      }
    }
    if (chromeBottom > 0) {
      root.style.setProperty('--mutcd-sticky-top', `${Math.ceil(chromeBottom)}px`);
    } else {
      root.style.removeProperty('--mutcd-sticky-top');
    }

    const stickyBar = document.querySelector('.mutcd-state-bar, .or-mode-sticky');
    if (stickyBar) {
      const h = Math.ceil(stickyBar.getBoundingClientRect().height);
      if (h > 0) {
        root.style.setProperty('--mutcd-bar-height', `${h}px`);
      }
    }
  }

  function applyState(state, { persist = true, updateUrl = true } = {}) {
    const clean = normalizeState(state);
    if (clean) {
      document.documentElement.dataset.mutcdState = clean;
      if (persist) writeStorage(STATE_KEY, clean);
      if (updateUrl) syncUrlParam('state', clean);
    } else {
      delete document.documentElement.dataset.mutcdState;
      if (persist) writeStorage(STATE_KEY, '');
      if (updateUrl) syncUrlParam('state', '');
    }
    syncStateButtons(clean);
    const bar = document.querySelector('.mutcd-state-bar');
    syncStepControls(bar, clean);
    measureStickyChrome();
  }

  function applyOrText(mode, { persist = true, updateUrl = true } = {}) {
    const clean = normalizeOrText(mode) === 'clean' ? 'clean' : 'marked';
    if (clean === 'clean') {
      document.documentElement.dataset.orText = 'clean';
    } else {
      delete document.documentElement.dataset.orText;
    }
    if (persist) writeStorage(OR_TEXT_KEY, clean);
    if (updateUrl) syncUrlParam('text', clean === 'clean' ? 'clean' : '');
    syncOrTextButtons(clean);
    measureStickyChrome();
  }

  function stepChangedSection(bar, dir) {
    const state = document.documentElement.dataset.mutcdState || '';
    const ids = getChangedIds(bar, state);
    if (!ids.length) return;
    const targets = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    if (!targets.length) return;

    const barRect = bar.getBoundingClientRect();
    const threshold = barRect.bottom + 18;
    const tops = targets.map((el) => {
      // Measure the section heading immediately following .anchor when possible.
      const nextEl = el.classList.contains('anchor') && el.nextElementSibling ? el.nextElementSibling : el;
      return nextEl.getBoundingClientRect().top;
    });

    let targetIdx = 0;
    if (dir > 0) {
      const idx = tops.findIndex((t) => t > threshold + 8);
      targetIdx = idx >= 0 ? idx : 0;
    } else {
      let idx = -1;
      for (let i = tops.length - 1; i >= 0; i--) {
        if (tops[i] < threshold - 12) {
          idx = i;
          break;
        }
      }
      targetIdx = idx >= 0 ? idx : targets.length - 1;
    }

    const chosen = targets[targetIdx];
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chosen.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    try {
      const url = new URL(window.location.href);
      url.hash = `#${chosen.id}`;
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore hash update errors.
    }
  }

  // --- Reuse site.js .sss-lb viewer for Oregon figures on phones with guaranteed focus return ---
  function initFigureViewerEnhancement() {
    let lastTrigger = null;

    document.addEventListener('click', (event) => {
      const a = event.target instanceof Element ? event.target.closest('.state-fig a[href]') : null;
      if (a) {
        lastTrigger = a;
      }
    }, true);

    const attachLightboxObserver = () => {
      const lb = document.querySelector('.sss-lb');
      if (!lb || lb.dataset.mutcdBound === '1') return;
      lb.dataset.mutcdBound = '1';

      const imgEl = lb.querySelector('.sss-lb-img');
      const stage = lb.querySelector('.sss-lb-stage');
      let wasOpen = !lb.hidden;

      const syncSheetClass = () => {
        const isOpen = !lb.hidden && lb.classList.contains('open');
        const src = (imgEl && imgEl.getAttribute('src')) || '';
        const isStateSheet = isOpen && src.includes('/figs/or-mutcd/');
        lb.classList.toggle('sss-lb-sheet', isStateSheet);
        if (isStateSheet && stage) {
          stage.scrollLeft = 0;
          stage.scrollTop = 0;
        }
        if (wasOpen && !isOpen && lastTrigger) {
          const trigger = lastTrigger;
          lastTrigger = null;
          // Ensure focus returns to the clicked link even if site.js recorded document.body.
          if (document.activeElement !== trigger && typeof trigger.focus === 'function') {
            try {
              trigger.focus({ preventScroll: true });
            } catch {
              try { trigger.focus(); } catch {}
            }
          }
        }
        wasOpen = isOpen;
      };

      const mo = new MutationObserver(syncSheetClass);
      mo.observe(lb, { attributes: true, attributeFilter: ['hidden', 'class'] });
      if (imgEl) {
        mo.observe(imgEl, { attributes: true, attributeFilter: ['src'] });
      }
      syncSheetClass();
    };

    attachLightboxObserver();
    // site.js appends .sss-lb on DOMContentLoaded (deferred); observe body briefly if not yet present.
    if (!document.querySelector('.sss-lb') && document.body) {
      const bodyMo = new MutationObserver(() => {
        if (document.querySelector('.sss-lb')) {
          attachLightboxObserver();
          bodyMo.disconnect();
        }
      });
      bodyMo.observe(document.body, { childList: true });
    }
  }

  // --- Print hook: keep Washington Rule history disclosures open in print ---
  function initPrintHistoryExpansion() {
    window.addEventListener('beforeprint', () => {
      document.querySelectorAll('details.state-history-details').forEach((d) => {
        d.dataset.wasOpen = d.open ? '1' : '0';
        d.open = true;
      });
    });
    window.addEventListener('afterprint', () => {
      document.querySelectorAll('details.state-history-details').forEach((d) => {
        if (d.dataset.wasOpen === '0') d.open = false;
        delete d.dataset.wasOpen;
      });
    });
  }

  // --- Keep contents chips (R1, CA, WA, OR) attached to the last word of their TOC title ---
  function initTocChipGlue() {
    document.querySelectorAll('.sec-toc li').forEach((li) => {
      const a = li.querySelector(':scope > a');
      if (!a) return;
      const tailNodes = [];
      let cur = a.nextSibling;
      while (cur) {
        const next = cur.nextSibling;
        if (cur.nodeType === Node.ELEMENT_NODE && (cur.classList.contains('badge') || cur.classList.contains('toc-chips'))) {
          tailNodes.push(cur);
        } else if (cur.nodeType === Node.TEXT_NODE && /^\s+$/.test(cur.nodeValue || '')) {
          cur.remove();
        }
        cur = next;
      }
      if (!tailNodes.length) return;
      const text = a.textContent || '';
      const m = text.match(/^(.*\s)(\S+)$/);
      const tail = document.createElement('span');
      tail.className = 'toc-tail';
      if (m && a.childNodes.length === 1 && a.firstChild.nodeType === Node.TEXT_NODE) {
        a.firstChild.nodeValue = m[1];
        tail.append(document.createTextNode(m[2]));
      }
      tailNodes.forEach((n) => tail.append(n));
      a.append(tail);
    });
  }

  function init() {
    const bar = document.querySelector('.mutcd-state-bar');
    const activeState = document.documentElement.dataset.mutcdState || '';

    if (onMutcd) {
      initTocChipGlue();
    }

    if (bar) {
      syncStateButtons(activeState);
      syncStepControls(bar, activeState);

      bar.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const choiceBtn = target.closest('.msb-btn[data-state-choice]');
        if (choiceBtn) {
          applyState(choiceBtn.getAttribute('data-state-choice') || '', { persist: true, updateUrl: true });
          return;
        }
        const stepBtn = target.closest('.msb-step-btn[data-step]');
        if (stepBtn) {
          const dir = Number(stepBtn.getAttribute('data-step')) || 1;
          stepChangedSection(bar, dir);
        }
      });
    }

    if (onMutcd || onOrReader) {
      syncOrTextButtons(document.documentElement.dataset.orText === 'clean' ? 'clean' : 'marked');

      document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const modeBtn = target.closest('.or-mode-btn[data-or-text-choice]');
        if (modeBtn) {
          applyOrText(modeBtn.getAttribute('data-or-text-choice') || 'marked', { persist: true, updateUrl: true });
          return;
        }
        if (onMutcd) {
          const link = target.closest('a[href^="#"]');
          if (!link) return;
          const needed = hashTargetState(link.getAttribute('href') || '');
          if (!needed) return;
          const current = document.documentElement.dataset.mutcdState || '';
          if (current && current !== needed) {
            applyState(needed, { persist: true, updateUrl: true });
          }
        }
      });
    }

    if (onMutcd) {
      window.addEventListener('hashchange', () => {
        const needed = hashTargetState(window.location.hash);
        if (!needed) return;
        const current = document.documentElement.dataset.mutcdState || '';
        if (current && current !== needed) {
          applyState(needed, { persist: true, updateUrl: true });
        }
      });
    }

    window.addEventListener('popstate', () => {
      const p = new URLSearchParams(window.location.search);
      if (onMutcd) {
        const st = normalizeState(p.get('state')) || readStorage(STATE_KEY, normalizeState);
        applyState(st, { persist: Boolean(st), updateUrl: false });
      }
      if (onMutcd || onOrReader) {
        const tx = normalizeOrText(p.get('text')) || readStorage(OR_TEXT_KEY, normalizeOrText) || 'marked';
        applyOrText(tx, { persist: true, updateUrl: false });
      }
    });

    // Keep sticky bar offset and anchor scroll-margin synced across resizes and layout changes.
    measureStickyChrome();
    window.addEventListener('resize', measureStickyChrome, { passive: true });
    const stickyEl = document.querySelector('.mutcd-state-bar, .or-mode-sticky');
    if (stickyEl && typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measureStickyChrome);
      ro.observe(stickyEl);
    }

    if (onMutcd || onOrReader) {
      initFigureViewerEnhancement();
    }
    if (onWaReader) {
      initPrintHistoryExpansion();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
