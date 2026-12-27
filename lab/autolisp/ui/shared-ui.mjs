/**
 * Shared UI utilities for Command Bench (index.html / bench.html),
 * Drafting Desk (desk.html), and Test Results (wall.html).
 */
import { showDclModal, closeDclModal } from './dcl-modal.mjs';

export function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function resolveInitialTheme() {
  try {
    const saved = localStorage.getItem('sds-lab-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* ignore storage restrictions */ }
  return (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    ? 'dark'
    : 'light';
}

export function initTheme(toggleBtnId = 'btnTheme') {
  const initial = resolveInitialTheme();
  document.documentElement.setAttribute('data-theme', initial);

  const btn = document.getElementById(toggleBtnId);
  const syncLabel = () => {
    if (!btn) return;
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    btn.textContent = cur === 'dark' ? 'Light theme' : 'Dark theme';
    btn.setAttribute('aria-pressed', cur === 'dark' ? 'true' : 'false');
  };
  syncLabel();

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMq = (ev) => {
      try {
        const saved = localStorage.getItem('sds-lab-theme');
        if (saved === 'dark' || saved === 'light') return;
      } catch { /* ignore */ }
      const next = ev.matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      syncLabel();
      window.dispatchEvent(new CustomEvent('sds-theme-change', { detail: { theme: next } }));
    };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  if (btn) {
    btn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('sds-lab-theme', next); } catch { /* ignore */ }
      syncLabel();
      window.dispatchEvent(new CustomEvent('sds-theme-change', { detail: { theme: next } }));
    });
  }
}

export function initMobileNav(menuBtnId = 'btnMobileMenu') {
  const btn = document.getElementById(menuBtnId);
  const header = btn ? btn.closest('.sds-topbar') : null;
  if (!btn || !header) return;

  const setOpen = (open) => {
    header.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? 'Close ✕' : 'Menu ☰';
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!header.classList.contains('menu-open'));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header.classList.contains('menu-open')) {
      setOpen(false);
      btn.focus();
    }
  });

  document.addEventListener('click', (e) => {
    if (header.classList.contains('menu-open') && !header.contains(e.target)) {
      setOpen(false);
    }
  });

  header.querySelectorAll('.sds-header-drawer a, .sds-header-drawer button[data-mode]').forEach(el => {
    el.addEventListener('click', () => setOpen(false));
  });
}

/**
 * Plain CAD-user status summary for main pages (no developer jargon like "mut 2/8").
 */
export function formatPassProofPlain(rec) {
  if (!rec || rec.status !== 'PASS') return '';
  const scen = rec.proof?.scenariosRun || 1;
  return scen > 1 ? `Tested across ${scen} sample scenarios` : 'Tested on sample drawing';
}

export function proofLevelBadgeHtml(level) {
  if (!level) return '';
  const l = String(level);
  const cls = l === 'Strong' ? 'strong' : l === 'Partial' ? 'partial' : 'weak';
  return `<span class="sds-badge ${cls}">${esc(l)}</span>`;
}

/**
 * Technical proof summary — used ONLY on Test Results (wall.html).
 */
export function formatPassProofInline(rec) {
  if (!rec || rec.status !== 'PASS') return '';
  const parts = [];
  const p = rec.proof;
  if (rec.proofLevel) parts.push(rec.proofLevel);
  if (p && p.assertionsCount > 0) parts.push(`${p.assertionsCount} check${p.assertionsCount === 1 ? '' : 's'}`);
  const edgeRun = (p && Array.isArray(p.edgeCasesRun))
    ? p.edgeCasesRun
    : Object.entries(rec.edgeCases || {}).filter(([, v]) => v && v.status === 'PASS').map(([k]) => k);
  if (edgeRun.length > 0) parts.push(`${edgeRun.length} edge${edgeRun.length === 1 ? '' : 's'}`);
  if (rec.mutation && rec.mutation.total > 0) {
    parts.push(`${rec.mutation.caught}/${rec.mutation.total} (${rec.mutation.catchRatePercent}%)`);
  }
  return parts.join(' · ');
}

