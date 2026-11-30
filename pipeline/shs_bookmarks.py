"""Validate SHS bookmark identities before any sign artwork is imported.

The published Releases 1-4 edition has two duplicate bookmark labels. These
corrections are restricted to its exact bytes and verified printed captions.
An unreviewed duplicate is an error, never a dictionary overwrite.
"""
from hashlib import sha256
from pathlib import Path
import re

REVIEWED_SHA256 = 'b1a9091e78eeb8a3605cc1041ba403c34048d1a2182265f3027eb864c922b3ff'
REVIEWED_PAGES = {
    122: ('R3-12', 'R3-12', 'R3-12', '2-94'),
    127: ('R3-12', 'R3-12e', 'R3-12e', '2-99'),
    241: ('R6-1, Sheet 1 of 2', 'R6-1, Sheet 1 of 2', 'R6-1R', '2-209-1'),
    242: ('R6-1, Sheet 1 of 2', 'R6-1, Sheet 2 of 2', 'R6-1L', '2-209-2'),
}


def source_digest(path):
    digest = sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024), b''):
            digest.update(block)
    return digest.hexdigest()


def code_pages(document, digest):
    pages, reviewed = {}, set()
    for level, title, number, *_ in document.get_toc():
        title = title.strip()
        if level != 1 or not re.match(r'^[A-Z]{1,3}\d', title):
            continue
        if not 1 <= number <= len(document):
            raise ValueError(f'SHS bookmark has invalid PDF page: {title}: {number}')
        if digest == REVIEWED_SHA256 and number in REVIEWED_PAGES:
            expected, corrected, caption, sheet = REVIEWED_PAGES[number]
            lines = {line.strip() for line in document[number-1].get_text().splitlines()}
            if title != expected or caption not in lines or sheet not in lines:
                raise ValueError(f'Reviewed SHS bookmark proof differs on PDF page {number}')
            title = corrected
            reviewed.add(number)
        if title in pages:
            raise ValueError(f'Unreviewed duplicate SHS bookmark {title!r}: PDF pages {pages[title]} and {number}')
        pages[title] = number
    if digest == REVIEWED_SHA256 and reviewed != set(REVIEWED_PAGES):
        raise ValueError('Reviewed SHS source bookmarks are incomplete')
    return pages


def merge_selected_records(previous, selected, label, pages):
    """Replace selected source pages while retaining every unrelated record/order."""
    pending = {row['pdf_page']:row for row in selected}
    if set(pending) != set(pages) or len(pending) != len(selected):
        raise ValueError('Selected SHS import did not produce one record per requested page')
    output = []
    for row in previous:
        if row['source'] == label:
            for number in sorted(p for p in pending if p < row.get('pdf_page',0)):
                output.append(pending.pop(number))
            if row.get('pdf_page') in pages:
                if row['pdf_page'] in pending:
                    output.append(pending.pop(row['pdf_page']))
                continue
        output.append(row)
    output.extend(pending[number] for number in sorted(pending))
    return output
