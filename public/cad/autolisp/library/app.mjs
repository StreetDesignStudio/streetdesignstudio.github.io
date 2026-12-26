/* AutoLISP Library: search, filters and one-click downloads from data/curated-ui.json. */
import { parseSearchQuery, prepareSearchable, scoreSearchItem } from './search-core.mjs';

const PAGE_STEP = 60;
const JOB_ICONS = {
  all: 'M3 3h5v5H3z M12 3h5v5h-5z M3 12h5v5H3z M12 12h5v5h-5z',
  'clean-drawing': 'M8 12 15 3l2 2-7 9 M5 11l6 4-2 3-7-4z M5 12l-1 3',
  'place-base-images': 'M3 4h14v12H3z M3 14l4-4 3 3 3-4 4 4 M7 7h.01',
  xrefs: 'M9 5H4v11h8v-4 M11 3h6v8h-6z M8 8h5',
  layers: 'M2 7l8-4 8 4-8 4z M2 10l8 4 8-4 M2 13l8 4 8-4',
  select: 'M3 8V3h5 M12 3h5v5 M17 12v5h-5 M8 17H3v-5 M8 8h4v4H8z',
  'edit-linework': 'M3 15l5-9 9 5 M2 14h3v3H2z M7 4h3v3H7z M15 9h3v3h-3z',
  stationing: 'M3 15 17 5 M3 11l4 6 M8 7l4 6 M13 3l4 6',
  'striping-curbs': 'M4 3v14 M16 3v14 M10 3v3 M10 9v2 M10 14v3',
  'signs-blocks': 'M10 12v5 M6 17h8 M10 2l5 5-5 5-5-5z',
  'signal-plans': 'M7 2h6a2 2 0 012 2v12a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2z M9 6h2 M9 10h2 M9 14h2',
  'text-callouts': 'M3 4h14v8H9l-4 4v-4H3z M6 7h8 M6 9h5',
  dimensions: 'M4 3v14 M16 3v14 M4 10h12 M2 12l4-4 M14 12l4-4',
  'sheets-viewports': 'M3 3h14v14H3z M5 5h10v7H5z M5 15h3 M11 15h4',
  'plot-export': 'M6 7V3h8v4 M6 13H3V7h14v6h-3 M6 11h8v6H6z M13 9h1',
  quantities: 'M4 3h12v14H4z M7 7h6 M8 13h4 M10 11v4',
  check: 'M3 3h14v14H3z M6 10l3 3 5-6'
};

const state = {
  data: null,
  searchable: [],
  jobById: new Map(),
  job: 'all',
  query: '',
  source: 'all',
  plain: 'all',
  visibleLimit: PAGE_STEP
};

const els = {
  statsStrip: document.getElementById('statsStrip'),
  taskTabs: document.getElementById('taskTabs'),
  jobPicker: document.getElementById('jobPicker'),
  jobSelect: document.getElementById('jobSelect'),
  jobPickerIcon: document.getElementById('jobPickerIcon'),
  jobBanner: document.getElementById('jobBanner'),
  zipBar: document.getElementById('zipBar'),
  qInput: document.getElementById('qInput'),
  selSource: document.getElementById('selSource'),
  selPlain: document.getElementById('selPlain'),
  btnReset: document.getElementById('btnReset'),
  statusBar: document.getElementById('statusBar'),
  toolsHeading: document.getElementById('toolsHeading'),
  toolsCountLabel: document.getElementById('toolsCountLabel'),
  toolsGrid: document.getElementById('toolsGrid'),
  pagerBar: document.getElementById('pagerBar'),
  btnTheme: document.getElementById('btnTheme'),
  btnMenu: document.getElementById('btnMenu'),
  mobileDrawer: document.getElementById('mobileDrawer')
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
function fmtSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Pure-JS SHA-256 fallback (for non-secure origins where crypto.subtle may be absent)
function sha256Fallback(bytes) {
  const K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const l = bytes.length;
  const bitLen = l * 8;
  const padLen = ((l + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[l] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i-15], 7) ^ rotr(w[i-15], 18) ^ (w[i-15] >>> 3);
      const s1 = rotr(w[i-2], 17) ^ rotr(w[i-2], 19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = [(H[0]+a)>>>0,(H[1]+b)>>>0,(H[2]+c)>>>0,(H[3]+d)>>>0,(H[4]+e)>>>0,(H[5]+f)>>>0,(H[6]+g)>>>0,(H[7]+h)>>>0];
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

async function computeSha256Hex(arrayBuffer) {
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', arrayBuffer);
    return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(new Uint8Array(arrayBuffer));
}

function initThemeAndMenu() {
  const applyLabel = () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    els.btnTheme.textContent = cur === 'dark' ? 'Light' : 'Dark';
  };
  applyLabel();
  els.btnTheme.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('sds-lib-theme', next); } catch {}
    applyLabel();
  });
  els.btnMenu.addEventListener('click', () => {
    const open = els.mobileDrawer.hidden;
    els.mobileDrawer.hidden = !open;
    els.btnMenu.setAttribute('aria-expanded', String(open));
  });
}

