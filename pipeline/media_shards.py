"""Media shards: room to grow past the 1 GB GitHub Pages limit.

Every repo of the same owner can publish its own Pages site on the same address
(streetdesignstudio.github.io/<repo>/), so images and PDFs served from a sibling site load like local files
(same origin: no CORS, page scripts can fetch them). data/reference/storage.json names each media
repo and the folders it serves.

After the site is built and tested:
  python pipeline/media_shards.py            # move the folders into media/<repo>/, rewrite every link, check
  python pipeline/media_shards.py --plan     # validate that layout without credentials in an isolated build copy
  python pipeline/media_shards.py --deploy   # also publish each changed shard to its repo (gh-pages branch)

Links are rewritten in every text file of dist/ (and gzipped JSON):
  /figs/ladot/p1.webp  ->  /streetdesign-media-1/figs/ladot/p1.webp
  The same applies to data files read by page scripts.
Stylesheet selectors such as a[href*="/figs/ca-mutcd/"] match by substring and keep working unchanged.
Deploys need MEDIA_TOKEN scoped to the media repos. Contents: write publishes revisions; Pages: read
checks a site already configured by an administrator. First-time automatic Pages setup additionally
needs Pages: write and Administration: write. Each changed shard gets a normal fast-forward commit;
earlier history and files absent from the new build are retained. Stable media paths may receive new
content, with prior content retained in Git history. The main site deploys only after every shard
serves its new manifest. No force pushes or destructive asset pruning are performed.
"""
import argparse
import base64
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from urllib.parse import unquote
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
    if MEDIA.exists() and any(MEDIA.iterdir()):
        raise SystemExit(f'{MEDIA} is not empty; use fresh staging rather than deleting earlier output')
    MEDIA.mkdir(parents=True, exist_ok=True)
    totals = {}
    for repo, prefixes in rules['shards'].items():
        root = MEDIA / repo
        root.mkdir(parents=True, exist_ok=False)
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
    # Parenthesized sign codes are filenames; an unmatched ')' ends a CSS url().
    path_token = r'''(?:[^"'()\s?#<>]|\([^"'()\s?#<>]*\))'''
    refs = re.compile(r'/(?:\.\./)?(' + '|'.join(map(re.escape, rules['shards'])) + r')/(' + path_token + r'+)')
    missing = set()
    for f in DIST.rglob('*'):
        if not f.is_file() or f.suffix not in TEXT:
            continue
        text = f.read_text(errors='ignore')
        s = stale.search(text)
        if s:
            fails.append(f'{f}: still links {s[0]}')
        for m in refs.finditer(text):
            target = MEDIA / m[1] / unquote(m[2])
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


def site_files(root):
    """Files served by Pages; a local Git database is never part of the payload or digest."""
    return sorted(p for p in root.rglob('*') if p.is_file() and '.git' not in p.relative_to(root).parts)


def manifest(repo, root=None):
    """Stable content digest, including the generated landing files but excluding Git internals."""
    root = root or MEDIA / repo
    (root / '.nojekyll').write_text('')
    (root / 'index.html').write_text(f'<!doctype html><meta charset="utf-8"><title>{repo}</title>'
                                     f'<meta http-equiv="refresh" content="0; url={BASE}/">')
    h = hashlib.sha256()
    for f in site_files(root):
        if f.relative_to(root).as_posix() == MANIFEST:
            continue
        h.update(f.relative_to(root).as_posix().encode())
        h.update(hashlib.sha256(f.read_bytes()).digest())
    digest = h.hexdigest()
    (root / MANIFEST).write_text(json.dumps({'digest': digest}))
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


def git_environment(token):
    """Provide credentials through environment configuration, never a URL or stored Git config."""
    env = dict(os.environ)
    for name in ('GIT_TRACE', 'GIT_TRACE_CURL', 'GIT_CURL_VERBOSE', 'GIT_TRACE_PACKET', 'GIT_TRACE2',
                 'GIT_TRACE2_EVENT', 'GIT_TRACE2_PERF'):
        env.pop(name, None)
    auth = base64.b64encode(('x-access-token:' + token).encode()).decode()
    env.update(GIT_TERMINAL_PROMPT='0', GIT_CONFIG_COUNT='1',
               GIT_CONFIG_KEY_0='http.https://github.com/.extraheader',
               GIT_CONFIG_VALUE_0='AUTHORIZATION: basic ' + auth)
    return env


