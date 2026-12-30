// Shared by both cart workers. A clean companion is not native clearance.
'use strict';
(() => {
  const pin = 'e523a8253e3407bdd608f5d40d432885517349ae744a47ecf172b7fe20f7dd7d';
  const url = new URL('sign-companion-holds.json?v=' + pin.slice(0, 12), self.location.href);
  let pending;
  async function load() {
    const response = await fetch(url, {cache:'no-cache'});
    if (!response.ok) throw Error('Hold register unavailable');
    const bytes = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== pin) throw Error('Hold register integrity check failed');
    const {holds, summary, source} = JSON.parse(new TextDecoder().decode(bytes));
    const ids = new Map(), hashes = new Map();
    for (const [id, digest, flags] of holds) {
      ids.set(id, {digest, flags});
      hashes.set(digest, flags);
    }
    if (ids.size !== summary.flagged || !ids.size) throw Error('Incomplete hold register');
    // Decoded DWG evidence is independent of the DXF companion screen (job 162910287955).
    const digest='5d781ea1f8fe415c42a35cbc8d94a5f6a75340181fbe81912a8a46f46d84334f';
    const flags={'type INSERT':1,'nonzero layer':2,'unverified font':1};
    ids.set('mutcd-sheet-r3-6l-10593', {digest,flags});
    hashes.set(digest, flags);
    return {ids, hashes, source};
  }

  const key = value => String(value || '').trim().toUpperCase();
  async function review(records, sheets, areas = []) {
    let index;
    try {
      pending ??= load();
      index = await pending;
    } catch (err) {
      pending = null;
      throw Error('Sign CAD held. Could not verify the companion register. Refresh and retry.');
    }
    const byName = new Map(), byHash = new Map(), byPath = new Map();
    const rows = records.map(r => {
      const hash = key(r.sha256).toLowerCase();
      const prior = index.ids.get(r.id);
      const flags = index.hashes.get(hash) || prior?.flags;
      const reasons = [];
      if (!r.id || !key(r.blockName) || !/^[a-f0-9]{64}$/.test(hash)) reasons.push('Incomplete catalog identity');
      if (prior && prior.digest !== hash) reasons.push('Catalog hash changed since inspection');
      if (flags) reasons.push(flags['type INSERT']?'Decoded drawing conflict':'Companion conflict');
      const name = key(r.legendName || r.blockName);
      const path = key(r.legendName ? 'individual/'+r.legendName+'.dwg' : r.file);
      const row = {id:r.id, code:r.code, blockName:r.blockName, file:r.file, sha256:hash,
        sheets:sheets.filter(s=>s.ids.includes(r.id)).map(s=>s.label), flags:flags || {}, reasons};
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
    return {source:index.source, areas:[...new Set(areas)], rows,
      nativeInspection:'NOT RUN', fontVerification:'NOT RUN', redistribution:'NOT CLEARED',
      assembly:'The current CAD layout requires INSERT references. Jurisdiction exports are held.'};
  }

  function enforce(report) {
    const bad = report.rows.filter(row => row.reasons.length);
    if (bad.length) {
      const first = bad[0];
      throw Error('Sign CAD held for '+bad.length+' selection(s). '+first.code+' ('+first.id+') · '+
        first.reasons.join(', ')+'. Review the sign cart report.');
    }
    if (report.areas.length) throw Error('Sign CAD held for '+report.areas.join(', ')+'. '+report.assembly);
  }
  self.SDSSignReview = {review, enforce};
})();
