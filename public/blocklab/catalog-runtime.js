// BlockLab reads the same drawings, image assets and native CAD fragments as the SDS catalogs.
(() => {
  'use strict';

  const manifestURL = '/data/blocklab-catalog.json';
  const fingerprint = /^[a-f0-9]{64}$/;
  const geometryCache = new Map();
  const imageCache = new Map();
  const sourceCache = new Map();
  let catalog, byId;

  function assetURL(path) {
    const url = new URL(path, location.href);
    if (!path?.startsWith('/') || url.origin !== location.origin || url.search || url.hash) {
      throw Error('The catalog contains an invalid asset URL.');
    }
    return url;
  }

  async function request(url) {
    const response = await fetch(url, {cache: 'no-cache'});
    if (!response.ok) throw Error('Catalog request failed (' + response.status + '): ' + url.pathname);
    return response;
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
    const hex = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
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

  async function download(input) {
    const row = await record(input);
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

  async function image(input) {
    const row = await record(input);
    return cached(imageCache, row.id, async () => {
      const bytes = await verified(row.preview, row.previewSha256);
      const mime = {svg: 'image/svg+xml', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png'};
      const type = mime[assetURL(row.preview).pathname.split('.').pop().toLowerCase()];
      if (!type) throw Error('Unsupported catalog preview for ' + row.code);
      const objectURL = URL.createObjectURL(new Blob([bytes], {type}));
      try {
        const img = new Image();
        img.src = objectURL;
        await img.decode();
        return img;
      } finally {
        URL.revokeObjectURL(objectURL);
      }
    });
  }

  async function fragment(row) {
    return cached(sourceCache, row.id, async () => {
      const bytes = await verified(row.geometry, row.geometrySha256);
      return new TextDecoder('windows-1252').decode(fflate.gunzipSync(bytes));
    });
  }

  function splitEntities(fragment) {
    const lines = fragment.trimEnd().split(/\r?\n/);
    if (lines.length % 2) throw Error('Incomplete native CAD geometry.');
    const groups = [];
    let entity;
    for (let i = 0; i < lines.length; i += 2) {
      const code = Number(lines[i]), value = lines[i + 1];
      if (code === 0) {
        entity = {type: value, start: i, tags: new Map()};
        groups.push(entity);
      } else {
        if (!entity || !Number.isInteger(code)) throw Error('Invalid native CAD geometry.');
        if (!entity.tags.has(code)) entity.tags.set(code, value);
      }
    }
    for (let i = 0; i < groups.length; i++) {
      groups[i].text = lines.slice(groups[i].start, groups[i + 1]?.start ?? lines.length).join('\n') + '\n';
    }
    return groups;
  }

  const primaryColors = [null, '#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FFFFFF', '#808080', '#C0C0C0'];

  function color(entity) {
    const aci = Number(entity.tags.get(62) || 7);
    const trueColor = entity.tags.get(420);
    const hex = trueColor == null ? primaryColors[aci] : '#' + (Number(trueColor) & 0xffffff).toString(16).padStart(6, '0');
    return {aci, hex};
  }

  // The catalog's vector PDF and BlockLab both read these primitives for display and snapping.
  // Workspace DWGs reference the original catalog drawings, including their dynamic definitions.
  function displayGeometry(text, units) {
    const scale = units === 'in' ? 1 / 12 : 1;
    const scaled = pt => [pt[0] * scale, pt[1] * scale];
    const entities = splitEntities(text), result = [];
    for (let i = 0; i < entities.length; i++) {
      const item = entities[i], tags = item.tags;
      const num = (k, d = 0) => Number(tags.get(k) ?? d);
      const point = k => [num(k) * scale, num(k + 10) * scale];
      const style = color(item);
      if (item.type === 'LINE') {
        result.push({...style, type: 'LINE', start: point(10), end: point(11)});
      } else if (item.type === 'CIRCLE' || item.type === 'ARC') {
        result.push({...style, type: item.type, center: point(10), radius: num(40) * scale,
          start_angle: num(50), end_angle: num(51)});
      } else if (item.type === 'SOLID' || item.type === 'TRACE') {
        const points = [point(10), point(11), point(13), point(12)];
        result.push({...style, type: 'SOLID', points});
      } else if (item.type === 'TEXT' || item.type === 'MTEXT') {
        const aligned = item.type === 'TEXT' && (num(72) || num(73)) && tags.has(11);
        result.push({...style, type: 'TEXT', text: tags.get(1), pos: point(aligned ? 11 : 10),
          height: num(40) * scale, rot: num(50), style: tags.get(7)});
      } else if (item.type === 'ELLIPSE') {
        const [cx, cy] = point(10), [mx, my] = point(11);
        const ratio = num(40), start = num(41), end = num(42, 2 * Math.PI);
        const sweep = end > start ? end - start : end - start + 2 * Math.PI;
        const count = Math.max(8, Math.ceil(sweep / (Math.PI / 64))), points = [];
        for (let j = 0; j <= count; j++) {
          const k = start + sweep * (j / count), c = Math.cos(k), s = Math.sin(k);
          points.push([cx + mx * c - my * ratio * s, cy + my * c + mx * ratio * s]);
        }
        result.push({...style, type: 'LWPOLYLINE', points, closed: Math.abs(sweep - 2 * Math.PI) < 1e-8});
      } else if (item.type === 'POLYLINE') {
        // Feed legacy VERTEX coordinates and bulges through the same segment renderer as modern polylines.
        const points = [];
        while (entities[i + 1]?.type === 'VERTEX') {
          const v = entities[++i].tags;
          points.push('10\n' + v.get(10) + '\n20\n' + v.get(20) + '\n42\n' + (v.get(42) || 0) + '\n');
        }
        if (!points.length || entities[++i]?.type !== 'SEQEND') throw Error('Incomplete polyline in catalog geometry.');
        const closed = Boolean(num(70) & 1);
        const {strokes} = SSSLegendPDF.shapes('0\nLWPOLYLINE\n70\n' + (closed ? 1 : 0) + '\n' + points.join(''));
        for (const path of strokes) result.push({...style, type: 'LWPOLYLINE', closed, points: path.map(scaled)});
      } else if (['LWPOLYLINE', 'SPLINE', 'HATCH'].includes(item.type)) {
        const {strokes, fills} = SSSLegendPDF.shapes(item.text);
        for (const path of strokes) result.push({...style, type: 'LWPOLYLINE', points: path.map(scaled),
          width: num(43) * scale, closed: Boolean(num(70) & 1)});
        for (const [outer, ...inner] of fills) {
          result.push({...style, type: 'HATCH', pattern: tags.get(2) || 'SOLID', scale: num(41, 1) * scale,
            angle: num(52), boundary: outer.map(scaled), holes: inner.map(path => path.map(scaled))});
        }
      } else throw Error('Unsupported catalog geometry entity: ' + item.type);
    }
    if (!result.length) throw Error('This catalog block has no usable native geometry.');
    return result;
  }

  async function geometry(input) {
    const row = await record(input);
    return cached(geometryCache, row.id, async () => displayGeometry(await fragment(row), row.units));
  }

  async function workspaceDrawing(baseDwg, placements, filename = 'WORKSPACE.dwg') {
    if (!placements.length) throw Error('Select a catalog block for the workspace package.');
    if (!/^[^<>:"/\\|?*\x00-\x1f]+\.dwg$/i.test(filename)) throw Error('Invalid workspace DWG filename.');
    const {composeWorkspace} = await import('./catalog-workspace.js');
    const prepared = await Promise.all(placements.map(async p => ({...p, row: await record(p.row)})));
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
    files[filename] = await composeWorkspace(baseDwg, prepared);
    const readme = ['Extract the entire ZIP, then open ' + filename + '. Keep the sources folder beside the workspace DWG.',
      'Each external reference points to the original SDS catalog drawing. Open its source DWG to access its native blocks and dynamic grips.',
      'The workspace clips each reference to its artwork. Use XCLIPFRAME=0 in AutoCAD to hide clipping outlines.',
      '', ...pending.map(row => row.blockName + '  sources/' + row.sha256 + '.dwg')];
    files['README.txt'] = new TextEncoder().encode(readme.join('\r\n') + '\r\n');
    return fflate.zipSync(files, {level: 0, mtime: new Date(1980, 0, 1)});
  }

  window.BlockLabCatalog = Object.freeze({load, image, geometry, download, archive, workspaceDrawing});
})();
