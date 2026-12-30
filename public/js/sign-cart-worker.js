'use strict';
importScripts('sign-export-review.js?v=318b05e6f1b2','../vendor/atlas/fflate.js','sign-legend-dxf.js','sign-legend-pdf.js');

// Keep the root-relative spelling: media_shards.py rewrites it during a full build.
// Focused releases and older catalogs can still use the original spelling, so
// retain the published same-origin location from data/reference/storage.json.
let directory = new URL('/downloads/sign-blocks/', self.location.href);
// GitHub Pages answers short bursts with 429 or 5xx. Wait and ask again
// before reporting a drawing as unavailable.
async function steady(url, init) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, typeof init === 'function' ? init() : init);
      if (response.status !== 429 && response.status < 500) return response;
      last = response;
    } catch (error) { last = error; }
    if (typeof setTimeout === 'function') await new Promise(done => setTimeout(done, 350 * 2 ** attempt));
  }
  if (last instanceof Response) return last;
  throw last;
}
const publishedDirectory = new URL('/streetdesign-media-2/downloads/sign-blocks/', self.location.href);
const hashHex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const alphabetical = (a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0;

function orderedGroups(records, sheets) {
  const byId = new Map(records.map(record=>[record.id,record]));
  if (!sheets?.length || byId.size !== records.length) throw Error('The sign selection could not be read.');
  const used = new Set();
  const groups = sheets.filter(sheet=>sheet.ids?.length).map(sheet=>({label:sheet.label || 'SIGN LEGEND',records:sheet.ids.map(id=>{
    if (!byId.has(id)) throw Error('The sign legend contains a missing selection.');
    used.add(id);
    return byId.get(id);
  })}));
  if (used.size !== byId.size) throw Error('A selected sign is missing from its sheet.');
  return groups;
}

async function selectedChart(records, sheets, layout) {
  const groups = orderedGroups(records, sheets);
  const defs = await self.SSSLegendDXF.loadGeometry(records);
  return self.SSSLegendPDF.create(records, groups, defs, layout);
}

function prepareRecords(records) {
  const names = new Set();
  for (const record of records) {
    const parts = record.file?.split('/') || [];
    if (parts[0] !== 'individual' || parts.some(p => !p || p === '.' || p === '..' || /[\\\x00-\x1f]/.test(p)) ||
        !/\.dwg$/i.test(record.file) || !Number.isSafeInteger(record.bytes) || record.bytes < 6 ||
        !/^[\da-f]{64}$/i.test(record.sha256) || names.has(record.file.toLowerCase())) {
      throw new Error('A selected drawing has an invalid catalog entry. Refresh the page and try again.');
    }
    names.add(record.file.toLowerCase());
  }
  const speeds = new Map();
  for (const record of records) {
    if (/^R2-1\(\d{1,2}\)$/.test(record.code)) speeds.set(record.code, (speeds.get(record.code) || 0) + 1);
  }
  for (const record of records) {
    if (speeds.get(record.code) === 1) record.legendName = record.code;
  }
}

async function nativeLegend(records, groups, layout) {
  const dxf = await self.SSSLegendDXF.create(records,groups,layout);
  // We are already in a dedicated worker. Running the engine here avoids a
  // nested worker and keeps a single error/termination lifecycle for the job.
  const {convertDrawing} = await import('../cad-codec/engine.js');
  const native = await convertDrawing(new TextEncoder().encode(dxf), true);
  if (String.fromCharCode(...native.subarray(0,6)) !== 'AC1015') throw Error('The sign legend could not be exported as a native drawing.');
  return {dxf, native};
}

async function originalDrawing(record) {
  const path = record.file.split('/').map(encodeURIComponent).join('/');
  const candidates = [record.downloadUrl ? new URL(record.downloadUrl, self.location.href) : new URL(path, directory),
    new URL(path, directory), new URL(path, publishedDirectory)];
  const seen = new Set();
  for (const url of candidates) {
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    if (url.origin !== self.location.origin || url.username || url.password ||
        !url.pathname.endsWith('/' + 'downloads/sign-blocks/' + path) || url.search || url.hash) {
      throw new Error('A selected drawing has an invalid download URL.');
    }
    const response = await steady(url, () => ({signal:AbortSignal.timeout(60000)}));
    // The original directory is absent after media publication. Do not hide
    // authentication, service, or content-integrity errors behind a fallback.
    if (response.status === 404) continue;
    if (!response.ok) throw new Error('Could not download '+record.code+' ('+response.status+'). Try again.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== record.bytes || String.fromCharCode(...bytes.subarray(0, 6)) !== 'AC1015' ||
        hashHex(await crypto.subtle.digest('SHA-256', bytes)) !== record.sha256.toLowerCase()) {
      throw new Error(record.code+' has changed. Refresh the sign chart and try again.');
    }
    directory = new URL(url.href.slice(0, -path.length));
    return bytes;
  }
  throw new Error('Could not download '+record.code+'. Refresh the sign chart and try again.');
}

async function selectedArchive(records, groups, layout, report) {
  records.sort(alphabetical);
  const files = new Array(records.length);
  let next = 0;
  let completed = 0;
  async function download() {
    while (next < records.length) {
      const index = next++;
      const record = records[index];
      files[index] = await originalDrawing(record);
      self.postMessage({completed:++completed, total:records.length});
    }
  }
  await Promise.all(Array.from({length:Math.min(records.length, 4)}, download));
  const entries = Object.fromEntries(records.map((record, i) => [record.legendName ? `individual/${record.legendName}.dwg` : record.file, files[i]]));
  if(report){
    entries['CAD-report.json']=new TextEncoder().encode(JSON.stringify(report,null,2));
    return fflate.zipSync(entries,{level:3,mtime:new Date(1980,0,1)});
  }
  const {dxf,native} = await nativeLegend(records,groups,layout);
  entries['LADOT-SIGN-LEGENDS.dwg'] = native;
  entries['LADOT-SIGN-LEGENDS.dxf'] = new TextEncoder().encode(dxf);
  return fflate.zipSync(entries, {level:3, mtime:new Date(1980, 0, 1)});
}

self.onmessage = async ({data}) => {
  try {
    if (!['review','pdf','zip','dwg','native-dwg'].includes(data.kind || 'zip')) throw Error('The download format is not supported.');
    prepareRecords(data.records);
    const groups = orderedGroups(data.records,data.sheets);
    if (data.kind !== 'pdf') {
      const report = await self.SDSSignReview.review(data.records, data.sheets, data.areas);
      if (data.kind === 'review') {
        const bytes = new TextEncoder().encode(JSON.stringify(report, null, 2));
        self.postMessage({buffer:bytes.buffer}, [bytes.buffer]);
        return;
      }
      self.SDSSignReview.enforce(report);
      if(report.areas.length||report.rows.some(r=>r.reasons.length)){
        if(data.kind==='native-dwg'&&data.records.length!==1)
          throw Error('Choose ZIP for multiple original DWGs. The combined legend would require INSERTs.');
        const bytes=data.kind==='native-dwg'?await originalDrawing(data.records[0]):
          await selectedArchive(data.records,groups,data.layout,report);
        self.postMessage({buffer:bytes.buffer}, [bytes.buffer]);
        return;
      }
    }
    const archive = data.kind === 'pdf' ? await selectedChart(data.records,data.sheets,data.layout) :
      data.kind === 'native-dwg' ? (await nativeLegend(data.records,groups,data.layout)).native :
      await selectedArchive(data.records,groups,data.layout);
    self.postMessage({buffer:archive.buffer}, [archive.buffer]);
  } catch (error) {
    self.postMessage({error:error.message || 'The selected drawings could not be downloaded.'});
  }
};
