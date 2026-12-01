"""Build the three source-specific diagram sets and merge their exact placements."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SETS = ('signals', 'operations', 'streets')


def main():
    def render_set(name):
        subprocess.run([sys.executable, str(ROOT / 'pipeline' / f'illustrations_guidance_{name}.py')],
                       cwd=ROOT, check=True)
    with ThreadPoolExecutor(max_workers=min(3, os.cpu_count() or 1)) as pool:
        list(pool.map(render_set, SETS))
    rows = []
    for name in SETS:
        payload = json.loads((ROOT / 'data/illustrations' / f'guidance-{name}.json').read_text())
        rows.extend(payload if isinstance(payload, list) else payload.get('images', []))
    ids = set()
    for row in rows:
        assert row['id'] not in ids, ('Duplicate authored diagram ID', row['id'])
        ids.add(row['id'])
        assert row.get('source_placements'), ('Missing exact source passage', row['id'])
        assert row.get('related') and row.get('source_urls'), ('Missing source attribution', row['id'])
        assert min(row['width'], row['height']) >= 700, row['id']
        # These are technical diagrams authored for the cited source clause.
        row.setdefault('credit', 'Street Design Studio explanatory diagram; governing requirements remain in the cited source passage.')
    assert len(rows) >= 500, f'Expected at least 500 additional source-specific diagrams, found {len(rows)}'
    (ROOT / 'data/illustrations/guidance.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'additional_figures': len(rows), 'sets': SETS}, indent=2))


if __name__ == '__main__': main()
