"""Media shards: room to grow past the 1 GB GitHub Pages limit.

Every repo of the same owner can publish its own Pages site on the same address
(streetdesignstudio.github.io/<repo>/), so images and PDFs served from a sibling site load like local files
(same origin: no CORS, page scripts can fetch them). data/reference/storage.json names each media
repo and the folders it serves.

After the site is built and tested:
  python pipeline/media_shards.py            # move the folders into media/<repo>/, rewrite every link, check
  python pipeline/media_shards.py --deploy   # also publish each changed shard to its repo (gh-pages branch)

Links are rewritten in every text file of dist/ (and gzipped JSON):
  /figs/ladot/p1.webp  ->  /streetdesign-media-1/figs/ladot/p1.webp
  The same applies to data files read by page scripts.
Stylesheet selectors such as a[href*="/figs/ca-mutcd/"] match by substring and keep working unchanged.
Deploys need MEDIA_TOKEN (contents: write on the media repos). Each shard is pushed as a single
commit, so the media repos never grow history. The main site deploys only after every shard serves
its new manifest.
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from current_catalog import BASE

DIST = Path('dist')
MEDIA = Path('media')
RULES = Path('data/reference/storage.json')
TEXT = {'.html', '.js', '.json', '.css', '.xml', '.txt', '.webmanifest', '.svg', '.geojson'}
MANIFEST = 'storage-manifest.json'


def size_mb(n):
    return f'{n / 1e6:,.1f} MB'


def split(rules):
    """Move each shard's folders out of dist/ and return {repo: (bytes, files)}."""
    shutil.rmtree(MEDIA, ignore_errors=True)
    totals = {}
    for repo, prefixes in rules['shards'].items():
        root = MEDIA / repo
        n = files = 0
        for prefix in prefixes:
            src = DIST / prefix
            if not src.exists():
                continue
            for f in src.rglob('*'):
                if f.is_file():
                    n += f.stat().st_size
                    files += 1
            (root / prefix).parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(root / prefix))
        totals[repo] = (n, files)
    return totals


def rewriter(rules):
    """Relink root-relative paths of moved folders to the shard that now serves them.

    The site is served from the root of its domain and every shard is a project site under the same
    domain, so /figs/ladot/p1.webp becomes /streetdesign-media-1/figs/ladot/p1.webp in pages and data
    files alike. A path only counts when it starts a link (not when it sits inside another URL)."""
    owner = {p: r for r, ps in rules['shards'].items() for p in ps}
    path = moved_path(rules)

    def rewrite(text, data=False):
        return path.sub(lambda m: '/' + owner[m[1]] + '/' + m[1], text)
    return rewrite


def moved_path(rules):
    prefixes = sorted((p for ps in rules['shards'].values() for p in ps), key=len, reverse=True)
    return re.compile(r'(?<![\w.:/%-])' + re.escape(BASE) + '/(' + '|'.join(map(re.escape, prefixes)) + ')')


def rewrite_dist(rules):
    rewrite = rewriter(rules)
    changed = 0
    for f in DIST.rglob('*'):
        if not f.is_file():
            continue
        if f.suffix in TEXT:
            old = f.read_text(errors='surrogateescape')
            new = rewrite(old, f.suffix in ('.json', '.geojson'))
            if new != old:
                f.write_text(new, errors='surrogateescape')
                changed += 1
        elif f.name.endswith(('.json.gz', '.geojson.gz')):
            old = gzip.decompress(f.read_bytes()).decode('utf-8', 'surrogateescape')
            new = rewrite(old, True)
            if new != old:
                f.write_bytes(gzip.compress(new.encode('utf-8', 'surrogateescape'), compresslevel=9, mtime=0))
                changed += 1
    return changed


