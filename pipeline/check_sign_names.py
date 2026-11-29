"""Sign block names follow the naming standard (sign_names.py): short codes in capitals, one per block,
and each DWG is named for its block."""
import json
import re
import sys
from pathlib import Path, PurePosixPath

NAME = re.compile(r'[A-Z0-9][A-Z0-9()\-]{0,19}')
rows = json.loads(Path('public/downloads/sign-blocks/manifest.json').read_text())['records']
rows += json.loads(Path('public/data/plan-face-options.json').read_text())
fails, seen = [], {}
for r in rows:
    name = r['blockName']
    if not NAME.fullmatch(name):
        fails.append(f'{r["id"]}: block name {name!r} is not a short code in capitals')
    if name in seen:
        fails.append(f'{r["id"]} and {seen[name]} share the block name {name}')
    seen[name] = r['id']
    if PurePosixPath(r['file']).stem != name:
        fails.append(f'{r["id"]}: file {r["file"]} is not named for its block {name}')
    if not (Path('public/downloads/sign-blocks') / r['file']).is_file():
        fails.append(f'{r["id"]}: {r["file"]} was not published')
for line in fails[:30]:
    print('FAIL', line)
if fails:
    sys.exit(1)
print(f'{len(rows)} sign blocks named by the standard.')
