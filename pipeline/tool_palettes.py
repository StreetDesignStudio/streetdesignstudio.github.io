"""AutoCAD tool palettes for the site's whole block libraries.

Every block of the sign master and of the five marking, signal and survey library drawings becomes a
palette tool with a 64 px picture and its catalog description as the tooltip. Palettes follow the
format of real AutoCAD palette files: a catalog (AcTpCatalog.atc), one palette file per palette, a
groups file (.xpg) and pictures relative to the Palettes folder.

AutoCAD stores an absolute path to the source drawing in every block tool, so the pack is written for
one folder (`folder` in data/reference/tool-palettes.json). The Tool palettes page rewrites that folder
in the browser for anyone who keeps the libraries elsewhere.

Writes, during the site build (after the sign options and previews exist):
  public/<pack>          the libraries and their palettes, one folder to unzip
  public/<palettesOnly>  the palettes alone, used by the page to write them for another folder

Pictures: sign pictures come from the published sign previews; marking, signal and survey pictures are
pinned in data/reference/tool-palette-images.zip (drawn from public/block-previews). Which blocks each
library drawing holds is pinned in data/reference/tool-palette-libraries.json, read from the published
drawings with ODA File Converter:
  python3 pipeline/tool_palettes.py libraries <folder with DXF copies of the five libraries>
  python3 pipeline/tool_palettes.py images
"""
from __future__ import annotations

import io
import json
import re
import sys
import uuid
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

CONFIG = Path('data/reference/tool-palettes.json')
LIBRARIES = Path('data/reference/tool-palette-libraries.json')
IMAGES = Path('data/reference/tool-palette-images.zip')
REV = '24.0.0'
STAMP = '2026-12-16T00:00:00'
STOCK_BLOCK = '{C9AB9290-FC5A-458B-AEB4-BDF9BE6A5E55}'
NS = uuid.UUID('5d0f8a52-41a8-4f0e-9a3c-2b7f1c6e9d41')
SIDE = 64
ZIP_TIME = (2026, 12, 16, 0, 0, 0)


def gid(*parts):
    """Stable GUID: a rebuild keeps every palette and tool id, so AutoCAD treats it as the same pack."""
    return '{' + str(uuid.uuid5(NS, '|'.join(parts))).upper() + '}'


def picture_name(name):
    return re.sub(r'[^A-Za-z0-9()_.-]', '_', name) + '.png'


def natural(name):
    return [int(p) if p.isdigit() else p for p in re.split(r'(\d+)', name)]


TIME = f'<Time createdUniversalDateTime="{STAMP}" modifiedUniversalDateTime="{STAMP}"/>'
DYNAMIC = ('<Overlay><Images option="0"><Image cx="16" cy="16" IsDark="false" resource="IDB_DYNAMIC_BLOCK" '
           'src="AcTcToolsRes.dll"/></Images></Overlay>')
PROPS = ''.join(f'<{p}><BasicPropInfo><PropValue unspecified="TRUE"{a}/></BasicPropInfo></{p}>' for p, a in [
    ('Color', ''), ('Layer', ' valueType="1"'), ('Linetype', ' valueType="1"'), ('LinetypeScale', ' valueType="3" value="0"'),
    ('PlotStyle', ' valueType="1"'), ('LineWeight', ' valueType="2" value="0"'), ('Transparency', ' valueType="1"'),
    ('Textstyle', ' valueType="1"'), ('Dimstyle', ' valueType="1"'), ('Tablestyle', ' valueType="1"')])


def label_tool(palette, text):
    return (f'<Tool Revision="{REV}" option="0"><ItemID idValue="{gid(palette, "label", text)}"/><Properties>'
            f'<ItemName>{escape(text)}</ItemName><Images option="0"/>{TIME}</Properties><ToolType>3</ToolType>'
            '<StockToolRef/><Data/></Tool>')


def separator_tool(palette, n):
    return (f'<Tool Revision="{REV}" option="0"><ItemID idValue="{gid(palette, "separator", str(n))}"/><Properties>'
            f'<Images option="0"/>{TIME}</Properties><ToolType>4</ToolType><StockToolRef/><Data/></Tool>')


