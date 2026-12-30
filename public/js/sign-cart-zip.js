// The chart and sign pages only load the ZIP library after a download request.
(() => {
  const workerURL = new URL('sign-cart-worker.js', document.currentScript.src);
  workerURL.searchParams.set('v', '5162e164ee27');
  // Legacy 'dwg' still means ZIP for cached callers. 'native-dwg' is the drawing itself.
  window.SSSBuildSignZip = (records, onProgress, groups, layout = {}, kind = 'zip') => new Promise((resolve, reject) => {
    if (!Array.isArray(records) || !records.length) {
      reject(new Error('Select at least one sign.'));
      return;
    }
    const worker = new Worker(workerURL);
    const cleanup = () => { clearTimeout(timer); worker.terminate(); };
    const fail = message => { cleanup(); reject(new Error(message)); };
    const timer = setTimeout(() => fail('The download took too long. Try again with fewer signs.'), 180000);
    worker.onerror = () => fail('The download could not be prepared. Please try again.');
    worker.onmessageerror = () => fail('The completed download could not be read. Please try again.');
    worker.onmessage = ({data}) => {
      if (data.error) { fail(data.error); return; }
      if (data.buffer) {
        cleanup();
        resolve(new Blob([data.buffer], {type:kind === 'review' ? 'application/json' : kind === 'pdf' ? 'application/pdf' : kind === 'native-dwg' ? 'application/acad' : 'application/zip'}));
      } else {
        onProgress?.(data.completed, data.total);
      }
    };
    const selected = records.map(({id, code, blockName, file, bytes, sha256, downloadUrl}) => ({id, code, blockName, file, bytes, sha256, downloadUrl}));
    const sheets = (groups || [{label:'SIGN LEGEND', records}]).map(group => ({
      label:group.label, ids:group.records.map(record => typeof record === 'string' ? record : record.id),
    }));
    const here = new URL(window.location?.href || workerURL.href);
    const area = (here.searchParams.get('area') || here.searchParams.get('state') ||
      (here.pathname === '/engineering/' ? here.searchParams.get('check')?.slice(0,2) : '') || '').toUpperCase();
    const areas = [...(groups || []).flatMap(g => g.issuerAreas || []), layout.issuerArea, area]
      .filter(a => ['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC'].includes(a));
    worker.postMessage({records:selected, sheets, layout, kind, areas});
  });
})();
