"""Sign blocks follow sign_names.py: one drawing per sign, named by its short code in capitals, and each
DWG is named for its block."""
import json
import re
import sys
from pathlib import Path, PurePosixPath

sys.path.insert(0, str(Path(__file__).parent))

NAME = re.compile(r'[A-Z0-9][A-Z0-9()\-]{0,19}')
rows = json.loads(Path('public/downloads/sign-blocks/manifest.json').read_text())['records']
rows += json.loads(Path('public/data/plan-face-options.json').read_text())
fails, seen, signs = [], {}, {}
import sign_names
for r in rows:
    name = r['blockName']
    if not NAME.fullmatch(name):
        fails.append(f'{r["id"]}: block name {name!r} is not a short code in capitals')
    if name in seen:
        fails.append(f'{r["id"]} and {seen[name]} share the block name {name}')
    seen[name] = r['id']
    sign = sign_names.identity(r)
    if sign in signs:
        fails.append(f'{r["id"]} and {signs[sign]} are two drawings of {sign}')
    signs[sign] = r['id']
    if PurePosixPath(r['file']).stem != name:
        fails.append(f'{r["id"]}: file {r["file"]} is not named for its block {name}')
    if not (Path('public/downloads/sign-blocks') / r['file']).is_file():
        fails.append(f'{r["id"]}: {r["file"]} was not published')
# a name is the sign's code or its own words: never a source prefix, a library number or a specimen letter
SOURCE_LABEL = re.compile(r'^(CAL-|O[RWBDE]\d|OB[RW]|NLU-|FTP-|MOT-|NWZ|SP-\d|SS\d|T-[A-Z]\(|TRI-)|^\d{2}-\d{4}|^[A-Z]{1,2}\d+-\d+[A-Z]?-[A-Z]$|&')
for r in rows:
    if SOURCE_LABEL.search(r['blockName']):
        fails.append(f'{r["id"]}: {r["blockName"]} carries a source label, not a sign name')
# the master catalog is rebuilt with the sign records, so the drawing a designer opens holds these blocks
import master_catalog
step = master_catalog.pin()
if step and step['contents'] != master_catalog.contents(rows):
    fails.append('the master catalog does not hold these sign blocks: run master_catalog.py build')
for key, spec in master_catalog.SUBSETS.items():   # the federal and California masters hold their standard's signs
    sub = master_catalog.subset_pin(key)
    if sub and sub['contents'] != master_catalog.contents(master_catalog.subset(rows, key)):
        fails.append(f'{spec["file"]} does not hold its standard\'s sign blocks: run master_catalog.py subsets')
for line in fails[:30]:
    print('FAIL', line)
if fails:
    sys.exit(1)
print(f'{len(rows)} sign blocks: one drawing per sign, named by the standard.')
