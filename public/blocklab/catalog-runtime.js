// BlockLab plots authenticated native catalog geometry and downloads the original DWGs.
(() => {
  'use strict';

  const manifestURL = '/data/blocklab-catalog.json';
  const fingerprint = /^[a-f0-9]{64}$/;
  const designPlotsSha256 = 'ad994953898521619dba0c9c7932e4f80746b19b2479a4df304a133ee5adf4dd';
  const drawingCache = new Map();
  let catalog, byId, designPlots, renderer, rendererReady;

  function assetURL(path) {
    const url = new URL(path, location.href);
    if (!path?.startsWith('/') || url.origin !== location.origin || url.search || url.hash) {
      throw Error('The catalog contains an invalid asset URL.');
    }
    return url;
  }

  // Pages answers short bursts with 429 or 5xx. Wait and ask again before failing.
  async function request(url) {
    let failure;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch(url, {cache: 'no-cache'});
        if (response.ok) return response;
        failure = Error('Catalog request failed (' + response.status + '): ' + url.pathname);
        if (response.status !== 429 && response.status < 500) break;
      } catch (error) { failure = error; }
      await new Promise(done => setTimeout(done, 350 * 2 ** attempt));
    }
    throw failure;
  }

  async function load() {
    if (!catalog) {
      catalog = request(assetURL(manifestURL)).then(response => response.json()).then(data => {
        if (!Array.isArray(data.blocks) || !data.blocks.length) throw Error('The published block catalog is empty.');
        const lookup = new Map();
        for (const row of data.blocks) {
          if (!row.id || lookup.has(row.id) || !row.blockName || !['in', 'ft'].includes(row.units) ||
              ![row.sha256, row.previewSha256, row.geometrySha256].every(value => fingerprint.test(value)) ||
              !Array.isArray(row.bounds) || row.bounds.length !== 4 || !row.bounds.every(Number.isFinite)) {
            throw Error('Invalid block catalog record: ' + (row.id || 'missing ID'));
          }
          for (const path of [row.dwg, row.geometry, row.preview]) assetURL(path);
          Object.freeze(row.bounds);
          Object.freeze(row.aliases);
          lookup.set(row.id, Object.freeze(row));
        }
        Object.freeze(data.blocks);
        byId = lookup;
        return Object.freeze(data);
      }).catch(error => { catalog = undefined; throw error; });
    }
    return catalog;
  }

  async function record(input) {
    await load();
    const row = byId.get(typeof input === 'string' ? input : input?.id);
    if (!row) throw Error('This block is missing from the published catalog. Refresh BlockLab and try again.');
    return row;
  }

  async function verified(path, sha256) {
    const url = assetURL(path);
    const response = await request(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
    if (hex !== sha256) throw Error('The catalog asset has changed. Refresh BlockLab before using ' + url.pathname + '.');
    return bytes;
  }

  function cached(map, key, create) {
    if (!map.has(key)) {
      // Keep a bounded set of recently visited drawings. A transient server failure can be retried.
      if (map.size >= 32) map.delete(map.keys().next().value);
      const pending = create().catch(error => {
        if (map.get(key) === pending) map.delete(key);
        throw error;
      });
      map.set(key, pending);
    }
    return map.get(key);
  }

  // A flagged companion disqualifies the whole selection. A missing flag grants no approval.
  let restrictions;
  async function screen(rows) {
    if (!restrictions) {
      restrictions = verified('/js/sign-companion-holds.json', 'e523a8253e3407bdd608f5d40d432885517349ae744a47ecf172b7fe20f7dd7d').then(bytes => {
        const {holds} = JSON.parse(new TextDecoder().decode(bytes));
        // Additional decoded DWG violation, job 162910287955. The companion alone did not catch INSERT.
        holds.push(['mutcd-sheet-r3-6l-10593', '5d781ea1f8fe415c42a35cbc8d94a5f6a75340181fbe81912a8a46f46d84334f']);
        return {ids: new Set(holds.map(h => h[0])), hashes: new Set(holds.map(h => h[1]))};
      }).catch(error => { restrictions = undefined; throw error; });
    }
    const {ids, hashes} = await restrictions;
    for (const row of rows) {
      if (ids.has(row.id) || hashes.has(row.sha256)) {
        throw Error('CAD hold for ' + row.code + ' (' + row.id + '). Drawing or companion failed inspection. Remove this item to export.');
      }
    }
  }

  async function download(input) {
    const row = await record(input);
    await screen([row]);
    const bytes = await verified(row.dwg, row.sha256);
    if (!/^AC10\d\d$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) {
      throw Error('The catalog file for ' + row.code + ' is not a native DWG.');
    }
    return {bytes, filename: decodeURIComponent(assetURL(row.dwg).pathname.split('/').pop())};
  }

  async function archive(inputs) {
    if (!inputs.length) throw Error('Select at least one catalog block to download.');
    const entries = Object.create(null);
    const names = new Map();
    const records = [...new Set(await Promise.all(inputs.map(record)))];
    await screen(records);
    let next = 0;
    async function worker() {
      while (next < records.length) {
        const row = records[next++];
        const fullPath = assetURL(row.dwg).pathname.split('/');
        const root = fullPath.indexOf('downloads');
        if (root < 0) throw Error('Invalid catalog drawing path.');
        const parts = fullPath.slice(root + 1).map(decodeURIComponent);
        if (parts.some(p => !p || p === '.' || p === '..' || /[\\/]/.test(p))) throw Error('Invalid catalog archive path.');
        const name = parts.join('/');
        const original = names.get(name.toLowerCase());
        if (original) {
          if (original !== row.sha256) throw Error('Two catalog drawings have the same archive path.');
          continue;
        }
        names.set(name.toLowerCase(), row.sha256);
        entries[name] = (await download(row)).bytes;
      }
    }
    await Promise.all(Array.from({length: Math.min(4, records.length)}, worker));
    return fflate.zipSync(entries, {level: 0, mtime: new Date(1980, 0, 1)});
  }

  async function fragment(row) {
    const bytes = await verified(row.geometry, row.geometrySha256);
    return new TextDecoder('windows-1252').decode(fflate.gunzipSync(bytes));
  }

  function loadRenderer() {
    if (!rendererReady) {
      rendererReady = import('./catalog-vectors.js').then(api => (renderer = api)).catch(error => {
        rendererReady = undefined;
        throw error;
      });
    }
    return rendererReady;
  }

  async function designPlot(row) {
    if (!designPlots) {
      designPlots = verified('/blocklab/design-vectors.json.gz', designPlotsSha256).then(bytes => {
        const data = JSON.parse(new TextDecoder().decode(fflate.gunzipSync(bytes)));
        if (data.version !== 1 || !data.records) throw Error('Invalid native catalog plot format.');
        return data.records;
      }).catch(error => { designPlots = undefined; throw error; });
    }
    const entry = (await designPlots)[row.id];
    if (!entry || entry.sha256 !== row.sha256) {
      throw Error('The native plot for ' + row.code + ' does not match its catalog DWG.');
    }
    return entry;
  }

  async function drawing(input) {
    const row = await record(input);
    return cached(drawingCache, row.id, async () => {
      const api = await loadRenderer();
      let paths, anchors;
      if (row.kind === 'sign') {
        const [text] = await Promise.all([fragment(row),
          self.SSSLegendDXF || import('../js/sign-legend-dxf.js')]);
        paths = api.compileSign(text, row.units, self.SSSLegendDXF.fit(row.bounds).s).paths;
      } else {
        const entry = await designPlot(row);
        paths = api.validatePaths(entry.paths);
        anchors = entry.anchors;
      }
      const bounds = api.boundsOf(paths);
      const entities = api.interactionEntities(paths, bounds, anchors);
      return {id: row.id, sha256: row.sha256, geometrySha256: row.geometrySha256, paths, bounds, entities};
    });
  }

  async function geometry(input) {
    return (await drawing(input)).entities;
  }

  function paint(ctx, model, options) {
    return renderer.paint(ctx, model, options);
  }

  function pdf(model, options) {
    return renderer.pdf(model, options);
  }

  async function workspaceDrawing(baseDwg, placements, filename = 'WORKSPACE.dwg') {
    if (!placements.length) throw Error('Select a catalog block for the workspace package.');
    if (!/^[^<>:"/\\|?*\x00-\x1f]+\.dwg$/i.test(filename)) throw Error('Invalid workspace DWG filename.');
    const prepared = await Promise.all(placements.map(async p => ({...p, row: await record(p.row)})));
    await screen(prepared.map(p => p.row));
    const files = Object.create(null);
    const sources = new Map(prepared.map(({row}) => [row.sha256, row]));
    const pending = [...sources.values()];
    let next = 0;
    async function worker() {
      while (next < pending.length) {
        const row = pending[next++];
        files['sources/' + row.sha256 + '.dwg'] = (await download(row)).bytes;
      }
    }
    await Promise.all(Array.from({length: Math.min(4, pending.length)}, worker));
    const {composeWorkspace} = await import('./catalog-workspace.js');
    files[filename] = await composeWorkspace(baseDwg, prepared);
    const readme = ['Extract the entire ZIP, then open ' + filename + '. Keep the sources folder beside the workspace DWG.',
      'Each external reference points to the original SDS catalog drawing. Open its source DWG to access its native blocks and dynamic grips.',
      'The workspace clips each reference to its artwork. Use XCLIPFRAME=0 in AutoCAD to hide clipping outlines.',
      '', ...pending.map(row => row.blockName + '  sources/' + row.sha256 + '.dwg')];
    files['README.txt'] = new TextEncoder().encode(readme.join('\r\n') + '\r\n');
    return fflate.zipSync(files, {level: 0, mtime: new Date(1980, 0, 1)});
  }

  window.BlockLabCatalog = Object.freeze({load, drawing, geometry, paint, pdf, download, archive, workspaceDrawing});
})();
