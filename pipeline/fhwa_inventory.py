"""Check the published sign catalog against the reviewed FHWA release index.

The official inventory is independent of the site's extracted sign records, so
an extraction omission cannot silently disappear from the completeness audit.
"""
import json
from pathlib import Path

INVENTORY = Path('data/reference/fhwa-current-inventory.json')


def sync_reviewed_records(index, previews):
    """Refresh records affected by the two reviewed SHS bookmark collisions."""
    records = {row['code']: row for row in json.loads(Path('data/signs/signs.json').read_text())}
    for code in ('R3-12', 'R3-12e', 'R6-1'):
        row = records[code]
        url = '/signs/' + row['slug'] + '/'
        index[code.upper()] = {**index.get(code.upper(), {}),
                              'code': code, 'descriptor': row['descriptor'],
                              'url': url, 'svg': row['svg'], 'ca': row['ca_status']}
        previews[url] = dict(t=code + ' ' + row['descriptor'],
                             i=[row['svg'], *row.get('sheets', [])])


def audit(index, lookup):
    inventory = json.loads(INVENTORY.read_text())
    expected = {row['code'].upper() for row in inventory['records']}
    if len(expected) != inventory['uniqueCodes']:
        raise ValueError('FHWA inventory count differs from its reviewed snapshot')
    families = inventory['families']
    failures, family_coverage = [], []
    direct = 0
    for code in sorted(expected):
        if code in index:
            direct += 1
            continue
        family = families.get(code)
        if family is None:
            failures.append('FHWA release-index sign absent from catalog: ' + code)
            continue
        missing = [member for member in family['members'] if member.upper() not in index]
        if missing:
            failures.append('FHWA sign family incomplete: ' + code + ' -> ' + ', '.join(missing))
            continue
        hits = []
        for member in family['members']:
            sign = index[member.upper()]
            hits.append([sign['code'] + ' · ' + family['name'], sign['url']])
        previous = lookup.get(code, [])
        lookup[code] = hits + [hit for hit in previous if hit not in hits]
        family_coverage.append(dict(code=code, members=family['members'],
                                    urls=[hit[1] for hit in hits]))
    return dict(source=inventory['source'], sourceRows=len(inventory['records']),
                sourceCodes=len(expected), directCodes=direct,
                familyCodes=family_coverage, failures=failures)
