/* Interactive Engineering Workbench for the Street Design Studio homepage.
 * Provides live Sign & CAD lookup (1,468 MUTCD/CA MUTCD signs), Location -> Map/CAD jump,
 * CA MUTCD quick design checks, and local Saved Workbench Favorites. */
(() => {
  const FAV_KEY = 'sds-saved-favorites-v1';
  const FEATURED_SIGNS = ['R2-1', 'R1-1', 'R3-17', 'W11-2', 'S1-1'];
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function readFavs() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(item =>
        item && typeof item.title === 'string' && typeof item.path === 'string' &&
        item.path.startsWith('/') && new URL(item.path, location.origin).origin === location.origin
      ).slice(0, 12);
    } catch { return []; }
  }
  function writeFavs(items) {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(items.slice(0, 12))); } catch {}
  }
  const favApi = window.SDSFavorites = {
    list: readFavs,
    has: path => readFavs().some(item => item.path === path),
    toggle(title, path, tag = '') {
      const items = readFavs();
      const idx = items.findIndex(item => item.path === path);
      let saved;
      if (idx >= 0) { items.splice(idx, 1); saved = false; }
      else { items.unshift({ title: title.trim(), path, tag }); saved = true; }
      writeFavs(items);
      window.dispatchEvent(new CustomEvent('sds:favorites-changed', { detail: { items } }));
      return saved;
    },
    remove(path) {
      const items = readFavs().filter(item => item.path !== path);
      writeFavs(items);
      window.dispatchEvent(new CustomEvent('sds:favorites-changed', { detail: { items } }));
    }
  };

  function calcTaper(widthFt, speedMph) {
    const w = Math.max(1, Math.min(48, Number(widthFt) || 12));
    const s = Math.max(15, Math.min(75, Number(speedMph) || 35));
    // CA MUTCD Section 3B.09 / Table 6C-4: L = WS^2/60 for S <= 40 mph, L = WS for S >= 45 mph
    const highSpeed = s >= 45;
    const L = highSpeed ? (w * s) : (w * s * s / 60);
    return {
      width: w, speed: s,
      formula: highSpeed ? 'L = W × S (S ≥ 45 mph)' : 'L = W × S² / 60 (S ≤ 40 mph)',
      merging: Math.ceil(L),
      shifting: Math.ceil(L * 0.5),
      shoulder: Math.ceil(L / 3)
    };
  }

  function workbenchMarkup() {
    return `
      <div class="sds-desk-head">
        <span class="sds-desk-title">QUICK WORKBENCH</span>
        <div class="sds-desk-tabs" role="tablist" aria-label="Homepage workbench tools">
          <button type="button" role="tab" class="sds-desk-tab active" data-desk-tab="signs" aria-selected="true" aria-controls="sds-pane-signs" id="sds-tab-signs">Sign &amp; CAD</button>
          <button type="button" role="tab" class="sds-desk-tab" data-desk-tab="location" aria-selected="false" aria-controls="sds-pane-location" id="sds-tab-location">Location → Map</button>
          <button type="button" role="tab" class="sds-desk-tab" data-desk-tab="checks" aria-selected="false" aria-controls="sds-pane-checks" id="sds-tab-checks">Quick Checks</button>
        </div>
      </div>

      <div class="sds-desk-pane" id="sds-pane-signs" role="tabpanel" aria-labelledby="sds-tab-signs">
        <div class="sds-desk-input-row">
          <label class="sds-sr" for="sds-sign-lookup">Filter signs by code or legend</label>
          <input id="sds-sign-lookup" type="search" placeholder="Sign code or legend (R2-1, R3-17, W11-2, Bike…)" autocomplete="off" />
          <a class="sds-desk-mini-link" href="/signs/">All 1,468 ↗</a>
        </div>
        <div class="sds-sign-results" id="sds-sign-results" aria-live="polite"></div>
        <div class="sds-desk-foot">
          <span>Source: CA MUTCD / Federal MUTCD sign index</span>
          <a href="/signs/cad/">Sign CAD Store ↗</a>
        </div>
      </div>

      <div class="sds-desk-pane" id="sds-pane-location" role="tabpanel" aria-labelledby="sds-tab-location" hidden>
        <form class="sds-desk-loc-form" action="/map/" method="get">
          <label class="sds-desk-field-label" for="sds-loc-q">Open street geometry, signals, speeds &amp; agency standards at a location</label>
          <div class="sds-desk-input-row">
            <input id="sds-loc-q" name="q" type="search" placeholder="Street, intersection, or city (e.g. Colorado Blvd &amp; Lake Ave)" required autocomplete="off" />
            <button type="submit" class="sds-desk-btn">Open map</button>
          </div>
        </form>
        <div class="sds-loc-chips" aria-label="Common Southern California cities">
          <span>Jump to city:</span>
          <a href="/map/?city=0644000">Los Angeles</a>
          <a href="/map/?city=0656000">Pasadena</a>
          <a href="/map/?city=0670000">Santa Monica</a>
          <a href="/map/?city=0643000">Long Beach</a>
          <a href="/map/?city=0608954">Burbank</a>
        </div>
        <div class="sds-desk-foot">
          <a href="/poc/">LA Corridors POC (Sunset · Westwood · Chavez) ↗</a>
          <a href="/map/?r=county_street_centerlines,curbs,back_sidewalk,driveways">Curb basemap ↗</a>
        </div>
      </div>

      <div class="sds-desk-pane" id="sds-pane-checks" role="tabpanel" aria-labelledby="sds-tab-checks" hidden>
        <div class="sds-calc-grid">
          <label>Offset W (ft)<input id="sds-taper-w" type="number" min="1" max="48" step="0.5" value="12" /></label>
          <label>Speed S (mph)<input id="sds-taper-s" type="number" min="15" max="75" step="5" value="35" /></label>
        </div>
        <div class="sds-calc-out" id="sds-taper-out" aria-live="polite"></div>
        <dl class="sds-criteria-list">
          <div><dt>Daylighting (AB 413)</dt><dd><strong>20 ft</strong> approach · <strong>15 ft</strong> w/ curb extension</dd></div>
          <div><dt>Stop line setback</dt><dd><strong>5 ft</strong> min ahead of crosswalk (<a href="/details/ladot/mpp-531-s-481-0/">S-481.0</a>)</dd></div>
          <div><dt>Class II / IV bikeway</dt><dd><strong>6 ft</strong> pref (5 min) · Class IV <strong>7 ft</strong> + 3 ft buffer (<a href="/bulletins/lane-widths/">compare</a>)</dd></div>
        </dl>
        <div class="sds-desk-foot">
          <a href="/ca-mutcd/3b/">CA MUTCD Ch. 3B ↗</a>
          <a href="/tools/#calculators">All calculators ↗</a>
        </div>
      </div>
    `;
  }

  function renderFavorites() {
    const home = document.querySelector('.sds-workbench-home');
    if (!home) return;
    let section = document.getElementById('sds-saved-panel');
    if (!section) {
      section = document.createElement('section');
      section.id = 'sds-saved-panel';
      section.className = 'studio-recent sds-saved-panel';
      section.hidden = true;
      section.innerHTML = '<h2>Saved workbench references</h2><div class="saved-entries"></div>';
      const recent = document.getElementById('recent-standards');
      if (recent) recent.before(section);
      else home.append(section);
    }
    const list = readFavs();
    const wrap = section.querySelector('.saved-entries');
    wrap.replaceChildren();
    if (!list.length) { section.hidden = true; return; }
    section.hidden = false;
    for (const item of list) {
      const chip = document.createElement('div');
      chip.className = 'sds-saved-chip';
      const a = document.createElement('a');
      a.href = item.path;
      a.textContent = item.title;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'sds-saved-rm';
      rm.setAttribute('aria-label', 'Remove ' + item.title + ' from saved references');
      rm.textContent = '×';
      rm.onclick = () => favApi.remove(item.path);
      chip.append(a, rm);
      wrap.append(chip);
    }
  }

  function mountDesk(panel) {
    if (!panel || panel.dataset.deskMounted === 'true') return;
    panel.dataset.deskMounted = 'true';
    panel.className = 'sds-desk-panel';
    panel.removeAttribute('aria-label');
    panel.setAttribute('aria-label', 'Interactive engineering workbench');
    panel.innerHTML = workbenchMarkup();

    // 1. Tab switching
    const tabs = [...panel.querySelectorAll('[data-desk-tab]')];
    const panes = [...panel.querySelectorAll('.sds-desk-pane')];
    const activate = id => {
      for (const tab of tabs) {
        const on = tab.dataset.deskTab === id;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
      }
      for (const pane of panes) pane.hidden = pane.id !== 'sds-pane-' + id;
    };
    tabs.forEach(tab => { tab.onclick = () => activate(tab.dataset.deskTab); });

    // 2. Sign & CAD live lookup
    const signInput = panel.querySelector('#sds-sign-lookup');
    const signOut = panel.querySelector('#sds-sign-results');
    let signList = null, signPromise = null;

    function renderSigns(rows) {
      if (!rows.length) {
        signOut.innerHTML = '<p class="sds-desk-empty">No matching sign code or legend. Try R2-1, W11-2, S1-1, or Bike.</p>';
        return;
      }
      signOut.innerHTML = rows.slice(0, 5).map(s => {
        const cadSlug = String(s.code || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
        return `<div class="sds-sign-row">
          <a class="sds-sign-face" href="${esc(s.url)}" tabindex="-1" aria-hidden="true">
            <img src="${esc(s.svg)}" alt="" loading="lazy" decoding="async" />
          </a>
          <div class="sds-sign-meta">
            <a class="sds-sign-code" href="${esc(s.url)}">${esc(s.code)}</a>
            <small>${esc(s.descriptor)}</small>
          </div>
          <div class="sds-sign-acts">
            <a href="${esc(s.url)}">Spec</a>
            <a href="/signs/cad/#block-${esc(cadSlug)}">CAD</a>
          </div>
        </div>`;
      }).join('');
    }

    async function loadSigns() {
      if (signList) return signList;
      signPromise ||= fetch('/data/signs-index.json').then(r => {
        if (!r.ok) throw Error('Sign index unavailable');
        return r.json();
      }).then(data => {
        signList = Object.values(data);
        return signList;
      }).catch(() => { signPromise = null; return []; });
      return signPromise;
    }

    function filterSigns(all, raw) {
      const q = raw.trim().toLowerCase();
      if (!q) {
        const byCode = new Map(all.map(s => [String(s.code || '').toUpperCase(), s]));
        return FEATURED_SIGNS.map(c => byCode.get(c)).filter(Boolean);
      }
      const qCompact = q.replace(/[^a-z0-9]/g, '');
      const exact = [], prefix = [], partial = [];
      for (const s of all) {
        const code = String(s.code || '').toLowerCase();
        const codeCompact = code.replace(/[^a-z0-9]/g, '');
        const desc = String(s.descriptor || '').toLowerCase();
        if (code === q || codeCompact === qCompact) exact.push(s);
        else if (code.startsWith(q) || codeCompact.startsWith(qCompact)) prefix.push(s);
        else if (code.includes(q) || desc.includes(q)) partial.push(s);
      }
      return [...exact, ...prefix, ...partial];
    }

    loadSigns().then(all => renderSigns(filterSigns(all, '')));
    signInput.addEventListener('input', async () => {
      const all = await loadSigns();
      renderSigns(filterSigns(all, signInput.value));
    });

    // 3. Taper Calculator
    const wInput = panel.querySelector('#sds-taper-w');
    const sInput = panel.querySelector('#sds-taper-s');
    const taperOut = panel.querySelector('#sds-taper-out');
    function updateTaper() {
      const r = calcTaper(wInput.value, sInput.value);
      const half = v => (Math.round(Number(v) * 2) / 2).toFixed(1);
      taperOut.innerHTML = `
        <div class="sds-calc-metrics">
          <div><span>Merging (L)</span><strong>${half(r.merging)} ft</strong></div>
          <div><span>Shifting (½L)</span><strong>${half(r.shifting)} ft</strong></div>
          <div><span>Shoulder (⅓L)</span><strong>${half(r.shoulder)} ft</strong></div>
        </div>
        <small class="sds-calc-formula">${esc(r.formula)} · CA MUTCD §3B.09 / Table 6C-4</small>
      `;
    }
    wInput.addEventListener('input', updateTaper);
    sInput.addEventListener('input', updateTaper);
    updateTaper();
  }

  function init() {
    const panel = document.querySelector('.sds-desk-panel, .sds-graphic');
    if (panel) mountDesk(panel);
    renderFavorites();
    window.addEventListener('sds:favorites-changed', renderFavorites);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
