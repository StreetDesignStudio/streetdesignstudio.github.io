"""Large-download store: keeps big download-only files off GitHub Pages.

GitHub Pages serves at most 1 GB. Large files that are only ever downloaded (bundles, master
drawings, library drawings) are published as assets of one GitHub Release instead (2 GB per
file, no total limit), and every link to them in the built site points at the release.

Rules live in data/reference/asset-store.json:
  release   tag of the store release
  minBytes  files under dist/downloads/ at or above this size move to the store
  always    site path prefixes that always move to the store, whatever their size
  keep      site paths that always stay on Pages (for example files fetched by page scripts)
  names     site path -> readable base name; default is the file name. Published names append
            the full content SHA-256, so earlier release assets and URLs remain intact.

Run after the site is built and tested:
  python pipeline/asset_store.py            # plan only: rewrite links, remove files from dist
  python pipeline/asset_store.py --upload   # also upload new or changed assets (main branch)
Uploads need GITHUB_TOKEN with contents: write and GITHUB_REPOSITORY.
The plan is written to dist/data/asset-store.json (site path, asset url, bytes, sha256).
"""
import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from current_catalog import BASE

DIST = Path('dist')
RULES = Path('data/reference/asset-store.json')
TEXT = {'.html', '.js', '.json', '.xml', '.txt', '.css'}


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def plan(rules, repo):
    entries, names = [], {}
    for path in sorted((DIST / 'downloads').rglob('*')):
        if not path.is_file():
            continue
        site = path.relative_to(DIST).as_posix()
        size = path.stat().st_size
        always = any(site.startswith(prefix) for prefix in rules.get('always', []))
        # data files are read by page scripts, which cannot fetch from the release (no CORS)
        if (size < rules['minBytes'] and not always) or site in rules.get('keep', []) or path.suffix == '.json':
            continue
        base_name = rules.get('names', {}).get(site, path.name)
        digest = sha(path)
        base = Path(base_name)
        name = f'{base.stem}--sha256-{digest}{base.suffix}'
        if len(name.encode('utf-8')) > 255 or base.name != base_name:
            raise SystemExit(f'Asset base name must be a short plain filename: {base_name}')
        if name in names and names[name] != (digest, size):
            raise SystemExit(f'Immutable asset name collision: {name}')
        names[name] = (digest, size)
        url = f'https://github.com/{repo}/releases/download/{rules["release"]}/{urllib.parse.quote(name)}'
        entries.append(dict(site=site, name=name, displayName=base_name, url=url, bytes=size, sha256=digest))
    return entries


def rewrite(entries):
    swaps = {}
    for e in entries:
        local = f'{BASE}/{e["site"]}'
        swaps[local] = e['url']
        swaps[f'{BASE}/{urllib.parse.quote(e["site"])}'] = e['url']
    changed = 0
    for path in DIST.rglob('*'):
        if path.suffix not in TEXT or not path.is_file():
            continue
        text = path.read_text(errors='surrogateescape')
        new = text
        for local, url in swaps.items():
            if local in new:
                new = new.replace(f'"{local}"', f'"{url}"').replace(f"'{local}'", f"'{url}'")
        if new != text:
            path.write_text(new, errors='surrogateescape')
            changed += 1
    return changed


def api(method, url, token, data=None, kind='application/json'):
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': kind})
    with urllib.request.urlopen(req, timeout=600) as r:
        body = r.read()
    return json.loads(body) if body else None


def remote_sha(url):
    """Verify a public release asset when GitHub does not return a digest. No token is forwarded."""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != 'https' or parsed.hostname != 'github.com':
        raise SystemExit('Missing or unexpected public release download URL')
    h = hashlib.sha256()
    size = 0
    with urllib.request.urlopen(url, timeout=600) as response:
        for block in iter(lambda: response.read(1 << 20), b''):
            h.update(block)
            size += len(block)
    return h.hexdigest(), size


def verify_asset(asset, entry):
    """A same-size file is insufficient evidence of identity; require the complete SHA-256."""
    if asset.get('size') != entry['bytes']:
        raise SystemExit(f'Immutable asset size conflict: {entry["name"]}; existing file preserved')
    digest = asset.get('digest')
    expected = 'sha256:' + entry['sha256']
    if not digest:
        digest, size = remote_sha(asset.get('browser_download_url', ''))
        if size != entry['bytes']:
            raise SystemExit(f'Immutable asset download size conflict: {entry["name"]}')
        digest = 'sha256:' + digest
    if digest != expected:
        raise SystemExit(f'Immutable asset hash conflict: {entry["name"]}; existing file preserved')


def upload(entries, rules, repo, token):
    root = f'https://api.github.com/repos/{repo}'
    tag = rules['release']
    try:
        release = api('GET', f'{root}/releases/tags/{tag}', token)
    except urllib.error.HTTPError as err:
        if err.code != 404:
            raise
        release = api('POST', f'{root}/releases', token, json.dumps(dict(
            tag_name=tag, name='Download store', make_latest='false',
            body='Versioned downloads for SoCal Super Standards. Earlier assets are preserved.')).encode())
    assets, page = [], 1
    while True:
        batch = api('GET', f'{root}/releases/{release["id"]}/assets?per_page=100&page={page}', token)
        assets += batch
        if len(batch) < 100:
            break
        page += 1
    current = {a['name']: a for a in assets}
    new_names = {e['name'] for e in entries} - current.keys()
    if len(assets) + len(new_names) > 1000:
        raise SystemExit('This release would exceed 1000 assets. Configure a new versioned release tag; '
                         'no existing assets were deleted.')
    target = release['upload_url'].split('{')[0]
    sent = 0
    for e in entries:
        have = current.get(e['name'])
        if have:
            verify_asset(have, e)
            continue
        data = (DIST / e['site']).read_bytes()
        if len(data) != e['bytes'] or hashlib.sha256(data).hexdigest() != e['sha256']:
            raise SystemExit(f'Source changed after planning: {e["site"]}; nothing uploaded for it')
        # Upload directly under its immutable name. Never DELETE, PATCH, or rename an older asset.
        new = api('POST', f'{target}?name={urllib.parse.quote(e["name"])}', token, data, 'application/octet-stream')
        verify_asset(new, e)
        current[e['name']] = new
        sent += 1
        print(f'  uploaded {e["name"]} ({e["bytes"]:,} bytes)')
    return sent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--upload', action='store_true')
    args = ap.parse_args()
    rules = json.loads(RULES.read_text())
    repo = os.environ.get('GITHUB_REPOSITORY', rules.get('repository', ''))
    entries = plan(rules, repo)
    if args.upload:
        token = os.environ.get('GITHUB_TOKEN')
        if not token:
            sys.exit('GITHUB_TOKEN is required for --upload')
        print(f'Store: {upload(entries, rules, repo, token)} asset(s) uploaded')
    changed = rewrite(entries)
    for e in entries:
        (DIST / e['site']).unlink()
    out = DIST / 'data/asset-store.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(dict(release=rules['release'], assets=entries), indent=1) + '\n')
    moved = sum(e['bytes'] for e in entries)
    print(f'Store: {len(entries)} file(s), {moved:,} bytes moved off Pages; links rewritten in {changed} file(s)')


if __name__ == '__main__':
    main()
