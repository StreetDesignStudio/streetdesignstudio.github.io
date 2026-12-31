"""Rebuild the 48-inch CDOT W20-50_CO and its two editable Series C text runs.

Use a new output directory and the original co.pdf, w20-50.pdf, w20-50.sgn
and pinned acadsharp.zip as inputs. Original PDFs, SGN and embedded fonts
stay outside the release. Read letter positions, never trace the printed text.
"""
import json
import math
import os
from pathlib import Path
import struct
import sys

import fitz

from issuer_panels import diamond
from sign_issued import BLACK, PUB, encode, face, fonts, inspect, legend, sha, write

URL = 'https://www.codot.gov/safety/traffic-safety/assets/traffic-signs/construction/w20-50/'
BOOK = 'https://www.codot.gov/safety/traffic-safety/assets/documents/mutcd/colorado-standard-highway-signs#page=84'
PRINTED = ([14, 18.5, 24.8, 29.6, 34.3, 39.7, 42.2, 47.5],
           [12.4, 17.8, 23, 27.6, 32.1, 37, 41.4, 43.7, 49.1])


def measurements(pdf, sgn):
    # The link caption says W20-20. Check both actual file identifiers.
    assert b'48W20-50_CO' in sgn
    border, inset = struct.unpack_from('<ff', sgn, 93600)
    assert (border, inset) == (1.25, .75)
    with fitz.open(pdf) as doc:
        page = doc[0]
        text = ' '.join(page.get_text().split())
        assert all(v in text for v in ['48W20-50_CO', '"SWEEPING", C 2K',
                                       '"OPERATION", C 2K 90% spacing',
                                       'Black on Fluorescent Orange'])
        paths = page.get_drawings()
        panel = paths[2]
        ext = panel['rect']
        assert abs(ext.width / ext.height - 1) < .0004
        units = (42 * math.sqrt(2) + 6) / ext.width
        # The table rounds to tenths. Confirm the SGN settings with all
        # four corners in the printed vector plate before using them.
        measured = []
        for k, j in [(11, 2), (14, 1), (17, 0), (20, 3)]:
            outer = paths[k + 1]['rect'][j]
            inner = paths[k + 2]['rect'][j]
            a, b = abs(outer - ext[j]) * units, abs(inner - outer) * units
            assert abs(a - inset) < .025 and abs(b - border) < .03
            measured.append([a, b])
        color = ''.join(f'{round(c * 255):02x}' for c in panel['fill'])
        lines = []
        for line in page.get_text('rawdict')['blocks'][0]['lines']:
            chars = [g for span in line['spans'] for g in span['chars'] if g['c'] != ' ']
            lines.append((''.join(g['c'] for g in chars),
                          [(g['origin'][0] - ext.x0) * units for g in chars],
                          (chars[0]['origin'][1] - ext.y0) * units))
        assert [v[0] for v in lines] == ['SWEEPING', 'OPERATION']
    return border, inset, color, measured, lines


def build(root):
    pdf = root / 'w20-50.pdf'
    sgn = (root / 'w20-50.sgn').read_bytes()
    book = root / 'co.pdf'
    assert sha(pdf.read_bytes()) == 'b2be0b736a21a4fb17e877ce9561d84f422986c2a3786ac944e2dadc1fd253f0'
    assert sha(sgn) == 'f1aaa51fc5ccff280b5fa8bffd38ddcb10088b089ed8ef5937b6e6439f95bf04'
    assert sha(book.read_bytes()) == '7c32cc2d2138391fd91dfae41e3908edffeec895156adfae9bc23b0fc1268ba9'
    with fitz.open(book) as doc:
        text = ' '.join(doc[83].get_text().split())
        assert 'W20-50_CO' in text and 'Sweeping Operation' in text and '48x48' in text
    border, inset, color, measured, lines = measurements(pdf, sgn)
    alpha = json.loads((PUB / 'js/sign-alphabets.json').read_bytes())
    row, motifs = face('CO', 'CDOT', 'W20-50_CO', 'Sweeping Operation', '2026-01-18',
                       48, 48, 1, pdf, URL + 'pdf')
    row.update(file='CO-W20-50-48x48.dwg', alphabet=alpha['source'], lineGapIn=5.5,
               sgn=URL + 'sgn', sgnSha256=sha(sgn), book=BOOK,
               bookSha256=sha(book.read_bytes()), measuredBorders=measured)
    diamond(row, motifs, 48, 3, inset, border, color)
    letters = alpha['series']['C']['letters']
    for i, (word, xs, baseline) in enumerate(lines):
        base = (42 * math.sqrt(2) + 6) / 2 + 3.5 + (i - .5) * 12.5
        assert abs(base - baseline) < .04
        assert all(abs(x - y) < .07 for x, y in zip(xs, PRINTED[i], strict=True))
        art = []
        for ch, x in zip(word, xs, strict=True):
            _, xmin, _, _, _, path = letters[ch]
            loops = []
            for sub in path[1:-1].split('ZM'):
                values = []
                for point in sub.split():
                    u, v = map(float, point.split(','))
                    values.extend([(x + (u - xmin) * .007) * 72, (base + v * .007) * 72])
                loops.append(values)
            art.append(dict(loops=loops))
        legend(row, motifs, dict(art=art, nominalCap=7, baseline=base), 0, word, BLACK, 'C')
        row['legends'][-1].update(sourceLefts=xs, printedLefts=PRINTED[i])
    name = Path(row['file']).stem
    write(name, [(row, motifs, 0, 0)])
    encode(root, [name])
    inspect(name, [(row, motifs, 0, 0)], row)
    for name, content in fonts.items():
        Path(name).write_bytes(content)
    Path('panels.json').write_text(json.dumps([row], indent=2))


if __name__ == '__main__':
    source_dir = Path(sys.argv[1]).resolve()
    Path(sys.argv[2]).mkdir(exist_ok=False)
    os.chdir(sys.argv[2])
    build(source_dir)
