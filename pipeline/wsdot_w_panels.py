"""Rebuild WSDOT word panels from the measured November 2025 Series W sheets.

Run with a source folder containing waw.pdf and the pinned acadsharp.zip.
Use a fresh output folder. No text is exploded into DWG geometry.
"""
from pathlib import Path
import json
import os
import sys

import fitz

from issuer_panels import WA, diamond
from sign_issued import BLACK, PUB, encode, face, fonts, inspect, legend, panels, sha, write


def make_plate(spec, side, src, alpha):
    cap, gap = spec['small' if side == 36 else 'large']
    inset, border, radius = {36: (.625, .875, 2.25), 48: (.75, 1.25, 3)}[side]
    page, code = spec['page'], spec['code']
    row, motifs = face('WA', 'WSDOT', code, spec['words'].title(), '2025-11',
                       side, side, page, src, WA)
    diamond(row, motifs, side, radius, inset, border)
    series = spec['series']
    letters = alpha['series'][series]['letters']
    words = spec['words'].split()
    # Plate tables control cap height and line gap. Measure the optical offset
    # of the entire legend and each character start in units of the printed cap.
    shift = cap * spec['shiftCaps']
    row.update(alphabet=alpha['source'], lineGapIn=gap, measuredLayoutShiftIn=shift,
               borderClearanceIn=spec['clearanceIn'][side == 48])
    if row['borderClearanceIn'] <= 0:
        row['note'] = '36-inch W3-401 has a letter touching the border. Confirm the layout with WSDOT before use.'
    for i, (word, positions) in enumerate(zip(words, spec['origins'], strict=True)):
        offsets = [p * cap / spec['capPoints'] for p in positions]
        last = letters[word[-1]]
        width = offsets[-1] + (last[3] - last[1]) * cap / 1000
        left = (row['bounds'][0] - width) / 2
        base = row['bounds'][1] / 2 + cap / 2 + (i - (len(words) - 1) / 2) * (cap + gap) + shift
        art = []
        for char, offset in zip(word, offsets, strict=True):
            _, xmin, _, _, _, path = letters[char]
            loops = []
            for sub in path[1:-1].split('ZM'):
                values = []
                for point in sub.split():
                    x, y = map(float, point.split(','))
                    values.extend([(left + offset + (x - xmin) * cap / 1000) * 72,
                                   (base + y * cap / 1000) * 72])
                loops.append(values)
            art.append(dict(loops=loops))
        legend(row, motifs, dict(art=art, nominalCap=cap, baseline=base), 0, word, BLACK, series)
        row['legends'][-1].update(sourceWidth=width, measuredCapPdfPoints=spec['capPoints'])


def build(root):
    measurements = json.loads(Path(__file__).with_name('wsdot_w_measurements.json').read_bytes())
    src = root / 'waw.pdf'
    assert sha(src.read_bytes()) == measurements['sha256'] and measurements['source'] == WA
    alpha = json.loads((PUB / 'js/sign-alphabets.json').read_bytes())
    assert alpha['unitsPerCap'] == 1000
    with fitz.open(src) as book:
        for spec in measurements['plates']:
            text = book[spec['page'] - 1].get_text()
            assert spec['code'] in text and measurements['edition'] in text
            for side in (36, 48):
                make_plate(spec, side, src, alpha)
    for row, motifs in panels:
        write(Path(row['file']).stem, [(row, motifs, 0, 0)])
    encode(root, [Path(row['file']).stem for row, _ in panels])
    for row, motifs in panels:
        inspect(Path(row['file']).stem, [(row, motifs, 0, 0)], row)
    for name, content in fonts.items():
        Path(name).write_bytes(content)
    Path('panels.json').write_text(json.dumps([row for row, _ in panels], indent=2))


if __name__ == '__main__':
    source_dir = Path(sys.argv[1]).resolve()
    Path(sys.argv[2]).mkdir(exist_ok=False)
    os.chdir(sys.argv[2])
    build(source_dir)
