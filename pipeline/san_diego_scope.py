"""Reconcile City of San Diego 2021 Standard Drawing page links with the reviewed street-design scope.

P1-CA-01.  public/js/west-index.json links every drawing in the 2021 Edition PDF
(``standard_drawings_2021_edition.pdf#page=N``).  data/reference/municipal-scope.json lists
the PDF pages reviewed as street-design guidance.  Links to pages outside that review stay in
the index and keep their original PDF link (nothing is deleted), but move to the category
``Specialist utility and facility drawings`` with an explanatory note, so they no longer count
as active street-design standard plans.  SDW-173 and SDW-174 are in scope (pages 460-461).

    python pipeline/san_diego_scope.py --check
    python pipeline/san_diego_scope.py
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import municipal_scope  # noqa: E402

INDEX_PATH = Path(__file__).resolve().parents[1] / 'public/js/west-index.json'
AGENCY = 'City of San Diego'
PUBLICATION_KEY = '810374993c6e'
PDF = 'standard_drawings_2021_edition.pdf'
SPECIALIST = 'Specialist utility and facility drawings'
NOTE = ('Outside the reviewed SDS street-design scope (utility, structural, drainage or facility sheet). '
        'The original page link is unchanged; verify applicability with the City before use.')
PAGE = re.compile(re.escape(PDF) + r'#page=(\d+)$')


def active_pages() -> set[int]:
    record = next(r for r in municipal_scope.source_records() if r['key'] == PUBLICATION_KEY)
    return set(municipal_scope.selection(record))


def apply(rows: list[dict]) -> dict:
    pages = active_pages()
    changed = 0
    kept = 0
    for rec in rows:
        if rec.get('agency') != AGENCY:
            continue
        match = PAGE.search(rec.get('url') or '')
        if not match:
            continue
        if int(match[1]) in pages:
            kept += 1
            continue
        if rec['category'] == SPECIALIST:
            continue
        rec['category'] = SPECIALIST
        rec['contextNote'] = NOTE
        changed += 1
    return {'changed': changed, 'in_scope_links': kept}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--index', type=Path, default=INDEX_PATH)
    args = parser.parse_args(argv)
    raw = args.index.read_bytes()
    tail = raw[len(raw.rstrip(b'\r\n')):]
    rows = json.loads(raw)
    total = len(rows)
    result = apply(rows)
    assert len(rows) == total
    if args.check:
        print(f"{result['changed']} out-of-scope San Diego link(s) still listed as active; {result['in_scope_links']} in scope")
        return 1 if result['changed'] else 0
    if result['changed']:
        args.index.write_bytes(json.dumps(rows, separators=(',', ':'), ensure_ascii=True).encode('utf-8') + tail)
    print(f"{result['changed']} reclassified; {result['in_scope_links']} in-scope links kept")
    return 0


if __name__ == '__main__':
    sys.exit(main())