def publish_revision(repo, rules, git_env=None, remote_url=None, work_parent=None):
    """Overlay the new build on the latest published branch, retain old paths, and fast-forward only.

    remote_url/work_parent are injectable for isolated local Git tests. A racing writer causes a
    normal non-fast-forward rejection. The caller can rerun from fresh staging; it must not force.
    """
    staged = MEDIA / repo
    work = Path(tempfile.mkdtemp(prefix='sss-media-publish-', dir=work_parent))
    remote = remote_url or f'https://github.com/{rules["owner"]}/{repo}.git'
    git = ['git', '-C', str(work), '-c', 'user.name=github-actions', '-c', 'user.email=actions@github.com']

    def run(*args, check=True):
        return subprocess.run(git + list(args), env=git_env, check=check, capture_output=True, text=True)

    run('init', '-q', '-b', 'gh-pages')
    run('remote', 'add', 'origin', remote)
    remote_head = run('ls-remote', '--exit-code', '--heads', 'origin', 'gh-pages', check=False)
    if remote_head.returncode not in (0, 2):
        raise RuntimeError(f'{repo}: cannot read existing gh-pages branch; nothing overwritten')
    parent = None
    if remote_head.returncode == 0:
        run('fetch', '-q', '--depth=1', 'origin', 'gh-pages')
        run('checkout', '-q', '-B', 'gh-pages', 'FETCH_HEAD')
        parent = run('rev-parse', 'HEAD').stdout.strip()
    # Retain files no longer present in the latest build. Never reset or clear the published tree.
    for src in site_files(staged):
        rel = src.relative_to(staged)
        dst = work / rel
        if src.is_symlink() or dst.is_symlink() or not dst.resolve().is_relative_to(work.resolve()):
            raise SystemExit(f'{repo}: unsafe media path {rel}; existing branch preserved')
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
    digest = manifest(repo, work)
    size = sum(p.stat().st_size for p in site_files(work))
    if size > rules['limitBytes']:
        raise SystemExit(f'{repo}: retained published files plus new content use {size:,} bytes, above '
                         f'{rules["limitBytes"]:,}; add a shard instead of pruning earlier output')
    if size > rules['warnBytes']:
        print(f'::warning::{repo}: retained + new payload is {size_mb(size)}; add a shard before the limit')
    run('add', '-A')
    changed = run('diff', '--cached', '--quiet', check=False).returncode
    if changed not in (0, 1):
        raise RuntimeError(f'{repo}: cannot inspect staged media changes')
    if changed:
        run('commit', '-q', '-m', f'Media {digest[:12]}')
        # Explicit refspec, without --force or a leading +. Remote history cannot be rewritten.
        run('push', '-q', 'origin', 'HEAD:refs/heads/gh-pages')
    head = run('rev-parse', 'HEAD').stdout.strip()
    return dict(digest=digest, changed=bool(changed), commit=head, parent=parent,
                bytes=size, work=str(work))


def deploy(rules):
    token = os.environ['MEDIA_TOKEN']
    owner = rules['owner']
    pending = {}
    env = git_environment(token)
    for repo in rules['shards']:
        staged_digest = manifest(repo)
        if served(owner, repo) == staged_digest:
            print(f'{repo}: unchanged')
            continue
        revision = publish_revision(repo, rules, git_env=env)
        enable_pages(owner, repo, token)
        if served(owner, repo) != revision['digest']:
            pending[repo] = revision['digest']
        print(f'{repo}: {"published" if revision["changed"] else "retained"} '
              f'{revision["commit"][:12]}, {size_mb(revision["bytes"])} including retained files')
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
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument('--deploy', action='store_true')
    mode.add_argument('--plan', action='store_true',
                      help='Split and validate an isolated dist copy without credentials; never publish or claim live shards')
    a = ap.parse_args()
    rules = json.loads(RULES.read_text())
    if not os.environ.get('MEDIA_TOKEN') and not a.plan:
        # until the media repos and their token exist, the site keeps every file on its own Pages site;
        # pull requests do the same so their size budget matches what main will publish
        print('::warning::MEDIA_TOKEN is not set: media stays on the main site (see data/reference/storage.json)')
        sys.exit(0)
    if a.plan:
        print('PLAN ONLY: validating this isolated build layout; no repository or live-site changes')
    totals = split(rules)
    print(rewrite_dist(rules), 'files relinked')
    check(rules, totals)
    for repo in rules['shards']:
        manifest(repo)
    if a.deploy:
        deploy(rules)