// 3-count summary strip per curation brief: tools (downloadable now), jobs, SDS-written
function renderStats() {
  const c = state.data.counts;
  els.statsStrip.innerHTML = [
    `<span class="lib-stat-pill"><strong>${fmtNum(c.totalTools)}</strong> tools</span>`,
    `<span class="lib-stat-pill"><strong>${fmtNum(c.jobs)}</strong> jobs</span>`,
    `<span class="lib-stat-pill" title="${fmtNum(c.sdsFirstParty)} SDS suite tools and ${fmtNum(c.sdsRecreatedPass)} SDS recreations passed SDS simulation"><strong>${fmtNum(c.sdsWritten)}</strong> SDS-written</span>`
  ].join('');
}

function jobIcon(id) {
  if (!Object.hasOwn(JOB_ICONS, id)) return '';
  return `<svg class="lib-job-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${JOB_ICONS[id]}"></path></svg>`;
}

function buildJobPicker() {
  const jobs = [
    {id: 'all', shortLabel: 'All 16 jobs', total: state.data.counts.totalTools},
    ...state.data.jobs
  ];
  els.taskTabs.innerHTML = jobs.map(j =>
    `<button type="button" class="lib-task-btn" data-job="${esc(j.id)}" aria-pressed="false" title="${esc(j.oneLine)}">${jobIcon(j.id)}${esc(j.shortLabel)} <span class="cnt">${fmtNum(j.total)}</span></button>`
  ).join('');
  if (els.jobSelect) {
    els.jobSelect.replaceChildren(...jobs.map(j =>
      new Option(`${j.shortLabel} · ${fmtNum(j.total)}`, j.id)
    ));
    els.jobPicker.hidden = false;
    els.taskTabs.classList.add('has-mobile-picker');
  }
  updateJobPicker();
}

function updateJobPicker() {
  for (const button of els.taskTabs.querySelectorAll('.lib-task-btn')) {
    button.setAttribute('aria-pressed', String(button.dataset.job === state.job));
  }
  if (els.jobSelect) {
    els.jobSelect.value = state.job;
    els.jobPickerIcon.innerHTML = jobIcon(state.job);
  }
}

function selectJob(job) {
  state.job = job;
  state.visibleLimit = PAGE_STEP;
  updateJobPicker();
  renderJobBannerAndZips();
  renderResults();
}

function renderJobBannerAndZips() {
  if (state.job === 'all') {
    els.jobBanner.hidden = true;
    els.zipBar.hidden = true;
    els.toolsHeading.textContent = 'All 16 jobs';
    return;
  }
  const j = state.jobById.get(state.job);
  if (!j) return;
  els.toolsHeading.textContent = `${j.num}. ${j.title}`;
  els.jobBanner.innerHTML = `<strong>${j.num}. ${esc(j.title)}:</strong> ${esc(j.oneLine)} <span class="lib-job-meta">(${fmtNum(j.total)} tools)</span>`;
  els.jobBanner.hidden = false;

  if (j.zips && Object.keys(j.zips).length > 0) {
    const parts = [`<span class="lib-zip-bar-label">Download ${esc(j.title)} as a ZIP:</span>`];
    if (j.zips.sds) parts.push(`<a class="lib-zip-btn" href="./${esc(j.zips.sds.path)}" download>SDS tools (${fmtNum(j.zips.sds.files)} files · ${fmtSize(j.zips.sds.bytes)})</a>`);
    if (j.zips.permissive) parts.push(`<a class="lib-zip-btn perm" href="./${esc(j.zips.permissive.path)}" download>Open source tools (${fmtNum(j.zips.permissive.files)} files · ${fmtSize(j.zips.permissive.bytes)})</a>`);
    if (j.zips.gpl) parts.push(`<a class="lib-zip-btn gpl" href="./${esc(j.zips.gpl.path)}" download>Open source tools, GPL (${fmtNum(j.zips.gpl.files)} files · ${fmtSize(j.zips.gpl.bytes)})</a>`);
    els.zipBar.innerHTML = parts.join('');
    els.zipBar.hidden = false;
  } else {
    els.zipBar.hidden = true;
  }
}

