"""One home per agency.

Every issuing agency has one landing: its profile at /regions/<agency>/. Five agencies also had a hand-written
landing at the top of their own folder (/caltrans/, /fhwa/, /ada/, /boe/, /ladot/). This step folds each of those
into the profile, retires the second page and points every link at the one that stays.
"""
import json
import re
from pathlib import Path

BASE = '/SoCal-Super-Standards'
REDIRECTS = Path('.standards/redirects.json')
MODES = Path('public/data/agency-modes.json')
SHELF = '## Publications and drawings'


def body_of(text):
    return text.split('---', 2)[2].strip() if text.startswith('---') else text.strip()


def fold(profile, landing):
    """The profile with the landing's content in it, each publication listed once."""
    head, rest = profile.split(SHELF, 1)
    shelf, tail = rest.split('\n## ', 1)
    intro, _, sections = landing.partition('\n## ')
    listed = set(re.findall(r'<a href="([^"]+)"><strong>', shelf))
    parts = [head.rstrip()]
    if sections:
        first, _, others = sections.partition('\n## ')
        if listed and all(url in sections for url in listed):
            # the landing's own table lists every publication on the shelf: keep the table, drop the shelf
            shelf = '\n\n' + first.split('\n', 1)[1].strip() + '\n'
        else:
            others = sections
        parts += [intro.strip(), SHELF + shelf.rstrip()]
        if others:
            parts.append('## ' + others.strip())
    else:
        parts += [SHELF + shelf.rstrip(), '## Start here\n\n' + intro.strip()]
    return '\n\n'.join(p for p in parts if p) + '\n\n## ' + tail


def build(root):
    modes = json.loads(MODES.read_text())
    moved = {}
    for key, mode in modes.items():
        folder = mode['roots'][0].strip('/')
        landing = root / folder / 'index.md'
        profile = root / 'regions' / key / 'index.md'
        if '/' in folder or not landing.is_file() or not profile.is_file():   # /transit/<operator>/ is a guide, not a landing
            continue
        profile.write_text(fold(profile.read_text(), body_of(landing.read_text())))
        landing.unlink()
        moved[f'/{folder}/'] = f'/regions/{key}/'
    moved['/cad/dynamic-blocks/'] = '/cad/'      # the build kit is back-end work, never a page
    # one agency directory: the county directory under /regions/ lists state, federal and local agencies alike
    (root / 'agencies' / 'index.md').unlink(missing_ok=True)
    moved['/agencies/'] = '/regions/'
    moved['/ask/'] = '/search/'                   # the old ask page held one line pointing to search
    pattern = re.compile('(' + re.escape(BASE) + ')(' + '|'.join(re.escape(k) for k in moved) + r')(?=["\')#?\s<]|$)', re.M)
    for page in root.rglob('*.md*'):
        text = page.read_text()
        new = pattern.sub(lambda m: m[1] + moved[m[2]], text)
        if new != text:
            page.write_text(new)
    REDIRECTS.write_text(json.dumps({**json.loads(REDIRECTS.read_text()), **moved}, indent=1))
    return moved