def check(rules, totals):
    fails = []
    stale = moved_path(rules)
    refs = re.compile(r'/(?:\.\./)?(' + '|'.join(map(re.escape, rules['shards'])) + r')/([^"\'()\s?#<>]+)')
    missing = set()
    for f in DIST.rglob('*'):
        if not f.is_file() or f.suffix not in TEXT:
            continue
        text = f.read_text(errors='ignore')
        s = stale.search(text)
        if s:
            fails.append(f'{f}: still links {s[0]}')
        for m in refs.finditer(text):
            target = MEDIA / m[1] / m[2]
            if not (target.is_file() or (m[2].endswith('/') and target.is_dir())):   # a folder a viewer pages through
                missing.add(f'/{m[1]}/{m[2]}')
    for repo, (n, files) in totals.items():
        line = f'{repo}: {files:,} files, {size_mb(n)} of {size_mb(rules["limitBytes"])}'
        print(line)
        if n > rules['limitBytes']:
            fails.append(line + ' (over the Pages limit: add a shard)')
        elif n > rules['warnBytes']:
            print(f'::warning::{line}: move a folder to a new shard')
    if missing:
        print(f'{len(missing)} links to media files that the build did not produce, first: {sorted(missing)[:3]}')
    for line in fails[:20]:
        print('FAIL', line)
    if fails:
        sys.exit(1)


def manifest(repo):
    """Content digest of a shard, written into the shard so a deploy can tell when Pages serves it."""
    root = MEDIA / repo
    h = hashlib.sha256()
    for f in sorted(p for p in root.rglob('*') if p.is_file() and p.name != MANIFEST):
        h.update(f.relative_to(root).as_posix().encode())
        h.update(hashlib.sha256(f.read_bytes()).digest())
    digest = h.hexdigest()
    (root / MANIFEST).write_text(json.dumps({'digest': digest}))
    (root / '.nojekyll').write_text('')
    (root / 'index.html').write_text(f'<!doctype html><meta charset="utf-8"><title>{repo}</title>'
                                     f'<meta http-equiv="refresh" content="0; url=/">')
    return digest


def served(owner, repo):
    try:
        with urllib.request.urlopen(f'https://{owner}.github.io/{repo}/{MANIFEST}?t={int(time.time())}', timeout=30) as r:
            return json.loads(r.read()).get('digest')
    except Exception:
        return None


def enable_pages(owner, repo, token):
    """Turn on Pages from the gh-pages branch the first time a shard is published."""
    api = f'https://api.github.com/repos/{owner}/{repo}/pages'
    head = {'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'}
    try:
        urllib.request.urlopen(urllib.request.Request(api, headers=head), timeout=30)
        return
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    body = json.dumps({'source': {'branch': 'gh-pages', 'path': '/'}}).encode()
    urllib.request.urlopen(urllib.request.Request(api, data=body, headers=head, method='POST'), timeout=30)
    print(f'{repo}: Pages turned on (gh-pages)')


def deploy(rules):
    token = os.environ['MEDIA_TOKEN']
    owner = rules['owner']
    pending = {}
    for repo in rules['shards']:
        digest = manifest(repo)
        if served(owner, repo) == digest:
            print(f'{repo}: unchanged')
            continue
        root = MEDIA / repo
        git = ['git', '-C', str(root), '-c', 'user.name=github-actions', '-c', 'user.email=actions@github.com']
        subprocess.run(['git', 'init', '-q', '-b', 'gh-pages', str(root)], check=True)
        subprocess.run(git + ['add', '-A'], check=True)
        subprocess.run(git + ['commit', '-q', '-m', f'Media {digest[:12]}'], check=True)
        url = f'https://x-access-token:{token}@github.com/{owner}/{repo}.git'
        subprocess.run(git + ['push', '-q', '--force', url, 'gh-pages'], check=True)
        enable_pages(owner, repo, token)
        pending[repo] = digest
        print(f'{repo}: pushed {digest[:12]}')
    deadline = time.time() + 900
    while pending and time.time() < deadline:
        time.sleep(20)
        for repo in [r for r, d in pending.items() if served(owner, r) == d]:
            print(f'{repo}: live')
            del pending[repo]
    if pending:
        sys.exit(f'Media not live after 15 minutes: {", ".join(pending)}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--deploy', action='store_true')
    a = ap.parse_args()
    rules = json.loads(RULES.read_text())
    if not os.environ.get('MEDIA_TOKEN'):
        # until the media repos and their token exist, the site keeps every file on its own Pages site;
        # pull requests do the same so their size budget matches what main will publish
        print('::warning::MEDIA_TOKEN is not set: media stays on the main site (see data/reference/storage.json)')
        sys.exit(0)
    totals = split(rules)
    print(rewrite_dist(rules), 'files relinked')
    check(rules, totals)
    for repo in rules['shards']:
        manifest(repo)
    if a.deploy:
        deploy(rules)