function emuBadge(t) {
  if (t.status !== 'ready') return { cls: 'unsup', label: 'Planned · not yet released' };
  if (t.emu === 'PASS') return { cls: 'pass', label: 'Passed SDS simulation' };
  if (t.emu === 'FAIL') return { cls: 'fail', label: 'Emulator: failed' };
  if (t.emu === 'UNSUPPORTED') return { cls: 'unsup', label: 'Emulator: unsupported' };
  return { cls: 'notrun', label: 'Not simulated' };
}

function isPlainAutoLisp(flags) {
  return flags && !(flags.vla || flags.dcl || flags.rx || flags.et);
}

function renderFlags(f) {
  if (!f) return '';
  const tags = [];
  if (isPlainAutoLisp(f)) tags.push('<span class="lib-flag plain">Plain AutoLISP</span>');
  if (f.vla) tags.push('<span class="lib-flag">Windows ActiveX</span>');
  if (f.dcl) tags.push('<span class="lib-flag warn">DCL</span>');
  if (f.dyn) tags.push('<span class="lib-flag">Dynamic Block</span>');
  if (f.rx) tags.push('<span class="lib-flag warn">Reactors</span>');
  if (f.cmd) tags.push('<span class="lib-flag">Command calls</span>');
  if (f.et) tags.push('<span class="lib-flag warn">Express Tools</span>');
  return `<div class="lib-flags">${tags.join('')}</div>`;
}

function renderCard(t) {
  const job = state.jobById.get(t.job);
  const color = job ? job.color : '#00574A';
  const emu = emuBadge(t);
  const isSdsCard = t.st === 'SDS' || (t.st === 'RECREATE' && t.status === 'ready');

  let originBadge = '';
  if (t.st === 'SDS') originBadge = '<span class="lib-origin-badge sds">SDS</span>';
  else if (t.st === 'RECREATE' && t.status === 'ready') originBadge = '<span class="lib-origin-badge sds">SDS</span>';
  else if (t.st === 'RECREATE') originBadge = '<span class="lib-origin-badge planned">In progress</span>';
  else if (t.st === 'SAVED' && t.fam === 'gpl') originBadge = '<span class="lib-origin-badge gpl">Open source, GPL</span>';
  else if (t.st === 'SAVED') originBadge = '<span class="lib-origin-badge host">Open source</span>';
  else if (t.st === 'DIRECT' && t.dk === 'author-site') originBadge = '<span class="lib-origin-badge direct">Lee Mac</span>';
  else originBadge = '<span class="lib-origin-badge direct">Direct</span>';

  let actionsHtml = '';
  if (t.status !== 'ready') {
    actionsHtml = `<span class="lib-in-progress">SDS plain-AutoLISP version in progress — not yet offered for download.</span>`;
  } else if (t.dl) {
    actionsHtml = `
      <a class="lib-btn primary" href="./${esc(t.dl)}" download="${esc(t.fn)}">Download ${esc(t.fn)}</a>
      ${t.lf ? `<a class="lib-btn subtle" href="./${esc(t.lf)}" target="_blank" rel="noopener noreferrer">License (${esc(t.lic)})</a>` : ''}
    `;
  } else if (t.st === 'DIRECT' && t.dk === 'author-site' && t.durl) {
    // Plain direct visitor click to author's own .lsp file (Item 6)
    actionsHtml = `<a class="lib-btn" href="${esc(t.durl)}" target="_blank" rel="noopener noreferrer">Download ${esc(t.fn)} (${esc(t.au)})</a>`;
  } else if (t.st === 'DIRECT' && t.dk === 'git-raw-sha' && t.durl && t.sha) {
    // Commit-SHA-pinned raw fetch with exact raw-byte SHA-256 verification
    actionsHtml = `
      <button type="button" class="lib-btn js-direct-dl" data-url="${esc(t.durl)}" data-sha="${esc(t.sha)}" data-fn="${esc(t.fn)}">Download ${esc(t.fn)}</button>
      <span class="lib-dl-msg" aria-live="polite"></span>
    `;
  }

  const aliasHtml = (t.al && t.al.length > 0)
    ? t.al.slice(0, 3).map(a => `<span class="lib-cmd-code alias">${esc(a)}</span>`).join('')
    : '';

  return `<article class="lib-card ${isSdsCard ? 'is-sds' : ''} ${t.status !== 'ready' ? 'is-planned' : ''}" style="--c:${esc(color)}">
    <div class="lib-card-top">
      <div class="lib-cmds"><span class="lib-cmd-code">${esc(t.cmd)}</span>${aliasHtml}</div>
      ${originBadge}
    </div>
    <div class="lib-fn-title">${esc(t.title)}</div>
    <div class="lib-fname">${job ? `${job.num}. ${esc(job.title)}` : ''} · ${esc(t.fn)}</div>
    <p class="lib-desc">${esc(t.does)}</p>
    <div class="lib-io">
      <div><strong>Pick:</strong> ${esc(t.pick)}</div>
      <div><strong>Changes:</strong> ${esc(t.chg)}</div>
    </div>
    ${renderFlags(t.flags)}
    <div class="lib-meta-row">
      <span>Author: <strong>${esc(t.au)}</strong></span>
      <span>License: <strong>${esc(t.lic)}</strong></span>
      <span>Source: ${esc(t.src)}</span>
    </div>
    <div class="lib-badges">
      ${t.dk === 'author-site' ? '' : `<span class="lib-badge ${emu.cls}">${esc(emu.label)}</span>
      <span class="lib-badge notrun">Not run in AutoCAD</span>`}
      ${t.repos >= 2 ? `<span class="lib-badge pop" title="${esc(t.pop)}">${fmtNum(t.repos)} repos</span>` : ''}
    </div>
    <div class="lib-actions">${actionsHtml}</div>
  </article>`;
}

