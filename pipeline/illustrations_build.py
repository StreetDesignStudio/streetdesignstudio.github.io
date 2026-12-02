"""Rebuild the reviewed, measurement-focused collection from editable sources."""
from __future__ import annotations
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data/illustrations'
GENERATORS=('illustration_curation.py','dimensioned_signals.py','dimensioned_operations.py','dimensioned_streets.py',
            'dimensioned_lane_vehicle.py','dimensioned_lane_bikeway.py','dimensioned_lane_transit.py')


def _fingerprint():
    paths=[ROOT/'pipeline'/name for name in GENERATORS]
    paths += [Path(__file__),ROOT/'pipeline/dimensioned_common.py',ROOT/'pipeline/illustration_sources.py',
              ROOT/'pipeline/mutcd_arrows.py',DATA/'source-assets/mutcd-arrows.json',
              ROOT/'pipeline/mutcd_sign_symbols.py',DATA/'source-assets/mutcd-w16-7p.json',
              DATA/'source-assets/mutcd-w16-7p-21x15.svg',
              ROOT/'pipeline/illustrations_sections.py',ROOT/'pipeline/illustrations_guidance_signals.py',
              ROOT/'pipeline/illustrations_guidance_operations.py',DATA/'curation-audit.json',
              DATA/'bundles/manifest.json',DATA/'bundles/source-allowlist.json']
    paths += sorted((ROOT/'src/content/docs').rglob('*.md'))
    paths += sorted((ROOT/'data/reference/provisions').glob('*.json'))
    paths += [ROOT/'data/reference/ca-chapter-urls.json']
    h=hashlib.sha256()
    for path in paths:
        h.update(str(path.relative_to(ROOT)).encode())
        if path.is_file():h.update(path.read_bytes())
    return h.hexdigest()


def prepare_artwork():
    receipt=ROOT/'.standards/illustration-build.json';signature=_fingerprint()
    if receipt.exists():
        cached=json.loads(receipt.read_text())
        if cached.get('signature')==signature and cached.get('outputs') and all(
            (ROOT/path).is_file() and hashlib.sha256((ROOT/path).read_bytes()).hexdigest()==digest
            for path,digest in cached['outputs'].items()):return cached
    from illustration_bundles import restore
    restore(kind='source')
    def run(name):subprocess.run([sys.executable,str(ROOT/'pipeline'/name)],cwd=ROOT,check=True)
    with ThreadPoolExecutor(max_workers=min(3,os.cpu_count() or 1)) as pool:list(pool.map(run,GENERATORS))
    from illustration_curation import active_rows,ACTIVE
    rows=active_rows();outputs={}
    for family in ACTIVE:
        path=DATA/(family+'.json');outputs[str(path.relative_to(ROOT))]=hashlib.sha256(path.read_bytes()).hexdigest()
    active_files=set()
    for row in rows:
        for field in ('src','thumb','vector'):
            if not row.get(field):continue
            path=ROOT/('public'+row[field]);active_files.add(path.resolve())
            outputs[str(path.relative_to(ROOT))]=hashlib.sha256(path.read_bytes()).hexdigest()
    # This sweep touches generated illustration outputs only, never publisher figures.
    for path in (ROOT/'public/illustrations').rglob('*'):
        if path.is_file() and path.suffix in ('.webp','.svg','.png') and path.resolve() not in active_files:path.unlink()
    result={'signature':signature,'count':len(rows),'outputs':outputs}
    receipt.parent.mkdir(parents=True,exist_ok=True);receipt.write_text(json.dumps(result,indent=2)+'\n')
    return result


if __name__=='__main__':
    result=prepare_artwork();print(json.dumps({'images':result['count'],'signature':result['signature']},indent=2))
