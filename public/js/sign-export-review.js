// Shared by both cart workers. A clean companion is not native clearance.
'use strict';
(() => {
  const pin = '0265a1ea0125a2fb961839eae55c10281aa62382f610b58514d01981120c134d';
  const url = new URL('sign-companion-holds.json?v=' + pin.slice(0, 12), self.location.href);
  let pending;
  async function load() {
    const response = await fetch(url, {cache:'no-cache'});
    if (!response.ok) throw Error('Hold register unavailable');
    const bytes = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== pin) throw Error('Hold register integrity check failed');
    const {holds, summary, source, decoded, decodedSource} = JSON.parse(new TextDecoder().decode(bytes));
    const ids = new Map(), hashes = new Map();
    for (const [id, digest, flags] of holds) {
      ids.set(id, {digest, flags});
      hashes.set(digest, flags);
    }
    if (ids.size !== summary.flagged || !ids.size) throw Error('Incomplete hold register');
    const decodedIds=new Map(), decodedHashes=new Map();
    for(const [id,digest,,,,,flags] of decoded){
      if(!Object.keys(flags).length)continue;
      decodedIds.set(id,{digest,flags});decodedHashes.set(digest,flags);
    }
    return {ids, hashes, source, decodedIds, decodedHashes, decodedSource};
  }

  const key = value => String(value || '').trim().toUpperCase();
  async function review(records, sheets, areas = []) {
    let index;
    try {
      pending ??= load();
      index = await pending;
    } catch (err) {
      pending = null;
      throw Error('Could not verify the companion register. Refresh and retry.');
    }
    const byName = new Map(), byHash = new Map(), byPath = new Map();
    const rows = records.map(r => {
      const hash = key(r.sha256).toLowerCase();
      const prior = index.ids.get(r.id);
      const flags = index.hashes.get(hash) || prior?.flags;
      const decoded=index.decodedIds.get(r.id);
      const violations=index.decodedHashes.get(hash)||decoded?.flags;
      const reasons = [];
      if (!r.id || !key(r.blockName) || !/^[a-f0-9]{64}$/.test(hash)) reasons.push('Incomplete catalog identity');
      if ((prior && prior.digest !== hash)||(decoded && decoded.digest !== hash)) reasons.push('Catalog hash changed since inspection');
      if (flags) reasons.push('Companion conflict');
      if (violations) reasons.push('Decoded drawing conflict');
      const name = key(r.legendName || r.blockName);
      const path = key(r.legendName ? 'individual/'+r.legendName+'.dwg' : r.file);
      const row = {id:r.id, code:r.code, blockName:r.blockName, file:r.file, sha256:hash,
        sheets:sheets.filter(s=>s.ids.includes(r.id)).map(s=>s.label), flags:flags || {}, decodedFlags:violations||{}, reasons};
      for (const [map, value, reason] of [[byHash, hash, 'Repeated DWG'], [byName, name, 'Block name collision'],
        [byName, name+'-FACE', 'Nested block name collision'], [byPath, path, 'Archive path collision']]) {
        const other = map.get(value);
        if (other) {
          other.reasons.push(reason+' with '+r.id);
          reasons.push(reason+' with '+other.id);
        } else map.set(value, row);
      }
      return row;
    });
    return {source:index.source, decodedSource:index.decodedSource, areas:[...new Set(areas)], rows,
      nativeInspection:'NOT RUN', fontVerification:'NOT RUN', publication:'OWNER AUTHORIZED', redistribution:'Review external artwork separately',
      assembly:'Original sign DWGs are available. Use the source files and separate placement records for drawings requiring INSERT references.'};
  }

  function enforce(report) {
    // Advisory findings never bar the original. Enforce file identity and uniqueness only.
    const bad = report.rows.map(r=>({...r,reasons:r.reasons.filter(s=>s!=='Companion conflict'&&s!=='Decoded drawing conflict')})).filter(r=>r.reasons.length);
    if (bad.length) {
      const first = bad[0];
      throw Error('Check catalog identity for '+bad.length+' selection(s). '+first.code+' ('+first.id+') · '+
        first.reasons.join(', ')+'. Review the sign cart report.');
    }
    return report;
  }
  self.SDSSignReview = {review, enforce};
})();
