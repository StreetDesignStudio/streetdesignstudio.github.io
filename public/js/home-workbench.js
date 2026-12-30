/* Interactive Engineering Workbench for the Street Design Studio homepage.
 * Provides live Sign & CAD lookup (1,468 MUTCD/CA MUTCD signs), Location -> Map/CAD jump,
 * CA MUTCD quick design checks, and local Saved Workbench Favorites. */
(() => {
  const FAV_KEY = 'sds-saved-favorites-v1';
  const FEATURED_SIGNS = ['R2-1', 'R1-1', 'R3-17', 'W11-2', 'S1-1'];
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const WORKBENCH_CSS = `
.sds-desk-panel{border:1px solid var(--sds-line,#c6d5d0);border-radius:.45rem;background:var(--sl-color-bg,#fff);box-shadow:0 2px 12px rgba(0,36,46,.07);overflow:hidden;display:flex;flex-direction:column;min-width:0}
.sds-desk-head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap;padding:.5rem .75rem;background:#00242e;color:#eaf4f0;border-bottom:2px solid #00574a}
.sds-desk-title{font:800 .68rem/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;color:#bcefc7}
.sds-desk-tabs{display:flex;gap:.25rem;flex-wrap:wrap}
.sds-desk-tab{border:1px solid rgba(188,239,199,.28);background:transparent;color:#d6ebe2;border-radius:.25rem;padding:.26rem .55rem;font-size:.76rem;font-weight:700;cursor:pointer;line-height:1.2;min-height:1.75rem}
.sds-desk-tab:hover{background:rgba(255,255,255,.1);color:#fff}
.sds-desk-tab.active{background:#00574a;border-color:#bcefc7;color:#fff}
.sds-desk-pane,.sds-desk-fallback{padding:.7rem .8rem;display:grid;gap:.5rem;font-size:.84rem}
.sds-desk-pane[hidden],.sds-criteria-list[hidden],.sds-desk-empty[hidden]{display:none!important}
.sds-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.sds-desk-input-row{display:flex;align-items:center;gap:.4rem}
.sds-desk-input-row input{flex:1;min-width:0;border:1px solid #9eb5ae;border-radius:.3rem;padding:.38rem .55rem;font-size:.84rem;background:var(--sl-color-bg,#fff);color:var(--sl-color-text,#00242e);min-height:2.15rem}
.sds-desk-btn{flex:none;background:#00574a;color:#fff;border:1px solid #00574a;border-radius:.3rem;padding:.38rem .75rem;font-size:.8rem;font-weight:700;cursor:pointer;min-height:2.15rem}
.sds-desk-btn:hover{background:#004037}
.sds-desk-mini-link{flex:none;font-size:.75rem;font-weight:700;color:var(--sds-green,#00574a);text-decoration:none;white-space:nowrap}
.sds-desk-head .sds-desk-mini-link{color:#bcefc7}
.sds-desk-field-label{display:block;font-size:.78rem;font-weight:600;color:var(--studio-muted,#4c6066);margin-bottom:.35rem}
.sds-sign-results{display:grid;gap:.35rem}
.sds-sign-row{display:grid;grid-template-columns:2.4rem minmax(0,1fr) auto;gap:.55rem;align-items:center;padding:.32rem .45rem;border:1px solid var(--sds-line,#d8e3df);border-radius:.3rem;background:var(--sl-color-bg,#fff)}
.sds-sign-face{display:flex;align-items:center;justify-content:center;width:2.4rem;height:2.1rem;background:#fff;border-radius:.2rem;padding:.12rem;border:1px solid #e3ece9;overflow:hidden;flex:none}
.sds-sign-face img{width:auto!important;height:auto!important;max-width:100%!important;max-height:100%!important;object-fit:contain;display:block;margin:0!important;border:0!important;box-shadow:none!important}
.sds-sign-meta{min-width:0}
.sds-sign-code{display:block;font-weight:700;font-size:.84rem;color:var(--sl-color-text,#00242e);text-decoration:none;line-height:1.2}
.sds-sign-code:hover{color:var(--sds-green,#00574a);text-decoration:underline}
.sds-sign-meta small{display:block;font-size:.74rem;color:var(--studio-muted,#50636a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sds-sign-acts{display:flex;gap:.3rem}
.sds-sign-acts a{font-size:.72rem;font-weight:700;padding:.2rem .42rem;border:1px solid var(--sds-line,#c6d5d0);border-radius:.22rem;text-decoration:none;color:var(--sds-green,#00574a)}
.sds-sign-acts a:hover{background:#eaf4f0;border-color:var(--sds-green,#00574a)}
.sds-loc-chips{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem;font-size:.77rem}
.sds-loc-chips span{color:var(--studio-muted,#50636a);font-weight:600}
.sds-loc-chips a{padding:.22rem .5rem;border:1px solid var(--sds-line,#c6d5d0);border-radius:.25rem;text-decoration:none;font-weight:650;color:var(--sl-color-text,#00242e);background:var(--sds-paper,#f5f4ef)}
.sds-workbench-home :is(.sds-loc-chips a,.sds-hero-actions a,.ql-samples button,.ql-full):is(:hover,:focus-visible){background:#00584f!important;color:white!important;border-color:#00584f;box-shadow:0 0 0 2px #00584f;text-decoration:underline}.sds-workbench-home :is(button,a):focus-visible{outline:3px solid #cb5700;outline-offset:4px}
.sds-calc-grid{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
.sds-calc-grid label{display:grid;gap:.2rem;font-size:.74rem;font-weight:700;color:var(--studio-muted,#4c6066)}
.sds-calc-grid input{border:1px solid #9eb5ae;border-radius:.28rem;padding:.3rem .45rem;font:600 .86rem ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--sl-color-bg,#fff);color:var(--sl-color-text,#00242e)}
.sds-calc-out{background:var(--sds-paper,#f5f4ef);border:1px solid var(--sds-line,#c6d5d0);border-radius:.3rem;padding:.5rem .6rem}
.sds-calc-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:.4rem;text-align:center}
.sds-calc-metrics span{display:block;font-size:.69rem;color:var(--studio-muted,#4c6066);font-weight:600}
.sds-calc-metrics strong{display:block;font:800 1.02rem ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--sds-green,#00574a)}
.sds-calc-formula{display:block;margin-top:.35rem;font-size:.71rem;color:var(--studio-muted,#4c6066);text-align:center}
.sds-criteria-list{margin:0;display:grid;gap:.28rem;font-size:.77rem}
.sds-criteria-list>div{display:flex;justify-content:space-between;gap:.6rem;padding:.24rem 0;border-bottom:1px solid var(--sds-line,#e0e8e5)}
.sds-criteria-list dt{font-weight:700;color:var(--sl-color-text,#00242e);white-space:nowrap}
.sds-criteria-list dd{margin:0;text-align:right;color:var(--studio-muted,#4c6066)}
.sds-criteria-list a{color:var(--sds-green,#00574a);font-weight:700;text-decoration:none}
.sds-desk-foot{display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding-top:.4rem;border-top:1px solid var(--sds-line,#d8e3df);font-size:.73rem;color:var(--studio-muted,#50636a)}
.sds-desk-foot a{font-weight:700;color:var(--sds-green,#00574a);text-decoration:none}
.sds-desk-empty{margin:.4rem 0;font-size:.8rem;color:var(--studio-muted,#50636a)}
.sds-saved-panel .saved-entries{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.45rem}
.sds-saved-chip{display:inline-flex;align-items:center;border:1px solid var(--sds-line,#c6d5d0);border-radius:.3rem;background:var(--sds-paper,#f5f4ef);overflow:hidden;font-size:.82rem}
.sds-saved-chip a{padding:.3rem .55rem;text-decoration:none;font-weight:650;color:var(--sl-color-text,#00242e)}
.sds-saved-rm{border:0;border-left:1px solid var(--sds-line,#c6d5d0);background:transparent;color:var(--studio-muted,#50636a);padding:.3rem .48rem;cursor:pointer;font-size:.95rem;line-height:1}
.sds-saved-rm:hover{background:#fce7e4;color:#9e2a2b}
.sds-save-btn{display:inline-flex;align-items:center;gap:.3rem;margin-top:.35rem;padding:.26rem .6rem;border:1px solid var(--sds-line,#b8cbc4);border-radius:.3rem;background:var(--sl-color-bg,#fff);color:var(--sl-color-text,#00242e);font-size:.78rem;font-weight:650;cursor:pointer}
.sds-save-btn[aria-pressed="true"]{background:#eaf4f0;border-color:#00574a;color:#00574a}
.sds-hero-corridors{margin-top:.85rem;padding:.55rem .7rem;border:1px solid var(--sds-line,#c6d5d0);border-radius:.38rem;background:var(--sds-paper,#f5f4ef);display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .45rem;font-size:.76rem}
.sds-hero-corridors-label{font:800 .66rem/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--sds-green,#00574a);margin-right:.15rem}
.sds-hero-corridors a{padding:.18rem .46rem;border:1px solid var(--sds-line,#c6d5d0);border-radius:.24rem;background:var(--sl-color-bg,#fff);color:var(--sl-color-text,#00242e);text-decoration:none;font-weight:650;white-space:nowrap}
.sds-hero-corridors a:hover{border-color:var(--sds-green,#00574a);color:var(--sds-green,#00574a);background:#eaf4f0}
.sds-hero-corridors a.sds-hc-all{margin-left:auto;border-color:transparent;background:transparent;color:var(--sds-green,#00574a);font-weight:750;padding:.18rem .2rem}
.sds-workbench-home .sds-place-block .home-map{align-items:center;min-height:0!important;padding-bottom:.85rem!important}
.sds-workbench-home .sds-place-block .home-city-picker{display:flex;flex-wrap:nowrap;align-items:stretch;gap:.45rem}
.sds-workbench-home .sds-place-block .home-city-picker select{flex:1 1 auto;min-width:0;max-width:none!important}
.sds-workbench-home .sds-place-block .home-city-picker button{flex:none;margin:0!important}
:root[data-theme=dark] .sds-desk-panel,:root[data-theme=dark] .sds-sign-row,:root[data-theme=dark] .sds-hero-corridors a{background:#162629;border-color:#344b4f}
:root[data-theme=dark] .sds-calc-out,:root[data-theme=dark] .sds-loc-chips a,:root[data-theme=dark] .sds-saved-chip,:root[data-theme=dark] .sds-hero-corridors{background:#1c3135;border-color:#344b4f}
:root[data-theme=dark] .sds-sign-code,:root[data-theme=dark] .sds-criteria-list dt,:root[data-theme=dark] .sds-hero-corridors a{color:#e9f3ee}
:root[data-theme=dark] .sds-calc-metrics strong,:root[data-theme=dark] .sds-sign-acts a,:root[data-theme=dark] .sds-desk-foot a,:root[data-theme=dark] .sds-hero-corridors-label,:root[data-theme=dark] .sds-hero-corridors a.sds-hc-all{color:#78dca5}
@media(max-width:760px){
  .sds-workbench-home .sds-hero{grid-template-columns:1fr!important;gap:.65rem}
  .sds-criteria-list>div{flex-direction:column;gap:.1rem}
  .sds-criteria-list dd{text-align:left}
}
@media(max-width:480px){
  .sds-workbench-home .sds-kicker,.sds-workbench-home .sds-eyebrow{font-size:.66rem!important;letter-spacing:.04em!important;line-height:1.3!important;flex-wrap:wrap!important}
  .sds-hero-corridors{margin-top:.45rem;padding:.38rem .5rem;gap:.25rem .3rem;font-size:.72rem}
  .sds-hero-corridors a.sds-hc-all{display:none!important}
  .sds-desk-head{padding:.35rem .55rem}
  .sds-desk-pane,.sds-desk-fallback{padding:.45rem .55rem;gap:.35rem}
  .sds-desk-foot{display:none!important}
  .sds-sign-results .sds-sign-row:nth-child(n+3){display:none}
  .sds-sign-row{padding:.22rem .35rem;gap:.4rem}
  .sds-sign-face{width:1.9rem;height:1.7rem}
  .sds-workbench-home .sds-place-block .home-map{grid-template-columns:1fr!important;min-height:0!important}
  .sds-workbench-home .sds-place-block .home-map svg,.sds-workbench-home .sds-place-block .home-map .home-map-key{display:none!important}
  .sds-workbench-home .sds-place-block .home-city-picker select{width:auto!important;flex:1 1 auto!important;max-width:none!important}
  .sds-workbench-home .sds-outcome>span:nth-of-type(2),.sds-workbench-home .sds-utility-grid small{display:none!important}
  .sds-workbench-home .sds-outcome{min-height:0!important;padding:.5rem .55rem!important}
}`;

  function injectWorkbenchStyles() {
    if (document.getElementById('sds-home-workbench-css')) return;
    const style = document.createElement('style');
    style.id = 'sds-home-workbench-css';
    style.textContent = WORKBENCH_CSS;
    document.head.appendChild(style);
  }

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

  // Taper lengths come from the shared SSSCalculations.workZone table (same code the
  // calculators page uses), so the homepage cannot accept a speed those tables reject.
  function calcTaper(widthFt, speedMph) {
    const calc = globalThis.SSSCalculations;
    if (!calc || typeof calc.workZone !== 'function') return { error: 'Calculation tables are still loading. Try again in a moment.' };
    const w = Number(widthFt), s = Number(speedMph);
    if (!Number.isFinite(w) || w < 1 || w > 48) return { error: 'Enter an offset width between 1 and 48 ft.' };
    const z = calc.workZone(s, w);
    if (!z) return { error: 'Speed ' + (Number.isFinite(s) ? s : '—') + ' mph is not in the published table. Use 20 to 75 mph in 5 mph steps.' };
    return {
      width: w, speed: s,
      formula: s >= 45 ? 'L = W × S (S ≥ 45 mph)' : 'L = W × S² / 60 (S ≤ 40 mph)',
      merging: z.merge, shifting: z.shift, shoulder: z.shoulder
    };
  }

  // Only California has a verified taper source on this page. Washington and Oregon values are
  // withheld until their adopted tables are checked; those states show links to the readers only.
  const JURISDICTIONS = {
    CA: { label: 'California', calc: true, local: true,
      cite: 'CA MUTCD 2026 Table 6B-4', citeUrl: 'https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/ca-mutcd/nmutcd/part6/2026-camutcd-2026-6b-a11y.pdf#page=14',
      manual: '/ca-mutcd/3b/', manualLabel: 'CA MUTCD Ch. 3B' },
    WA: { label: 'Washington', calc: false, local: false, manual: '/wa-mutcd/', manualLabel: 'Washington MUTCD', federal: '/mutcd/?state=wa' },
    OR: { label: 'Oregon', calc: false, local: false, manual: '/or-mutcd/', manualLabel: 'Oregon MUTCD Supplement', federal: '/mutcd/?state=or' }
  };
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
          <a class="sds-desk-mini-link" href="/signs/">Find issuer drawings ↗</a>
        </div>
        <div class="sds-sign-results" id="sds-sign-results" aria-live="polite"></div>
        <div class="sds-desk-foot">
          <span>Source: federal and California MUTCD sign index · <a href="/wa-mutcd/">Washington</a> · <a href="/or-mutcd/">Oregon</a></span>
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
          <a href="/agency/">Agency finder</a><span>Jump to city:</span>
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
        <label class="sds-desk-field-label" for="sds-check-state">Jurisdiction
          <select id="sds-check-state"><option value="CA">California</option><option value="WA">Washington</option><option value="OR">Oregon</option></select>
        </label>
        <div class="sds-calc-grid">
          <label>Offset W (ft)<input id="sds-taper-w" type="number" min="1" max="48" step="0.5" value="12" /></label>
          <label>Speed S (mph)<input id="sds-taper-s" type="number" min="20" max="75" step="5" value="35" /></label>
        </div>
        <div class="sds-calc-out" id="sds-taper-out" aria-live="polite"></div>
        <dl class="sds-criteria-list" id="sds-local-rules">
          <div><dt>Daylighting (AB 413)</dt><dd><strong>20 ft</strong> approach · <strong>15 ft</strong> w/ curb extension</dd></div>
          <div><dt>Stop line setback</dt><dd><strong>5 ft</strong> min ahead of crosswalk (<a href="/details/ladot/mpp-531-s-481-0/">S-481.0</a>)</dd></div>
          <div><dt>Class II / IV bikeway</dt><dd><strong>6 ft</strong> pref (5 min) · Class IV <strong>7 ft</strong> + 3 ft buffer (<a href="/bulletins/lane-widths/">compare</a>)</dd></div>
        </dl>
        <p class="sds-desk-empty" id="sds-local-note" hidden></p>
        <div class="sds-desk-foot">
          <a id="sds-check-manual" href="/ca-mutcd/3b/">CA MUTCD Ch. 3B ↗</a>
          <a href="/tools/#calculators">All calculators ↗</a>
        </div>
      </div>    `;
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
    const stateSel = panel.querySelector('#sds-check-state');
    const rules = panel.querySelector('#sds-local-rules');
    const note = panel.querySelector('#sds-local-note');
    const manual = panel.querySelector('#sds-check-manual');
    function updateTaper() {
      const j = Object.hasOwn(JURISDICTIONS, stateSel.value) ? JURISDICTIONS[stateSel.value] : null;
      // Unknown jurisdictions never fall back to California values.
      rules.hidden = !(j && j.local);
      note.hidden = !!(j && j.local);
      wInput.disabled = sInput.disabled = !(j && j.calc);
      if (!j) {
        note.textContent = 'Choose California, Washington or Oregon.';
        manual.removeAttribute('href'); manual.textContent = '';
        taperOut.innerHTML = '<p class="sds-desk-empty" role="alert">Choose a jurisdiction to calculate a taper.</p>';
        return;
      }
      manual.href = j.manual;
      manual.textContent = j.manualLabel + ' ?';
      if (!j.calc) {
        note.textContent = j.label + ' taper, daylighting, stop-line and bikeway values are not verified here. Use the ' + j.manualLabel + ' and the agency standards.';
        taperOut.innerHTML = `<p class="sds-desk-empty">No ${esc(j.label)} values shown. <a href="${esc(j.manual)}">${esc(j.manualLabel)}</a> · <a href="${esc(j.federal)}">Federal MUTCD, ${esc(j.label)} view</a></p>`;
        return;
      }
      note.textContent = '';
      const r = calcTaper(wInput.value, sInput.value);
      if (r.error) {
        taperOut.innerHTML = `<p class="sds-desk-empty" role="alert">${esc(r.error)}</p>`;
        if (!globalThis.SSSCalculations) setTimeout(updateTaper, 250);
        return;
      }
      const half = v => (Math.round(Number(v) * 2) / 2).toFixed(1);
      taperOut.innerHTML = `
        <div class="sds-calc-metrics">
          <div><span>Merging (L)</span><strong>${half(r.merging)} ft</strong></div>
          <div><span>Shifting (½L)</span><strong>${half(r.shifting)} ft</strong></div>
          <div><span>Shoulder (?L)</span><strong>${half(r.shoulder)} ft</strong></div>
        </div>
        <small class="sds-calc-formula">${esc(r.formula)} · <a href="${esc(j.citeUrl)}" target="_blank" rel="noopener noreferrer">${esc(j.cite)} (PDF p. 14)</a></small>
      `;
    }    stateSel.addEventListener('change', updateTaper);
    window.addEventListener('load', updateTaper);    wInput.addEventListener('input', updateTaper);
    sInput.addEventListener('input', updateTaper);
    updateTaper();
  }

  function mountHeroCorridorStrip() {
    const actions = document.querySelector('.sds-workbench-home .sds-hero .sds-hero-actions, .sds-workbench-home .sds-hero .sds-actions');
    if (!actions || document.getElementById('sds-hero-corridors')) return;
    const strip = document.createElement('div');
    strip.id = 'sds-hero-corridors';
    strip.className = 'sds-hero-corridors';
    strip.setAttribute('aria-label', 'Existing street extraction and LA CAD corridors');
    strip.innerHTML = `
      <span class="sds-hero-corridors-label">Map &amp; LA CAD</span>
      <a href="/map/?flow=export">Extract any map area → CAD</a>
      <a href="/poc/?corridor=sunset-blvd">Sunset Blvd</a>
      <a href="/poc/?corridor=westwood-blvd">Westwood Blvd</a>
      <a href="/poc/?corridor=cesar-chavez-ave">Cesar Chavez</a>
      <a class="sds-hc-all" href="/poc/">373 verified intersections ↗</a>
    `;
    actions.after(strip);
  }

  function scrubLegacyTagline() {
    if (/less\s+hunting/i.test(document.title || '')) {
      document.title = 'Street Design Studio | Street design library';
    }
    const h1 = document.querySelector('main h1');
    if (h1 && /less\s+hunting/i.test(h1.textContent || '')) {
      h1.textContent = 'Street Design Studio';
    }
  }

  function init() {
    injectWorkbenchStyles();
    scrubLegacyTagline();
    const panel = document.querySelector('.sds-desk-panel, .sds-graphic');
    if (panel) mountDesk(panel);
    mountHeroCorridorStrip();
    renderFavorites();
    window.addEventListener('sds:favorites-changed', renderFavorites);
  }

  if (document.head) injectWorkbenchStyles();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