def block_tool(palette, name, source, description, dynamic, rotate):
    image = escape('Images\\' + picture_name(name))
    tip = f'<Description>{escape(description)}</Description>' if description else ''
    return (f'<Tool Revision="{REV}" option="0"><ItemID idValue="{gid(palette, "block", name)}"/><Properties>'
            f'<ItemName>{escape(name)}</ItemName><Images option="0"><Image cx="32" cy="32" IsDark="false" src="{image}"/>'
            f'<Image cx="64" cy="64" IsDark="false" src="{image}"/></Images>{DYNAMIC if dynamic else ""}{tip}{TIME}</Properties>'
            f'<Source/><ToolType>1</ToolType><StockToolRef idValue="{STOCK_BLOCK}"/><Data><GeneralProperties>{PROPS}'
            f'</GeneralProperties><Block><BlockType>1</BlockType><BlockTypeEx>{1 if dynamic else 0}</BlockTypeEx>'
            f'<BlockName>{escape(name)}</BlockName><SourceFile>{escape(source)}</SourceFile><InsertAs>1</InsertAs>'
            '<XrefType>0</XrefType><Scale>1</Scale><AuxiliaryScale>NONE</AuxiliaryScale><Rotation>0</Rotation>'
            f'<PromptRotation>{1 if rotate else 0}</PromptRotation><Explode>0</Explode></Block></Data></Tool>')


def palette_file(name, tools):
    return (f'<Palette FileRevision="{REV}" Revision="{REV}" option="0"><ItemID idValue="{gid("palette", name)}"/>'
            f'<Properties><ItemName>{escape(name)}</ItemName><Images option="0"/>{TIME}</Properties><Source/><Tools>'
            + ''.join(tools) + '</Tools></Palette>')


def file_stem(name):
    return re.sub(r'[^A-Za-z0-9-]+', '-', name).strip('-').upper()


def sign_rows(public):
    """Every block of the sign master: name, description, picture, group, in the order of the sign groups."""
    import sign_names
    rows = {}
    for row in json.loads((public / 'data/sign-block-options.json').read_text()):
        rows.setdefault(row['blockName'], row)
    pin = json.loads(Path('data/reference/cad-block-downloads/catalog-master.json').read_text())
    if len(rows) != pin['blocks']:
        raise ValueError(f'Sign palettes list {len(rows)} blocks; the sign master holds {pin["blocks"]}')
    return [dict(name=n, description=r.get('name') if r.get('name') != n else '', preview=r.get('preview', ''),
                 group=sign_names.group(n)) for n, r in sorted(rows.items(), key=lambda kv: natural(kv[0]))]


def plan(public=Path('public')):
    """Palettes as (file stem, palette name, palette group, tools) plus {picture name: (kind, source)}."""
    config = json.loads(CONFIG.read_text())
    folder = config['folder'].rstrip('\\')
    palettes, pictures = [], {}
    signs = config['signs']
    source = folder + '\\' + signs['file']
    rows = sign_rows(public)
    for group, name in signs['palettes'].items():
        members = [r for r in rows if r['group'] == group]
        tools = [block_tool(name, r['name'], source, r['description'], False, signs['rotate']) for r in members]
        for r in members:
            pictures[picture_name(r['name'])] = ('sign', r['preview'])
        palettes.append((file_stem(name), name, signs['group'], tools, len(members)))
    if sum(p[4] for p in palettes) != len(rows):
        raise ValueError('A sign block falls outside the sign palettes')
    held = json.loads(LIBRARIES.read_text())['libraries']
    entities = json.loads((public / 'data/cad-block-entities/index.json').read_text())
    catalog = json.loads(Path('data/reference/design-blocks.json').read_text())
    order = {g: i for c in catalog.values() for i, g in enumerate(c['groups'])}
    for lib in config['libraries']:
        names = held[lib['file']]
        missing = [n for n in names if n not in entities]
        if missing:
            raise ValueError(f'{lib["file"]}: blocks missing from the catalog: {missing[:5]}')
        tools, last, n = [], None, 0
        for name in sorted(names, key=lambda b: (order.get(entities[b]['group'], 99), natural(b))):
            group = entities[name]['group']
            if group != last:
                if last is not None:
                    tools.append(separator_tool(lib['palette'], n))
                    n += 1
                tools.append(label_tool(lib['palette'], group.upper()))
                last = group
            tools.append(block_tool(lib['palette'], name, folder + '\\' + lib['file'], entities[name].get('name', ''),
                                    bool(entities[name].get('dynamic')), lib['rotate']))
            pictures[picture_name(name)] = ('pinned', picture_name(name))
        palettes.append((file_stem(lib['palette']), lib['palette'], lib['group'], tools, len(names)))
    return config, palettes, pictures