function renderResults() {
  const parsedQ = parseSearchQuery(state.query);
  const hasQuery = parsedQ.concepts.length > 0;
  const matched = [];

  for (let i = 0; i < state.data.tools.length; i++) {
    const t = state.data.tools[i];
    if (state.job !== 'all' && t.job !== state.job) continue;
    if (state.source === 'SDS_ALL' && !((t.st === 'SDS' || t.st === 'RECREATE') && t.status === 'ready')) continue;
    if (state.source === 'SAVED' && t.st !== 'SAVED') continue;
    if (state.source === 'DIRECT_LM' && !(t.st === 'DIRECT' && t.dk === 'author-site')) continue;
    if (state.source === 'DIRECT_GIT' && !(t.st === 'DIRECT' && t.dk === 'git-raw-sha')) continue;
    if (state.plain === 'plain' && !isPlainAutoLisp(t.flags)) continue;

    if (hasQuery) {
      const sc = scoreSearchItem(state.searchable[i], parsedQ);
      if (sc <= 0) continue;
      matched.push({ t, sc, idx: i });
    } else {
      matched.push({ t, sc: 0, idx: i });
    }
  }

  if (hasQuery) matched.sort((a, b) => b.sc - a.sc || a.idx - b.idx);
  const slice = matched.slice(0, state.visibleLimit);

  els.toolsCountLabel.textContent = `${fmtNum(slice.length)} of ${fmtNum(matched.length)} tools shown`;
  if (slice.length > 0) {
    els.toolsGrid.innerHTML = slice.map(x => renderCard(x.t)).join('');
  } else {
    els.toolsGrid.innerHTML = '<div class="lib-empty">No tools match the current search and filters.</div>';
  }

  if (slice.length < matched.length) {
    const rem = matched.length - slice.length;
    els.pagerBar.innerHTML = `<button type="button" class="lib-load-more" id="btnLoadMore">Show more (${fmtNum(rem)} more tools)</button>`;
    document.getElementById('btnLoadMore').addEventListener('click', () => {
      state.visibleLimit += PAGE_STEP;
      renderResults();
    });
  } else {
    els.pagerBar.innerHTML = '';
  }

  const jobCount = new Set(matched.map(({t}) => t.job)).size;
  const jobLabel = jobCount === 1 ? 'job' : 'jobs';
  const toolLabel = matched.length === 1 ? 'tool' : 'tools';
  els.statusBar.textContent = `Showing ${fmtNum(slice.length)} of ${fmtNum(matched.length)} matching ${toolLabel} across ${fmtNum(jobCount)} street-design ${jobLabel}.`;
}

