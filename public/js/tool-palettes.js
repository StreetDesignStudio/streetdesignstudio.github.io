// Tool palettes page: writes the palettes for the folder a designer keeps the block libraries in.
// AutoCAD stores an absolute source path in every block tool, so the folder is written into each palette file.
(() => {
  const form = document.querySelector('[data-tool-palettes]');
  if (!form) return;
  const status = form.querySelector('[data-tp-status]');
  const input = form.querySelector('input[name=folder]');
  const fallback = form.dataset.folder;
  const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const clean = s => s.trim().replace(/[\\/]+$/, '').replace(/\//g, '\\');
  const valid = s => /^([A-Za-z]:|\\\\[^\\]+\\[^\\]+)(\\[^\\<>:"|?*]+)*$/.test(s);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const folder = clean(input.value || fallback);
    if (!valid(folder)) {
      status.textContent = 'Type a Windows folder such as C:\\CAD\\BLOCK-LIBRARIES or \\\\server\\share\\CAD.';
      return;
    }
    status.textContent = 'Writing the palettes…';
    try {
      const response = await fetch(form.dataset.source);
      if (!response.ok) throw new Error('The palette files could not be loaded.');
      const files = fflate.unzipSync(new Uint8Array(await response.arrayBuffer()));
      const decoder = new TextDecoder(), encoder = new TextEncoder();
      const out = {};
      for (const [name, data] of Object.entries(files)) {
        if (/\.atc$|\.xpg$/i.test(name)) {
          out[name] = encoder.encode(decoder.decode(data).split(xml(fallback) + '\\').join(xml(folder) + '\\'));
        } else if (/\.txt$/i.test(name)) {
          out[name] = encoder.encode(decoder.decode(data).split(fallback).join(folder));
        } else {
          out[name] = data;
        }
      }
      const blob = new Blob([fflate.zipSync(out, {level: 6})], {type: 'application/zip'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'TOOL-PALETTES.zip';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      status.textContent = `Palettes written for ${folder}. Unzip it into ${folder}, beside the library drawings.`;
    } catch (error) {
      status.textContent = error.message || 'The palettes could not be written.';
    }
  });
})();
