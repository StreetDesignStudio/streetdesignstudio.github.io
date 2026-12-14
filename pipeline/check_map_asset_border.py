"""Verify the LA/Burbank reference export described in docs/quality/la-asset-layers-20261214.md."""
import argparse
from collections import Counter
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile

import ezdxf
from ezdxf.path import make_path
from pyproj import Transformer

BOUNDS = (-118.33773983341175, 34.2135316138353, -118.33493983341174, 34.2157316138353)
TO_MAP = Transformer.from_crs(2229, 4326, always_xy=True)
ROOT = Path(__file__).resolve().parents[1]
DECODE = """
import {readFile,writeFile} from 'node:fs/promises';
import {convertDrawing} from './public/cad-codec/engine.js';
globalThis.fetch=async url=>new Response(await readFile(url));
const bytes=await readFile(process.argv[1]);
await writeFile(process.argv[2],await convertDrawing(new Uint8Array(bytes),false));
"""


def reopen(path):
    with tempfile.TemporaryDirectory() as tmp:
        dxf = Path(tmp) / 'decoded.dxf'
        subprocess.run(['node', '--input-type=module', '-e', DECODE, str(path.resolve()), str(dxf)],
                       check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
        doc = ezdxf.readfile(dxf)
    audit = doc.audit()
    assert not audit.errors and not audit.fixes, (audit.errors, audit.fixes)
    return doc


def check_base(doc):
    entities = list(doc.modelspace())
    assert doc.header['$INSUNITS'] == 21, 'Expected US survey feet'
    assert Counter(e.dxf.layer for e in entities) == {'Curb line': 51}
    tags = Counter()
    west, south, east, north = BOUNDS
    tol = 1e-9  # allow for projection and DXF rounding
    for entity in entities:
        values = [v.value for v in entity.get_xdata('SDS_MAP')]
        assert 'layer=asset-curbs' in values
        assert sum(v.startswith('input=') for v in values) == 1
        tags.update(values)
        for point in make_path(entity).flattening(.0005):
            lon, lat = TO_MAP.transform(point.x, point.y)
            assert west-tol <= lon <= east+tol and south-tol <= lat <= north+tol, (entity, lon, lat)
    assert tags['input=reference-curbs'] == 10
    assert tags['input=reference-burpas_curbs'] == 41
    assert tags['qc_status=flagged'] == 18


def check(path):
    if path.suffix.lower() == '.zip':
        with ZipFile(path) as archive, tempfile.TemporaryDirectory() as tmp:
            for name in ('basemap.dwg', 'sheets.dwg'):
                (Path(tmp) / name).write_bytes(archive.read(name))
            check_base(reopen(Path(tmp) / 'basemap.dwg'))
            sheets = reopen(Path(tmp) / 'sheets.dwg')
            ref, = list(sheets.modelspace())
            assert ref.dxftype() == 'INSERT'
            assert sheets.blocks.get(ref.dxf.name).block.dxf.xref_path == 'basemap.dwg'
    else:
        sheets = reopen(path)
        check_base(sheets)
    print('PASS', path.name, '51 entities on Curb line, 10 LA, 41 Burbank, 18 flags, all within bounds')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path, help='Map DWG, embedded plan DWG or XREF ZIP')
    for item in parser.parse_args().files:
        check(item)
