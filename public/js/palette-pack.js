'use strict';
// AutoCAD tool palette for a library built in the block cart: one palette, a label per block group, one
// tool per block with its picture and description. Same file format as the whole-library palettes
// (pipeline/tool_palettes.py): catalog AcTpCatalog.atc, the palette .atc, a groups .xpg and 64 px PNGs.
// AutoCAD keeps the full path of the source drawing in each tool, so the palette is written for the
// folder the user types. Static blocks come from the combined library drawing; dynamic blocks from their
// original drawing in individual\, so their grips work.
(() => {
  const REV = '24.0.0', STAMP = '2026-12-16T00:00:00', STOCK = '{C9AB9290-FC5A-458B-AEB4-BDF9BE6A5E55}';
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const TIME = `<Time createdUniversalDateTime="${STAMP}" modifiedUniversalDateTime="${STAMP}"/>`;
  const DYNAMIC = '<Overlay><Images option="0"><Image cx="16" cy="16" IsDark="false" resource="IDB_DYNAMIC_BLOCK" src="AcTcToolsRes.dll"/></Images></Overlay>';
  const PROPS = [['Color', ''], ['Layer', ' valueType="1"'], ['Linetype', ' valueType="1"'], ['LinetypeScale', ' valueType="3" value="0"'],
    ['PlotStyle', ' valueType="1"'], ['LineWeight', ' valueType="2" value="0"'], ['Transparency', ' valueType="1"'],
    ['Textstyle', ' valueType="1"'], ['Dimstyle', ' valueType="1"'], ['Tablestyle', ' valueType="1"']]
    .map(([p, a]) => `<${p}><BasicPropInfo><PropValue unspecified="TRUE"${a}/></BasicPropInfo></${p}>`).join('');

  // Stable GUID from text (name-based, SHA-1), so a rebuilt palette keeps its ids.
  async function gid(...parts) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode('sds-palette|' + parts.join('|'))));
    hash[6] = (hash[6] & 0x0f) | 0x50; hash[8] = (hash[8] & 0x3f) | 0x80;
    const h = Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}}`;
  }
  const picture = name => name.replace(/[^A-Za-z0-9()_.-]/g, '_') + '.png';

  // Windows folder: drive (C:\...) or network share (\\server\share\...), no characters Windows forbids.
  function folderOk(folder) {
    const f = String(folder || '').trim().replace(/[\\/]+$/, '');
    return /^(?:[A-Za-z]:\\|\\\\[^\\/:*?"<>|]+\\[^\\/:*?"<>|]+)(?:[^/:*?"<>|]*)$/.test(f.replace(/\//g, '\\')) ? f.replace(/\//g, '\\') : null;
  }

  async function tool(palette, b, source, rotate, file) {
    const image = file && esc('Images\\' + file), tip = b.description ? `<Description>${esc(b.description)}</Description>` : '';
    const icons = !image ? '<Images option="0"/>' :
      '<Images option="0"><Image cx="32" cy="32" IsDark="false" src="' + image + '"/>' +
      '<Image cx="64" cy="64" IsDark="false" src="' + image + '"/></Images>';
    return `<Tool Revision="${REV}" option="0"><ItemID idValue="${await gid(palette, 'block', b.name)}"/><Properties>` +
      `<ItemName>${esc(b.label || b.name)}</ItemName>${icons}${b.dynamic ? DYNAMIC : ''}${tip}${TIME}</Properties>` +
      `<Source/><ToolType>1</ToolType><StockToolRef idValue="${STOCK}"/><Data><GeneralProperties>${PROPS}</GeneralProperties>` +
      `<Block><BlockType>1</BlockType><BlockTypeEx>${b.dynamic ? 1 : 0}</BlockTypeEx><BlockName>${esc(b.name)}</BlockName>` +
      `<SourceFile>${esc(source)}</SourceFile><InsertAs>1</InsertAs><XrefType>0</XrefType><Scale>${+(b.scale || 1).toFixed(6)}</Scale>` +
      `<AuxiliaryScale>NONE</AuxiliaryScale><Rotation>0</Rotation><PromptRotation>${rotate ? 1 : 0}</PromptRotation><Explode>0</Explode></Block></Data></Tool>`;
  }

  // files: the cart ZIP's file map, extended in place. list: blocks as the cart worker composed them.
  async function add(files, list, {stem, folder, title, images = {}}) {
    const root = folderOk(folder);
    if (!root) throw Error('Type the library folder as a Windows path, such as C:\\CAD\\' + stem + '.');
    const name = (title || stem).trim().slice(0, 60) || stem;
    const tools = [], missing = [], pictures = new Map(), used = new Set();
    let last = null, n = 0;
    for (const b of list) {
      if (b.group !== last) {
        if (last !== null) tools.push(`<Tool Revision="${REV}" option="0"><ItemID idValue="${await gid(name, 'separator', n++)}"/><Properties><Images option="0"/>${TIME}</Properties><ToolType>4</ToolType><StockToolRef/><Data/></Tool>`);
        tools.push(`<Tool Revision="${REV}" option="0"><ItemID idValue="${await gid(name, 'label', b.group)}"/><Properties><ItemName>${esc(String(b.group).toUpperCase())}</ItemName><Images option="0"/>${TIME}</Properties><ToolType>3</ToolType><StockToolRef/><Data/></Tool>`);
        last = b.group;
      }
      const source = (b.dynamic || b.original) && b.file ? root + '\\individual\\' + b.file.replace(/\//g, '\\') : root + '\\' + stem + '.dwg';
      // Keep the tool usable when a thumbnail is unavailable. Never point
      // AutoCAD at a nonexistent image or another variant's sanitized name.
      let file;
      if (Object.hasOwn(images, b.name) && images[b.name]?.byteLength) {
        file = picture(b.name);
        for (let i = 2; used.has(file.toLowerCase()); i++) file = picture(b.name + '-' + i);
        used.add(file.toLowerCase());
        pictures.set(file, images[b.name]);
      } else missing.push(b.name);
      tools.push(await tool(name, b, source, b.layer !== 'P-SIGN', file));
    }
    const pid = await gid('palette', name), base = 'TOOL-PALETTES/';
    const enc = s => new TextEncoder().encode(s);
    files[base + 'Palettes/' + stem + '.atc'] = enc(`<Palette FileRevision="${REV}" Revision="${REV}" option="0"><ItemID idValue="${pid}"/>` +
      `<Properties><ItemName>${esc(name)}</ItemName><Images option="0"/>${TIME}</Properties><Source/><Tools>${tools.join('')}</Tools></Palette>`);
    files[base + 'AcTpCatalog.atc'] = enc(`<Catalog FileRevision="${REV}" Revision="${REV}" option="0"><ItemID idValue="${await gid('catalog', stem)}"/>` +
      `<Properties><ItemName>Tool Palettes Window</ItemName><Images option="0"/>${TIME}</Properties><CustomData><Translation status="1"/></CustomData>` +
      `<Source/><Tools/><Palettes><Palette Revision="${REV}" option="0"><ItemID idValue="${pid}"/><Url href="Palettes\\${esc(stem)}.atc"/>` +
      `<Properties><ItemName>${esc(name)}</ItemName><Images option="0"/></Properties><Source/></Palette></Palettes><Packages/><Categories/><StockTools/><Catalogs/></Catalog>`);
    files[base + stem + '-GROUP.xpg'] = enc(`<ToolPaletteGroupExport><ToolPaletteGroups><ToolPaletteGroup><Name>${esc(name)}</Name><CustomData/>` +
      `<ActivePaletteIndex>0</ActivePaletteIndex><Contents><ToolPalette ID="${pid}"/></Contents></ToolPaletteGroup></ToolPaletteGroups></ToolPaletteGroupExport>`);
    for (const [file, png] of pictures) files[base + 'Palettes/Images/' + file] = png;
    return {folder: root, tools: list.length, missing, text:
      `Tool palette: ${name} (${list.length} blocks), written for ${root}.\r\n` +
      (missing.length ? 'Tools without pictures: ' + missing.join(', ') + '. Download again to retry pictures.\r\n' : '') +
      `1. Unzip this folder to ${root}.\r\n` +
      `2. In AutoCAD, open Options, Files, Tool Palettes File Locations, and add ${root}\\TOOL-PALETTES.\r\n` +
      `3. Open the Tool Palettes window (Ctrl+3), right-click its title bar, Customize Palettes, Import, and pick ${stem}-GROUP.xpg.\r\n` +
      'Static blocks insert from the library drawing; dynamic blocks and signs insert from their original drawing in individual\\.\r\n'};
  }

  self.SSSPalettePack = {add, folderOk, picture};
})();
