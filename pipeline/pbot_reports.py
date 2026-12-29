"""Attach PBOT Standard Drawing Report PDFs to their existing parent drawing records.

P1-OR-01.  Each report is a separate City PDF (portland.gov document
``standard-drawing-report-p-<suffix>``).  It is added as a distinct
``sourceLinks`` entry on the existing PBOT parent record in
public/js/west-index.json.  The parent's code, url, edition and download are never
changed, no record is added or removed, and the 243 PBOT sheets keep their own links.

    python pipeline/pbot_reports.py --check   # verify only (exit 1 if out of date)
    python pipeline/pbot_reports.py           # apply, idempotent
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

INDEX_PATH = Path(__file__).resolve().parents[1] / 'public/js/west-index.json'
AGENCY = 'PBOT'
REPORT_URL = 'https://www.portland.gov/transportation/engineering/documents/standard-drawing-report-p-{suffix}/download'
REPORT_LABEL = 'Companion report PDF · Standard Drawing Report {code}'
# Codex-verified 28 report PDFs (2026-12-28).  The parent code is "P-" plus the suffix without
# the City's "-0" revision marker; the City's URL keeps the marker.
SUFFIXES = (
    '400-0', '405', '406', '407-0', '410', '411', '412-0', '413-0', '420', '421', '434', '435-0',
    '436', '437-0', '438', '440-0', '441', '442-0', '507', '540', '544', '547', '548', '549', '550',
    '553', '558', '576',
)


# Evidence notes from reading the actual PDFs (P1-OR-01, 2026-12-28).
NOTES = {
    'P-548': ('Companion Standard Drawing Report is 4 pages. Its page 1 is dated March 17, 2022 and its engineer stamp reads Expires 06/30/2022, '
              'while the drawing title block shows Effective Date and Std. Drg. Report Date 06/29/2023. Confirm with the City that the report applies to the 2023-06-29 edition.'),
}


def parent_code(suffix: str) -> str:
    return 'P-' + (suffix[:-2] if suffix.endswith('-0') else suffix)


def expected_links() -> dict[str, dict]:
    return {
        parent_code(s): {
            'label': REPORT_LABEL.format(code=parent_code(s)),
            'url': REPORT_URL.format(suffix=s),
        }
        for s in SUFFIXES
    }


def apply(rows: list[dict]) -> int:
    """Mutate rows in place; return the number of records changed."""
    links = expected_links()
    pbot = {r['code']: r for r in rows if r.get('agency') == AGENCY}
    missing = sorted(set(links) - set(pbot))
    if missing:
        raise ValueError(f'No PBOT parent record for report(s): {missing}')
    changed = 0
    for code, link in links.items():
        rec = pbot[code]
        existing = rec.get('sourceLinks') or []
        if any(item.get('url') == link['url'] for item in existing):
            continue
        # Never reuse or overwrite the parent PDF url: the report is a distinct file.
        if link['url'] in (rec.get('url'), rec.get('pdf')):
            raise ValueError(f'Report URL equals parent URL for {code}')
        rec['sourceLinks'] = [*existing, dict(link)]
        changed += 1
    for code, note in NOTES.items():
        if pbot[code].get('contextNote') != note:
            pbot[code]['contextNote'] = note
            changed += 1
    return changed


def dump(rows: list[dict]) -> bytes:
    return json.dumps(rows, separators=(',', ':'), ensure_ascii=True).encode('utf-8')


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--index', type=Path, default=INDEX_PATH)
    args = parser.parse_args(argv)
    raw = args.index.read_bytes()
    tail = raw[len(raw.rstrip(b'\r\n')):]
    rows = json.loads(raw)
    before = len([r for r in rows if r.get('agency') == AGENCY])
    changed = apply(rows)
    assert len([r for r in rows if r.get('agency') == AGENCY]) == before
    if args.check:
        print(f'{changed} PBOT record(s) missing a companion report link')
        return 1 if changed else 0
    if changed:
        args.index.write_bytes(dump(rows) + tail)
    print(f'{changed} PBOT record(s) updated; {len(SUFFIXES)} companion reports linked')
    return 0


if __name__ == '__main__':
    sys.exit(main())
