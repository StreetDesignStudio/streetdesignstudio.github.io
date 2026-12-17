// Enhance the published AutoCAD pack in place. All names, counts, paths and
// thumbnail bytes come from the same table and archive used for installation.
(() => {
  if (!/^\/cad\/tool-palettes\/(index\.html)?$/.test(location.pathname)) return;
  function init() {
    const article = document.querySelector('main .sl-markdown-content');
    if (!article || article.querySelector('#sds-palette')) return;
    const find = s => article.querySelector(s);
    const pack = find('.tp-download a[download]');
    const folder = find('form[data-tool-palettes]');
    const table = find('.tp-download + table');
    const steps = find('#setup + ol');
    const units = find('#setup + ol + p');
    const sheets = article.querySelectorAll('.block-catalog a[download]');
    if (!pack || !folder || !steps || !units || !table?.tBodies.length || sheets.length !== 2) return;

    const palettes = Array.from(table.tBodies[0].rows, row => {
      const [name, group, count] = Array.from(row.cells, c => c.textContent.trim());
      const title = name.replace(/^\S+ /, '');
      const short = {'Temporary traffic control':'TTC', 'Guide and route markers':'Guide',
        'Object markers':'Objects', 'Caltrans ES-1 symbols':'Caltrans ES-1'}[title] || title;
      return {name, group, title, short, count: Number(count.replace(/,/g, ''))};
    });
    if (!palettes.length || palettes.some(p => !p.count)) return;
    const groups = [...new Set(palettes.map(p => p.group))];
    const total = palettes.reduce((sum, p) => sum + p.count, 0);
    const num = n => n.toLocaleString('en-US');
    const size = pack.textContent.match(/[\d.,]+ [KM]B/)?.[0];
    const view = document.createElement('div');
    view.id = 'sds-palette';
    view.className = 'not-content';
    view.innerHTML = `
      <div class="tp-intro">
        <p>Browse ${num(total)} blocks in ${palettes.length} AutoCAD palettes. Install all six DWG libraries or build a palette from selected blocks.</p>
        <div class="tp-actions"><a href="/signs/cad/?palette=1">Build a custom palette</a></div>
      </div>
      <div class="tp-layout">
        <section class="tp-preview" aria-label="Tool Palettes preview">
          <div class="tp-search">
            <select aria-label="Palette group"></select>
            <input type="search" aria-label="Search all palettes" placeholder="Search all palettes" autocomplete="off" spellcheck="false">
          </div>
          <div class="tp-panel">
            <div class="tp-rail" aria-hidden="true"><span></span></div>
            <div class="tp-screen">
              <div class="tp-counter" role="status">Loading palette preview…</div>
              <div class="tp-tools" tabindex="0" role="listbox" aria-label="Block tools"></div>
            </div>
            <div class="tp-tabs" role="group" aria-label="Palettes"></div>
          </div>
          <div class="tp-detail" aria-live="polite"></div>
          <div class="tp-properties" hidden>
            <dl>
              <div><dt>Block type</dt><dd data-kind></dd></div>
              <div><dt>Rotation</dt><dd data-rotation></dd></div>
              <div><dt>Tool scale</dt><dd data-scale></dd></div>
              <div><dt>Layer</dt><dd data-layer></dd></div>
            </dl>
            <div class="tp-source">
              <div><strong>Source drawing</strong><span data-path></span></div>
              <button type="button" data-copy>Copy path</button>
            </div>
            <small role="status" data-copy-status></small>
          </div>
        </section>
        <div class="tp-guide">
          <section><h2 id="setup">Install in AutoCAD</h2>
            <ol class="tp-steps"><li>Extract the full ZIP to <code></code>. Keep the DWGs and the <code>TOOL-PALETTES</code> folder together. <a href="#folder">Using a different folder?</a></li></ol>
            <details><summary>Drawing units and scale</summary></details>
          </section>
          <section><h2 id="folder">Use a different folder</h2>
            <p>Use the six DWGs from this release. Replace older copies before changing the folder. Enter its path and extract the new palettes there. This ZIP contains only the palettes.</p>
          </section>
          <section><h2>Block catalog</h2>
            <p>Look up each block’s description, palette and source drawing.</p>
            <div class="tp-actions"></div>
            <details><summary>All ${palettes.length} palettes and block counts</summary></details>
          </section>
        </div>
      </div>`;
    const $ = s => view.querySelector(s);
    $('.tp-intro').id = 'download';
    pack.textContent = 'Download full ZIP' + (size ? ' · ' + size : '');
    $('.tp-actions').prepend(pack);
    $('.tp-steps code').textContent = folder.dataset.folder.split('\\').slice(0,-1).join('\\');
    $('.tp-steps').append(...steps.children);
    $('.tp-guide details').append(units);
    $('#folder').parentElement.append(folder);
    sheets.forEach((link,i) => {
      link.textContent = i ? 'Download CSV' : 'Download Excel';
      $('.tp-guide .tp-actions').append(link);
    });
    $('.tp-guide section:last-child details').append(table);
    // Keep the existing form nodes (including listeners), script tags, and shell navigation.
    const lead = find('.landing-lede');
    if (lead) lead.before(view); else article.prepend(view);
    for (const el of article.querySelectorAll(':scope > h2:is(#download,#folder,#setup), :scope > p.landing-lede, :scope > .tp-download, :scope > .block-catalog, :scope > h2:is(#download,#folder) + p')) el.remove();
    if (['#download','#setup','#folder'].includes(location.hash)) {
      requestAnimationFrame(() => $(location.hash)?.scrollIntoView());
    }

    const select = $('.tp-search select');
    const search = $('.tp-search input');
    const list = $('.tp-tools');
    const tabs = $('.tp-tabs');
    const info = $('.tp-detail');
    const properties = $('.tp-properties');
    const directory = folder.querySelector('input[name=folder]');
    const pathText = $('[data-path]');
    const copy = $('[data-copy]');
    const copyStatus = $('[data-copy-status]');
    const counter = $('.tp-counter');
    const rail = $('.tp-rail span');
    for (const group of groups) select.add(new Option(group, group));
    let current = palettes[0], tools = [], matches = [], selected = -1, files;
    const urls = new Map();
    const normal = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    function updatePath() {
      const tool = matches[selected];
      if (!tool) return;
      // Match the prefix replacement in tool-palettes.js, including UNC shares.
      const base = folder.dataset.folder;
      const path = (directory.value || base).trim().replace(/[\\/]+$/, '').replace(/\//g, '\\');
      const valid = /^([A-Za-z]:|\\\\[^\\]+\\[^\\]+)(\\[^\\<>:"|?*]+)*$/.test(path);
      copy.disabled = !valid;
      copyStatus.textContent = '';
      pathText.textContent = valid ? tool.source.replace(base + '\\', () => path + '\\')
        : 'Enter a drive or shared folder path.';
    }
    directory.addEventListener('input', updatePath);
    copy.addEventListener('click', async () => {
      const value = pathText.textContent;
      try {
        await navigator.clipboard.writeText(value);
        if (value === pathText.textContent) copyStatus.textContent = 'Path copied.';
      } catch {
        if (value !== pathText.textContent) return;
        window.getSelection()?.selectAllChildren(pathText);
        copyStatus.textContent = 'Path selected. Press Ctrl+C to copy.';
      }
    });
    function icon(tool) {
      if (!urls.has(tool.image)) urls.set(tool.image,
        URL.createObjectURL(new Blob([files[tool.image]], {type:'image/png'})));
      return urls.get(tool.image);
    }
    function pick(index, reveal) {
      const row = list.children[index];
      if (!row || !matches[index]) return;
      list.children[selected]?.setAttribute('aria-selected','false');
      selected = index;
      const tool = matches[index];
      row.setAttribute('aria-selected','true');
      list.setAttribute('aria-activedescendant',row.id);
      if (reveal) {
        const rect = row.getBoundingClientRect(), frame = list.getBoundingClientRect();
        if (rect.top < frame.top) list.scrollTop -= frame.top - rect.top;
        if (rect.bottom > frame.bottom) list.scrollTop += rect.bottom - frame.bottom;
      }
      const img = new Image(64,64);
      img.src = icon(tool);
      img.alt = '';
      const meta = document.createElement('div');
      const code = document.createElement('strong'), source = document.createElement('small');
      code.textContent = tool.name;
      source.textContent = tool.palette.title;
      meta.append(code, tool.desc, source);
      if (tool.palette.name.startsWith('SIGNS ')) {
        const link = document.createElement('a');
        link.href = '/signs/cad/?palette=1&q=' + encodeURIComponent(tool.name);
        link.textContent = 'Find in custom palette';
        meta.append(link);
      }
      info.replaceChildren(img, meta);
      $('[data-kind]').textContent = tool.kind;
      $('[data-rotation]').textContent = tool.rotation;
      $('[data-scale]').textContent = tool.scale;
      $('[data-layer]').textContent = tool.layer;
      properties.hidden = false;
      updatePath();
    }
    function appendRows(end) {
      const frag = document.createDocumentFragment();
      for (let i = list.children.length; i < Math.min(end, matches.length); i++) {
        const tool = matches[i], row = document.createElement('div'), img = new Image(34,34);
        row.id = 'tp-row-' + i;
        row.setAttribute('role','option');
        row.setAttribute('aria-selected','false');
        row.setAttribute('aria-posinset',i+1);
        row.setAttribute('aria-setsize',matches.length);
        row.title = [tool.desc, tool.kind, tool.rotation].filter(Boolean).join(' · ');
        if (tool.kind === 'Dynamic') {
          row.classList.add('tp-dynamic');
          row.setAttribute('aria-label', tool.name + ', dynamic block');
        }
        img.loading = 'lazy';
        img.alt = '';
        img.src = icon(tool);
        const label = document.createElement('span');
        label.textContent = tool.name;
        row.append(img, label);
        frag.append(row);
      }
      list.append(frag);
    }
    function render() {
      const query = search.value.toLowerCase().trim().split(/\s+/).map(normal).filter(Boolean);
      matches = tools.filter(tool => query.length ? query.every(word => tool.key.includes(word)) : tool.palette === current);
      if (query.length) {
        const target = normal(search.value);
        const rank = tool => tool.code === target ? 0 : tool.code.startsWith(target) ? 1 : 2;
        matches.sort((a,b) => rank(a) - rank(b));
      }
      selected = -1;
      list.replaceChildren();
      list.removeAttribute('aria-activedescendant');
      list.scrollTop = 0;
      rail.textContent = 'TOOL PALETTES - ' + (query.length ? 'SEARCH' : current.group.toUpperCase());
      counter.textContent = (query.length ? 'All palettes' : current.title) + '  ·  ' + num(matches.length) + (matches.length === 1 ? ' block' : ' blocks');
      for (const button of tabs.children) button.setAttribute('aria-pressed', !query.length && button.title === current.title);
      $('.tp-panel').classList.toggle('tp-empty', !matches.length);
      if (!matches.length) {
        properties.hidden = true;
        counter.textContent = 'No matches. Try another code or keyword.';
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Clear search';
        reset.onclick = () => { search.value = ''; render(); search.focus(); };
        info.replaceChildren(reset);
        if (!/^(?:PM-|CT-|SG-|SV-)/i.test(search.value.trim())) {
          const link = document.createElement('a');
          link.href = '/signs/cad/?' + new URLSearchParams({palette:'1', q:search.value.trim()});
          link.textContent = 'Find signs in custom palette';
          info.append(link);
        }
        return;
      }
      appendRows(50);
      pick(0);
    }
    function groupTabs() {
      const group = palettes.filter(p => p.group === select.value);
      current = group[0];
      search.value = '';
      tabs.replaceChildren();
      for (const item of group) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = item.short;
        button.title = item.title;
        button.setAttribute('aria-label', item.title);
        button.addEventListener('click', () => {
          current = item;
          search.value = '';
          render();
        });
        tabs.append(button);
      }
      render();
    }
    select.addEventListener('change',groupTabs);
    search.addEventListener('input',render);
    list.addEventListener('scroll', () => {
      if (list.scrollHeight - list.clientHeight - list.scrollTop < 200) appendRows(list.children.length + 50);
    });
    list.addEventListener('click', event => {
      const row = event.target.closest('[role=option]');
      if (row) pick(Number(row.getAttribute('aria-posinset')) - 1);
    });
    list.addEventListener('keydown', event => {
      const at = {ArrowDown:selected+1, ArrowUp:selected-1, Home:0, End:matches.length-1,
        PageDown:selected+8, PageUp:selected-8}[event.key];
      if (typeof at !== 'number' || !matches.length) return;
      event.preventDefault();
      if (at >= list.children.length) appendRows(at+1);
      pick(Math.max(0, Math.min(at, matches.length - 1)), true);
    });

    async function load() {
      $('.tp-panel').classList.remove('tp-failed');
      select.disabled = search.disabled = true;
      counter.textContent = 'Loading palette preview…';
      info.replaceChildren();
      properties.hidden = true;
      try {
        const response = await fetch(folder.dataset.source);
        if (!response.ok) throw new Error('Archive unavailable');
        files = window.fflate.unzipSync(new Uint8Array(await response.arrayBuffer()));
        const decoder = new TextDecoder(), parser = new DOMParser();
        const byName = new Map();
        for (const [path, data] of Object.entries(files)) {
          if (!/\/Palettes\/[^/]+\.atc$/i.test(path)) continue;
          const xml = parser.parseFromString(decoder.decode(data), 'application/xml');
          const name = xml.documentElement.querySelector(':scope > Properties > ItemName')?.textContent;
          const palette = palettes.find(item => item.name === name);
          if (!palette) continue;
          const items = [];
          for (const node of xml.querySelectorAll('Tool')) {
            const get = tag => node.getElementsByTagName(tag)[0]?.textContent || '';
            const name = get('BlockName');
            if (!name) continue;
            const desc = get('Description'), source = get('SourceFile');
            if (!source.startsWith(folder.dataset.folder + '\\')) throw new Error('Unexpected source path');
            const kind = ({0:'Static',1:'Dynamic'})[get('BlockTypeEx')] || 'Unspecified';
            const rotation = get('PromptRotation') === '1' ? 'Prompt on insert'
              : get('Rotation') === '0' ? 'Fixed at 0°' : 'See tool settings';
            const scale = get('Scale') || 'Unspecified';
            const layerProp = node.querySelector('GeneralProperties > Layer > BasicPropInfo > PropValue');
            const layer = layerProp?.getAttribute('unspecified') === 'TRUE' ? 'Current'
              : layerProp?.getAttribute('value') || 'Unspecified';
            const image = path.slice(0,path.lastIndexOf('/')+1) + node.querySelector('Images > Image').getAttribute('src').replaceAll('\\','/');
            if (!files[image]) throw new Error('Image missing');
            // Keep marking IDs searchable, but display the human description in the preview.
            const marking = palette.name.startsWith('MARKINGS ');
            const [label, detail = ''] = marking ? desc
              .replace(/Caltrans Std\. Plan A24[A-Z](?: Type [IVX]+)?/g, 'Caltrans')
              .replace(/ from Caltrans A24[A-Z] words, /, '; ')
              .split(/\s*(?:\u00b7|;)\s*([\s\S]*)/, 2) : [name, desc];
            items.push({name:label || palette.title, source, desc:detail, image, palette, kind, rotation, scale, layer, code: normal(name),
              key: [name, desc, palette.name, palette.group, source.split('\\').pop()].map(normal).join(' ')});
          }
          if (items.length !== palette.count) throw new Error('Palette count mismatch');
          byName.set(name,items);
          await new Promise(resolve => setTimeout(resolve,0));
        }
        if (byName.size !== palettes.length) throw new Error('Incomplete palettes');
        tools = palettes.flatMap(p => byName.get(p.name));
        groupTabs();
        select.disabled = search.disabled = false;
      } catch {
        counter.textContent = 'Preview unavailable';
        $('.tp-panel').classList.add('tp-failed');
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Retry preview';
        retry.onclick = load;
        info.replaceChildren('Use the block catalog or try again.', retry);
      }
    }
    load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init);
  else init();
})();