// Event delegation for 1-click commit-pinned SHA-256-verified direct downloads
async function handleDirectDownloadClick(btn) {
  const url = btn.getAttribute('data-url');
  const expectedSha = (btn.getAttribute('data-sha') || '').toLowerCase();
  const fn = btn.getAttribute('data-fn') || 'routine.lsp';
  const msgEl = btn.parentElement?.querySelector('.lib-dl-msg');
  const origLabel = btn.textContent;

  btn.disabled = true;
  btn.textContent = 'Downloading';
  if (msgEl) { msgEl.textContent = ''; msgEl.className = 'lib-dl-msg'; }

  try {
    const resp = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const rawBuf = await resp.arrayBuffer();
    const actualSha = await computeSha256Hex(rawBuf);
    if (actualSha !== expectedSha) {
      throw new Error('SHA-256 mismatch');
    }
    const blob = new Blob([rawBuf], { type: 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fn;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    if (msgEl) { msgEl.textContent = 'Downloaded'; msgEl.className = 'lib-dl-msg ok'; }
  } catch {
    if (msgEl) {
      msgEl.textContent = 'Source file changed or removed';
      msgEl.className = 'lib-dl-msg err';
    }
  } finally {
    btn.disabled = false;
    btn.textContent = origLabel;
  }
}

function bindEvents() {
  els.taskTabs.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.lib-task-btn');
    if (!btn) return;
    selectJob(btn.dataset.job);
  });
  els.jobSelect?.addEventListener('change', () => selectJob(els.jobSelect.value));

  els.toolsGrid.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.js-direct-dl');
    if (btn) handleDirectDownloadClick(btn);
  });

  let timer = null;
  els.qInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = els.qInput.value;
      state.visibleLimit = PAGE_STEP;
      renderResults();
    }, 100);
  });

  els.selSource.addEventListener('change', () => {
    state.source = els.selSource.value;
    state.visibleLimit = PAGE_STEP;
    renderResults();
  });
  els.selPlain.addEventListener('change', () => {
    state.plain = els.selPlain.value;
    state.visibleLimit = PAGE_STEP;
    renderResults();
  });

  els.btnReset.addEventListener('click', () => {
    state.query = '';
    state.source = 'all';
    state.plain = 'all';
    els.qInput.value = '';
    els.selSource.value = 'all';
    els.selPlain.value = 'all';
    selectJob('all');
  });
}

async function loadCatalog(isRetry = false) {
  const filters = [els.qInput, els.selSource, els.selPlain, els.btnReset];
  for (const control of filters) control.disabled = true;
  els.statusBar.textContent = 'Loading tools…';
  try {
    const resp = await fetch('./data/curated-ui.json', isRetry ? { cache: 'reload' } : undefined);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.data = await resp.json();
    for (const j of state.data.jobs) state.jobById.set(j.id, j);
    state.searchable = state.data.tools.map(t => {
      const j = state.jobById.get(t.job);
      return prepareSearchable({
        cmds: [t.cmd, ...(t.al || [])],
        fn: t.fn,
        au: t.au,
        taskLabel: j ? `${j.title} ${j.oneLine}` : '',
        desc: `${t.title} ${t.does} ${t.pick} ${t.chg}`,
        kw: `${t.st} ${t.lic} ${t.src}`,
        sds: t.st === 'SDS' || (t.st === 'RECREATE' && t.status === 'ready'),
        lc: t.st === 'SAVED' || t.st === 'SDS' ? 'HOST' : 'LINK',
        emu: t.emu
      });
    });
    renderStats();
    buildJobPicker();
    renderJobBannerAndZips();
    renderResults();
  } catch {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'lib-clear-btn';
    retry.textContent = 'Retry loading tools';
    retry.addEventListener('click', () => loadCatalog(true), { once: true });
    els.statusBar.replaceChildren('Could not load library data. ', retry);
    if (isRetry && document.activeElement === document.body) retry.focus();
    return;
  }
  for (const control of filters) control.disabled = false;
  bindEvents();
  if (isRetry && document.activeElement === document.body) els.qInput.focus();
}

initThemeAndMenu();
loadCatalog();
