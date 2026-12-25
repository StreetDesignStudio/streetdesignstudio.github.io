#!/usr/bin/env node
/**
 * Builds:
 * 1. Standalone zero-dependency single-file Interactive HTML (`packages/sds-autolisp-lab-standalone.html`)
 *    - Works completely offline via file:// or static hosting, zero CDN links, embedded Albert Sans font,
 *      includes Command Bench, Drafting Desk, and Test Wall in one interactive HTML file!
 * 2. Four cleanly packaged Agent Skills (directory + .zip archive via PowerShell Compress-Archive):
 *    - `packages/antigravity-connected/`         (Antigravity skill — externally connected)
 *    - `packages/antigravity-enterprise-offline/` (Antigravity skill — 100% air-gapped enterprise)
 *    - `packages/claude-connected/`              (Claude Code skill — externally connected)
 *    - `packages/claude-enterprise-offline/`     (Claude Code skill — 100% air-gapped enterprise)
 * 3. Runs strict automated audit confirming:
 *    - ZERO paid links anywhere
 *    - ZERO http:// or https:// external URLs inside standalone HTML or Enterprise Offline skill packages
 *    - Portable CLI runner inside Offline Enterprise package executes cleanly end-to-end!
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const PKG_ROOT = path.join(LAB_ROOT, 'packages');

fs.mkdirSync(PKG_ROOT, { recursive: true });

// ---------------------------------------------------------------------------
// Helper: Clean ESM -> CJS module registry bundler (zero external tools!)
// ---------------------------------------------------------------------------
function transformEsmToCjs(src, modId, resolveId) {
  let code = src;

  // Replace `import * as ns from '...';`
  code = code.replace(/import\s*\*\s*as\s+([A-Za-z0-9_$]+)\s+from\s+['"]([^'"]+)['"]\s*;?/g, (_, ns, spec) => {
    return `const ${ns} = __req(${JSON.stringify(resolveId(modId, spec))});`;
  });

  // Replace multi-line and single-line `import { ... } from '...';`
  code = code.replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g, (_, names, spec) => {
    const mapped = names
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => s.replace(/\s+as\s+/, ': '))
      .join(', ');
    return `const { ${mapped} } = __req(${JSON.stringify(resolveId(modId, spec))});`;
  });

  // Replace `export { a as b, c };` (such as minified vendor ESM bundles like acad-ts.min.js)
  code = code.replace(/export\s*\{([^}]+)\}\s*;?/g, (_, list) => {
    return list.split(',').map(item => item.trim()).filter(Boolean).map(item => {
      const m = item.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
      return m ? `exports.${m[2]}=${m[1]};` : `exports.${item}=${item};`;
    }).join('');
  });

  // Replace import.meta.url and dynamic import('./worker.mjs') for classic standalone script compatibility
  code = code.replace(/import\.meta\.url/g, '(typeof location !== "undefined" ? location.href : "file:///")');
  code = code.replace(/import\(['"]\.\/worker\.mjs['"]\)/g, 'Promise.resolve(__req("ui/worker.mjs"))');

  // Collect exported identifiers
  const exported = [];
  code = code.replace(/^export\s+async\s+function\s+([A-Za-z0-9_$]+)/gm, (_, n) => { exported.push(n); return `async function ${n}`; });
  code = code.replace(/^export\s+function\s+([A-Za-z0-9_$]+)/gm, (_, n) => { exported.push(n); return `function ${n}`; });
  code = code.replace(/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (_, n) => { exported.push(n); return `class ${n}`; });
  code = code.replace(/^export\s+(const|let|var)\s+([A-Za-z0-9_$]+)/gm, (_, kw, n) => { exported.push(n); return `${kw} ${n}`; });

  const exportLines = exported.map(n => `exports.${n} = ${n};`).join('\n');
  return `${code}\n${exportLines}\n`;
}

function buildInlineEngineBundle() {
  const modules = [
    'vendor/acad-ts.min.js',
    'engine/types.mjs',
    'engine/reader.mjs',
    'engine/geometry.mjs',
    'engine/vfs.mjs',
    'engine/database.mjs',
    'engine/dynamic-blocks.mjs',
    'engine/selection.mjs',
    'engine/dxf.mjs',
    'engine/dwg-codec.mjs',
    'engine/adodb.mjs',
    'engine/xref.mjs',
    'engine/export-layout.mjs',
    'engine/dcl.mjs',
    'engine/activex.mjs',
    'engine/reactors.mjs',
    'engine/commands.mjs',
    'engine/interactive-commands.mjs',
    'engine/builtins.mjs',
    'engine/evaluator.mjs',
    'engine/session.mjs',
    'fixtures/load-fixture.mjs',
    'tests/specs-select-layer-text.mjs',
    'tests/specs-edit-create-anno-wf.mjs',
    'ui/worker.mjs',
    'ui/canvas.mjs',
    'ui/dcl-modal.mjs',
    'ui/shared-ui.mjs',
    'ui/lab-client.mjs'
  ];

  const resolveId = (fromId, spec) => {
    const dir = path.posix.dirname(fromId);
    return path.posix.normalize(path.posix.join(dir, spec));
  };

  const parts = [
    `const __mods = {}; const __cache = {};`,
    `function __req(id) { if (__cache[id]) return __cache[id].exports; const mod = { exports: {} }; __cache[id] = mod; if (!__mods[id]) throw new Error('Missing bundled module: ' + id); __mods[id](mod.exports, __req); return mod.exports; }`
  ];

  for (const modId of modules) {
    const full = path.join(LAB_ROOT, modId);
    const raw = fs.readFileSync(full, 'utf8');
    const cjs = transformEsmToCjs(raw, modId, resolveId);
    parts.push(`__mods[${JSON.stringify(modId)}] = function(exports, __req) {\n${cjs}\n};`);
  }

  // Expose unified API for standalone page + wire in-process controller factory
  parts.push(`
window.__SDS_STANDALONE__ = true;
window.__SDS_LOCAL_CONTROLLER_FACTORY__ = __req('ui/worker.mjs').createLabWorkerController;
window.__SDS_MODULES__ = {
  LabClient: __req('ui/lab-client.mjs').LabClient,
  loadLabBundle: __req('ui/lab-client.mjs').loadLabBundle,
  CadCanvas: __req('ui/canvas.mjs').CadCanvas,
  sharedUi: __req('ui/shared-ui.mjs')
};
`);

  const bundleJs = parts.join('\n');
  // Quick syntax verification in Node vm.Script!
  new vm.Script(bundleJs, { filename: 'sds-standalone-bundle.js' });
  return bundleJs;
}

// ---------------------------------------------------------------------------
// 1. Build Standalone Single-File Interactive HTML
// ---------------------------------------------------------------------------
function buildStandaloneHtml() {
  const fontB64 = fs.readFileSync(path.join(LAB_ROOT, 'assets/fonts/AlbertSans-Regular.ttf')).toString('base64');
  let css = fs.readFileSync(path.join(LAB_ROOT, 'ui/sds-lab.css'), 'utf8');
  css = css.replace(
    /url\(["']?\.\.\/assets\/fonts\/AlbertSans-Regular\.ttf["']?\)/,
    `url("data:font/ttf;base64,${fontB64}")`
  );
  const webBundleJson = fs.readFileSync(path.join(LAB_ROOT, 'data/web-bundle.json'), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  const engineBundleJs = buildInlineEngineBundle()
    .replace(/<\/script/gi, '<\\/script');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>SDS AutoLISP Test Lab · Standalone Interactive Edition</title>
<script>(function(){try{var s=localStorage.getItem('sds-lab-theme');var t=(s==='dark'||s==='light')?s:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();</script>
<style>
${css}
  .mode-pane[hidden] { display: none !important; }
  .sa-bench { display: grid; grid-template-columns: minmax(250px, 310px) minmax(0, 1fr); gap: 14px; align-items: start; }
  @media (max-width: 960px) { .sa-bench { grid-template-columns: 1fr; } }
  .sa-cat { max-height: 76vh; display: flex; flex-direction: column; overflow: hidden; }
  .sa-cat-list { flex: 1 1 auto; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 5px; }
  .cmd-item { width: 100%; text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border); border-left: 4px solid var(--g, #00574A); background: var(--surface); color: var(--ink); cursor: pointer; }
  .cmd-item.active { background: var(--accent-soft); border-color: var(--accent); }
  .sa-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 720px) { .sa-compare { grid-template-columns: 1fr; } }
  .sa-desk { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 370px); gap: 14px; align-items: start; }
  @media (max-width: 960px) { .sa-desk { grid-template-columns: 1fr; } }
  .sa-wall-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 8px; }
  .wall-cell { text-align: left; display: flex; flex-direction: column; gap: 4px; padding: 8px 9px; border-radius: 6px; border: 1px solid var(--border); border-top: 3px solid var(--g, #00574A); background: var(--surface); color: var(--ink); cursor: pointer; min-width: 0; }
  .wall-cell strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.84rem; }
  .wall-cell.st-fail { background: var(--fail-bg); border-color: var(--fail-border); }
  .wall-cell.st-unsupported { background: var(--unsup-bg); border-color: var(--unsup-border); }
  .wall-cell.active { outline: 2px solid var(--accent); }
  .layer-row { display: grid; grid-template-columns: 12px minmax(0,1fr) auto; gap: 6px; align-items: center; padding: 5px 7px; border: 1px solid var(--border); border-radius: 5px; font-size: 0.78rem; }
  .lay-btn { padding: 2px 6px; font-size: 0.7rem; font-weight: 700; border-radius: 4px; border: 1px solid var(--border); background: var(--surface-alt); cursor: pointer; }
  .lay-btn.on { background: var(--fp-emerald); color: #FFF; }
  .lay-btn.warn { background: #D97706; color: #FFF; }
  .code-line { display: grid; grid-template-columns: 40px 1fr; font-family: var(--mono); font-size: 0.74rem; white-space: pre; }
  .code-line.is-paused { background: rgba(255,102,34,0.34); }
  .code-line.has-bp .ln-btn { color: #EF4444; font-weight: 800; }
  .ln-btn { border: none; background: transparent; color: #8AA2AC; text-align: right; padding-right: 6px; cursor: pointer; font-family: var(--mono); font-size: 0.72rem; }
</style>
</head>
<body>
<header class="sds-topbar">
  <span class="sds-brand">
    <span class="sds-brand-mark" aria-hidden="true">SDS</span>
    <span>AutoLISP Test Lab <small>Standalone Offline Edition</small></span>
  </span>
  <div class="sds-header-drawer" id="navDrawer">
    <nav class="sds-nav-links" role="tablist" aria-label="Workspace modes">
      <button type="button" class="sds-nav-link active" data-mode="bench" role="tab" aria-selected="true">A · Command Bench</button>
      <button type="button" class="sds-nav-link" data-mode="desk" role="tab" aria-selected="false">B · Drafting Desk</button>
      <button type="button" class="sds-nav-link" data-mode="wall" role="tab" aria-selected="false">C · Test Wall</button>
    </nav>
    <div class="sds-topbar-spacer"></div>
    <div class="sds-topbar-actions">
      <label class="sds-btn sds-btn-sm" for="saLoadLsp">Load .LSP</label>
      <input type="file" id="saLoadLsp" accept=".lsp,.LSP" class="sr-only" />
      <label class="sds-btn sds-btn-sm" for="saLoadDxf">Import DXF</label>
      <input type="file" id="saLoadDxf" accept=".dxf,.DXF" class="sr-only" />
      <button type="button" class="sds-btn sds-btn-sm" id="saExportDxf">Export DXF</button>
      <button type="button" class="sds-btn sds-btn-sm" id="btnTheme">Dark theme</button>
    </div>
  </div>
  <div class="sds-mobile-controls">
    <button type="button" class="sds-btn sds-btn-sm" id="btnMobileMenu" aria-expanded="false" aria-controls="navDrawer">Menu ☰</button>
  </div>
</header>

<main class="page-shell">
  <div class="sds-notice" style="margin-bottom:12px">
    <strong>Offline AutoLISP Emulator:</strong> Runs 100% locally in your browser with zero internet required. Emulates AutoCAD geometry, selection, ActiveX curves, binary DWG/DXF, ObjectDBX, dynamic block editor, xrefs, ADODB.Stream, command prompts, and DCL dialogs (not native AutoCAD). Any unimplemented function, command, or host-only COM object stops honestly as <strong>UNSUPPORTED</strong>.
  </div>

  <!-- MODE A: COMMAND BENCH -->
  <section class="mode-pane" id="modeBench">
    <div id="saReadinessSlot"></div>
    <div class="sa-bench">
      <aside class="sds-panel sa-cat">
        <div style="padding:10px;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:6px">
          <input type="search" id="saSearch" class="sds-input" placeholder="Search 130 SDS commands..." />
          <div id="saCatCount" style="font-size:0.76rem;color:var(--ink-muted)"></div>
        </div>
        <div class="sa-cat-list" id="saCatList"></div>
      </aside>
      <div style="display:flex;flex-direction:column;gap:12px;min-width:0">
        <div class="sds-panel" style="padding:14px">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px">
            <h1 id="saCmdName" style="margin:0;font-size:1.35rem">TEXTFLIP</h1>
            <span id="saCmdBadge"></span>
            <span id="saCmdSuite" class="sds-badge not_run">EASYTEXT</span>
            <span style="font-size:0.78rem;color:var(--ink-muted)" id="saCmdPlainNote"></span>
          </div>
          <p id="saCmdDesc" style="margin:0 0 10px;font-size:0.88rem;color:var(--ink-muted)"></p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
            <select id="saFixture" class="sds-select" style="width:auto;max-width:250px"></select>
            <button type="button" class="sds-btn sds-btn-primary" id="saRunGuided">Run sample test</button>
            <button type="button" class="sds-btn" id="saRunInteractive">Run interactively</button>
            <button type="button" class="sds-btn sds-btn-danger" id="saStop" disabled>Stop</button>
            <button type="button" class="sds-btn sds-btn-sm" id="saExtents">Zoom extents</button>
          </div>
        </div>
        <div class="prompt-bar" id="saPromptBar" hidden></div>
        <div class="sds-notice" id="saVerdict">Choose "Run sample test" for an automatic walkthrough, or "Run interactively" to pick objects yourself.</div>
        <div class="dyn-bar" id="saDynBar" hidden aria-live="polite"></div>
        <div class="sa-compare">
          <div class="cad-viewport">
            <div class="cad-viewport-bar"><strong>Before</strong></div>
            <div class="cad-canvas-wrap" style="height:290px"><canvas id="saCvBefore"></canvas></div>
          </div>
          <div class="cad-viewport">
            <div class="cad-viewport-bar"><strong>After</strong></div>
            <div class="cad-canvas-wrap" style="height:290px"><canvas id="saCvAfter"></canvas></div>
          </div>
        </div>
        <div id="saVfsSlot" hidden class="sds-panel" style="padding:10px"></div>
        <div class="cmdline-box" id="saCmdLog">Ready.</div>
      </div>
    </div>
  </section>

  <!-- MODE B: DRAFTING DESK -->
  <section class="mode-pane" id="modeDesk" hidden>
    <div class="sa-desk">
      <div class="sds-panel" style="overflow:hidden">
        <div class="cad-viewport-bar">
          <strong>Interactive Drafting Viewport</strong>
          <select id="saDeskFixture" class="sds-select" style="width:auto;max-width:200px;min-height:28px;padding:2px 6px;font-size:0.76rem" aria-label="Drafting sample drawing"></select>
          <select id="saDeskSpace" class="sds-select" style="width:auto;max-width:110px;min-height:28px;padding:2px 6px;font-size:0.76rem" aria-label="Drafting layout"><option value="Model">Model</option></select>
          <span style="flex:1"></span>
          <button type="button" class="sds-btn sds-btn-sm" id="saDeskExt">Extents</button>
          <button type="button" class="sds-btn sds-btn-sm" id="saDeskReset">Reset</button>
        </div>
        <div class="cad-canvas-wrap" style="height:380px"><canvas id="saDeskCv"></canvas><div class="cad-hud" id="saDeskHud">0.00, 0.00 · Model</div></div>
        <div style="padding:8px;background:#10171D;color:#E2F1EC">
          <div class="cmdline-box" id="saDeskLog" style="max-height:110px;padding:4px 6px">Type any native CAD command (LINE, PLINE, CIRCLE, RECTANG, MOVE, COPY, ROTATE, ERASE, ZOOM, LAYER, UNDO), any SDS AutoLISP command (TEXTFLIP, RADTAG, LAYCB), or a LISP expression such as (getvar "CLAYER").\n</div>
          <div class="prompt-bar" id="saDeskPrompt" hidden style="margin:6px 0"></div>
          <div style="display:flex;gap:6px;margin-top:6px">
            <input type="text" id="saDeskIn" class="sds-input" style="background:#18232B;color:#FFF;border-color:#304957;font-family:var(--mono)" placeholder="Command or (expression)..." />
            <button type="button" class="sds-btn sds-btn-primary sds-btn-sm" id="saDeskRun">Run</button>
            <button type="button" class="sds-btn sds-btn-danger sds-btn-sm" id="saDeskStop" disabled>Stop</button>
          </div>
        </div>
      </div>
      <aside class="sds-panel" style="padding:12px;display:flex;flex-direction:column;gap:10px">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">
          <button type="button" class="sds-btn sds-btn-sm sds-btn-primary" data-satab="layers">Layers</button>
          <button type="button" class="sds-btn sds-btn-sm" data-satab="props">Properties</button>
          <button type="button" class="sds-btn sds-btn-sm" data-satab="debug">Code &amp; Debug</button>
        </div>
        <div id="saPaneLayers" style="display:flex;flex-direction:column;gap:4px;max-height:360px;overflow-y:auto"></div>
        <div id="saPaneProps" hidden style="font-size:0.82rem;color:var(--ink-muted)">Click any entity on the canvas to inspect its DXF properties.</div>
        <div id="saPaneDebug" hidden style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button type="button" class="sds-btn sds-btn-primary sds-btn-sm" id="saDbgStart">Step debug</button>
            <button type="button" class="sds-btn sds-btn-sm" id="saDbgStep" disabled>Step</button>
            <button type="button" class="sds-btn sds-btn-sm" id="saDbgCont" disabled>Continue</button>
            <button type="button" class="sds-btn sds-btn-sm" id="saEditLsp">Edit / New .LSP</button>
            <button type="button" class="sds-btn sds-btn-primary sds-btn-sm" id="saRunEdited" hidden>Load &amp; Run</button>
          </div>
          <textarea id="saCodeEdit" hidden spellcheck="false" style="width:100%;height:220px;background:#10171D;color:#E2F1EC;font-family:var(--mono);font-size:0.75rem;padding:8px;border-radius:6px;border:1px solid var(--border-strong)"></textarea>
          <div id="saDbgCode" style="background:#10171D;color:#DCECE6;border-radius:6px;max-height:220px;overflow:auto;padding:4px"></div>
          <div id="saDbgVars" style="font-family:var(--mono);font-size:0.75rem;max-height:110px;overflow:auto"></div>
        </div>
      </aside>
    </div>
  </section>

  <!-- MODE C: TEST WALL -->
  <section class="mode-pane" id="modeWall" hidden>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px">
      <div class="sds-chips" id="saWallView">
        <button type="button" class="sds-chip active" data-wview="commands">Commands (130)</button>
        <button type="button" class="sds-chip" data-wview="files">All Files (143)</button>
      </div>
      <div class="sds-chips" id="saWallStatus">
        <button type="button" class="sds-chip active" data-st="ALL">All</button>
        <button type="button" class="sds-chip" data-st="PASS">PASS</button>
        <button type="button" class="sds-chip" data-st="FAIL">FAIL</button>
        <button type="button" class="sds-chip" data-st="UNSUPPORTED">UNSUPPORTED</button>
      </div>
      <span id="saWallSummary" style="font-size:0.84rem;color:var(--ink-muted)"></span>
    </div>
    <div id="saWallDetail" class="sds-panel" style="padding:12px;margin-bottom:12px" hidden>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">
        <div><strong id="saWdName" style="font-size:1.05rem"></strong> <span id="saWdBadge"></span></div>
        <button type="button" class="sds-btn sds-btn-primary sds-btn-sm" id="saWdReplay">Replay live in browser</button>
      </div>
      <div id="saWdReason" style="font-size:0.84rem;color:var(--ink-muted);margin-top:6px"></div>
    </div>
    <div class="sa-wall-grid" id="saWallGrid"></div>
  </section>
</main>

<script>
window.__SDS_WEB_BUNDLE__ = ${webBundleJson};
</script>
<script>
${engineBundleJs}
</script>
<script>
(async function() {
  const { LabClient, loadLabBundle, CadCanvas, sharedUi } = window.__SDS_MODULES__;
  const {
    initTheme, initMobileNav, esc, statusBadgeHtml,
    formatPassProofPlain, formatPassProofInline, formatPassProofDetailHtml, formatPlainRunSummary,
    renderReadinessBoard, renderDynamicBlockBar, nextDynamicGripValue,
    downloadTextFile, downloadBase64File, wireInteractivePrompt
  } = sharedUi;
  initTheme();
  initMobileNav();

  const bundle = await loadLabBundle();
  let activeCmd = 'TEXTFLIP';
  let activeDriverKey = null;
  let customLsp = null;
  let activeFixture = 'street-plan.dxf';
  let customDxf = null;
  let activeMode = 'bench';

  const saDynBar = document.getElementById('saDynBar');
  const cvB = new CadCanvas(document.getElementById('saCvBefore'));
  const cvA = new CadCanvas(document.getElementById('saCvAfter'), {
    onDynamicGripClick: (ent, grip) => {
      const next = nextDynamicGripValue(ent, grip);
      if (next) updateSaDynamicProp(ent.id, next.propName, next.value);
    }
  });
  cvB.linkSyncPeer(cvA);
  const cvDesk = new CadCanvas(document.getElementById('saDeskCv'), {
    onCoord: (x, y, snap) => {
      const sp = cvDesk.scene?.space || 'Model';
      document.getElementById('saDeskHud').textContent = x.toFixed(2) + ', ' + y.toFixed(2) + ' · ' + sp + (snap ? ' [' + snap.kind + ']' : '');
    },
    onEntityClick: (ent) => {
      switchSaSideTab('props');
      const get = (c, fb = '') => { for (const [k, v] of ent.dxf || []) if (k === c) return v; return fb; };
      document.getElementById('saPaneProps').innerHTML =
        '<table class="sds-table"><tbody>' +
        '<tr><th>Type</th><td>' + esc(get(0)) + '</td></tr>' +
        '<tr><th>Handle</th><td>' + esc(ent.handle || get(5)) + '</td></tr>' +
        '<tr><th>Layer</th><td>' + esc(get(8, '0')) + '</td></tr>' +
        '<tr><th>Space</th><td>' + esc(ent.space || 'Model') + '</td></tr>' +
        '<tr><th>Text/Block</th><td>' + esc(get(1, ent.effectiveName || get(2, '—'))) + '</td></tr>' +
        '</tbody></table>';
    }
  });
  function switchSaSideTab(name) {
    document.querySelectorAll('[data-satab]').forEach(b => b.classList.toggle('sds-btn-primary', b.dataset.satab === name));
    document.getElementById('saPaneLayers').hidden = name !== 'layers';
    document.getElementById('saPaneProps').hidden = name !== 'props';
    document.getElementById('saPaneDebug').hidden = name !== 'debug';
  }
  document.querySelectorAll('[data-satab]').forEach(b => b.addEventListener('click', () => switchSaSideTab(b.dataset.satab)));

  let activePromptTarget = 'bench';
  let benchPrompt = null;
  let deskPrompt = null;

  const client = new LabClient({
    onPrint: (t) => {
      const el = document.getElementById(activePromptTarget === 'desk' ? 'saDeskLog' : 'saCmdLog');
      el.textContent += t;
      el.scrollTop = el.scrollHeight;
    },
    onGraphics: (items) => (activePromptTarget === 'desk' ? cvDesk : cvA).setTransientGraphics(items),
    onPrompt: (id, req, scene) => (activePromptTarget === 'desk' ? deskPrompt : benchPrompt).handlePrompt(id, req, scene),
    onDebugPaused: (info) => {
      document.getElementById('saDbgStep').disabled = false;
      document.getElementById('saDbgCont').disabled = false;
      renderDbgCode(info.line);
      document.getElementById('saDbgVars').innerHTML = Object.entries(info.vars || {})
        .slice(0, 20).map(([k, v]) => '<div><strong>' + esc(k) + '</strong> = ' + esc(String(v).slice(0, 50)) + '</div>').join('');
    }
  });

  benchPrompt = wireInteractivePrompt({ promptBarEl: document.getElementById('saPromptBar'), canvas: cvA, client });
  deskPrompt = wireInteractivePrompt({ promptBarEl: document.getElementById('saDeskPrompt'), canvas: cvDesk, client });

  function getDxf() { return customDxf ? customDxf.dxf : bundle.fixtures[activeFixture].dxf; }

  async function resetCanvases(overrideFixture = null, opts = {}) {
    const fx = overrideFixture || activeFixture;
    const dxf = customDxf ? customDxf.dxf : bundle.fixtures[fx].dxf;
    const res = await client.call('INIT_DRAWING', { dxf, name: customDxf ? customDxf.name : fx });
    if (!opts.deskOnly) {
      cvB.setScene(res.scene, { fit: true });
      cvA.setScene(res.scene, { fit: true });
    }
    cvDesk.setScene(res.scene, { fit: true });
    const sp = res.scene?.space || 'Model';
    document.getElementById('saDeskSpace').innerHTML = (res.scene?.layouts || ['Model'])
      .map(l => '<option value="' + esc(l) + '" ' + (l === sp ? 'selected' : '') + '>' + esc(l) + '</option>').join('');
    document.getElementById('saDeskHud').textContent = '0.00, 0.00 · ' + sp;
    renderLayers(res.scene);
    if (!opts.deskOnly) renderDynamicBlockBar(saDynBar, res.scene, { onChangeProp: updateSaDynamicProp });
  }

  const SA_ACI = { 1: '#EF4444', 2: '#EAB308', 3: '#22C55E', 4: '#06B6D4', 5: '#3B82F6', 6: '#D946EF', 7: 'var(--ink)', 8: '#64748B', 9: '#94A3B8', 30: '#F97316', 140: '#568CBB' };
  function renderLayers(scene) {
    const el = document.getElementById('saPaneLayers');
    const lays = Object.values(scene?.layers || {});
    el.innerHTML = lays.map(l => '<div class="layer-row"><span style="width:10px;height:10px;border-radius:2px;border:1px solid var(--border-strong);background:' + (SA_ACI[Math.abs(l.color)] || 'var(--ink)') + '"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(l.name) + '</span><span><button class="lay-btn ' + (l.frozen ? 'warn' : 'on') + '" data-l="' + esc(l.name) + '" data-p="frozen" data-v="' + (!l.frozen) + '">' + (l.frozen ? 'Frz' : 'Thw') + '</button> <button class="lay-btn ' + (l.locked ? 'warn' : '') + '" data-l="' + esc(l.name) + '" data-p="locked" data-v="' + (!l.locked) + '">' + (l.locked ? 'Lck' : 'Unl') + '</button></span></div>').join('');
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', async () => {
      const r = await client.call('SET_LAYER_PROP', { name: b.dataset.l, prop: b.dataset.p, value: b.dataset.v === 'true' });
      cvDesk.setScene(r.scene, { fit: false });
      renderLayers(r.scene);
    }));
  }

  function renderDbgCode(pausedLine = null) {
    const src = customLsp ? customLsp.code : (bundle.sources[activeCmd]?.code || '');
    const lines = src.split(/\\r?\\n/).slice(0, 120);
    document.getElementById('saDbgCode').innerHTML = lines.map((ln, idx) =>
      '<div class="code-line ' + (pausedLine === idx + 1 ? 'is-paused' : '') + '"><span class="ln-btn">' + (idx + 1) + '</span><span>' + esc(ln) + '</span></div>'
    ).join('');
  }

  async function updateSaDynamicProp(entityId, propName, value) {
    try {
      const out = await client.call('SET_DYNAMIC_PROP', { entityId, propName, value });
      if (out.scene) {
        cvA.setScene(out.scene, { fit: false });
        renderDynamicBlockBar(saDynBar, out.scene, { onChangeProp: updateSaDynamicProp });
      }
    } catch (e) { console.error(e); }
  }

  function renderSaVfs(files) {
    const slot = document.getElementById('saVfsSlot');
    if (!files || !files.length) { slot.hidden = true; slot.innerHTML = ''; return; }
    slot.hidden = false;
    slot.innerHTML = '<div style="font-weight:700;font-size:0.84rem;margin-bottom:6px">Output files written (' + files.length + ')</div>' +
      files.map((f, i) => '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-top:1px solid var(--border);font-size:0.8rem"><span>' + esc(f.path) + '</span><button type="button" class="sds-btn sds-btn-sm" data-savfs="' + i + '">Download (' + f.size + ' B)</button></div>').join('');
    slot.querySelectorAll('[data-savfs]').forEach(btn => btn.addEventListener('click', () => {
      const f = files[Number(btn.dataset.savfs)];
      const base = (f.path || 'output.bin').split(/[\\\\/]/).pop();
      if (f.isBinary && f.base64) downloadBase64File(base, f.base64);
      else downloadTextFile(base, f.content || '');
    }));
  }

  function renderSaBoard() {
    renderReadinessBoard(document.getElementById('saReadinessSlot'), bundle, {
      technical: false,
      defaultCollapsed: false,
      activeKey: activeDriverKey,
      onOpenRow: (row, opts) => runSaDriverRow(row, opts)
    });
  }

  async function runSaDriverRow(row, { applyPatch = false } = {}) {
    const drvSrc = bundle.driverSources?.[row.key];
    if (!drvSrc) return;
    activePromptTarget = 'bench';
    activeDriverKey = row.key;
    customLsp = null;
    document.getElementById('saCmdName').textContent = row.key;
    document.getElementById('saCmdSuite').textContent = 'Core workflow #' + row.id;
    document.getElementById('saCmdBadge').innerHTML = statusBadgeHtml(applyPatch ? 'PASS' : row.emulatorStatus);
    document.getElementById('saCmdPlainNote').textContent = 'Source: ' + row.sourceDwg;
    document.getElementById('saCmdDesc').textContent = row.title + ' — ' + row.feature;
    const saFixSel = document.getElementById('saFixture');
    let wfOpt = saFixSel.querySelector('option[value="__workflow__"]');
    if (!wfOpt) { wfOpt = document.createElement('option'); wfOpt.value = '__workflow__'; saFixSel.appendChild(wfOpt); }
    wfOpt.textContent = 'Workflow: ' + row.sourceDwg;
    saFixSel.value = '__workflow__';
    renderSaBoard();
    renderCatalog();
    document.getElementById('saStop').disabled = false;
    document.getElementById('saCmdLog').textContent = 'Opening ' + row.sourceDwg + ' and running ' + row.commands[0] + '...\\n';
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
      benchPrompt.clearPrompt();
      cvB.setScene(out.beforeScene, { fit: true });
      cvA.setScene(out.afterScene, { fit: false, diff: out.res?.diff, beforeScene: out.beforeScene });
      cvA.zoomToChanged(out.res?.diff, false);
      renderDynamicBlockBar(saDynBar, out.afterScene, { onChangeProp: updateSaDynamicProp });
      renderSaVfs(out.vfsFiles);
      const plainLine = formatPlainRunSummary(out.res?.command || row.key, out.res?.diff, out.vfsFiles, out.afterScene);
      const vEl = document.getElementById('saVerdict');
      vEl.className = 'sds-notice ' + (out.verdict === 'FAIL' ? 'err' : out.verdict === 'UNSUPPORTED' ? 'warn' : '');
      vEl.innerHTML = statusBadgeHtml(out.verdict) + ' <strong>' + esc(out.res?.command || row.key) + '</strong>' + (plainLine ? ' — ' + esc(plainLine) : '') + ' · ' + esc(out.verdictDetail) + ' (' + (out.res?.durationMs || 0) + ' ms)';
      if (out.res?.output) document.getElementById('saCmdLog').textContent += out.res.output;
    } finally {
      document.getElementById('saStop').disabled = true;
    }
  }

  function renderCatalog() {
    const q = document.getElementById('saSearch').value.trim().toLowerCase();
    const list = bundle.catalog.filter(e => !q || (e.command + ' ' + e.label + ' ' + e.description).toLowerCase().includes(q));
    document.getElementById('saCatCount').textContent = list.length + ' of ' + bundle.catalog.length + ' commands';
    const el = document.getElementById('saCatList');
    el.innerHTML = list.map(e => {
      const rec = bundle.commandResults[e.command];
      const st = rec?.status || 'NOT_RUN';
      return '<button type="button" class="cmd-item ' + (!customLsp && !activeDriverKey && activeCmd === e.command ? 'active' : '') + '" style="--g:' + esc(e.groupColor) + '" data-c="' + esc(e.command) + '"><div style="display:flex;justify-content:space-between;gap:6px"><strong>' + esc(e.command) + '</strong>' + statusBadgeHtml(st) + '</div><span style="font-size:0.78rem;color:var(--ink-muted)">' + esc(e.label) + '</span></button>';
    }).join('');
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => selectCmd(b.dataset.c)));
  }

  async function selectCmd(cmd) {
    const entry = bundle.catalog.find(e => e.command === cmd);
    if (!entry) return;
    customLsp = null;
    activeDriverKey = null;
    activeCmd = cmd;
    const rec = bundle.commandResults[cmd];
    document.getElementById('saCmdName').textContent = entry.command;
    document.getElementById('saCmdSuite').textContent = entry.suite;
    document.getElementById('saCmdBadge').innerHTML = statusBadgeHtml(rec?.status || 'NOT_RUN');
    document.getElementById('saCmdPlainNote').textContent = formatPassProofPlain(rec);
    document.getElementById('saCmdDesc').textContent = entry.description;
    if (!customDxf && rec?.fixture && bundle.fixtures[rec.fixture]) {
      activeFixture = rec.fixture;
      const saFixSel = document.getElementById('saFixture');
      const wfOpt = saFixSel.querySelector('option[value="__workflow__"]');
      if (wfOpt) wfOpt.remove();
      saFixSel.value = activeFixture;
    }
    renderSaVfs([]);
    renderSaBoard();
    renderCatalog();
    renderDbgCode();
    await resetCanvases();
  }

  async function runBench(mode) {
    if (activeDriverKey && mode === 'guided') {
      const row = (bundle.readiness13 || []).find(r => r.key === activeDriverKey);
      if (row) return runSaDriverRow(row, { applyPatch: false });
    }
    activePromptTarget = 'bench';
    const cmd = customLsp ? customLsp.command : activeCmd;
    const source = customLsp ? customLsp.code : bundle.sources[cmd]?.code;
    if (!source) return;
    document.getElementById('saStop').disabled = false;
    document.getElementById('saCmdLog').textContent = 'Command: ' + cmd + '\\n';
    try {
      const msgType = mode === 'guided' && !customLsp ? 'RUN_GUIDED_SPEC' : 'RUN_INTERACTIVE';
      const fixtures = msgType === 'RUN_GUIDED_SPEC'
        ? Object.fromEntries(Object.entries(bundle.fixtures || {}).map(([k, v]) => [k, v.dxf]))
        : undefined;
      const out = await client.call(msgType, {
        command: cmd, source, file: cmd + '.lsp', dxf: getDxf(), fixtureName: activeFixture, fixtures
      });
      benchPrompt.clearPrompt();
      cvB.setScene(out.beforeScene, { fit: false });
      cvA.setScene(out.afterScene, { fit: false, diff: out.res?.diff, beforeScene: out.beforeScene });
      cvA.zoomToChanged(out.res?.diff, false);
      renderDynamicBlockBar(saDynBar, out.afterScene, { onChangeProp: updateSaDynamicProp });
      renderSaVfs(out.vfsFiles);
      const plainLine = formatPlainRunSummary(cmd, out.res?.diff, out.vfsFiles, out.afterScene);
      const vEl = document.getElementById('saVerdict');
      vEl.className = 'sds-notice ' + (out.verdict === 'FAIL' ? 'err' : out.verdict === 'UNSUPPORTED' ? 'warn' : '');
      vEl.innerHTML = statusBadgeHtml(out.verdict) + ' <strong>' + esc(cmd) + '</strong>' + (plainLine ? ' — ' + esc(plainLine) : '') + ' · ' + esc(out.verdictDetail) + ' (' + (out.res?.durationMs || 0) + ' ms)';
      if (out.res?.output) document.getElementById('saCmdLog').textContent += out.res.output;
    } finally {
      document.getElementById('saStop').disabled = true;
    }
  }

  let wallFilter = 'ALL';
  let wallView = 'commands';
  let selectedWallCmd = null;
  function renderWall() {
    const c = bundle.results.counts;
    document.getElementById('saWallSummary').textContent =
      'Commands (130): ' + c.singleCommandFiles.PASS + ' PASS / ' + c.singleCommandFiles.FAIL + ' FAIL / ' + c.singleCommandFiles.UNSUPPORTED + ' UNSUPPORTED · Files (143): ' + c.files.PASS + ' PASS · Seeded random mutations: ' + bundle.mutations.caught + '/' + bundle.mutations.totalMutations + ' (' + bundle.mutations.catchRatePercent + '%, ' + (bundle.mutations.zeroCatchCount || 0) + ' zero-catch)';
    const rows = wallView === 'commands'
      ? Object.entries(bundle.commandResults).map(([cmd, r]) => ({ id: cmd, name: cmd, cmd, status: r.status, reason: r.reason, rec: r, ms: r.durationMs || 0, color: bundle.catalog.find(x => x.command === cmd)?.groupColor || '#00574A' }))
      : (bundle.results.files || []).map(f => {
          const fn = f.file.split('/').pop();
          const disp = f.category === 'build-tool' ? (f.file.includes('pre-root-migration') ? fn + ' (pre-migration)' : fn + ' (current)') : fn;
          return { id: f.file, name: disp, cmd: f.category === 'command' ? f.command : null, status: f.status, reason: f.reason, rec: f, ms: f.durationMs || 0, color: '#00574A' };
        });
    const items = rows.filter(r => wallFilter === 'ALL' || r.status === wallFilter);
    const grid = document.getElementById('saWallGrid');
    grid.innerHTML = items.map(r => {
      const pLine = r.cmd && r.status === 'PASS' ? formatPassProofInline(r.rec) : '';
      return '<button type="button" class="wall-cell st-' + r.status.toLowerCase() + '" style="--g:' + esc(r.color) + '" data-wid="' + esc(r.id) + '"><strong>' + esc(r.name) + '</strong><span style="font-size:0.74rem">' + esc(r.status) + ' · ' + r.ms + 'ms</span>' + (pLine ? '<span class="proof-inline">' + esc(pLine) + '</span>' : '') + '</button>';
    }).join('');
    grid.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const hit = items.find(x => x.id === b.dataset.wid);
      if (!hit) return;
      selectedWallCmd = hit.cmd;
      document.getElementById('saWallDetail').hidden = false;
      document.getElementById('saWdName').textContent = hit.name;
      document.getElementById('saWdBadge').innerHTML = statusBadgeHtml(hit.status);
      document.getElementById('saWdReason').innerHTML = hit.status === 'PASS' && hit.rec?.proof
        ? formatPassProofDetailHtml(hit.rec)
        : esc(hit.reason || '');
      document.getElementById('saWdReplay').disabled = !hit.cmd;
    }));
  }
  document.getElementById('saWdReplay').addEventListener('click', async () => {
    if (!selectedWallCmd) return;
    switchMode('bench');
    await selectCmd(selectedWallCmd);
    await runBench('guided');
  });
  document.getElementById('saWallView').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    wallView = b.dataset.wview;
    document.getElementById('saWallView').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    renderWall();
  }));

  function switchMode(m) {
    activeMode = m;
    document.querySelectorAll('[data-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === m);
      btn.setAttribute('aria-selected', String(btn.dataset.mode === m));
    });
    document.getElementById('modeBench').hidden = m !== 'bench';
    document.getElementById('modeDesk').hidden = m !== 'desk';
    document.getElementById('modeWall').hidden = m !== 'wall';
    if (m === 'desk' && !customDxf && activeFixture !== 'street-plan.dxf') {
      document.getElementById('saDeskFixture').value = 'street-plan.dxf';
      resetCanvases('street-plan.dxf', { deskOnly: true });
    }
    setTimeout(() => { cvB.resize(); cvA.resize(); cvDesk.resize(); cvDesk.zoomExtents(true); }, 30);
  }

  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => switchMode(b.dataset.mode)));
  document.getElementById('saSearch').addEventListener('input', renderCatalog);
  document.getElementById('saFixture').innerHTML = bundle.fixtureList.map(f => '<option value="' + esc(f.file) + '">' + esc(f.title) + '</option>').join('');
  document.getElementById('saDeskFixture').innerHTML = bundle.fixtureList.map(f => '<option value="' + esc(f.file) + '">' + esc(f.title) + '</option>').join('');
  document.getElementById('saDeskFixture').addEventListener('change', async (e) => { customDxf = null; activeFixture = e.target.value; await resetCanvases(activeFixture); });
  document.getElementById('saDeskSpace').addEventListener('change', async (e) => {
    const r = await client.call('SET_SPACE', { space: e.target.value });
    cvDesk.setScene(r.scene, { fit: true });
    document.getElementById('saDeskHud').textContent = '0.00, 0.00 · ' + e.target.value;
  });
  document.getElementById('saFixture').addEventListener('change', async (e) => {
    if (e.target.value === '__workflow__') return;
    const wfOpt = e.target.querySelector('option[value="__workflow__"]');
    if (wfOpt) wfOpt.remove();
    customDxf = null; activeDriverKey = null; activeFixture = e.target.value; await resetCanvases();
  });
  document.getElementById('saRunGuided').addEventListener('click', () => runBench('guided'));
  document.getElementById('saRunInteractive').addEventListener('click', () => runBench('interactive'));
  document.getElementById('saStop').addEventListener('click', () => client.stop());
  document.getElementById('saExtents').addEventListener('click', () => cvA.zoomExtents());
  document.getElementById('saDeskExt').addEventListener('click', () => cvDesk.zoomExtents());
  document.getElementById('saDeskReset').addEventListener('click', resetCanvases);
  document.getElementById('saExportDxf').addEventListener('click', async () => {
    const out = await client.call('EXPORT_DXF');
    downloadTextFile('sds-lab-export.dxf', out.dxf);
  });
  document.getElementById('saLoadLsp').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const code = await f.text();
    const r = await client.call('LOAD_LSP', { file: f.name, source: code });
    customLsp = { file: f.name, code, command: r.commands?.[0] || f.name.replace(/\\.lsp$/i, '').toUpperCase() };
    document.getElementById('saCmdName').textContent = customLsp.command;
    document.getElementById('saCmdSuite').textContent = 'Custom .LSP';
    document.getElementById('saCmdDesc').textContent = 'Loaded ' + f.name + ' (' + (r.commands || []).join(', ') + ')';
    renderDbgCode();
    e.target.value = '';
  });
  document.getElementById('saLoadDxf').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    customDxf = { name: f.name, dxf: await f.text() };
    await resetCanvases();
    e.target.value = '';
  });

  async function execDesk(raw, startPaused = false) {
    activePromptTarget = 'desk';
    const text = raw.trim();
    if (!text) return;
    document.getElementById('saDeskStop').disabled = false;
    document.getElementById('saDeskLog').textContent += '\\nCommand: ' + text + '\\n';
    try {
      if (text.startsWith('(')) {
        const res = await client.call('EVAL_EXPR', { expr: text });
        document.getElementById('saDeskLog').textContent += (res.output || '') + '\\n';
        cvDesk.setScene(res.afterScene, { fit: false, diff: res.diff, beforeScene: res.beforeScene });
      } else {
        const tokens = text.split(/\\s+/).filter(Boolean);
        const cmd = tokens[0].toUpperCase();
        const inlineArgs = tokens.slice(1);
        const entry = bundle.catalog.find(e => e.command === cmd || (e.aliases || []).includes(cmd));
        const source = entry ? bundle.sources[entry.command]?.code : null;
        if (entry) { activeCmd = entry.command; renderDbgCode(); }
        const out = await client.call('RUN_INTERACTIVE', { command: cmd, inlineArgs, source, file: cmd + '.lsp', startPaused, debugEnabled: startPaused });
        deskPrompt.clearPrompt();
        document.getElementById('saDbgStep').disabled = true;
        document.getElementById('saDbgCont').disabled = true;
        document.getElementById('saDeskLog').textContent += '\\nResult: ' + out.verdict + ' (' + (out.res?.steps || 0) + ' steps)\\n';
        cvDesk.setScene(out.afterScene, { fit: false, diff: out.res?.diff, beforeScene: out.beforeScene });
        renderLayers(out.afterScene);
      }
    } finally {
      document.getElementById('saDeskStop').disabled = true;
    }
  }
  function submitDeskInput(raw) {
    if (deskPrompt && deskPrompt.submitExternalInput(raw)) {
      document.getElementById('saDeskLog').textContent += '> ' + raw + '\\n';
      return;
    }
    execDesk(raw);
  }
  document.getElementById('saDeskRun').addEventListener('click', () => { const i = document.getElementById('saDeskIn'); const v = i.value; i.value = ''; submitDeskInput(v); });
  document.getElementById('saDeskIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = e.target.value; e.target.value = ''; submitDeskInput(v); } else if (e.key === 'Escape' && deskPrompt) { deskPrompt.cancelActivePrompt(); } });
  document.getElementById('saDeskStop').addEventListener('click', () => client.stop());
  document.getElementById('saDbgStart').addEventListener('click', () => execDesk(activeCmd, true));
  document.getElementById('saDbgStep').addEventListener('click', () => client.sendDebugCmd('step_into'));
  document.getElementById('saDbgCont').addEventListener('click', () => client.sendDebugCmd('continue'));
  let saEditOpen = false;
  document.getElementById('saEditLsp').addEventListener('click', () => {
    saEditOpen = !saEditOpen;
    const ed = document.getElementById('saCodeEdit');
    const vw = document.getElementById('saDbgCode');
    const rb = document.getElementById('saRunEdited');
    ed.hidden = !saEditOpen;
    vw.hidden = saEditOpen;
    rb.hidden = !saEditOpen;
    if (saEditOpen && !ed.value.trim()) {
      ed.value = customLsp ? customLsp.code : (bundle.sources[activeCmd]?.code || '(defun c:MYCMD () (princ "\\nHello from AutoLISP!") (princ))');
    }
  });
  document.getElementById('saRunEdited').addEventListener('click', async () => {
    const code = document.getElementById('saCodeEdit').value;
    try {
      const r = await client.call('LOAD_LSP', { file: 'custom-editor.lsp', source: code });
      const cmd = r.commands?.[r.commands.length - 1] || activeCmd;
      customLsp = { file: 'custom-editor.lsp', code, command: cmd };
      activeCmd = cmd;
      await execDesk(cmd, false);
    } catch (err) {
      document.getElementById('saDeskLog').textContent += '\\nSyntax/Load error: ' + (err.message || err) + '\\n';
    }
  });

  document.getElementById('saWallStatus').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    wallFilter = b.dataset.st;
    document.getElementById('saWallStatus').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    renderWall();
  }));

  renderWall();
  await selectCmd('TEXTFLIP');
})();
</script>
</body>
</html>
`;

  const outPath = path.join(PKG_ROOT, 'sds-autolisp-lab-standalone.html');
  fs.writeFileSync(outPath, html, 'utf8');
  return outPath;
}

// ---------------------------------------------------------------------------
// 2. Build Offline AutoLISP Reference Manual (zero external URLs!)
// ---------------------------------------------------------------------------
function buildOfflineReferenceDoc() {
  const assumptions = fs.readFileSync(path.join(LAB_ROOT, 'ASSUMPTIONS.md'), 'utf8');
  const findings = fs.readFileSync(path.join(LAB_ROOT, 'FINDINGS.md'), 'utf8');
  return `# Offline AutoLISP & Visual LISP Reference Manual

This reference is bundled for 100% air-gapped / no-internet AutoLISP development and testing.
Zero external network access is required.

## 1. Core AutoLISP Semantics
- **Dynamic scoping**: Function arguments and local variables after \`/\` in \`(defun foo (a b / loc1 loc2) ...)\` shadow outer symbols dynamically and restore prior bindings on return or error.
- **Integer vs Real**: \`(/ 5 2)\` returns integer \`2\`; \`(/ 5 2.0)\` returns real \`2.5\`.
- **\`boundp\` gotcha**: \`(boundp 'sym)\` returns \`nil\` when \`sym\` is bound to \`nil\` (\`'()\`). Never initialize a collection sentinel to \`nil\` if downstream code guards with \`(boundp ...)\`.
- **\`vlax-get\` vs \`vla-get-*\`**: \`(vlax-get obj 'Closed)\` returns integer \`-1\` (true) or \`0\` (false), NOT symbol \`:vlax-true\`. Compare \`(= (vla-get-Closed obj) :vlax-true)\` or \`(= (vlax-get obj 'Closed) -1)\`.
- **Error handlers**: Always restore \`CMDECHO\`, \`OSMODE\`, \`CLAYER\`, and balance \`UNDO _Begin\` / \`UNDO _End\` (or \`vla-StartUndoMark\` / \`vla-EndUndoMark\`) inside \`*error*\`. Guard \`vla-EndUndoMark\` with a flag so cancelling before \`StartUndoMark\` does not mismatch undo marks.
- **Layer visibility flags**:
  - DXF group \`62 < 0\` -> Layer is OFF.
  - DXF group \`70\` bit \`1\` (\`logand flags 1\`) -> Layer is FROZEN.
  - DXF group \`70\` bit \`4\` (\`logand flags 4\`) -> Layer is LOCKED.

## 2. Common DXF Group Codes
| Code | Meaning |
|---|---|
| \`0\` | Entity type (\`LINE\`, \`ARC\`, \`CIRCLE\`, \`LWPOLYLINE\`, \`TEXT\`, \`MTEXT\`, \`INSERT\`, \`MULTILEADER\`, \`DIMENSION\`, \`VIEWPORT\`, \`HATCH\`, \`ELLIPSE\`, \`SPLINE\`) |
| \`1\` | Primary text string |
| \`2\` | Block name / Symbol table name |
| \`5\` | Entity handle (hex string) |
| \`6\` | Linetype name (\`BYLAYER\`, \`Continuous\`, \`DASHED\`, \`CENTER\`, etc.) |
| \`8\` | Layer name |
| \`10, 11, 12, 13, 14\` | Primary / secondary 3D/2D points (LWPOLYLINE vertices repeat \`10\`, \`42\` bulge) |
| \`40, 41, 42, 43\` | Radius / text height / X-scale / bulge / constant polyline width |
| \`50, 51\` | Angles (degrees in DXF ASCII; radians in \`entget\` for TEXT/ARC/INSERT!) |
| \`62\` | ACI Color (\`0\`=ByBlock, \`256\`=ByLayer, \`1..255\`=ACI, negative=Layer Off) |
| \`70\` | Flags (Polyline \`1\`=Closed; Layer \`1\`=Frozen, \`4\`=Locked) |
| \`71\` | TEXT generation flags (\`2\`=Backward, \`4\`=Upside-down) |
| \`90\` | MTEXT background mask (\`1\`=On, \`3\`=Drawing bg) / VIEWPORT status flags (\`16384\`=Locked) |
| \`410\` | Layout tab name (\`Model\`, \`Layout1\`, etc.) |

## 3. Supported ActiveX / Curve / DCL / Binary DWG / Dynamic Blocks / Native Commands
- **Core AutoLISP & Visual LISP (407/407 = 100% of all non-binary, non-VBA, non-hardware official Autodesk AutoLISP/VLISP standard library functions; 2,700/2,700 conformance tests across 2,237 cumulative deep iterations; 1,269/1,269 redistributable third-party benchmarks across 305 distinct repos):** Full reader/evaluator with strict Autodesk *About Reals* \`[eE]\`-only scientific notation across both \`parse\` and \`read\` (so \`<digits>D±<digits>\` symbols like \`60D-10\` parse as valid \`SYM\`s), 768-frame recursion & 32-level command-nesting depth guards (catchable \`LispError\`, never V8 \`RangeError\`), dynamic scope, \`/\` locals (with Autodesk duplicate-param first-occurrence semantics and 1-arg empty \`(defun name)\` stubs), nested \`(command ...)\` token streaming inside loops & chained sysvar-as-command setters, incremental single-datum \`read\`, \`apply\` with \`and\`/\`or\`/\`progn\`, dotted-tail \`append\`, real-list \`defun-q\` / \`defun-q-list-ref/set\`, integer vs real math (32-bit overflow wrap, 32-bit signed \`lsh\` with >=32 zeroing, 0-arg \`logand\` -> 0, \`log\` <=0 rejection, 0-arg \`min/max/rem\`, Fortran \`D\` exponent in \`atof\`), \`boole\`, complete \`acad.unt\` \`cvunit\` (length/survey feet/area incl. \`sq yard\` & \`square feet\`/volume/angle/time/mass with underscore/whitespace normalization), \`cal\` (safe geometry/vector calculator incl. \`dist/ang/ill/plt/pld/vec/vec1/nor/rot/d2r/r2d\`), UCS-aware \`osnap\` (\`_END/_MID/_CEN/_QUA/_INT/_PER/_TAN/_INS/_NOD\` incl. ARC angular \`_QUA\` bounds & \`_MID\`, bulged LWPOLYLINE true arc apex \`_MID\`, CIRCLE \`_TAN\`, hidden/frozen layer exclusion), \`inters\` (2D return for 4x2D inputs), \`bpoly\` (planar face-tracing boundary with optional selection-set filter), \`trans\` (WCS/UCS/DCS/PSDCS/OCS Arbitrary Axis Algorithm + entity \`ENAME\`), full 5-mode \`rtos\` (honoring \`DIMZIN\` bits 4 & 8)/\`distof\` (incl. hyphenated mixed fractions & negative architectural lengths) & \`angtos\`/\`angtof\`, \`textbox\` (empty-string 0x0, \`STYLE\` width/oblique lookup, DXF \`51\` shear) & \`acet-geom-textbox\`, \`getpoint\` (incl. \`initget\` bit 128 arbitrary string & \`LASTPOINT\` update)/\`getcorner\`, \`getkword\` (\`initget\` bit 1 empty-retry loop), \`getstring\` (whitespace termination when \`cr=nil\` vs full-line with \`T\`), \`getangle\` (honoring \`ANGBASE\`/\`ANGDIR\` + \`initget\` keywords) & \`getorient\`, \`acad_truecolordlg\`/\`acad_truecolorcli\` (RGB \`420/430\`), \`load\` (with \`onfailure\` fallback) & \`vl-load-all\` (\`.lsp\` fallback), \`snvalid\` (honoring \`EXTNAMES\` 0/1 & optional xref \`flag=1\`), \`substr\` (\`nil\` length), \`vl-string-position\` (\`from-end-p=T\` + \`startPos\`), \`vl-filename-*\` (dot-in-dir & dotfiles), \`vl-file-copy\` (Autodesk strict no-overwrite unless \`append\` is truthy) & \`vl-directory-files\` (\`-1/0/1\`), complete 26-function DIESEL \`menucmd\`, \`wcmatch\`, \`atoms-family\`, raw-file \`princ\`/\`prin1\`/\`print\` vs newline \`write-line\`, \`entget\` with canonical DXF group \`100\` subclass markers (\`AcDbEntity\`, \`AcDbPolyline\`, \`AcDb2dPolyline/3dPolyline/PolygonMesh/PolyFaceMesh\`, \`AcDbLine/Arc/Circle/Text/MText/BlockReference/MInsertBlock\`, table records & \`AcDbDictionary\`) plus read-only computed \`MTEXT\` DXF \`42\`/\`43\` actual width & height (auto-recomputing on \`entmod\`), \`entmake\` (canonical \`LWPOLYLINE\` DXF \`90/70/43/38/39\` header before vertices + per-vertex \`40/41/42\` + \`210\` tail, \`BLOCK "*U"\`/\`ENDBLK\`, \`POLYLINE+VERTEX+SEQEND\`, 0-arg complex/block abort cleanup, \`STYLE\` width/oblique), \`tblsearch\`/\`tblnext\` \`BLOCK\` \`-2\` first-entity + \`entnext\` block-def walk & in-place \`entmod\`, \`entget\` wildcard Xdata app filters, \`entmod\` XData app removal (\`(-3 ("APP"))\`) and table-record rename propagation (\`LAYER\`/\`STYLE\`/\`LTYPE\`/\`BLOCK\`/\`DIMSTYLE\`/\`GROUP\` via \`tblobjname\`), \`MTEXT\` multi-chunk DXF \`3\`+\`1\` (>250 chars), \`VIEWPORT\` \`"ACAD"\` \`MVIEW\` XData \`1003\` & DXF \`331\`/\`341\` frozen-layer sync, \`dictadd/dictsearch/dictnext/dictrename/dictremove\` + pre-populated \`Standard\`/\`Normal\`/\`1:1\` entries in \`ACAD_MLEADERSTYLE/TABLESTYLE/MLINESTYLE/PLOTSTYLENAME/SCALELIST\`, real parent-\`INSERT\` matrix \`nentsel\` (4x3) & recursive nested \`INSERT\`/\`ATTRIB\` \`nentselp\` (4x4), \`ssget\` \`_B\` Box mode + \`_A\` current-space non-frozen + exact \`CIRCLE\`/\`ARC\` \`_C\`/\`_CP\`/\`_F\` geometry (incl. collinear Fence overlap) + \`:L\` locked-layer exclusion + combined mode flags, \`ssnamex\`, \`ssdel\`, \`initget\` bits \`1/2/4/64/128\`, \`grread\` tracking/click/key, \`xdsize\`/\`xdroom\`, \`autoload\`, \`setview\` (accurate \`VIEWCTR\` vs \`TARGET\` separation & \`VIEWTWIST\`), \`findtrustedfile\`, \`initcommandversion\`, \`initdia\`, \`vmon\`, \`trace/untrace\`, \`getpropertyvalue\`/\`setpropertyvalue\`/\`ispropertyreadonly\`/\`dumpallproperties\` (real entity geometry properties), \`vl-*\`, live \`vlr-*\` reactors (18 types incl. \`:VLR-ACDB-REACTOR\` append/modify/erase), \`vl-bb-*\` & \`vl-propagate\`, case-preserving isolated \`vl-registry-*\`, \`vlax-ldata-*\`, \`vlax-map-collection\`, \`vlax-add-cmd/remove-cmd\` (callable via \`(command)\`), \`vlax-product-key\`, \`vlax-make-variant\`/\`vlax-variant-change-type\`, \`vla-FieldCode\` & live \`%<\\AcObjProp>\`/\`%<\\AcVar>\` \`UPDATEFIELD\`, \`AcadSortentsTable\` (\`MoveToTop/MoveToBottom/MoveAbove/MoveBelow/SwapOrder/GetFullDrawOrder\`), \`RegisteredApplications\`, \`Materials\`, \`AcadApplication.HWND\`/\`Quit\`, \`AcadDocument.GeoDataObject/ElevationModelSpace/ElevationPaperSpace/Limits\`, \`AcadAttribute/AttributeReference.FieldLength\`, complete 9-section \`AcadPreferences\` (\`Files\` with live \`SupportPath <-> VFS searchPaths & ACADPREFIX\` sync, \`Display/Drafting/OpenSave/Output/Selection/System/User/Profiles\`), \`AcadLayout.Block.Count\` & PaperSpace container routing, full \`AcDbMLeaderStyle\`, \`AcadRegion\` multi-\`LINE\` closed loop chaining & exact 2D Green's theorem inertia tensor, \`-MLEADERSTYLE\`, \`MINSERT\`, \`DIMREGEN\`, 16 standard UI palette toggle commands with chaining, \`ZOOM _S/_P\`, \`CHPROP _S/_LW/_T\`, \`PASTEORIG\`, sandboxed \`WScript.Shell\` (\`Popup\`, \`ExpandEnvironmentStrings\`, isolated \`Reg*\`, \`SpecialFolders\`, audit-only \`Run\`/\`Exec\`), \`vlax-property-available-p\` & complete \`vlax-method-applicable-p\`, 303 official ActiveX \`ac*\`/\`vlax-*\` constants (incl. \`AcBooleanType\` \`acUnion/acIntersection/acSubtraction\`, \`AcCoordinateSystem\`, \`AcPlotPaperUnits/PlotType/PlotScale/ViewportScale\`, \`AcZoomScaleType\`, \`AcCellType/CellState/GridLineType\`, \`AcLeaderType/MenuFileType/SaveAsType\`, all 27 \`AcLineWeight\` \`acLnWt*\`, \`AcPlotRotation\` & 21 \`AcDimArrowheadType\` \`acArrow*\`), 2D safearrays, 117 Express Tools \`acet-*\` (incl. \`acet-tjust\`, \`acet-layer-frozen\`, \`acet-ui-status\`, \`acet-sys-control-down\`, \`acet-ini-get\`/\`acet-ini-set\`, \`acet-autoload\`/\`acet-autoload2\`, \`acet-sys-beep\`, \`acet-sys-command\`, \`acet-ss-filter-current-ucs\`, \`acet-textmask-make-wipeout/solid/3dface\`, \`acet-textmask-unmask\`, \`acet-viewport-frozen-layer-list\`, \`acet-file-cwd\`, \`acet-tcase\`, \`acet-ui-single/fence/polygon-select\`, \`acet-geom-self-intersect\`, \`acet-geom-intersectwith\`, \`acet-geom-arc-bulge\`, \`acet-geom-ss-extents-fast\`, \`acet-geom-zoom-for-select\`, \`acet-ucs-set-z\`, \`acet-layerp-mark\`, \`acet-getvar/setvar\`, \`acet-xdata-get\`, \`acet-ss-remove-dups\`, \`acet-table-name-list\`, \`acet-spinner\`, \`acet-explode\`, \`acet-filename-*\`, \`acet-ss-union/intersection/remove\`, \`acet-sys-sleep\`, \`acet-list-*\`, \`acet-str-*\`, \`acet-ui-progress-*\`, \`acet-geom-*\`), real AC1015 binary DWG \`XData\`, \`MINSERT\`, PaperSpace \`VIEWPORT\` + \`frozenLayers\`, \`INSBASE/LIMMIN/LIMMAX/INSUNITS\` header, & radial/diametric/linear/ordinate \`DIMENSION\` round-trip, \`DXFOUT _O\`/\`DXFIN\`/\`BASE\`/\`RECOVER\`/\`SPLINEDIT _R _E\`, \`-XREF _B\` \`BINDTYPE=0/1\`, strictly monotonic \`CPUTICKS\`, 447 AutoCAD sysvars (61/61 \`DIM*\` incl. \`DIMLIM\`, \`DIMLTEX1/2\`, \`DIMLTYPE\`, \`DIMTXTDIRECTION\`, \`DIMJOGANG\`, \`DIMARCSYM\`, plus \`FRAME\`, \`TDUPDATE\`, \`LIGHTINGUNITS\`, \`TRUSTEDDOMAINS\`, \`SELECTIONOFFSCREEN\`, \`POLARADDANG\`, \`STARTMODE\`, \`INDEXCTL\`, \`GRIPOBJLIMIT\`, \`DYNPIFORMAT/DYNPIVIS/DYNDIGRIP/DYNDIVIS\`, \`PREVIEWFILTER\`, \`BCONSTATUSMODE/BDEPENDENCYHIGHLIGHT/BTMARKDISPLAY/BVMODE\`, \`ATTIPE\`, \`GRIPCONTOUR/GRIPDYNCOLOR\`, \`HPTRANSPARENCY/HPINHERIT\`, \`REMEMBERFOLDERS\`, \`ROLLOVERTIPS\`, \`WHIPTHREAD\`, \`NAVBARDISPLAY\`, \`GRIDDISPLAY\`, \`GRIDMAJOR\`, \`GRIDSTYLE\`, \`LENSLENGTH\`, \`TEXTALLCAPS\`, \`ZOOMWHEEL\`, \`POPUPS\`, \`MBUTTONPAN\`, \`MEASUREINIT\`, \`ONLINEUSERNAME\`, \`CMDLNTEXT\`, \`SELECTIONMODES\`, \`HANDLES\`, \`MENUNAME\`, \`MENUCTL\`, \`LISPINIT\`, \`HPQUICKPREVIEW\`, \`AFLAGS\`, \`ZOOMFACTOR\`, \`CROSSINGAREACOLOR\`, \`WINDOWAREACOLOR\`, \`SELECTIONAREAOPACITY\`, \`INTELLIGENTUPDATE\`, \`LAYERMANAGERSTATE\`, \`OPMSTATE\`, \`TPSTATE\`, \`ADCSTATE\`, \`CLEANSCREENSTATE\`, \`RIBBONSTATE\`, \`CLISTATE\`, \`ERSTATE\`, \`SSMSTATE\`, \`LAYERDLGMODE\`, \`HPORIGIN*\`, \`MLEADERSCALE\`, \`SPLINETYPE\`, \`TRIMEXTENDMODE\`), virtual sandbox \`getenv\`/\`setenv\`, \`C:\\SDS_VFS\\SUPPORT\` auto-staged load path pre-seeded with AutoCAD's 8 standard support files (\`acad.lin\`, \`acadiso.lin\`, \`acad.pat\`, \`acadiso.pat\`, \`acad.pgp\`, \`acad.unt\`, \`base.dcl\`, clean-room \`ai_utils.lsp\`) while keeping \`C:\\SDS_VFS\\LISP\` isolated, and case-preserving isolated VFS I/O.
- **Real Binary DWG (AC1015+) & DXF Codec (17/17 Entity Classes Lossless):** Reads and writes real binary \`.dwg\` files (via vendored MIT \`acad-ts.min.js\` preserving all 17 entity classes — verified across all 405 real binary repo DWGs with 0 import and 0 round-trip errors) + full ASCII DXF round-trip (preserving LAYER TrueColor \`420/430\`, STYLE width/oblique/bigfont, LTYPE dashes, DIMSTYLE/UCS/VIEW tables, VIEWPORT per-VP frozen layers via \`ACAD\` \`MVIEW\` Xdata, and contiguous \`ATTSYNC\` \`ATTRIB+SEQEND\` grouping) with multi-document \`Documents.Open/Add\`, \`ObjectDBX.AxDbDocument\` + deep \`vla-CopyObjects\`, \`vla-SaveAs\` (auto \`.dxf\`/\`.dwg\`), \`vla-WBlock\` & \`-WBLOCK\`, \`EXPORTLAYOUT\`, and full \`-XREF\` Attach/Overlay/Reload/Unload/Detach/Bind (incl. Insert-style layer merge, dependent helper block binding, and \`VISRETAIN\` TrueColor sync).
- **Dynamic Block Editor:** Full \`BEDIT\`, \`BPARAMETER\` (Rotation/Linear/Flip/Visibility), \`BACTIONTOOL\` (Rotate/Flip/Stretch/Array/Move/Scale with chained \`ARRAY -> ROTATE\` propagation and world-space grips), \`-BVSTATE\`, \`BSAVE\`, \`BCLOSE\` with live evaluation graph, \`vla-GetDynamicBlockProperties\`, in-place \`vla-ResetBlock\`, dynamic-evaluated \`vla-Explode\`, \`vla-ConvertToStaticBlock\`, and \`vla-ConvertToAnonymousBlock\`.
- **ActiveX / COM:** Complete \`ModelSpace\`/\`PaperSpace\`/\`Block\` creation (incl. \`AddDimRadialLarge\`, \`AddMLine\`, \`Add3DMesh\` with \`MVertexCount/NVertexCount\`, heavyweight 2D \`AddPolyline\`, 3D \`Add3DPoly\` with exact 3D length, \`AddSolid\`, \`Add3DFace\`, \`AddTrace\`, \`AddDimArc\`, \`AddMInsertBlock\`, \`AddAttribute\` + non-zero block \`Origin\` subtraction on \`InsertBlock\`), canonical \`AcDb*\` ObjectNames (\`AcDbSortentsTable/Mline/PolygonMesh/Face/Solid/Trace/Point/Region/Xrecord/ArcDimension/MInsertBlock\`), \`vla-Rotate3D\` (Rodrigues 3D axis rotation) & \`vla-Mirror3D\` (3D plane reflection), \`vla-put-ActiveLayout\` (\`TILEMODE\`+\`CTAB\` sync), \`AcadPoint\` 3D \`Coordinates\`, \`AcadCircle\` read-write \`Radius/Diameter/Circumference/Area\`, \`AcadEllipse\` bounded \`RadiusRatio/MinorRadius\` & \`StartAngle/EndAngle\`, \`AcadPolyline\` + \`AcadLWPolyline\` \`GetBulge/SetBulge/GetWidth/SetWidth/AppendVertex/AddVertex\` + radial bulged-arc \`Offset\`, \`Acad3DFace\` \`Coordinates\`/\`VisibilityEdge1..4\`/\`GetInvisibleEdge\`/\`SetInvisibleEdge\`, \`AcadTable\` modern cell2 & grid APIs (\`Get/SetTextString\`, \`Get/SetTextHeight2\`, \`Get/SetTextStyle2\`, \`Get/SetCellContentColor\`, \`Get/SetGridColor(2)\`, \`Get/SetGridLineWeight(2)\`, \`Get/SetGridVisibility(2)\`, \`Get/SetBackgroundColor\`, \`Get/SetBackgroundColorNone\`, \`Get/SetBlockScale\`, \`Get/SetCustomData\`, \`Get/SetFieldId(2)\`, \`Get/SetCellState\`, \`Get/SetValue\`, \`Get/SetBlockTableRecordId(2/32)\`, \`Get/SetCellDataType\`/\`Get/SetDataType\`, \`Get/SetDataFormat\`/\`Get/SetCellFormat\`, \`Get/SetBlockAttributeValue32\`) + cell & merge shifting on \`InsertRows/DeleteRows/InsertColumns/DeleteColumns\`, \`AcadSpline\` \`Reverse\`/Bézier degree-elevating \`ElevateOrder\`/\`PurgeFitData\` & synced fit-point CRUD, \`AcadPViewport\` \`SnapOn/GridOn/UCSIconOn/DisplayLocked/ViewportOn/StandardScale\`, iterative recursive nested-block \`vla-PurgeAll\`, universal \`AcadObject\` \`GetXData\`/\`SetXData\` across entities, blocks, layers, styles, linetypes, dimstyles, views, UCS, layouts, groups, and dictionaries, \`EntityTransparency <-> DXF 440\` sync, \`AcadUtility\`, \`AcadLayout\` rename propagation & dynamic \`GetPaperSize\`, full \`AcadPlotConfiguration\` (\`CopyFrom\` incl. window bounds, \`GetCanonicalMediaNames\`, \`GetLocaleMediaName\`, \`GetPaperSize\`, \`GetPlotDeviceNames\`, \`GetPlotStyleTableNames\`), \`AcadGroup\`, \`AcadText\`/\`AcadAttribute\` full \`AcAlignment 0..14 <-> DXF 72+73/74\` mapping, \`AcadBlockReference\`, \`AcadBlock\`, \`AcadSelectionSets\`, \`vla-Explode\`, \`AcadLayerStateManager\`, \`AcadSelectionSet\` typed DXF filter safearrays, \`Application.Zoom*\`, \`Document.ActivePViewport\`, nested \`AcadDictionary\`, \`AcCmColor\`, \`AcadRasterImage\`, \`AcadDimension\` (incl. full \`Tolerance*\` properties), \`AcadMLeader\` (incl. \`GetLeaderIndex\`), \`AcadHatch\` (incl. \`CIRCLE\` & multi-\`LINE\` loops, island subtraction, & full \`Gradient*\` properties), \`AcadRegion\` (exact 2D planar arrangement boolean engine \`vla-Boolean\` \`acUnion\`/\`acIntersection\`/\`acSubtraction\` supporting holes, islands-in-holes, disjoint/overlapping loops, collinear vertex simplification, \`vla-Explode\` boundary \`LINE\`s, exact \`GetBoundingBox\`, and Green's theorem inertia tensor), \`vla-get-Perimeter\` across curves, \`AcadHyperlink\`, \`vla-IntersectWith\` across all 4 \`AcExtendOption\` modes & all curve pairs, exact analytical \`GetBoundingBox\` (incl. 3D Z-scaled \`INSERT\`/\`MINSERT\` grids skipping non-constant \`ATTDEF\` templates), \`AcadDimStyle.CopyFrom\` & \`ActiveDimStyle\` live \`DIM*\` restoration, \`MTEXT\` ActiveX \`TextString\` DXF \`42/43\` live invalidation, \`ObjectDBX.AxDbDocument\`, \`ADODB.Stream\`, \`Scripting.FileSystemObject\` (exact \`CopyFile\` overwrite semantics), \`Scripting.Dictionary\`, \`VBScript.RegExp\`, \`Scriptlet.TypeLib\`, and \`htmlfile\` clipboard.
- **Curve math (complete \`vlax-curve-*\` API):** \`getStartPoint\`, \`getEndPoint\`, \`getStartParam\`, \`getEndParam\`, \`getPointAtParam\`, \`getParamAtPoint\`, Composite-Simpson \`getDistAtParam\`/\`getParamAtDist\`/\`getDistAtPoint\`/\`getPointAtDist\` (\`~1e-13\` precision on \`ELLIPSE\` & \`SPLINE\`, exact 3D \`POLYLINE\` length), \`getFirstDeriv\`, exact analytical/endpoint \`getSecondDeriv\`, \`getClosestPointTo\`, \`getClosestPointToProjection\`, \`getArea\` (incl. 2-vertex closed bulged LWPOLYLINE / DONUT and partial elliptical arc), CW/CCW signed-sweep centroid, \`isClosed\`, \`isPlanar\`, \`isPeriodic\` across LINE, RAY, XLINE, ARC, CIRCLE, bulged LWPOLYLINE, heavyweight 2D/3D POLYLINE, ELLIPSE, and SPLINE.
- **Native AutoCAD commands (259+ state machines incl. \`COPYTOLAYER\`, \`TFRAMES\`, \`STATUS\`, \`TIME\`, \`BATTMAN\` + official localized German/Russian/Spanish/French 2D command aliases + \`M2P\`/\`MTP\` Mid-Between-2-Points & long-form osnap command point modifiers + full 6-prompt \`-UNITS\` + \`MENU\`/\`-MENU\` + interactive Drafting Desk relative \`@dx,dy\` & polar \`@dist<deg\` coordinates + interactive \`DIST\`/\`AREA\`/\`LIST\`/\`CAL\`/\`UNDO N\` / \`REDO\` / \`MREDO\` (\`_ALL\` / \`N\` with per-command auto-undo history)):** Full command state machines including \`MODEL\`, \`-COLOR\`/\`COLOUR\`, \`GRID\`, \`-OSNAP\`, \`LAYCUR\`, \`LAYMCH\`, \`UNGROUP\`, \`CUILOAD\`/\`MENULOAD\`/\`CUIUNLOAD\`/\`MENUUNLOAD\`, \`LINE\` (\`_U/_C\` + \`""\` \`LASTPOINT\` continuation), \`SELECT\` (\`_AU/_SI/_B/_W/_C/_WP/_CP/_F/_A/_R/_ALL/_L/_P/_G\` + interactive \`PAUSE\` \`SSGET\`), \`CIRCLE\` (\`_2P/_3P/_D/_TTR\`), \`ARC\` (3-pt, Center-first, Start-Center-\`_A/_L\`, Start-End-\`_R/_A/_D\`), \`ELLIPSE\` (\`_A\` arc, \`_C\` center, \`_R\` rotation, automatic major/minor swap), \`SPLINE\` (\`_C\` close, \`_O\` object, clamped uniform knots), \`PLINE\` (\`_W/_H/_A/_S/_D/_L/_U/_C\`), \`XLINE\` (\`_H/_V/_A/_B/_O/_T\`), \`3DFACE\` (invisible edges \`I\` + chained quads), \`TRACE\` (\`TRACEWID\`), \`RECTANG\` (\`_W/_F/_C/_D/_R/_A\`), \`POLYGON\` (\`_I/_C/_E\`), \`DONUT\`/\`DOUGHNUT\` (\`DONUTID/OD\`), \`-BLOCK\`+\`OOPS\`, \`-INSERT\` (\`*explode\`, \`Name=File.dwg/.dxf\`, \`ATTREQ\` \`ATTRIB\` creation), \`-ATTDEF\`/\`ATTDEF\`, \`-ATTEDIT\` (block/tag/value wildcards + locked-layer guard), \`ATTIPEDIT\`, \`ATTSYNC\`, \`ATTOUT\`/\`ATTIN\`, \`BCOUNT\`, \`-ATTEXT\`, \`-TEXT\` (15 justifications \`72/73\` + fixed-height \`STYLE\`), \`-MTEXT\` (\`_J/_S/_LS\` + >250-char \`3+1\` chunking), \`JUSTIFYTEXT\`, \`SCALETEXT\`, \`TCASE\`, \`TJUST\`, \`TORIENT\`, \`TCIRCLE\`, \`TCOUNT\`, \`TXT2MTXT\` (top-to-bottom sorted), \`MLEADER\` (\`_H/_L/_C\`), \`-STYLE\` (all 8 prompts + preserve-on-empty), \`-LINETYPE\` (wildcard \`*\` & VFS \`.lin\` parser), \`-LAYER\` (\`_C _T r,g,b\` TrueColor 420, \`_L/_LW/_TR/_D/_P\`, stateful multi-call continuation), \`-DIMSTYLE\` (\`_S/_R/_A\` true \`DIM*\` sysvar snapshot/restore/apply), \`QDIM\` (\`_C/_B/_S/_O/_R/_D\`), \`DIMSPACE\`, \`DIMCONTINUE\`/\`DIMBASELINE\`, \`DIMEDIT\` (\`_N/_H/_R/_O\`), \`DIMOVERRIDE\`, \`-RENAME\` (wildcard batch rename across all tables), \`-PURGE\` (\`_A/_LA/_B/_ST/_LT/_D/_R/_E/_Z\` + nested block protection), \`-LAYDEL\`, \`LAYMRG\` (incl. block defs & subentities), \`LAYISO/LAYUNISO/LAYOFF/LAYON/LAYFRZ/LAYTHW/LAYLCK/LAYLOCK/LAYULK/LAYMCUR\`, \`-LAYOUT\` (\`_N/_S/_D/_R/_C\` with space/410 propagation), \`MVIEW\` (\`_L/_ON/_OFF/_F/_O/_P/2/3/4\` + unique DXF 69), \`VPCLIP\`, \`VPLAYER\`, \`CHSPACE\`, \`XCLIP\`, \`WIPEOUT\`, \`HIDEOBJECTS/ISOLATEOBJECTS/UNISOLATEOBJECTS\`, \`-GROUP\` (\`_C/_A/_R/_S/_REN/_E\`), \`AREA\` (\`_A/_S\` accumulator), \`ID\`, \`DIST\`, \`NCOPY\`, \`UCS _OB\`, \`-VPOINT\`/\`VPOINT\`, \`OFFSET\` (\`_T/_L/_E\` + radial bulged LWPOLYLINE), \`FILLET\` (\`_P/_M/_T _N\` + quadrant pick), \`CHAMFER\` (\`_D/_A/_E/_P/_M/_T\` + quadrant pick), \`JOIN\` (collinear \`LINE\` merge vs \`LWPOLYLINE\`), \`REVERSE\` (swapped widths + full \`SPLINE\` knots/weights/tangents), \`STRETCH _C\`, \`TRIM\` (multi-edge \`LINE\` splitting, \`LWPOLYLINE/ARC/CIRCLE->ARC\`), \`EXTEND\`, \`BREAK\` (incl. \`CIRCLE->ARC\`), \`MIRROR\` (\`MIRRTEXT=0/1\`, normalized ARC, reflected INSERT), \`MIRROR3D\`, \`ROTATE3D\`/\`3DROTATE\`, \`MOCORO\`, \`ROTATE\`/\`SCALE\`/\`MOVE\` (incl. \`_C/_R\`, \`ATTRIB\`/\`VERTEX\` subentities, exact direction-vector transforms), \`ALIGN\`, \`COPY\` (\`_M/_D/_A/_F\`), \`COPYBASE\`/\`PASTECLIP\`/\`PASTEBLOCK\`, \`EXPLODE\`, \`BURST\` (visible ATTRIBs only), \`CONVERTPOLY\`, \`ARRAY\`/\`-ARRAY\`, \`CHANGE\`, \`SELECTSIMILAR\`, \`SETBYLAYER\`/\`-SETBYLAYER\`, \`HATCH\`/\`-HATCH\` (with exact boundary loop & \`Area\`), \`-BOUNDARY\`/\`-BO\`/\`BPOLY\`, \`HATCHGENERATEBOUNDARY\`, \`REGION\` + 2D-Region-only \`UNION\`/\`SUBTRACT\`/\`INTERSECT\` (incl. multi-call streaming \`(command ".REGION")\`/\`".SUBTRACT"\`/\`".PEDIT" "M"\`; 3D ACIS solids stay honest \`UNSUPPORTED\`), \`-IMAGE\`, \`DIVIDE\` (closed \`N\` vs open \`N-1\`) & \`MEASURE\` (pick-near-end + \`_B\` aligned blocks), \`LENGTHEN\`, \`OVERKILL\`, \`FLATTEN\`, \`PEDIT\`, \`BREAKATPOINT\`, \`UPDATEFIELD\`, and full \`BEDIT/XREF/EXPORTLAYOUT/WBLOCK\`.
- **DCL dialogs & Visual LISP Reactors:** \`load_dialog\` (incl. recursive VFS \`@include\`), \`new_dialog\` (with prototype inheritance, default action & static \`list\` attribute support), \`start_list\` (ops 1/2/3), \`add_list\`, \`end_list\`, \`action_tile\`, \`set_tile\`, \`get_tile\`, \`get_attr\`, \`mode_tile\`, \`client_data_tile\`, \`start_dialog\`, \`done_dialog\`, \`unload_dialog\`, \`base.dcl\` clusters (\`ok_cancel\`, \`ok_only\`, \`ok_cancel_help_errtile\`, \`errtile\`), bidirectional radio cluster sync + radio-button-to-cluster action bubbling, \`image_button\` \`$x\`/\`$y\` bindings, and vector image tile helpers (\`start_image\`, \`fill_image\`, \`vector_image\`, \`end_image\`); live \`vlr-command-reactor\`, \`vlr-sysvar-reactor\`, and 3-arg \`vlr-object-reactor\` (\`:vlr-modified\`, \`:vlr-erased\`, \`:vlr-unerased\`) firing on \`entmod\`, \`entdel\`, and \`vla-put-*\`/\`vla-Delete\`.
- **Honest UNSUPPORTED boundaries (zero silent no-ops):** ACIS 3D solid modeling (\`CYLINDER\`, \`EXTRUDE\`, \`UNION\`, \`SOLPROF\`), VBA macro host (\`vl-vbarun\`), asynchronous MDI queue (\`vla-SendCommand\`), binary \`.sld\` slides (\`slide_image\`), network downloads (\`Utility.GetRemoteFile\`), and host OS shell/COM (\`Shell.Application\`, \`CAO.dbConnect\`, \`Excel.Application\`) stop honestly as \`UNSUPPORTED\` (and \`startapp\`/\`WScript.Shell\` are recorded without executing).

## 4. Documented Emulator Assumptions
${assumptions.replace(/https?:\/\/\S+/g, '[Autodesk AutoLISP Documentation]')}

## 5. Real AutoLISP Defects Caught by Calibrated Testing
${findings.replace(/https?:\/\/\S+/g, '[local-ref]')}
`;
}

// ---------------------------------------------------------------------------
// 3. Copy helpers & Build all 4 Shareable Skill Packages
// ---------------------------------------------------------------------------
function copyDirContents(srcDir, dstDir, filterFn = () => true) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    const dst = path.join(dstDir, name);
    if (!filterFn(name, src)) continue;
    if (fs.statSync(src).isDirectory()) copyDirContents(src, dst, filterFn);
    else fs.copyFileSync(src, dst);
  }
}

function buildSkillPackage({ pkgDirName, platform, offline, standaloneHtmlPath }) {
  const root = path.join(PKG_ROOT, pkgDirName);
  fs.rmSync(root, { recursive: true, force: true });

  const skillName = offline ? 'sds-autolisp-lab-offline' : 'sds-autolisp-lab';
  const skillRel = platform === 'antigravity'
    ? path.join('.agents', 'skills', skillName)
    : path.join('.claude', 'skills', skillName);
  const skillDir = path.join(root, skillRel);
  const scriptsDir = path.join(skillDir, 'scripts');
  const engineDir = path.join(scriptsDir, 'engine');
  const resDir = path.join(skillDir, 'resources');
  const fixturesDir = path.join(resDir, 'fixtures');
  const refDir = path.join(skillDir, 'references');

  fs.mkdirSync(engineDir, { recursive: true });
  fs.mkdirSync(fixturesDir, { recursive: true });
  fs.mkdirSync(refDir, { recursive: true });

  // Copy portable CLI runner + complete zero-dependency JS engine + MIT DWG codec vendor bundle
  fs.copyFileSync(path.join(LAB_ROOT, 'scripts/portable-run-lisp.mjs'), path.join(scriptsDir, 'run-lisp.mjs'));
  copyDirContents(path.join(LAB_ROOT, 'engine'), engineDir, (n) => n.endsWith('.mjs'));
  const vendorDir = path.join(scriptsDir, 'vendor');
  fs.mkdirSync(vendorDir, { recursive: true });
  copyDirContents(path.join(LAB_ROOT, 'vendor'), vendorDir, (n) => n.endsWith('.js') || n.endsWith('.txt') || n.endsWith('.md'));

  // Copy DXF fixtures + load-fixture.mjs
  copyDirContents(path.join(LAB_ROOT, 'fixtures'), fixturesDir, (n) => n.endsWith('.dxf') || n === 'load-fixture.mjs');

  // Fix relative import inside copied load-fixture.mjs -> ../../scripts/engine/...
  const lfPath = path.join(fixturesDir, 'load-fixture.mjs');
  const lfFixed = fs.readFileSync(lfPath, 'utf8')
    .replaceAll('../engine/', '../../scripts/engine/');
  fs.writeFileSync(lfPath, lfFixed, 'utf8');

  // Copy standalone interactive HTML
  fs.copyFileSync(standaloneHtmlPath, path.join(resDir, 'sds-autolisp-lab-standalone.html'));

  // Copy local Albert Sans font + OFL license
  const fontsDir = path.join(resDir, 'fonts');
  copyDirContents(path.join(LAB_ROOT, 'assets/fonts'), fontsDir);

  // References
  const refDoc = buildOfflineReferenceDoc();
  fs.writeFileSync(path.join(refDir, offline ? 'offline-autolisp-reference.md' : 'autolisp-semantics.md'), refDoc, 'utf8');

  // SKILL.md (tailored per platform & connected vs offline enterprise)
  const frontmatter = platform === 'claude'
    ? `---
name: ${skillName}
description: >-
  ${offline
    ? 'Air-gapped offline AutoLISP & Visual LISP development, debugging, and verification lab. Use when writing, auditing, refactoring, or testing .lsp/.dcl routines without AutoCAD or internet access.'
    : 'AutoLISP & Visual LISP development, debugging, and verification lab with interactive HTML workbench and zero-dependency Node emulator. Use when writing, auditing, or testing .lsp/.dcl routines without AutoCAD installed.'}
allowed-tools: ${offline ? 'Bash, Read, Write, Edit, Glob, Grep' : 'Bash, Read, Write, Edit, Glob, Grep, WebFetch, WebSearch'}
---`
    : `---
name: ${skillName}
description: >-
  ${offline
    ? 'Air-gapped offline AutoLISP & Visual LISP development, debugging, and verification lab. Use when writing, auditing, refactoring, or testing .lsp/.dcl routines without AutoCAD or internet access.'
    : 'AutoLISP & Visual LISP development, debugging, and verification lab with interactive HTML workbench and zero-dependency Node emulator. Use when writing, auditing, or testing .lsp/.dcl routines without AutoCAD installed.'}
---`;

  const networkSection = offline
    ? `## Air-Gapped Enterprise Policy
- **Zero internet access:** Do NOT call web search, web fetch, or external APIs.
- All references, DXF fixtures, local Albert Sans fonts, the Node.js emulator engine, and the standalone interactive HTML lab are bundled inside this skill folder.
- Zero external packages, zero paid services, zero API keys, and zero telemetry.`
    : `## Connected Documentation Policy
- Use the bundled offline reference first: [autolisp-semantics.md](./references/autolisp-semantics.md).
- When verifying edge-case AutoCAD function semantics online, consult only free public Autodesk AutoLISP Developer Documentation (never paid services, APIs, or account-gated links).
- Never treat an unverified guess as AutoCAD behavior; document assumptions explicitly.`;

  const skillMd = `${frontmatter}

# SDS AutoLISP Test Lab (${offline ? 'No-Internet Enterprise Edition' : 'Connected Edition'})

Develop, debug, and test AutoLISP (\`.lsp\`) and DCL (\`.dcl\`) routines locally without AutoCAD using the bundled plain-JavaScript AutoLISP emulator and standalone interactive HTML lab.

## Honest Limits (Mandatory)
This skill emulates AutoCAD geometry, DXF tables, selection sets, ActiveX curves, command prompts, and DCL dialogs. **It is not AutoCAD.**
- Classify every test result strictly as **PASS**, **FAIL** (stating LISP vs emulator fault with evidence), **UNSUPPORTED** (naming the missing function/command/COM object), or **NOT RUN**.
- Never report "loaded without error" as a PASS.
- Never claim "verified in AutoCAD".

${networkSection}

## Workflow

1. **Inspect or write the AutoLISP file** (check common pitfalls in [${offline ? 'offline-autolisp-reference.md' : 'autolisp-semantics.md'}](./references/${offline ? 'offline-autolisp-reference.md' : 'autolisp-semantics.md'})).
2. **Run unattended tests from CLI** using [scripts/run-lisp.mjs](./scripts/run-lisp.mjs) (requires only Node.js 18+):
   \`\`\`bash
   node ./scripts/run-lisp.mjs path/to/command.lsp --cmd MYCMD --fixture street-plan.dxf --answers '[{"entityIds":[1]}]' --json
   \`\`\`
   Available sample drawings in \`resources/fixtures/\`:
   - \`street-plan.dxf\` (roadway curbs, lane lines, CA MUTCD arrows, attributed/dynamic blocks, locked/frozen/xref layers, Paper Space layouts & viewports)
   - \`text-and-leaders.dxf\` (TEXT, MTEXT, background masks, MULTILEADER)
   - \`curves-and-intersections.dxf\` (crossing polylines, L-corners, bulged arcs, circles)
   - \`empty-model.dxf\` (blank drawing for empty-selection and creation checks)
3. **Test edge cases**:
   - Empty selection (\`--fixture empty-model.dxf\`)
   - Cancel mid-prompt (\`--answers '[{"cancelled":true}]'\`) and verify \`CMDECHO\`, \`OSMODE\`, \`CLAYER\`, and \`undoDepth === 0\`
   - Locked layers and rotated UCS
4. **Export or inspect visually**:
   - Export resulting DXF with \`--export-dxf after.dxf\`.
   - Open [resources/sds-autolisp-lab-standalone.html](./resources/sds-autolisp-lab-standalone.html) directly in any browser (no web server or internet required) for interactive Before/After canvas comparison, live prompts, DCL dialogs, and line-by-line breakpoint debugging.
`;

  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillMd, 'utf8');

  // Install README.md at package root
  const installTargetProj = platform === 'antigravity'
    ? `.agents/skills/${skillName}/`
    : `.claude/skills/${skillName}/`;
  const installTargetGlobal = platform === 'antigravity'
    ? `~/.gemini/config/skills/${skillName}/`
    : `~/.claude/skills/${skillName}/`;

  const pkgReadme = `# SDS AutoLISP Test Lab — ${platform === 'antigravity' ? 'Antigravity' : 'Claude Code'} Skill (${offline ? 'No-Internet Enterprise Edition' : 'Connected Edition'})

## What Is Included
- \`${skillRel}/SKILL.md\` — Agent skill definition and workflow rules
- \`${skillRel}/scripts/run-lisp.mjs\` — Zero-dependency Node.js AutoLISP test runner
- \`${skillRel}/scripts/engine/*.mjs\` — Complete AutoLISP interpreter, DXF database, selection engine, ActiveX curve math, command state machines, DCL parser, and virtual filesystem
- \`${skillRel}/resources/fixtures/*.dxf\` — Four original CAD test drawings (street plan, text & leaders, curves & intersections, empty model)
- \`${skillRel}/resources/sds-autolisp-lab-standalone.html\` — Self-contained single-file interactive browser lab (Command Bench, Drafting Desk, Test Wall) with embedded Albert Sans font (SIL OFL)
- \`${skillRel}/references/\` — ${offline ? 'Complete offline AutoLISP & DXF reference manual' : 'AutoLISP semantics, assumptions, and defect patterns'}

## Installation
**Project-wide (recommended for teams):**
Copy the \`${platform === 'antigravity' ? '.agents' : '.claude'}\` folder into the root of your repository so the skill lives at \`${installTargetProj}\`.

**User-wide (all projects on this computer):**
Copy \`${skillRel}\` into \`${installTargetGlobal}\`.

## Quick Verification (Node.js 18+, Zero Dependencies)
\`\`\`bash
node "${skillRel.replace(/\\/g, '/')}/scripts/run-lisp.mjs" --eval "(+ 40 2)"
node "${skillRel.replace(/\\/g, '/')}/scripts/run-lisp.mjs" --list-fixtures
\`\`\`

## Interactive Browser Lab (Zero Server Required)
Double-click \`${skillRel.replace(/\\/g, '/')}/resources/sds-autolisp-lab-standalone.html\` in Chrome, Edge, Firefox, or Safari.

## Network & Licensing Notes
- **Network requirement:** ${offline ? 'None (100% air-gapped; zero external URLs or CDN assets).' : 'Optional public reference lookup only; engine and HTML lab run 100% locally with zero paid links or API keys.'}
- **Paid links / API keys:** None.
- **Font license:** Bundled \`AlbertSans-Regular.ttf\` is licensed under the SIL Open Font License 1.1 (\`resources/fonts/OFL.txt\`).
`;
  fs.writeFileSync(path.join(root, 'README.md'), pkgReadme, 'utf8');

  // Zip package cleanly for sharing
  const zipPath = path.join(PKG_ROOT, `${pkgDirName}.zip`);
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
  execFileSync('powershell.exe', [
    '-NoProfile', '-Command',
    `Compress-Archive -Path '${root}\\*' -DestinationPath '${zipPath}' -Force`
  ], { stdio: 'inherit' });

  return { root, zipPath, skillDir };
}

// ---------------------------------------------------------------------------
// 4. Audit zero external URLs in offline builds & zero paid links anywhere
// ---------------------------------------------------------------------------
function auditDirectory(dir, { forbidAllUrls = false } = {}) {
  const paidPattern = /autodesk\.com\/.*(buy|pricing|cart|store|subscribe|checkout|trial)|aps\.autodesk\.com|forge\.autodesk\.com|stripe\.com|paypal\.com/i;
  const anyUrlPattern = /https?:\/\/[^\s"'<>)]+/gi;
  const violations = [];

  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) { walk(full); continue; }
      if (!/\.(html|mjs|js|css|md|txt|json)$/i.test(name)) continue;
      if (name === 'OFL.txt') continue; // License header contains scripts.sil.org/OFL
      const text = fs.readFileSync(full, 'utf8');
      if (paidPattern.test(text)) {
        violations.push({ file: full, kind: 'PAID_LINK' });
      }
      if (forbidAllUrls) {
        const matches = text.match(anyUrlPattern) || [];
        // Ignore standard non-network XML namespace URI strings (SVG / Excel SpreadsheetML in QTYBASE.lsp)
        const realUrls = matches.filter(u => !/^http:\/\/www\.w3\.org\/(2000\/svg|TR\/REC-html40)/i.test(u));
        if (realUrls.length) {
          violations.push({ file: full, kind: 'EXTERNAL_URL', sample: realUrls.slice(0, 3) });
        }
      }
    }
  };
  walk(dir);
  return violations;
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// Execute packaging pipeline
const standaloneHtmlPath = buildStandaloneHtml();
const pkgs = [
  buildSkillPackage({ pkgDirName: 'antigravity-connected', platform: 'antigravity', offline: false, standaloneHtmlPath }),
  buildSkillPackage({ pkgDirName: 'antigravity-enterprise-offline', platform: 'antigravity', offline: true, standaloneHtmlPath }),
  buildSkillPackage({ pkgDirName: 'claude-connected', platform: 'claude', offline: false, standaloneHtmlPath }),
  buildSkillPackage({ pkgDirName: 'claude-enterprise-offline', platform: 'claude', offline: true, standaloneHtmlPath })
];

// Audit standalone HTML + both offline packages for zero external URLs & zero paid links
const standaloneText = fs.readFileSync(standaloneHtmlPath, 'utf8');
const standaloneUrls = (standaloneText.match(/https?:\/\/[^\s"'<>)]+/gi) || [])
  .filter(u => !/^http:\/\/www\.w3\.org\/(2000\/svg|TR\/REC-html40)/i.test(u) && !/^http:\/\/schemas\.openxmlformats/i.test(u));
if (standaloneUrls.length) {
  throw new Error(`Standalone HTML contains external URLs: ${standaloneUrls.slice(0, 5).join(', ')}`);
}

for (const p of pkgs) {
  const offline = p.root.includes('offline');
  const v = auditDirectory(p.root, { forbidAllUrls: offline });
  if (v.length) {
    throw new Error(`Audit failed for ${path.basename(p.root)}: ${JSON.stringify(v)}`);
  }
}

// Smoke test portable CLI runner inside antigravity-enterprise-offline!
const offlineRunner = path.join(PKG_ROOT, 'antigravity-enterprise-offline/.agents/skills/sds-autolisp-lab-offline/scripts/run-lisp.mjs');
const evalOut = execFileSync(process.execPath, [offlineRunner, '--eval', '(+ 40 2)'], { encoding: 'utf8' }).trim();
if (evalOut !== '42') throw new Error(`Offline skill CLI smoke test failed: expected 42, got ${evalOut}`);
const testLsp = path.resolve(LAB_ROOT, '../../public/downloads/autolisp/commands/BQSELA.lsp');
const cmdOut = JSON.parse(execFileSync(process.execPath, [offlineRunner, testLsp, '--cmd', 'BQSELA', '--fixture', 'street-plan.dxf', '--json'], { encoding: 'utf8' }));
if (cmdOut.status !== 'PASS') throw new Error(`Offline skill BQSELA smoke test failed: ${JSON.stringify(cmdOut)}`);

// Write packages/README.md with sizes and SHA-256 checksums
const artifacts = [
  { name: 'sds-autolisp-lab-standalone.html', desc: 'Single-file offline interactive HTML lab (Command Bench + Drafting Desk + Test Wall, embedded Albert Sans font)', file: standaloneHtmlPath },
  { name: 'antigravity-connected.zip', desc: 'Antigravity skill (Connected Edition) — `.agents/skills/sds-autolisp-lab/`', file: path.join(PKG_ROOT, 'antigravity-connected.zip') },
  { name: 'antigravity-enterprise-offline.zip', desc: 'Antigravity skill (No-Internet Air-Gapped Enterprise Edition) — `.agents/skills/sds-autolisp-lab-offline/`', file: path.join(PKG_ROOT, 'antigravity-enterprise-offline.zip') },
  { name: 'claude-connected.zip', desc: 'Claude Code skill (Connected Edition) — `.claude/skills/sds-autolisp-lab/`', file: path.join(PKG_ROOT, 'claude-connected.zip') },
  { name: 'claude-enterprise-offline.zip', desc: 'Claude Code skill (No-Internet Air-Gapped Enterprise Edition) — `.claude/skills/sds-autolisp-lab-offline/`', file: path.join(PKG_ROOT, 'claude-enterprise-offline.zip') }
];

const readmeLines = [
  '# Shareable Packages — SDS AutoLISP Test Lab',
  '',
  'All packages below contain **zero paid links, zero API keys, and zero external npm dependencies**.',
  'The Standalone HTML and both Enterprise Offline packages contain **zero external URLs** and work completely air-gapped.',
  '',
  '| Package | Description | Size | SHA-256 |',
  '|---|---|---:|---|',
  ...artifacts.map(a => {
    const kb = Math.round(fs.statSync(a.file).size / 1024);
    return `| \`${a.name}\` | ${a.desc} | ${kb} KB | \`${sha256(a.file).slice(0, 16)}…\` |`;
  }),
  '',
  '## Quick Start',
  '- **Standalone Browser Lab:** Double-click `sds-autolisp-lab-standalone.html` in any browser (no server needed).',
  '- **Antigravity Skill:** Extract `antigravity-connected.zip` or `antigravity-enterprise-offline.zip` into your project root (creates `.agents/skills/...`) or copy the skill folder into `~/.gemini/config/skills/`.',
  '- **Claude Code Skill:** Extract `claude-connected.zip` or `claude-enterprise-offline.zip` into your project root (creates `.claude/skills/...`) or copy the skill folder into `~/.claude/skills/`.',
  ''
];
fs.writeFileSync(path.join(PKG_ROOT, 'README.md'), readmeLines.join('\n'), 'utf8');

console.log('Packaging & Offline Audits PASSED:');
for (const a of artifacts) {
  const kb = Math.round(fs.statSync(a.file).size / 1024);
  console.log(`  - ${a.name} (${kb} KB)`);
}
console.log(`  - Offline CLI smoke test: (+ 40 2) => ${evalOut}, BQSELA => ${cmdOut.status} (${cmdOut.steps} steps)`);