export function formatPassProofDetailHtml(rec) {
  if (!rec || rec.status !== 'PASS') return '';
  const p = rec.proof || {};
  const edgeRun = Array.isArray(p.edgeCasesRun)
    ? p.edgeCasesRun
    : Object.entries(rec.edgeCases || {}).filter(([, v]) => v && v.status === 'PASS').map(([k]) => k);
  const exemptions = Array.isArray(p.exemptions)
    ? p.exemptions
    : (rec.edgeExemptions || []);
  const mut = rec.mutation;

  const chips = [];
  if (rec.proofLevel) {
    chips.push(proofLevelBadgeHtml(rec.proofLevel));
  }
  if (p.assertionsCount) {
    const scen = p.scenariosRun > 1 ? ` (${p.scenariosRun} scenarios)` : '';
    chips.push(`<span class="proof-chip"><strong>Assertions:</strong> ${p.assertionsCount}${scen}</span>`);
  }
  chips.push(`<span class="proof-chip"><strong>Edge cases:</strong> ${edgeRun.length ? esc(edgeRun.join(', ')) : 'none applicable'}${exemptions.length ? ` · ${exemptions.length} exempt` : ''}</span>`);
  if (mut && mut.total > 0) {
    chips.push(`<span class="proof-chip"><strong>Mutation test:</strong> ${mut.caught}/${mut.total} (${mut.catchRatePercent}%)</span>`);
  }
  const summary = p.summary ? `<div class="proof-summary">${esc(p.summary)}</div>` : '';
  return `<div class="proof-box">${summary}<div class="proof-chips">${chips.join('')}</div></div>`;
}

/**
 * Plain one-line CAD-user outcome summary after running a command.
 * Examples: "3 radius labels added", "2 layout DWG files exported", "4 text objects updated".
 */
