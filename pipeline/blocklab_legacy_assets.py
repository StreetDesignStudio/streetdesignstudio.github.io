"""Publish project references separately from the native BlockLab catalog."""

import json
import re
import subprocess
import tempfile
from pathlib import Path


# Only these reviewed packs contain superseded stock. The authoring tools and
# their master drawing share the DYNBLK prefix and must remain available.
SIGN_PACKS = (
    'GUIDE-D', 'GUIDE-M', 'LOCAL', 'OM', 'R1-R2', 'R11-CA', 'R3', 'R4-R6',
    'R7-R8', 'R9-R10', 'SCHOOL', 'TTC', 'W1-W4', 'W11-W16', 'W5-W10',
)
DESIGN_PACKS = (
    'POLES', 'HEADS', 'LIGHTING', 'DETECTION', 'CABINETS', 'OVERHEAD',
    'SIGNPOSTS', 'ANNOT', 'SITE', 'SURVEY',
)
PROJECT_FAMILIES = {
    'DYNBLK-DRV-SIG-POLES': 'DRIVE · SIGNAL POLES, MAST ARMS & LUMINAIRES',
    'DYNBLK-DRV-SIG-HEADS': 'DRIVE · SIGNAL HEADS, PED HEADS & CABINETS',
    'DYNBLK-DRV-DETECTORS': 'DRIVE · LOOPS & TRAFFIC DETECTORS',
    'DYNBLK-DRV-MARKINGS': 'DRIVE · PAVEMENT MARKINGS, ARROWS & CALMING',
    'DYNBLK-DRV-SIGNS': 'DRIVE · PLAN SIGNS & SIGN POSTS',
    'DYNBLK-DRV-SITE-UTIL': 'DRIVE · SITE, UTILITY, TRANSIT & SURVEY',
    'DYNBLK-DRV-ANNOT': 'DRIVE · PLAN DRAFTING & ANNOTATION SYMBOLS',
}
RETIRED_FAMILIES = (
    *(f'DYNBLK-SIGN-{name}' for name in SIGN_PACKS),
    *(f'DYNBLK-SDS-{name}' for name in DESIGN_PACKS),
    *PROJECT_FAMILIES,
)


def source_key(name):
    """Match project slug punctuation without losing a speed, side or modification."""
    name = name.strip().upper().translate(str.maketrans('–—−', '---'))
    name = re.sub(r'[\s_()\[\]-]+', '-', name).strip('-')
    name = re.sub(r'(?<=[0-9A-Z])MOD(?=-|$)', '-MOD', name)
    name = re.sub(r'-(?:LT|LEFT)(?=-|$)', '-L', name)
    return re.sub(r'-(?:RT|RIGHT)(?=-|$)', '-R', name)


def load_project_source(public, cache, family):
    filename = family + '.json'
    relative = Path('blocklab/dwg/previews') / filename
    for source in (public / relative, cache / filename):
        try:
            return source.read_bytes()
        except FileNotFoundError:
            pass
    # A local rebuild can follow removal of both the old published files and
    # the build cache. The reviewed originals remain versioned in the repo.
    result = subprocess.run(['git', '-C', str(public.parent), 'show', 'HEAD:public/' + relative.as_posix()],
                            capture_output=True)
    if result.returncode:
        raise FileNotFoundError(f'Missing original BlockLab project reference {relative}')
    return result.stdout


def write_file(path, contents):
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        staged = Path(temp) / path.name
        staged.write_bytes(contents)
        staged.replace(path)


def json_bytes(data):
    return (json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n').encode()


def prepare_legacy_assets(public, blocks):
    """Retire mixed pack URLs and preserve non-catalog states as read-only references."""
    public = Path(public)
    sign_keys, design_keys, kinds = set(), set(), set()
    for row in blocks:
        kinds.add(row['kind'])
        keys = sign_keys if row['kind'] == 'sign' else design_keys
        keys.update(source_key(name) for name in (row['id'], row['code'], row['blockName'], *row['aliases']))
    if not {'sign', 'marking', 'signal'} <= kinds:
        raise ValueError('BlockLab requires the native sign, marking and signal catalogs before retiring stock packs')

    # Some issued sign codes have an official sheet but no native DWG variant.
    # Their old project drawings also stay out of the stock picker.
    issued = json.loads((public / 'data/signs-index.json').read_bytes())
    sign_keys.update(source_key(row['code']) for row in issued.values())
    all_keys = sign_keys | design_keys

    destination = public / 'blocklab/project-sources'
    cache = public.parent / '.standards/blocklab-project-sources'
    originals, references, families = {}, {}, []
    for family, title in PROJECT_FAMILIES.items():
        raw = load_project_source(public, cache, family)
        data = json.loads(raw)
        if data['blockName'] != family or not isinstance(data['items'], dict) or not data['items']:
            raise ValueError(f'Invalid original BlockLab family: {family}')
        kept = {}
        for code, item in data['items'].items():
            key = source_key(code)
            keys = {key}
            # Slugs drop punctuation such as the foot marks in "6' LOOP".
            # The label retains the exact CAD block name and source filename.
            source = re.fullmatch(r'(.+) \(.+\.dwg\)', item['label'], re.IGNORECASE)
            if source:
                keys.add(source_key(source[1]))
            # A project site symbol named CENTER and a sign aliased Center are
            # different objects. Only sign-designation-shaped codes cross that boundary.
            is_sign = family == 'DYNBLK-DRV-SIGNS' or re.match(r'^[A-Z]{1,4}\d', key)
            if keys.isdisjoint(all_keys if is_sign else design_keys):
                kept[code] = item
        filename = family + '.json'
        originals[filename] = raw
        references[filename] = json_bytes({**data, 'items': kept})
        families.append({'id': family, 'title': title, 'codes': list(kept),
                         'labels': {code: item['label'] for code, item in kept.items()}})

    # Validate all seven original families before changing the public folder.
    # The full JSON outside public lets retries restore a reference if a native
    # catalog entry changes. Never feed an already-filtered preview into itself.
    cache.mkdir(parents=True, exist_ok=True)
    destination.mkdir(parents=True, exist_ok=True)
    for name, raw in originals.items():
        write_file(cache / name, raw)
        write_file(destination / name, references[name])
    write_file(destination / 'index.json', json_bytes({'families': families}))
    drawings = public / 'blocklab/dwg'
    for family in RETIRED_FAMILIES:
        (drawings / (family + '.dwg')).unlink(missing_ok=True)
        (drawings / 'previews' / (family + '.json')).unlink(missing_ok=True)
