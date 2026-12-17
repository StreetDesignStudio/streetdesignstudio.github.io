"""Prepare sampled FHWA Standard Alphabet letterforms for sign-editor.js.

Run from a full checkout with python pipeline/build_sign_alphabets.py.
The source Type 1 programs and hints are not part of the web data.
See FHWA's letterform publication note at
https://mutcd.fhwa.dot.gov/resources/interim_approval/ia5rptcongress/ch5.htm#fn24
"""
import argparse
import json
from pathlib import Path
import string
import sys

sys.path.insert(0, str(Path('pipeline').resolve()))
import fhwa_alphabets as fhwa


def build():
    data = {'source': 'https://mutcd.fhwa.dot.gov/SHSe/Alphabets.pdf',
            'unitsPerCap': 1000, 'series': {}}
    for series in fhwa.SERIES:
        factor = 1000 / fhwa.cap_height(series)
        letters = {}
        for char in string.ascii_letters + ''.join(fhwa.NAMES):
            advance, contours = fhwa.glyph(series, char)
            # Sampled coordinates, y down for SVG, uniform scale in both axes.
            loops = [[(round(x * factor), round(-y * factor)) for x, y in loop]
                     for loop in contours]
            points = [p for loop in loops for p in loop]
            if not points or advance <= 0:
                raise ValueError((series, char))
            x, y = zip(*points)
            path = ''.join('M' + ' '.join(f'{a},{b}' for a, b in loop) + 'Z' for loop in loops)
            letters[char] = [round(advance * factor), min(x), min(y), max(x), max(y), path]
        data['series'][series] = {'space': round(fhwa.space(series) * factor), 'letters': letters}
    return data


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=fhwa.FOLDER)
    parser.add_argument('--output', type=Path, default=Path('public/js/sign-alphabets.json'))
    args = parser.parse_args()
    fhwa.FOLDER = args.source
    result = build()
    args.output.write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf8')
    print('Series and letterforms:', {k:len(v['letters']) for k,v in result['series'].items()})