export function formatPlainRunSummary(cmd, diff, vfsFiles = [], afterScene = null) {
  const added = diff?.added || [];
  const modified = diff?.modified || [];
  const deleted = diff?.deleted || [];
  const layers = diff?.layerChanges || [];
  const parts = [];

  const friendlyType = (t) => {
    const u = String(t || '').toUpperCase();
    if (u === 'TEXT' || u === 'MTEXT') return 'text object';
    if (u === 'LWPOLYLINE' || u === 'POLYLINE') return 'polyline';
    if (u === 'LINE') return 'line';
    if (u === 'ARC') return 'arc';
    if (u === 'CIRCLE') return 'circle';
    if (u === 'INSERT') return 'block';
    if (u === 'MULTILEADER') return 'callout leader';
    if (u === 'DIMENSION') return 'dimension';
    if (u === 'HATCH') return 'hatch';
    if (u === 'VIEWPORT') return 'viewport';
    return 'object';
  };

  const pluralize = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const groupPhrase = (arr, verb) => {
    if (!arr.length) return null;
    const types = new Set(arr.map(x => friendlyType(x.type)));
    if (types.size === 1) return `${pluralize(arr.length, [...types][0])} ${verb}`;
    return `${pluralize(arr.length, 'object')} ${verb}`;
  };

  if (added.length) parts.push(groupPhrase(added, 'added'));
  if (modified.length) parts.push(groupPhrase(modified, 'updated'));
  if (deleted.length) parts.push(groupPhrase(deleted, 'removed'));
  if (layers.length) parts.push(`${pluralize(layers.length, 'layer')} updated`);

  const dwgFiles = (vfsFiles || []).filter(f => f.isDwg || /\.dwg$/i.test(f.path || ''));
  const otherFiles = (vfsFiles || []).filter(f => !dwgFiles.includes(f));
  if (dwgFiles.length) parts.push(`${pluralize(dwgFiles.length, 'DWG file')} written`);
  else if (otherFiles.length) parts.push(`${pluralize(otherFiles.length, 'output file')} written`);

  if (!parts.length) {
    const selN = afterScene?.selectedIds?.length || 0;
    if (selN > 0) return `${pluralize(selN, 'object')} selected in drawing`;
    return `${cmd || 'Command'} completed with no geometry changes`;
  }
  const sentence = parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function downloadTextFile(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBase64File(filename, base64, mime = 'application/octet-stream') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function statusBadgeHtml(status) {
  const s = String(status || 'NOT_RUN').toUpperCase();
  const cls = s === 'PASS' ? 'pass' : s === 'FAIL' ? 'fail' : s === 'UNSUPPORTED' ? 'unsupported' : 'not_run';
  const label = s === 'NOT_RUN' ? 'NOT RUN' : s;
  return `<span class="sds-badge ${cls}">${esc(label)}</span>`;
}

/**
 * Round 4 Section 5: 13-File Readiness Board shown first in all three views.
 * Shows BOTH PASS (emulator) and PASS (AutoCAD) columns separately.
 */
export function renderReadinessBoard(container, bundle, {
  technical = false,
  defaultCollapsed = false,
  activeKey = null,
  onOpenRow = null
} = {}) {
  if (!container || !bundle?.readiness13) return;
  const rows = bundle.readiness13;
  const passCount = rows.filter(r => r.emulatorStatus === 'PASS').length;
  const defectCount = rows.filter(r => r.hasLispDefect).length;
  const mut13Meta = bundle.mutations13;
  const mut13 = mut13Meta?.totals;

  const kpiParts = [
    `<span class="sds-badge pass">Emulator: ${passCount}/13 pass${defectCount ? ` (+${defectCount} historical LISP bug)` : ''}</span>`,
    `<span class="sds-badge not_run">AutoCAD: 0/13 (NOT RUN)</span>`
  ];
  if (technical && mut13) {
    const lf = mut13Meta?.lowestFile || mut13?.lowestFile;
    const lowStr = lf ? ` · low ${lf.key} ${lf.catchRatePct}%` : '';
    const seedPrefix = mut13Meta?.seedCount > 1 ? `${mut13Meta.seedCount}-seed avg ` : '';
    kpiParts.push(`<span class="sds-badge strong">13-file ${seedPrefix}${mut13.catchRatePct}% (${mut13.caught}/${mut13.total}${lowStr})</span>`);
  }

  container.innerHTML = `
    <section class="readiness-board" aria-label="13 Core AutoCAD Driver Files Readiness Board">
      <div class="readiness-head">
        <div class="readiness-title-group">
          <h2 class="readiness-title">13 Core DWG, Xref &amp; Dynamic Block Workflows</h2>
          <span class="readiness-sub">Click any row to open its drawing, run the command live, inspect before &amp; after, and download output files.</span>
        </div>
        <div class="readiness-kpis">
          ${kpiParts.join('')}
          <button type="button" class="sds-btn sds-btn-sm" data-rb-toggle aria-expanded="${String(!defaultCollapsed)}">
            ${defaultCollapsed ? 'Show all 13' : 'Collapse'}
          </button>
        </div>
      </div>
      <div class="readiness-body" ${defaultCollapsed ? 'hidden' : ''}>
        <div class="table-scroll">
          <table class="readiness-table">
            <thead>
              <tr>
                <th>#</th>
                <th>File &amp; Commands</th>
                <th>Source Drawing</th>
                <th>PASS (emulator)</th>
                <th>PASS (AutoCAD)</th>
                ${technical ? '<th>Strength</th>' : ''}
                <th style="text-align:right">Open</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const emuBadge = r.emulatorStatus === 'PASS'
                  ? `<span class="sds-badge pass">PASS</span>`
                  : r.hasLispDefect
                    ? `<span class="sds-badge fail" title="${esc(r.emulatorNote)}">LISP DEFECT</span>`
                    : statusBadgeHtml(r.emulatorStatus);
                const acBadge = statusBadgeHtml(r.autocadStatus || 'NOT_RUN');
                const strengthCell = technical
                  ? `<td data-label="Strength">${r.proofLevel ? proofLevelBadgeHtml(r.proofLevel) : '—'} <span style="font-size:0.74rem;color:var(--ink-muted)">${r.mutationsTotal ? `${r.mutationsCaught}/${r.mutationsTotal}` : ''}</span></td>`
                  : '';
                const isAct = activeKey && activeKey.toUpperCase() === r.key.toUpperCase();
                return `
                  <tr class="${isAct ? 'is-active' : ''}" data-rb-row="${esc(r.key)}">
                    <td data-label="#"><strong>${r.id}</strong></td>
                    <td class="rb-col-main">
                      <span class="rb-file-name">${esc(r.title)}</span>
                      <span class="rb-feature">${esc(r.feature)}</span>
                    </td>
                    <td data-label="Source">${esc(r.sourceDwg)}</td>
                    <td data-label="Emulator">${emuBadge}${r.hasLispDefect ? '<div style="font-size:0.7rem;color:var(--ink-muted);margin-top:2px">49/49 PASS w/ patch</div>' : ''}</td>
                    <td data-label="AutoCAD">${acBadge}</td>
                    ${strengthCell}
                    <td data-label="Action">
                      <div class="rb-actions">
                        <button type="button" class="sds-btn sds-btn-primary sds-btn-sm" data-rb-run="${esc(r.key)}">Open &amp; run</button>
                        ${r.hasLispDefect ? `<button type="button" class="sds-btn sds-btn-sm" data-rb-run-patched="${esc(r.key)}" title="Run with verified patch applied">With patch</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const toggleBtn = container.querySelector('[data-rb-toggle]');
  const bodyEl = container.querySelector('.readiness-body');
  if (toggleBtn && bodyEl) {
    toggleBtn.addEventListener('click', () => {
      const nextHidden = !bodyEl.hidden;
      bodyEl.hidden = nextHidden;
      toggleBtn.setAttribute('aria-expanded', String(!nextHidden));
      toggleBtn.textContent = nextHidden ? 'Show all 13' : 'Collapse';
    });
  }

  if (onOpenRow) {
    container.querySelectorAll('[data-rb-run]').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = rows.find(x => x.key === btn.dataset.rbRun);
        if (row) onOpenRow(row, { applyPatch: false });
      });
    });
    container.querySelectorAll('[data-rb-run-patched]').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = rows.find(x => x.key === btn.dataset.rbRunPatched);
        if (row) onOpenRow(row, { applyPatch: true });
      });
    });
  }
}

/**
 * Round 4 Section 5: Live interactive Dynamic Block grip & visibility inspector bar.
 * Shown automatically whenever the active drawing contains a dynamic block.
 */
export function renderDynamicBlockBar(container, scene, { onChangeProp = null } = {}) {
  if (!container) return;
  const dynInserts = (scene?.entities || []).filter(e =>
    Array.isArray(e.dynamicProps) && e.dynamicProps.length > 0
  );
  if (!dynInserts.length) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  const target = dynInserts.find(e => (scene.selectedIds || []).includes(e.id)) || dynInserts[0];
  const blkName = target.effectiveName || target.dxf?.find(([c]) => c === 2)?.[1] || 'Dynamic Block';
  const props = target.dynamicProps || [];

  const controlsHtml = props.map((p, idx) => {
    const idAttr = `dynProp_${target.id}_${idx}`;
    if (p.paramType === 'VISIBILITY' && Array.isArray(p.allowedValues) && p.allowedValues.length) {
      return `
        <div class="dyn-control">
          <label for="${idAttr}">Visibility:</label>
          <select id="${idAttr}" class="sds-select" data-dyn-ent="${target.id}" data-dyn-prop="${esc(p.name)}" data-dyn-type="VISIBILITY">
            ${p.allowedValues.map(v => `<option value="${esc(v)}" ${v === p.value ? 'selected' : ''}>${esc(v)}</option>`).join('')}
          </select>
        </div>
      `;
    }
    if (p.paramType === 'ROTATION') {
      const deg = Math.round((((Number(p.value) || 0) * 180) / Math.PI + 360) % 360);
      return `
        <div class="dyn-control">
          <label for="${idAttr}">${esc(p.name)} (${deg}°):</label>
          <input id="${idAttr}" type="range" min="0" max="315" step="45" value="${deg}" data-dyn-ent="${target.id}" data-dyn-prop="${esc(p.name)}" data-dyn-type="ROTATION" />
          <button type="button" class="sds-btn sds-btn-sm" data-dyn-rot90="${target.id}" data-dyn-prop="${esc(p.name)}" data-dyn-cur="${deg}">+90°</button>
        </div>
      `;
    }
    if (p.paramType === 'LINEAR') {
      const cur = Number(p.value) || 24;
      return `
        <div class="dyn-control">
          <label for="${idAttr}">${esc(p.name)} (${cur.toFixed(0)}):</label>
          <input id="${idAttr}" type="range" min="10" max="100" step="2" value="${cur}" data-dyn-ent="${target.id}" data-dyn-prop="${esc(p.name)}" data-dyn-type="LINEAR" />
        </div>
      `;
    }
    if (p.paramType === 'FLIP') {
      const flipped = Number(p.value) === 1;
      return `
        <div class="dyn-control">
          <button type="button" class="sds-btn sds-btn-sm" data-dyn-flip="${target.id}" data-dyn-prop="${esc(p.name)}" data-dyn-next="${flipped ? 0 : 1}">
            ${esc(p.name)}: ${flipped ? 'Flipped' : 'Normal'} ⇄
          </button>
        </div>
      `;
    }
    return '';
  }).join('');

  container.hidden = false;
  container.innerHTML = `
    <span class="dyn-bar-title"><i class="dyn-grip-dot" aria-hidden="true"></i>Dynamic block: ${esc(blkName)}</span>
    ${controlsHtml}
    <span style="font-size:0.75rem;color:var(--ink-muted);margin-left:auto">Click cyan grips on canvas or adjust controls live</span>
  `;

  if (!onChangeProp) return;
  container.querySelectorAll('select[data-dyn-prop]').forEach(sel => {
    sel.addEventListener('change', () => onChangeProp(Number(sel.dataset.dynEnt), sel.dataset.dynProp, sel.value));
  });
  container.querySelectorAll('input[data-dyn-type="ROTATION"]').forEach(rng => {
    rng.addEventListener('change', () => onChangeProp(Number(rng.dataset.dynEnt), rng.dataset.dynProp, (Number(rng.value) * Math.PI) / 180));
  });
  container.querySelectorAll('button[data-dyn-rot90]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextDeg = (Number(btn.dataset.dynCur) + 90) % 360;
      onChangeProp(Number(btn.dataset.dynRot90), btn.dataset.dynProp, (nextDeg * Math.PI) / 180);
    });
  });
  container.querySelectorAll('input[data-dyn-type="LINEAR"]').forEach(rng => {
    rng.addEventListener('change', () => onChangeProp(Number(rng.dataset.dynEnt), rng.dataset.dynProp, Number(rng.value)));
  });
  container.querySelectorAll('button[data-dyn-flip]').forEach(btn => {
    btn.addEventListener('click', () => onChangeProp(Number(btn.dataset.dynFlip), btn.dataset.dynProp, Number(btn.dataset.dynNext)));
  });
}

/**
 * Handle clicking directly on a cyan dynamic block grip on the canvas.
 */
export function nextDynamicGripValue(ent, grip) {
  const prop = (ent.dynamicProps || []).find(p => String(p.name || '').toUpperCase() === String(grip.paramName || '').toUpperCase());
  if (!prop) return null;
  if (grip.type === 'VISIBILITY' && Array.isArray(prop.allowedValues) && prop.allowedValues.length) {
    const idx = prop.allowedValues.indexOf(prop.value);
    return { propName: prop.name, value: prop.allowedValues[(idx + 1) % prop.allowedValues.length] };
  }
  if (grip.type === 'ROTATION') {
    const cur = Number(prop.value) || 0;
    const next = (cur + Math.PI / 4) % (Math.PI * 2);
    return { propName: prop.name, value: next };
  }
  if (grip.type === 'FLIP') {
    return { propName: prop.name, value: Number(prop.value) === 1 ? 0 : 1 };
  }
  if (grip.type === 'LINEAR') {
    const cur = Number(prop.value) || 24;
    return { propName: prop.name, value: cur >= 60 ? 24 : cur + 12 };
  }
  return null;
}

/**
 * Seamless Command Bench -> Drafting Desk handoff via sessionStorage.
 */
const HANDOFF_KEY = 'sds-lab-desk-handoff';
export function saveDeskHandoff(payload) {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ ...payload, ts: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
export function consumeDeskHandoff() {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function entitySummary(ent) {
  const get = (code, fb = '') => {
    for (const [c, v] of ent.dxf || []) if (c === code) return v;
    return fb;
  };
  const type = get(0, 'ENTITY');
  const layer = get(8, '0');
  const handle = ent.handle || get(5, '');
  let detail = '';
  if (type === 'TEXT' || type === 'MTEXT') {
    detail = `"${String(get(1, '')).slice(0, 40)}"`;
  } else if (type === 'INSERT') {
    detail = ent.effectiveName || get(2, '');
  } else if (type === 'CIRCLE' || type === 'ARC') {
    detail = `R=${Number(get(40, 0)).toFixed(2)}`;
  } else if (type === 'LINE') {
    const p1 = get(10, [0, 0]);
    const p2 = get(11, [0, 0]);
    detail = `L=${Math.hypot(p2[0] - p1[0], p2[1] - p1[1]).toFixed(2)}`;
  } else if (type === 'LWPOLYLINE') {
    const n = (ent.dxf || []).filter(([c]) => c === 10).length;
    detail = `${n} vertices`;
  } else if (type === 'VIEWPORT') {
    const locked = ((get(90, 0) || 0) & 16384) !== 0;
    detail = locked ? 'Locked' : 'Unlocked';
  }
  return { id: ent.id, handle, type, layer, detail };
}

/**
 * Interactive prompt controller connecting a Worker PROMPT event to:
 * - A prompt bar DOM container
 * - An interactive CadCanvas
 * - HTML DCL modal dialogs
 * - External docked command line input (Round 3 item 16: points/keywords/strings typed
 *   into Drafting Desk's docked command line feed the active prompt directly!)
 */
export function wireInteractivePrompt({
  promptBarEl,
  canvas,
  client,
  onPromptResolved = null,
  onPromptStateChange = null,
  focusPromptInput = true
}) {
  let activePromptId = null;
  let activeReq = null;
  let activeKeywords = [];

  function notifyState() {
    if (onPromptStateChange) {
      onPromptStateChange(activePromptId !== null, activeReq);
    }
  }

  function clearPrompt() {
    activePromptId = null;
    activeReq = null;
    activeKeywords = [];
    closeDclModal();
    if (promptBarEl) {
      promptBarEl.hidden = true;
      promptBarEl.innerHTML = '';
    }
    if (canvas) canvas.setInteractionMode('idle');
    notifyState();
  }

  function finish(id, value) {
    if (activePromptId !== id) return;
    clearPrompt();
    client.replyPrompt(id, value);
    if (onPromptResolved) onPromptResolved(value);
  }

  function parseTypedResponse(rawInput, kind, keywords, req) {
    const raw = String(rawInput ?? '').trim();
    if (!raw) {
      if (kind === 'SSGET') return { entityIds: canvas ? [...canvas.selectedIds] : [] };
      if (kind === 'GRREAD') return { type: 2, key: 13 };
      return { empty: true };
    }
    if (keywords.length) {
      const kwMatch = keywords.find(k => k.toUpperCase().startsWith(raw.toUpperCase()));
      if (kwMatch) return { keyword: kwMatch, value: kwMatch };
    }
    if (kind === 'GETPOINT' || kind === 'GETCORNER' || kind === 'GETDIST' || kind === 'GETANGLE') {
      // Support polar "@dist<angle" / "dist<angle" as well as relative "@dx,dy" and absolute "x,y[,z]"
      const isRel = raw.startsWith('@');
      const cleaned = isRel ? raw.slice(1).trim() : raw;
      const base = req?.basePoint || req?.basePt || null;
      const polarMatch = cleaned.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)<([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
      if (polarMatch) {
        const dist = Number(polarMatch[1]);
        const rad = (Number(polarMatch[2]) * Math.PI) / 180;
        let px = dist * Math.cos(rad), py = dist * Math.sin(rad), pz = 0;
        if (isRel && base) {
          px += base[0];
          py += base[1];
          pz = base[2] || 0;
        }
        if (kind === 'GETDIST' && base) {
          return { value: Math.hypot(px - base[0], py - base[1]) };
        }
        if (kind === 'GETANGLE' && base) {
          return { value: Math.atan2(py - base[1], px - base[0]) };
        }
        return { point: [px, py, pz] };
      }
      const parts = cleaned.split(/[,\s]+/).map(Number);
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        let px = parts[0], py = parts[1], pz = Number.isFinite(parts[2]) ? parts[2] : 0;
        if (isRel && base) {
          px += base[0];
          py += base[1];
          pz += base[2] || 0;
        }
        if (kind === 'GETDIST' && base) {
          return { value: Math.hypot(px - base[0], py - base[1]) };
        }
        if (kind === 'GETANGLE' && base) {
          return { value: Math.atan2(py - base[1], px - base[0]) };
        }
        return { point: [px, py, pz] };
      }
      if (kind === 'GETDIST' && Number.isFinite(parseFloat(raw))) return { value: parseFloat(raw) };
      if (kind === 'GETANGLE' && Number.isFinite(parseFloat(raw))) return { value: (parseFloat(raw) * Math.PI) / 180 };
    }
    if (kind === 'GETINT') return { value: parseInt(raw, 10) };
    if (kind === 'GETREAL') return { value: parseFloat(raw) };
    if (kind === 'GETFILED') return { path: `C:\\SDS_VFS\\WORK\\${raw.replace(/^.*[\\/]/, '')}` };
    if (kind === 'SSGET') {
      if (raw.toUpperCase() === 'ALL' && canvas?.scene) {
        const sp = canvas._activeSpace().toUpperCase();
        const ids = (canvas.scene.entities || []).filter(e => (e.space || 'Model').toUpperCase() === sp).map(e => e.id);
        return { entityIds: ids };
      }
      return { entityIds: canvas ? [...canvas.selectedIds] : [] };
    }
    if (kind === 'GRREAD') {
      const parts = raw.split(/[,\s]+/).map(Number);
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        return { type: 3, point: [parts[0], parts[1], 0] };
      }
      return { type: 2, key: raw.charCodeAt(0) };
    }
    return { value: raw, keyword: raw };
  }

  function submitExternalInput(rawText) {
    if (activePromptId === null || !activeReq) return false;
    const parsed = parseTypedResponse(rawText, activeReq.kind, activeKeywords, activeReq);
    finish(activePromptId, parsed);
    return true;
  }

  function cancelActivePrompt() {
    if (activePromptId === null) return false;
    finish(activePromptId, { cancelled: true });
    return true;
  }

  function handlePrompt(id, req, scene) {
    if (scene && canvas) {
      try { canvas.setScene(scene, { fit: false }); } catch (e) { console.error('Canvas render error during prompt:', e); }
    }
    activePromptId = id;
    activeReq = req;
    activeKeywords = (req.keywords || '').split(/\s+/).filter(Boolean);
    notifyState();

    if (req.kind === 'DCL_DIALOG' && req.dialog) {
      if (promptBarEl) {
        promptBarEl.hidden = false;
        promptBarEl.innerHTML = `<div class="prompt-label">Dialog open: ${esc(req.dialog.title || req.dialog.name)}</div>`;
      }
      showDclModal(req.dialog, (action) => finish(id, action));
      return;
    }

    if (!promptBarEl) return;
    promptBarEl.hidden = false;

    const kind = req.kind;
    const text = (req.prompt || `Enter response (${kind})`).replace(/^\n+/, '').trim();
    const keywords = activeKeywords;

    const hintMap = {
      SSGET: 'Click objects on the drawing (or drag a box), then choose Confirm selection (or press Enter).',
      ENTSEL: 'Click an object on the drawing.',
      NENTSEL: 'Click an object or block component on the drawing.',
      GETPOINT: 'Click a point on the drawing or type X,Y, @dX,dY, or @dist<angle in the command line.',
      GETCORNER: 'Click the opposite corner on the drawing or type X,Y coordinates.',
      GETDIST: 'Type a distance or click a point on the drawing.',
      GETANGLE: 'Type an angle in degrees or click a point on the drawing.',
      GETKWORD: 'Choose a keyword below or type it.',
      GETSTRING: 'Type text and press Enter.',
      GETINT: 'Type a whole number and press Enter.',
      GETREAL: 'Type a number and press Enter.',
      GRREAD: 'Move cursor over the drawing to preview; click to place, or press Cancel.',
      GETFILED: 'Enter a filename (files stay inside the browser sandbox).'
    };

    promptBarEl.innerHTML = `
      <div class="prompt-label">${esc(text)}</div>
      <div style="font-size:0.8rem;color:var(--ink-muted)">${esc(hintMap[kind] || '')}</div>
      <div class="prompt-controls" id="pCtrlRow"></div>
    `;
    const row = promptBarEl.querySelector('#pCtrlRow');

    for (const kw of keywords) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sds-btn sds-btn-sm';
      b.textContent = kw;
      b.addEventListener('click', () => finish(id, { keyword: kw, value: kw }));
      row.appendChild(b);
    }

    if (kind === 'SSGET') {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'sds-btn sds-btn-primary sds-btn-sm';
      const updateCount = () => {
        const n = canvas ? canvas.selectedIds.size : 0;
        confirmBtn.textContent = `Confirm selection (${n})`;
      };
      updateCount();

      const selAllBtn = document.createElement('button');
      selAllBtn.type = 'button';
      selAllBtn.className = 'sds-btn sds-btn-sm';
      selAllBtn.textContent = 'Select all visible';
      selAllBtn.addEventListener('click', () => {
        if (!canvas || !canvas.scene) return;
        const sp = canvas._activeSpace().toUpperCase();
        for (const e of canvas.scene.entities || []) {
          if ((e.space || 'Model').toUpperCase() === sp) canvas.selectedIds.add(e.id);
        }
        canvas.render();
        updateCount();
      });

      const prevOnSel = canvas ? canvas.onSelectionChange : null;
      if (canvas) {
        canvas.onSelectionChange = (ids) => {
          updateCount();
          if (prevOnSel) prevOnSel(ids);
        };
        canvas.setInteractionMode('select_set', {
          onPick: (res) => {
            if (res.confirm) {
              canvas.onSelectionChange = prevOnSel;
              finish(id, { entityIds: [...canvas.selectedIds] });
            }
          }
        });
      }

      confirmBtn.addEventListener('click', () => {
        if (canvas) canvas.onSelectionChange = prevOnSel;
        finish(id, { entityIds: canvas ? [...canvas.selectedIds] : [] });
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sds-btn sds-btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        if (canvas) canvas.onSelectionChange = prevOnSel;
        finish(id, { cancelled: true });
      });

      row.append(confirmBtn, selAllBtn, cancelBtn);
      return;
    }

    if (kind === 'ENTSEL' || kind === 'NENTSEL') {
      if (canvas) {
        canvas.setInteractionMode('pick_entity', {
          onPick: ({ entityId, point }) => finish(id, { entityId, point })
        });
      }
      const emptyBtn = document.createElement('button');
      emptyBtn.type = 'button';
      emptyBtn.className = 'sds-btn sds-btn-sm';
      emptyBtn.textContent = 'Done (Enter)';
      emptyBtn.addEventListener('click', () => finish(id, { empty: true, enter: true }));
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sds-btn sds-btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => finish(id, { cancelled: true }));
      row.append(emptyBtn, cancelBtn);
      return;
    }

    if (kind === 'GRREAD') {
      if (canvas) {
        canvas.setInteractionMode('grread', {
          onGrread: (ev) => {
            if (ev.type === 3) {
              finish(id, { type: 3, point: ev.point });
            } else {
              activePromptId = null;
              client.replyPrompt(id, { type: 5, point: ev.point });
            }
          }
        });
      }
      const placeBtn = document.createElement('button');
      placeBtn.type = 'button';
      placeBtn.className = 'sds-btn sds-btn-primary sds-btn-sm';
      placeBtn.textContent = 'Place here';
      placeBtn.addEventListener('click', () => {
        const pt = canvas ? [...canvas.cursorWorld, 0] : [50, 30, 0];
        finish(id, { type: 3, point: pt });
      });
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'sds-btn sds-btn-sm';
      doneBtn.textContent = 'Finish (Enter)';
      doneBtn.addEventListener('click', () => finish(id, { type: 2, key: 13 }));
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sds-btn sds-btn-sm';
      cancelBtn.textContent = 'Cancel (Esc)';
      cancelBtn.addEventListener('click', () => finish(id, { cancelled: true }));
      row.append(placeBtn, doneBtn, cancelBtn);
      return;
    }

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'sds-input';
    inp.style.maxWidth = '260px';
    inp.placeholder =
      kind === 'GETPOINT' || kind === 'GETCORNER' ? 'e.g. 50,30 or @10,0' :
      kind === 'GETFILED' ? (req.defaultName || 'export.xml') :
      kind === 'GETINT' ? 'Whole number' :
      kind === 'GETREAL' || kind === 'GETDIST' || kind === 'GETANGLE' ? 'Number' :
      'Type answer...';
    if (kind === 'GETFILED' && req.defaultName) inp.value = req.defaultName;

    const submitVal = () => {
      finish(id, parseTypedResponse(inp.value, kind, keywords, req));
    };

    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submitVal(); }
      if (e.key === 'Escape') { e.preventDefault(); finish(id, { cancelled: true }); }
    });

    if ((kind === 'GETPOINT' || kind === 'GETCORNER' || kind === 'GETDIST' || kind === 'GETANGLE') && canvas) {
      canvas.setInteractionMode(kind === 'GETCORNER' ? 'pick_corner' : 'pick_point', {
        basePoint: req.basePoint || null,
        rubberShape: req.rubberShape || null,
        onPick: ({ point }) => {
          if (kind === 'GETDIST' && req.basePoint) {
            finish(id, { value: Math.hypot(point[0] - req.basePoint[0], point[1] - req.basePoint[1]) });
          } else if (kind === 'GETANGLE' && req.basePoint) {
            finish(id, { value: Math.atan2(point[1] - req.basePoint[1], point[0] - req.basePoint[0]) });
          } else {
            finish(id, { point });
          }
        }
      });
    }

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'sds-btn sds-btn-primary sds-btn-sm';
    okBtn.textContent = 'Submit';
    okBtn.addEventListener('click', submitVal);

    const enterBtn = document.createElement('button');
    enterBtn.type = 'button';
    enterBtn.className = 'sds-btn sds-btn-sm';
    enterBtn.textContent = 'Accept default';
    enterBtn.addEventListener('click', () => finish(id, { empty: true }));

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'sds-btn sds-btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => finish(id, { cancelled: true }));

    row.append(inp, okBtn, enterBtn, cancelBtn);
    if (focusPromptInput) inp.focus();
  }

  return {
    handlePrompt,
    clearPrompt,
    isPromptActive: () => activePromptId !== null,
    getActivePromptLabel: () => {
      if (!activeReq) return 'Command:';
      const raw = (activeReq.prompt || '').replace(/^\n+/, '').trim();
      return raw ? (raw.length > 36 ? raw.slice(0, 35) + '…' : raw) : `${activeReq.kind}:`;
    },
    submitExternalInput,
    cancelActivePrompt
  };
}