def catalog_file(palettes):
    return (f'<Catalog FileRevision="{REV}" Revision="{REV}" option="0"><ItemID idValue="{gid("catalog")}"/><Properties>'
            f'<ItemName>Tool Palettes Window</ItemName><Images option="0"/>{TIME}</Properties><CustomData><Translation status="1"/>'
            '</CustomData><Source/><Tools/><Palettes>'
            + ''.join(f'<Palette Revision="{REV}" option="0"><ItemID idValue="{gid("palette", name)}"/>'
                      f'<Url href="Palettes\\{escape(stem)}.atc"/><Properties><ItemName>{escape(name)}</ItemName>'
                      '<Images option="0"/></Properties><Source/></Palette>' for stem, name, *_ in palettes)
            + '</Palettes><Packages/><Categories/><StockTools/><Catalogs/></Catalog>')


def groups_file(palettes):
    groups = list(dict.fromkeys(p[2] for p in palettes))
    return ('<ToolPaletteGroupExport><ToolPaletteGroups>'
            + ''.join(f'<ToolPaletteGroup><Name>{escape(g)}</Name><CustomData/><ActivePaletteIndex>0</ActivePaletteIndex><Contents>'
                      + ''.join(f'<ToolPalette ID="{gid("palette", p[1])}"/>' for p in palettes if p[2] == g)
                      + '</Contents></ToolPaletteGroup>' for g in groups)
            + '</ToolPaletteGroups></ToolPaletteGroupExport>')


def install_text(config, palettes):
    folder = config['folder'].rstrip('\\')
    files = [config['signs']['file']] + [lib['file'] for lib in config['libraries']]
    lines = ['TOOL PALETTES FOR THE BLOCK LIBRARIES', '',
             f'The palettes open the block libraries from {folder}.', '',
             f'1. Keep the library drawings in {folder}:']
    lines += [f'   {f}' for f in files]
    lines += ['2. In AutoCAD, open Options, Files, Tool Palettes File Locations, and add:',
              f'   {folder}\\TOOL-PALETTES',
              '3. Open the Tool Palettes window (Ctrl+3). Right-click its title bar, Customize Palettes,',
              f'   Import, and pick {config["groupsFile"]} from the TOOL-PALETTES folder.',
              '4. Pick a palette group from the title bar menu. Drag or click a tool to insert its block.', '',
              'Palettes:']
    lines += [f'   {name}: {count:,} blocks' for _, name, _, _, count in palettes]
    lines += ['', 'Check sign sizes in the tool descriptions. Unverified signs require a source check. Pavement markings are true size in feet. Caltrans ES-1 symbols are',
              'drawn at plotted size in inches: set the tool scale to the drawing scale.', '']
    return '\r\n'.join(lines)


