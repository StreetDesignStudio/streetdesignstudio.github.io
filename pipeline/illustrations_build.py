"""Reproducibly render the authored figure collection from committed sources.

The original bundles retain the supplied artwork. Revised technical drawings
are built from reviewed generators, so the deployed pixels cannot lag behind
their source code or captions. Thumbnails never count as additional figures.
"""
from __future__ import annotations
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/illustrations'
GENERATORS = ('illustrations_sections.py', 'illustrations_plans.py',
              'illustrations_details.py', 'illustrations_guidance.py')


def _fingerprint():
    paths = [ROOT / 'pipeline' / name for name in GENERATORS]
    paths += sorted((ROOT / 'pipeline').glob('illustrations_guidance_*.py'))
    paths += [Path(__file__), DATA / 'bundles/manifest.json',
              DATA / 'bundles/source-allowlist.json',
              ROOT / 'pipeline/illustration_sources.py']
    paths += sorted((ROOT / 'src/content/docs').rglob('*.md'))
    paths += sorted((ROOT / 'data/reference/provisions').glob('*.json'))
    paths += [ROOT / 'data/reference/ca-chapter-urls.json']
    h = hashlib.sha256()
    for path in paths:
        h.update(str(path.relative_to(ROOT)).encode())
        if path.is_file(): h.update(path.read_bytes())
    return h.hexdigest()


def prepare_artwork():
    receipt = ROOT / '.standards/illustration-build.json'
    signature = _fingerprint()
    if receipt.exists():
        cached = json.loads(receipt.read_text())
        if cached.get('signature') == signature and all(
            (ROOT / path).is_file() and
            hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest
            for path, digest in cached.get('outputs', {}).items()
        ) and cached.get('outputs'):
            return cached
    from illustration_bundles import restore, _load, _verified_payloads
    restore(kind='source')
    # Only the two approved raster banners are finished inputs. The revised
    # plans, sections and details are generated below from editable sources.
    wanted = set()
    for row in json.loads((DATA / 'banners.json').read_text()):
        wanted.update('public' + row[field] for field in ('src', 'thumb'))
    for member, payload in _verified_payloads(ROOT, 'rendered', _load(ROOT)):
        if member['path'] in wanted:
            path = ROOT / member['path']
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(payload)
    def run_generator(name):
        path = ROOT / 'pipeline' / name
        if not path.is_file():
            raise RuntimeError(f'Missing figure generator: {name}')
        subprocess.run([sys.executable, str(path)], cwd=ROOT, check=True)
    # Families write separate manifests and directories. Render independent
    # families together while keeping source hydration and aggregation ordered.
    with ThreadPoolExecutor(max_workers=min(3, os.cpu_count() or 1)) as pool:
        list(pool.map(run_generator, GENERATORS[:3]))
    run_generator(GENERATORS[3])
    outputs = {}
    count = 0
    for name in ('banners', 'sections', 'plans', 'details', 'guidance'):
        path = DATA / (name + '.json')
        rows = json.loads(path.read_text())
        if isinstance(rows, dict): rows = rows.get('images', rows.get('items', []))
        outputs[str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
        count += len(rows)
        for row in rows:
            for field in ('src', 'thumb'):
                path = ROOT / ('public' + row[field])
                outputs[str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
    result = {'signature': signature, 'count': count, 'outputs': outputs}
    receipt.parent.mkdir(parents=True, exist_ok=True)
    receipt.write_text(json.dumps(result, indent=2) + '\n')
    return result


if __name__ == '__main__':
    result = prepare_artwork()
    print(json.dumps({'images': result['count'], 'signature': result['signature']}, indent=2))
