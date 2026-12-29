"""Long Beach cross-links (P1-CA-01).

The 22 City of Long Beach sheets (LB 105, 107, 112, 113, 122-1, 133, 302-311, 313, 315, 317, 318)
have one canonical home at /long-beach/standard-plans/ and are NOT duplicated in west-index.json.
The Long Beach state page links to that home (LB 302 and LB 308 by anchor).  Record 312 is the
City's parking-lot sheet only; it is annotated so it is not read as street striping.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

INDEX_PATH = Path(__file__).resolve().parents[1] / 'public/js/west-index.json'
NOTE_312 = ('Parking-lot striping, marking and signing only. For street striping and arrow layouts '
            'see the 22 Long Beach sheets on the SDS Long Beach standard plans page '
            '(LB 302-311, 313, 315, 317, 318); those sheets are not duplicated in this catalog.')


def apply(rows: list[dict]) -> int:
    hits = [r for r in rows if r.get('agency') == 'Long Beach' and r.get('code') == '312']
    if len(hits) != 1:
        raise ValueError(f'Expected one Long Beach 312 record, found {len(hits)}')
    if hits[0].get('contextNote') == NOTE_312:
        return 0
    hits[0]['contextNote'] = NOTE_312
    return 1


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--index', type=Path, default=INDEX_PATH)
    args = parser.parse_args(argv)
    raw = args.index.read_bytes()
    tail = raw[len(raw.rstrip(b'\r\n')):]
    rows = json.loads(raw)
    changed = apply(rows)
    if args.check:
        print(f'{changed} record(s) need the Long Beach 312 note')
        return 1 if changed else 0
    if changed:
        args.index.write_bytes(json.dumps(rows, separators=(',', ':'), ensure_ascii=True).encode('utf-8') + tail)
    print(f'{changed} updated')
    return 0


if __name__ == '__main__':
    sys.exit(main())
