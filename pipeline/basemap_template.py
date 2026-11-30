"""Build the existing-conditions base map template: public/downloads/cad-tools/BASEMAP-EXISTING.dwt.

    python3 pipeline/basemap_template.py MARKING_DWG_DIR [--libredwg DIR] [--libdxfrw DWG2DXF]

MARKING_DWG_DIR is the built marking blocks folder (public/downloads/markings/cad after a site build).
The template holds the sheet template's layers plus the base map layers from data/reference/basemap/layer-map.json,
the striping line types, ROMANS text, the SSS_BASEMAP application for source and confidence tags, and the static
legend blocks (arrows, words, symbols) on layer 0 ByBlock. Feet, zero elevation, LTSCALE 1, PLINEGEN on.
AutoCAD 2000; both DWG readers must read it back with every block before it is written.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import ezdxf
from ezdxf.addons import Importer

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/downloads/cad-tools/BASEMAP-EXISTING.dwt'
LAYER_MAP = json.loads((ROOT / 'data/reference/basemap/layer-map.json').read_text())
LIN = ROOT / 'public/downloads/cad-tools/STRIPING-PLAN.lin'
# the sheet template's standard layers, so a base map drops straight into a plan sheet
SHEET_LAYERS = [('P-PMARK', 7), ('P-PMARK-TEXT', 7), ('P-STRP', 7), ('P-SIGN', 7), ('P-SIGNAL', 7), ('E-PMARK', 8),
                ('E-STRP', 8), ('E-SIGN', 8), ('E-SIGNAL', 8), ('E-SITE', 8), ('R-PMARK', 1), ('R-SIGN', 1),
                ('R-SIGNAL', 1), ('A-SIGNAL', 30)]
# static legends a striping base map places; crosswalk details, green panels and dynamic blocks are drawn or come later
LEGEND = re.compile(r'^(CT-A24[ABCDE]-.*|PM-(BIKE-ARROW|BIKE-SYMBOL|BUS-ONLY|KEEP-CLEAR|WAIT-HERE|YIELD-LINE-TRIANGLE))$')


def linetypes(doc):
    name = None
    for line in LIN.read_text().splitlines():
        if line.startswith('*'):
            name, _, description = line[1:].partition(',')
        elif line.startswith('A,') and name:
            pattern = [float(v) for v in line[2:].split(',')]
            doc.linetypes.add(name, pattern=[sum(abs(v) for v in pattern), *pattern], description=description)
            name = None


def build(marking_dir, libredwg, libdxfrw):
    doc = ezdxf.new('R2000', setup=False)
    for var, value in (('$INSUNITS', 2), ('$MEASUREMENT', 0), ('$LUNITS', 2), ('$LUPREC', 2), ('$LTSCALE', 1.0),
                       ('$PSLTSCALE', 0), ('$ELEVATION', 0.0), ('$THICKNESS', 0.0), ('$PLINEGEN', 1)):
        doc.header[var] = value
    doc.appids.add('SSS_BASEMAP')
    if 'Standard' not in doc.dimstyles:
        doc.dimstyles.new('Standard')
    doc.header['$DIMSTYLE'] = 'Standard'                       # header references must resolve
    linetypes(doc)
    doc.styles.add('ROMANS', font='romans.shx')
    for name, color in SHEET_LAYERS:
        doc.layers.add(name, color=color)
    for spec in LAYER_MAP['types'].values():
        if spec['layer'] in doc.layers:
            continue
        layer = doc.layers.add(spec['layer'], color=spec['color'],
                               linetype=spec['linetype'] if spec['linetype'] in doc.linetypes else 'Continuous')
        if not spec['plot']:
            layer.dxf.plot = 0
    tmp = Path(tempfile.mkdtemp())
    names = []
    for dwg in sorted(Path(marking_dir).glob('*.dwg')):
        if not LEGEND.match(dwg.stem):
            continue
        dxf = tmp / (dwg.stem + '.dxf')
        subprocess.run([str(Path(libredwg) / 'dwg2dxf'), '-y', str(dwg), '-o', str(dxf)], check=True, capture_output=True)
        source = ezdxf.readfile(dxf)
        if dwg.stem not in source.blocks:
            continue
        importer = Importer(source, doc)
        importer.import_block(dwg.stem, rename=False)
        importer.finalize()
        names.append(dwg.stem)
    if not names:
        sys.exit(f'No legend blocks found in {marking_dir}')
    doc.audit()
    dxf = tmp / 'BASEMAP-EXISTING.dxf'
    doc.saveas(dxf)
    dwg = tmp / 'BASEMAP-EXISTING.dwg'
    if shutil.which('ODAFileConverter'):
        # ODA keeps the layer no-plot setting, which LibreDWG's encoder drops
        out = tmp / 'oda'
        out.mkdir()
        cmd = ['ODAFileConverter', str(tmp), str(out), 'ACAD2000', 'DWG', '0', '1', 'BASEMAP-EXISTING.dxf']
        if shutil.which('xvfb-run'):
            cmd = ['xvfb-run', '-a'] + cmd
        subprocess.run(cmd, check=True, capture_output=True, timeout=600)
        shutil.move(out / 'BASEMAP-EXISTING.dwg', dwg)
    else:
        run = subprocess.run([str(Path(libredwg) / 'dxf2dwg'), '-y', '--as', 'r2000', str(dxf), '-o', str(dwg)],
                             capture_output=True, text=True)
        if run.returncode or 'Warning' in run.stderr:
            sys.exit(f'dxf2dwg: {run.stderr[-400:]}')
    if dwg.read_bytes()[:6] != b'AC1015':
        sys.exit('The template is not an AutoCAD 2000 drawing')
    # both readers must see every layer and block
    for reader in ('libredwg', 'libdxfrw'):
        back = tmp / f'back-{reader}.dxf'
        cmd = ([str(Path(libredwg) / 'dwg2dxf'), '-y', str(dwg), '-o', str(back)] if reader == 'libredwg'
               else [libdxfrw, str(dwg), '-o', str(back), '-v2000', '-y'])
        subprocess.run(cmd, check=True, capture_output=True)
        read = ezdxf.readfile(back)
        missing = [n for n in names if n not in read.blocks]
        layers = [s['layer'] for s in LAYER_MAP['types'].values() if s['layer'] not in read.layers]
        if missing or layers:
            sys.exit(f'{reader} read-back is missing blocks {missing[:5]} or layers {layers}')
        noplot = [s['layer'] for s in LAYER_MAP['types'].values() if not s['plot']]
        if any(read.layers.get(n).dxf.plot != 0 for n in noplot):
            sys.exit(f'{reader} read-back lost the no-plot setting')
    OUT.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(dwg, OUT)
    print(f'{OUT.relative_to(ROOT)}: {len(doc.layers)} layers, {len(names)} legend blocks, '
          f'{OUT.stat().st_size // 1000} KB, read back by LibreDWG and libdxfrw')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('marking_dir')
    ap.add_argument('--libredwg', default=str(Path.home() / '.cache/dxf-to-dwg/libredwg/_b'))
    ap.add_argument('--libdxfrw', default=str(Path.home() / '.cache/dxf-to-dwg/libdxfrw/_b/dwg2dxf/dwg2dxf'))
    a = ap.parse_args()
    build(a.marking_dir, a.libredwg, a.libdxfrw)
