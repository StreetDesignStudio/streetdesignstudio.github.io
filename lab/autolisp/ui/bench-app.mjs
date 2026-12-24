/**
 * Shared Command Bench controller used by both index.html (main page) and bench.html.
 * Implements Round 4 Section 5 (13-File Readiness Board first, real DWG open/export,
 * live dynamic grips & visibility state selector) AND Round 3 Section 3 (plain CAD words,
 * "Open in drawing" handoff to Drafting Desk, auto-zoom to changed entities, one-line summary).
 */
import { LabClient, loadLabBundle, illustrationUrl } from './lab-client.mjs';
import { CadCanvas } from './canvas.mjs';
import {
  initTheme, initMobileNav, esc, downloadTextFile, downloadBase64File, statusBadgeHtml,
  formatPassProofPlain, formatPlainRunSummary, renderReadinessBoard,
  renderDynamicBlockBar, nextDynamicGripValue, saveDeskHandoff, wireInteractivePrompt
} from './shared-ui.mjs';

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function bootCommandBench() {
  initTheme();
  initMobileNav();

  let bundle = null;
  let activeGroup = 'ALL';
  let activeEntry = null;
  let activeDriverKey = null;
  let customLsp = null;
  let activeFixture = 'street-plan.dxf';
  let customDrawing = null; // { name, dxf?, dwgBase64? }
  let lastRunState = null;

  const dynBarEl = document.getElementById('dynBlockBar');
  const cmdLogEl = document.getElementById('cmdLog');
  const promptBarEl = document.getElementById('promptBar');
  let promptCtrl = null;

  const client = new LabClient({
    onPrint: (txt) => {
      cmdLogEl.textContent += txt;
      cmdLogEl.scrollTop = cmdLogEl.scrollHeight;
    },
    onGraphics: (items) => cvAfter.setTransientGraphics(items),
    onPrompt: (id, req, scene) => {
      if (promptCtrl) promptCtrl.handlePrompt(id, req, scene);
    },
    onWorkerReset: () => {
      setRunning(false);
      setVerdict('FAIL', 'Stopped', 'Command stopped by user.');
    }
  });

  async function updateDynamicProp(entityId, propName, value) {
    try {
      const out = await client.call('SET_DYNAMIC_PROP', { entityId, propName, value });
      if (out.scene) {
        cvAfter.setScene(out.scene, { fit: false });
        if (lastRunState) lastRunState.afterScene = out.scene;
        renderDynamicBlockBar(dynBarEl, out.scene, { onChangeProp: updateDynamicProp });
      }
    } catch (err) {
      console.error('Dynamic block update error:', err);
    }
  }

  const cvBefore = new CadCanvas(document.getElementById('cvBefore'), {
    onCoord: (x, y, snap) => {
      document.getElementById('hudBefore').textContent = `${x.toFixed(2)}, ${y.toFixed(2)}${snap ? ' [' + snap.kind + ']' : ''}`;
    }
  });
  const cvAfter = new CadCanvas(document.getElementById('cvAfter'), {
    onCoord: (x, y, snap) => {
      document.getElementById('hudAfter').textContent = `${x.toFixed(2)}, ${y.toFixed(2)}${snap ? ' [' + snap.kind + ']' : ''}`;
    },
    onDynamicGripClick: (ent, grip) => {
      const next = nextDynamicGripValue(ent, grip);
      if (next) updateDynamicProp(ent.id, next.propName, next.value);
    }
  });
  cvBefore.linkSyncPeer(cvAfter);

  promptCtrl = wireInteractivePrompt({ promptBarEl, canvas: cvAfter, client });

  function setRunning(flag) {
    document.getElementById('btnRunGuided').disabled = flag;
    document.getElementById('btnRunInteractive').disabled = flag;
    document.getElementById('btnStop').disabled = !flag;
  }

  function setVerdict(status, title, detail, plainLine = '', meta = '') {
    const banner = document.getElementById('verdictBanner');
    banner.className = 'verdict-banner ' + (status === 'PASS' ? 'pass' : status === 'FAIL' ? 'fail' : status === 'UNSUPPORTED' ? 'unsupported' : '');
    document.getElementById('verdictTitle').innerHTML = `${status ? statusBadgeHtml(status) + ' ' : ''}${esc(title)}`;
    const plainEl = document.getElementById('verdictPlain');
    if (plainEl) {
      plainEl.textContent = plainLine || '';
      plainEl.hidden = !plainLine;
    }
    document.getElementById('verdictDetail').textContent = detail || '';
    document.getElementById('verdictMeta').textContent = meta;
  }

  function currentDrawingPayload() {
    if (customDrawing) {
      return customDrawing.dwgBase64
        ? { dwgBase64: customDrawing.dwgBase64, name: customDrawing.name }
        : { dxf: customDrawing.dxf, name: customDrawing.name };
    }
    return { dxf: bundle?.fixtures?.[activeFixture]?.dxf || '', name: activeFixture };
  }

  function populateSpaces(scene) {
    const sel = document.getElementById('selSpace');
    const layouts = scene?.layouts || ['Model'];
    const cur = scene?.space || 'Model';
    sel.innerHTML = layouts.map(l => `<option value="${esc(l)}" ${l === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
  }

  async function loadDrawingIntoCanvases() {
    const payload = currentDrawingPayload();
    const res = await client.call('INIT_DRAWING', {
      ...payload,
      stepLimit: Number(document.getElementById('inStepLimit').value) || 250000
    });
    cvBefore.setSpaceOverride(null);
    cvAfter.setSpaceOverride(null);
    cvBefore.setScene(res.scene, { fit: true });
    cvAfter.setScene(res.scene, { fit: true });
    populateSpaces(res.scene);
    renderDynamicBlockBar(dynBarEl, res.scene, { onChangeProp: updateDynamicProp });
    const n = (res.scene?.entities || []).length;
    document.getElementById('beforeCount').textContent = `${n} entities`;
    document.getElementById('afterCount').textContent = `${n} entities`;
    lastRunState = {
      command: customLsp ? customLsp.command : activeEntry?.command,
      fixtureName: payload.name,
      dxf: payload.dxf || null,
      dwgBase64: payload.dwgBase64 || null,
      source: customLsp ? customLsp.code : (activeDriverKey ? bundle.driverSources?.[activeDriverKey]?.code : bundle.sources?.[activeEntry?.command]?.code),
      file: customLsp ? customLsp.file : (activeDriverKey ? bundle.driverSources?.[activeDriverKey]?.file : `${activeEntry?.command}.lsp`),
      afterScene: res.scene,
      beforeScene: res.scene,
      diff: null,
      plainSummary: ''
    };
  }

  function renderBoard() {
    renderReadinessBoard(document.getElementById('readinessSlot'), bundle, {
      technical: false,
      defaultCollapsed: false,
      activeKey: activeDriverKey,
      onOpenRow: (row, opts) => runDriverRow(row, opts)
    });
  }

  function renderGroupChips() {
    const groups = new Map();
    for (const e of bundle.catalog) {
      if (!groups.has(e.groupName)) groups.set(e.groupName, { color: e.groupColor, count: 0 });
      groups.get(e.groupName).count++;
    }
    const wrap = document.getElementById('groupChips');
    wrap.innerHTML = `<button type="button" class="sds-chip ${activeGroup === 'ALL' ? 'active' : ''}" data-g="ALL">All (${bundle.catalog.length})</button>` +
      [...groups.entries()].map(([name, info]) =>
        `<button type="button" class="sds-chip ${activeGroup === name ? 'active' : ''}" data-g="${esc(name)}"><i class="sds-dot" style="--g:${esc(info.color)}"></i>${esc(name)} (${info.count})</button>`
      ).join('');
    wrap.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        activeGroup = btn.dataset.g;
        renderGroupChips();
        renderCatalogList();
      });
    });
  }

  function renderCatalogList() {
    const q = document.getElementById('catSearch').value.trim().toLowerCase();
    const list = document.getElementById('catalogList');
    const items = bundle.catalog.filter(e => {
      if (activeGroup !== 'ALL' && e.groupName !== activeGroup) return false;
      if (!q) return true;
      const hay = `${e.command} ${(e.aliases || []).join(' ')} ${e.label} ${e.description} ${e.suite} ${e.groupName}`.toLowerCase();
      return hay.includes(q);
    });
    document.getElementById('catCount').textContent = `${items.length} of ${bundle.catalog.length} commands`;
    list.innerHTML = items.map(e => {
      const rec = bundle.commandResults?.[e.command];
      const st = rec ? rec.status : 'NOT_RUN';
      const isActive = !customLsp && !activeDriverKey && activeEntry && activeEntry.command === e.command;
      return `
        <button type="button" class="cmd-item ${isActive ? 'active' : ''}" style="--g:${esc(e.groupColor)}" data-cmd="${esc(e.command)}" role="option" aria-selected="${isActive}">
          <div class="cmd-item-top">
            <span class="cmd-item-name">${esc(e.command)}</span>
            ${statusBadgeHtml(st)}
          </div>
          <span class="cmd-item-label">${esc(e.label)}</span>
        </button>
      `;
    }).join('');
    list.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        selectCommand(btn.dataset.cmd);
        if (window.innerWidth <= 768) {
          document.getElementById('catalogPanel').classList.add('mobile-collapsed');
          const tb = document.getElementById('btnToggleCatalog');
          tb.textContent = 'Browse commands';
          tb.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  document.getElementById('btnToggleCatalog')?.addEventListener('click', (e) => {
    const panel = document.getElementById('catalogPanel');
    const collapsed = panel.classList.toggle('mobile-collapsed');
    e.target.textContent = collapsed ? 'Browse commands' : 'Hide catalog';
    e.target.setAttribute('aria-expanded', String(!collapsed));
  });

  async function selectCommand(cmdName, skipReload = false) {
    const entry = bundle.catalog.find(e => e.command.toUpperCase() === String(cmdName).toUpperCase());
    if (!entry) return;
    customLsp = null;
    activeDriverKey = null;
    document.getElementById('customBadge').style.display = 'none';
    activeEntry = entry;

    const card = document.getElementById('cmdCard');
    card.style.setProperty('--g', entry.groupColor || '#00574A');
    document.getElementById('cmdName').textContent = entry.command;
    document.getElementById('cmdSuite').textContent = entry.suite;
    const testRec = bundle.commandResults?.[entry.command];
    const st = testRec ? testRec.status : 'NOT_RUN';
    document.getElementById('cmdStatusSlot').innerHTML = statusBadgeHtml(st);
    document.getElementById('cmdPlainNote').textContent = formatPassProofPlain(testRec);
    document.getElementById('cmdAliases').textContent = entry.aliases?.length ? `Aliases: ${entry.aliases.join(', ')}` : '';
    document.getElementById('cmdLabel').textContent = entry.label;
    document.getElementById('cmdDesc').textContent = entry.description;
    document.getElementById('cmdUses').innerHTML = (entry.uses || []).slice(0, 2).map(u => `<li>${esc(u)}</li>`).join('');

    const illBox = document.getElementById('cmdIllBox');
    const illImg = document.getElementById('cmdIllImg');
    const url = illustrationUrl(entry);
    if (url) {
      illBox.style.display = 'grid';
      illImg.src = url;
      illImg.alt = `${entry.command} diagram`;
      illImg.onerror = () => { illBox.style.display = 'none'; };
    } else {
      illBox.style.display = 'none';
    }

    const srcObj = bundle.sources?.[entry.command];
    document.getElementById('sourceCode').textContent = srcObj?.code || '(Source not bundled)';

    if (!customDrawing && testRec?.fixture && bundle.fixtures[testRec.fixture]) {
      activeFixture = testRec.fixture;
      document.getElementById('selFixture').value = activeFixture;
    }

    const finding = bundle.findings?.[entry.command];
    if (finding && st === 'FAIL') {
      setVerdict('FAIL', finding.severity, `${finding.summary} Click “Run sample test” to see it happen on the drawing.`);
    } else if (st === 'UNSUPPORTED') {
      setVerdict('UNSUPPORTED', 'Not supported in browser', testRec?.reason || 'Requires a desktop AutoCAD feature.');
    } else {
      setVerdict('', 'Ready to run', 'Choose “Run sample test” for an automatic walkthrough, or “Run interactively” to pick objects yourself.');
    }

    renderBoard();
    renderCatalogList();
    if (!skipReload) await loadDrawingIntoCanvases();
  }

  function renderDiff(diff) {
    const tbody = document.getElementById('diffTbody');
    const rows = [];
    for (const a of diff?.added || []) {
      rows.push(`<tr><td><span class="sds-badge pass">Added</span></td><td>${esc(a.type)}</td><td><code>${esc(a.handle)}</code></td><td>${esc(a.layer)}</td><td>New object in drawing</td></tr>`);
    }
    for (const m of diff?.modified || []) {
      const notes = [m.dxfChanged ? 'Geometry or properties' : '', m.drawOrderChanged ? 'Draw order' : ''].filter(Boolean).join(', ');
      rows.push(`<tr><td><span class="sds-badge unsupported">Updated</span></td><td>${esc(m.type)}</td><td><code>${esc(m.handle)}</code></td><td>${esc(m.layer)}</td><td>${esc(notes || 'Updated')}</td></tr>`);
    }
    for (const d of diff?.deleted || []) {
      rows.push(`<tr><td><span class="sds-badge fail">Removed</span></td><td>${esc(d.type)}</td><td><code>${esc(d.handle)}</code></td><td>${esc(d.layer)}</td><td>Removed from drawing</td></tr>`);
    }
    for (const l of diff?.layerChanges || []) {
      rows.push(`<tr><td><span class="sds-badge not_run">Layer ${esc(l.change)}</span></td><td>LAYER</td><td>—</td><td>${esc(l.name)}</td><td>Layer setting updated</td></tr>`);
    }
    for (const sv of diff?.sysvarChanges || []) {
      rows.push(`<tr><td><span class="sds-badge not_run">Setting</span></td><td>${esc(sv.name)}</td><td>—</td><td>—</td><td>${esc(JSON.stringify(sv.before))} → ${esc(JSON.stringify(sv.after))}</td></tr>`);
    }
    const total = rows.length;
    document.getElementById('diffSummaryBadge').textContent = total ? `${total} change${total === 1 ? '' : 's'}` : 'No drawing edits';
    tbody.innerHTML = rows.length
      ? rows.join('')
      : '<tr><td colspan="5" style="color:var(--ink-muted)">No objects or layers were changed (selection or inspection command).</td></tr>';
  }

  function renderVfs(files) {
    const el = document.getElementById('vfsList');
    if (!files || !files.length) {
      el.innerHTML = '<span style="color:var(--ink-muted)">No output files written during this run.</span>';
      return;
    }
    el.innerHTML = files.map((f, i) => `
      <div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
          <strong>${esc(f.path)}</strong>
          <button type="button" class="sds-btn sds-btn-sm" data-vfs-dl="${i}">Download${f.isDwg ? ' .DWG' : ''} (${f.size} B)</button>
        </div>
        <pre class="cmdline-box" style="max-height:140px;margin:0">${esc((f.content || '').slice(0, 2000))}</pre>
      </div>
    `).join('');
    el.querySelectorAll('[data-vfs-dl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const f = files[Number(btn.dataset.vfsDl)];
        const base = f.path.split(/[\\/]/).pop() || 'output.bin';
        if (f.isBinary && f.base64) downloadBase64File(base, f.base64);
        else downloadTextFile(base, f.content || '');
      });
    });
  }

  function applyRunResult(cmd, out, source, file, fixtureName, extra = {}) {
    promptCtrl.clearPrompt();
    try {
      cvBefore.setSpaceOverride(null);
      cvAfter.setSpaceOverride(null);
      cvBefore.setScene(out.beforeScene, { fit: false });
      cvAfter.setScene(out.afterScene, { fit: false, diff: out.res?.diff, beforeScene: out.beforeScene });
      // Auto-zoom to changed entities so the user immediately sees what happened!
      cvAfter.zoomToChanged(out.res?.diff, false);
    } catch (renderErr) {
      console.error('Canvas render warning:', renderErr);
    }
    populateSpaces(out.afterScene);
    renderDynamicBlockBar(dynBarEl, out.afterScene, { onChangeProp: updateDynamicProp });
    document.getElementById('beforeCount').textContent = `${(out.beforeScene?.entities || []).length} entities`;
    document.getElementById('afterCount').textContent = `${(out.afterScene?.entities || []).length} entities`;

    renderDiff(out.res?.diff);
    renderVfs(out.vfsFiles);
    if (out.res?.output && !cmdLogEl.textContent.includes(out.res.output)) {
      cmdLogEl.textContent += out.res.output;
    }

    const plainLine = formatPlainRunSummary(cmd, out.res?.diff, out.vfsFiles, out.afterScene);
    const meta = `${out.res?.durationMs ?? 0} ms`;
    const finding = bundle.findings?.[cmd];
    let detail = out.verdictDetail;
    if (out.verdict === 'FAIL' && finding) {
      detail = `${finding.summary} See Test results for the full technical report and fix.`;
    }
    setVerdict(out.verdict, `${cmd} — ${out.verdict}`, detail, plainLine, meta);

    lastRunState = {
      command: cmd,
      fixtureName,
      dxf: extra.dxf || null,
      dwgBase64: extra.dwgBase64 || null,
      source,
      file,
      beforeScene: out.beforeScene,
      afterScene: out.afterScene,
      diff: out.res?.diff || null,
      output: cmdLogEl.textContent,
      plainSummary: plainLine,
      verdict: out.verdict
    };
  }

  async function runDriverRow(row, { applyPatch = false } = {}) {
    const drvSrc = bundle.driverSources?.[row.key];
    if (!drvSrc) return;
    activeDriverKey = row.key;
    customLsp = null;
    document.getElementById('customBadge').style.display = 'none';

    const card = document.getElementById('cmdCard');
    card.style.setProperty('--g', '#00574A');
    document.getElementById('cmdName').textContent = row.key;
    document.getElementById('cmdSuite').textContent = `Core workflow #${row.id}`;
    document.getElementById('cmdStatusSlot').innerHTML = statusBadgeHtml(applyPatch ? 'PASS' : row.emulatorStatus);
    document.getElementById('cmdPlainNote').textContent = `Source: ${row.sourceDwg}`;
    document.getElementById('cmdAliases').textContent = `Commands: ${row.commands.join(', ')}`;
    document.getElementById('cmdLabel').textContent = row.title;
    document.getElementById('cmdDesc').textContent = row.feature;
    document.getElementById('cmdUses').innerHTML = '';
    document.getElementById('cmdIllBox').style.display = 'none';
    document.getElementById('sourceCode').textContent = drvSrc.code;
    const selFix = document.getElementById('selFixture');
    if (selFix) {
      let opt = selFix.querySelector('option[value="__driver__"]');
      if (!opt) {
        opt = document.createElement('option');
        opt.value = '__driver__';
        selFix.prepend(opt);
      }
      opt.textContent = `Workflow: ${row.sourceDwg}`;
      selFix.value = '__driver__';
    }
    renderBoard();
    renderCatalogList();

    setRunning(true);
    cmdLogEl.textContent = `Opening ${row.sourceDwg} and running ${row.commands[0]}...\n`;
    setVerdict('', `Running ${row.key}…`, `Opening ${row.sourceDwg} in the browser CAD engine…`);

    try {
      const fixName = bundle.commandResults?.[row.key]?.fixture || 'street-plan.dxf';
      const dxf = bundle.fixtures?.[fixName]?.dxf || '';
      const out = await client.call('RUN_DRIVER_ROW', {
        key: row.key,
        source: drvSrc.code,
        file: drvSrc.file,
        dxf,
        applyPatch,
        sampleDwgB64: bundle.sampleDwgs?.['DYNBLK-ARROW-LT.dwg']?.base64 || null,
        sampleCsv: bundle.sampleCsvs?.['DYNAMIC-FAMILY-MAP.csv'] || ''
      });
      applyRunResult(out.res?.command || row.key, out, drvSrc.code, drvSrc.file, row.sourceDwg, { dxf });
      // Auto-open Output files tab if DWGs or text reports were generated
      if ((out.vfsFiles || []).length > 0 && ['DSTTREE', 'EXPLAYALL', 'CAD-TOOLS', 'CAD-TOOLS-PRE', 'EASYWORKFLOW'].includes(row.key)) {
        activateResultTab('files');
      }
      document.getElementById('verdictBanner').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      setVerdict('FAIL', `${row.key} failed`, err.message || String(err));
    } finally {
      setRunning(false);
    }
  }

  async function runCommand(mode) {
    if (activeDriverKey && mode === 'guided') {
      const row = bundle.readiness13.find(r => r.key === activeDriverKey);
      if (row) return runDriverRow(row, { applyPatch: false });
    }
    const cmd = customLsp ? customLsp.command : activeEntry?.command;
    const source = customLsp ? customLsp.code : bundle.sources?.[cmd]?.code;
    const file = customLsp ? customLsp.file : `${cmd}.lsp`;
    if (!cmd || !source) return;

    setRunning(true);
    cmdLogEl.textContent = `Command: ${cmd}\n`;
    setVerdict('', `Running ${cmd}…`, mode === 'interactive' ? 'Follow the prompts below or click directly on the After drawing.' : 'Running on the sample drawing…');

    try {
      await client.call('SET_STEP_LIMIT', { stepLimit: Number(document.getElementById('inStepLimit').value) || 250000 });
      const payload = currentDrawingPayload();
      const msgType = mode === 'guided' && !customLsp && !payload.dwgBase64 ? 'RUN_GUIDED_SPEC' : 'RUN_INTERACTIVE';
      const fixtures = msgType === 'RUN_GUIDED_SPEC'
        ? Object.fromEntries(Object.entries(bundle.fixtures || {}).map(([k, v]) => [k, v.dxf]))
        : undefined;
      const out = await client.call(msgType, {
        command: cmd,
        source,
        file,
        ...payload,
        fixtureName: payload.name,
        fixtures
      });
      applyRunResult(cmd, out, source, file, payload.name, payload);
    } catch (err) {
      promptCtrl.clearPrompt();
      setVerdict('FAIL', `${cmd} failed`, err.message || String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleLspFile(file) {
    const code = await file.text();
    try {
      const res = await client.call('LOAD_LSP', { file: file.name, source: code });
      const cmds = res.commands || [];
      const firstCmd = cmds[0] || file.name.replace(/\.lsp$/i, '').toUpperCase();
      customLsp = { file: file.name, code, command: firstCmd, commands: cmds };
      activeDriverKey = null;
      document.getElementById('customBadge').style.display = 'inline-flex';
      document.getElementById('cmdName').textContent = firstCmd;
      document.getElementById('cmdSuite').textContent = 'Custom .LSP';
      document.getElementById('cmdStatusSlot').innerHTML = statusBadgeHtml('NOT_RUN');
      document.getElementById('cmdPlainNote').textContent = '';
      document.getElementById('cmdAliases').textContent = cmds.length > 1 ? `Commands: ${cmds.join(', ')}` : `File: ${file.name}`;
      document.getElementById('cmdLabel').textContent = `Loaded from ${file.name}`;
      document.getElementById('cmdDesc').textContent = cmds.length
        ? `Ready to run ${cmds.join(', ')} on the current drawing.`
        : 'Loaded your AutoLISP file. Click “Run interactively” to execute.';
      document.getElementById('cmdUses').innerHTML = '';
      document.getElementById('cmdIllBox').style.display = 'none';
      document.getElementById('sourceCode').textContent = code;
      setVerdict('', `Loaded ${file.name}`, 'Click “Run interactively” to run your command on the active drawing.');
      renderCatalogList();
    } catch (err) {
      const loc = err.line ? ` (${err.file || file.name}, line ${err.line})` : '';
      document.getElementById('sourceCode').textContent = code;
      setVerdict('FAIL', `Could not load ${file.name}`, `${err.message || err}${loc}`);
    }
  }

  async function handleDrawingFile(file) {
    const isDwg = /\.dwg$/i.test(file.name);
    if (isDwg) {
      const b64 = arrayBufferToBase64(await file.arrayBuffer());
      customDrawing = { name: file.name, dwgBase64: b64 };
    } else {
      customDrawing = { name: file.name, dxf: await file.text() };
    }
    const sel = document.getElementById('selFixture');
    let opt = sel.querySelector('option[value="__custom__"]');
    if (!opt) {
      opt = document.createElement('option');
      opt.value = '__custom__';
      sel.prepend(opt);
    }
    opt.textContent = `Opened: ${file.name}`;
    sel.value = '__custom__';
    await loadDrawingIntoCanvases();
    setVerdict('', `Opened ${file.name}`, isDwg ? 'Binary DWG loaded into the Before and After drawings.' : 'DXF drawing loaded into the Before and After drawings.');
  }

  function activateResultTab(id) {
    document.querySelectorAll('.result-tab').forEach(t => {
      const act = t.dataset.tab === id;
      t.classList.toggle('active', act);
      t.setAttribute('aria-selected', String(act));
    });
    document.getElementById('tabChanges').hidden = id !== 'changes';
    document.getElementById('tabCmdline').hidden = id !== 'cmdline';
    document.getElementById('tabFiles').hidden = id !== 'files';
    document.getElementById('tabSource').hidden = id !== 'source';
  }

  // Event wiring
  document.getElementById('catSearch').addEventListener('input', renderCatalogList);
  document.getElementById('selFixture').addEventListener('change', async (e) => {
    if (e.target.value !== '__custom__') {
      customDrawing = null;
      activeFixture = e.target.value;
    }
    await loadDrawingIntoCanvases();
  });
  document.getElementById('selSpace').addEventListener('change', (e) => {
    cvBefore.setSpaceOverride(e.target.value);
    cvAfter.setSpaceOverride(e.target.value);
  });
  document.getElementById('btnRunGuided').addEventListener('click', () => runCommand('guided'));
  document.getElementById('btnRunInteractive').addEventListener('click', () => runCommand('interactive'));
  document.getElementById('btnStop').addEventListener('click', () => {
    promptCtrl.clearPrompt();
    client.stop();
    setRunning(false);
    setVerdict('CANCELLED', 'Stopped', 'Command stopped by user.');
  });
  document.getElementById('btnReset').addEventListener('click', loadDrawingIntoCanvases);
  document.getElementById('btnOpenInDrawing')?.addEventListener('click', async () => {
    // Carry exact current drawing (exported DXF if modified), command, and last result into Drafting Desk!
    let handoffDxf = lastRunState?.dxf || null;
    try {
      const exp = await client.call('EXPORT_DXF');
      if (exp?.dxf) handoffDxf = exp.dxf;
    } catch { /* fallback to original */ }
    saveDeskHandoff({
      command: lastRunState?.command || activeEntry?.command || 'TEXTFLIP',
      fixtureName: lastRunState?.fixtureName || activeFixture,
      dxf: handoffDxf,
      source: lastRunState?.source || bundle.sources?.[activeEntry?.command]?.code || '',
      file: lastRunState?.file || `${activeEntry?.command || 'TEXTFLIP'}.lsp`,
      diff: lastRunState?.diff || null,
      output: lastRunState?.output || '',
      plainSummary: lastRunState?.plainSummary || ''
    });
    window.location.href = './desk.html?handoff=1';
  });

  document.getElementById('btnZoomIn').addEventListener('click', () => cvAfter.zoomBy(1.25));
  document.getElementById('btnZoomOut').addEventListener('click', () => cvAfter.zoomBy(0.8));
  document.getElementById('btnExtents').addEventListener('click', () => cvAfter.zoomExtents());
  document.getElementById('btnOsnap').addEventListener('click', (e) => {
    const next = !cvAfter.osnapEnabled;
    cvBefore.setOsnap(next);
    cvAfter.setOsnap(next);
    e.target.textContent = next ? 'OSNAP: On' : 'OSNAP: Off';
    e.target.setAttribute('aria-pressed', String(next));
  });
  document.getElementById('btnPaper').addEventListener('click', (e) => {
    const next = !cvAfter.paperMode;
    cvBefore.setPaperMode(next);
    cvAfter.setPaperMode(next);
    e.target.setAttribute('aria-pressed', String(next));
  });
  document.getElementById('btnSplitToggle').addEventListener('click', (e) => {
    const grid = document.getElementById('compareGrid');
    const single = grid.classList.toggle('single-view');
    e.target.textContent = single ? 'After only' : 'Side by side';
    e.target.setAttribute('aria-pressed', String(!single));
    setTimeout(() => { cvBefore.resize(); cvAfter.resize(); }, 20);
  });

  document.getElementById('fileDropLsp').addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleLspFile(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('fileImportDxf').addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleDrawingFile(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('btnExportDxf').addEventListener('click', async () => {
    const out = await client.call('EXPORT_DXF');
    const base = (activeDriverKey || activeEntry?.command || 'drawing').toLowerCase();
    downloadTextFile(`${base}-after.dxf`, out.dxf);
  });
  document.getElementById('btnExportDwg')?.addEventListener('click', async () => {
    const out = await client.call('EXPORT_DWG');
    const base = (activeDriverKey || activeEntry?.command || 'drawing').toLowerCase();
    downloadBase64File(`${base}-after.dwg`, out.dwgBase64);
  });

  const dz = document.getElementById('dropZone');
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (/\.(dxf|dwg)$/i.test(file.name)) handleDrawingFile(file);
    else handleLspFile(file);
  });

  document.querySelectorAll('.result-tab').forEach(tab => {
    tab.addEventListener('click', () => activateResultTab(tab.dataset.tab));
  });

  // Boot
  bundle = await loadLabBundle();
  const selFix = document.getElementById('selFixture');
  selFix.innerHTML = bundle.fixtureList.map(f => `<option value="${esc(f.file)}">${esc(f.title)}</option>`).join('');
  renderBoard();
  renderGroupChips();

  const params = new URLSearchParams(location.search);
  const urlDriver = params.get('driver');
  const urlCmd = params.get('cmd');
  if (urlDriver) {
    const row = bundle.readiness13.find(r => r.key.toUpperCase() === urlDriver.toUpperCase());
    if (row) {
      await runDriverRow(row, { applyPatch: params.get('patched') === '1' });
      return;
    }
  }
  await selectCommand(urlCmd || 'TEXTFLIP');
}