def picture(kind, source, public, pinned):
    from PIL import Image
    if kind == 'pinned':
        return pinned.read(source)
    path = public / source.lstrip('/')
    if not path.is_file():
        raise ValueError(f'Sign picture missing: {source}')
    im = Image.open(path).convert('RGB')
    im.thumbnail((SIDE - 4, SIDE - 4), Image.LANCZOS)
    out = Image.new('RGB', (SIDE, SIDE), 'white')
    out.paste(im, ((SIDE - im.width) // 2, (SIDE - im.height) // 2))
    data = io.BytesIO()
    out.quantize(64).save(data, 'PNG')
    return data.getvalue()


def entry(archive, name, data):
    info = zipfile.ZipInfo(name, ZIP_TIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(info, data)


def write_pack(path, top, config, palettes, pictures, public, drawings):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, 'w') as archive, zipfile.ZipFile(IMAGES) as pinned:
        if drawings:
            sources = [(config['signs']['file'], config['signs']['source'])] + [(l['file'], l['source']) for l in config['libraries']]
            for name, source in sources:
                entry(archive, top + name, (public / source).read_bytes())
        entry(archive, top + 'INSTALL.txt', install_text(config, palettes).encode())
        base = top + 'TOOL-PALETTES/'
        entry(archive, base + 'AcTpCatalog.atc', catalog_file(palettes).encode())
        entry(archive, base + config['groupsFile'], groups_file(palettes).encode())
        for stem, name, _, tools, _ in palettes:
            entry(archive, f'{base}Palettes/{stem}.atc', palette_file(name, tools).encode())
        for name, (kind, source) in sorted(pictures.items()):
            entry(archive, f'{base}Palettes/Images/{name}', picture(kind, source, public, pinned))


def build(root=None, public=Path('public')):
    """Write both packs and fill the palette table on the Tool palettes page."""
    config, palettes, pictures = plan(public)
    folder_name = config['folder'].rstrip('\\').split('\\')[-1]
    write_pack(public / config['pack'], folder_name + '/', config, palettes, pictures, public, True)
    write_pack(public / config['palettesOnly'], '', config, palettes, pictures, public, False)
    if root is not None:
        fill_page(root, config, palettes, public)
    return palettes


def _size(n):
    return f'{n / 1048576:.1f} MB' if n >= 1048576 else f'{max(1, round(n / 1024)):,} KB'


def fill_page(root, config, palettes, public):
    from current_catalog import BASE
    page = root / 'cad' / 'tool-palettes.md'
    if not page.is_file():
        return
    text = page.read_text()
    start, end = '<!-- tool-palettes:start -->', '<!-- tool-palettes:end -->'
    if start not in text or end not in text:
        return
    pack = public / config['pack']
    body = [f'<p class="tp-download"><a download="{Path(config["pack"]).name}" href="{BASE}/{config["pack"]}">'
            f'Download the libraries with their palettes (ZIP, {_size(pack.stat().st_size)})</a></p>', '',
            '| Palette | Group | Blocks |', '|---|---|---|']
    body += [f'| {escape(name)} | {escape(group.capitalize())} | {count:,} |' for _, name, group, _, count in palettes]
    a, b = text.index(start) + len(start), text.index(end)
    new = text[:a] + '\n\n' + '\n'.join(body) + '\n\n' + text[b:]
    new = new.replace('{{FOLDER}}', escape(config['folder'].rstrip('\\')))
    if new != text:
        page.write_text(new)


def pin_libraries(folder):
    """Read the five library drawings (DXF copies made with ODA File Converter) and pin their block names."""
    import ezdxf
    config = json.loads(CONFIG.read_text())
    catalog = json.loads(Path('data/reference/design-blocks.json').read_text())
    codes = {b['code'] for c in catalog.values() for b in c['blocks']}
    out = {}
    for lib in config['libraries']:
        doc = ezdxf.readfile(Path(folder) / (Path(lib['file']).stem + '.dxf'))
        out[lib['file']] = sorted(n for n in dict.fromkeys(e.dxf.name for e in doc.modelspace().query('INSERT')) if n in codes)
    LIBRARIES.write_text(json.dumps({'note': 'Block names placed in each published library drawing, read with ODA File '
                                     'Converter. Rebuild with pipeline/tool_palettes.py libraries after any library change.',
                                     'libraries': out}, indent=1) + '\n')


def pin_images(public=Path('public')):
    """Draw a 64 px picture of every marking, signal and survey block from its published preview (needs rsvg-convert)."""
    import subprocess
    from PIL import Image
    entities = json.loads((public / 'data/cad-block-entities/index.json').read_text())
    names = sorted({n for v in json.loads(LIBRARIES.read_text())['libraries'].values() for n in v})
    with zipfile.ZipFile(IMAGES, 'w') as archive:
        for name in names:
            raw = subprocess.run(['rsvg-convert', '-w', '256', '-h', '256', '--keep-aspect-ratio', '-b', 'white',
                                  str(public / entities[name]['preview'])], capture_output=True, check=True).stdout
            im = Image.open(io.BytesIO(raw)).convert('RGB')
            im.thumbnail((SIDE - 4, SIDE - 4), Image.LANCZOS)
            out = Image.new('RGB', (SIDE, SIDE), 'white')
            out.paste(im, ((SIDE - im.width) // 2, (SIDE - im.height) // 2))
            data = io.BytesIO()
            out.save(data, 'PNG')
            info = zipfile.ZipInfo(picture_name(name), ZIP_TIME)
            archive.writestr(info, data.getvalue())


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).parent))
    command = sys.argv[1] if len(sys.argv) > 1 else 'build'
    if command == 'libraries':
        pin_libraries(sys.argv[2])
    elif command == 'images':
        pin_images()
    else:
        for _, name, group, _, count in build():
            print(f'{group:22} {name:36} {count:5}')
