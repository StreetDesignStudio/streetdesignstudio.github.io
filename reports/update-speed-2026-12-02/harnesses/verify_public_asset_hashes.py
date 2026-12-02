"""Read-only, bounded public asset verification against a Git commit."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from hashlib import sha256
import argparse
import json
from pathlib import Path
import subprocess
import time
from urllib.request import Request, urlopen

parser = argparse.ArgumentParser()
parser.add_argument('--repo', type=Path, required=True)
parser.add_argument('--commit', required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--exclude', action='append', default=[])
args = parser.parse_args()
source = lambda path: subprocess.check_output(['git', 'show', args.commit + ':' + path], cwd=args.repo)
manifest = json.loads(source('data/reference/targeted-release.json'))
all_paths = next(op['paths'] for op in manifest['operations'] if op['type'] == 'copy_public')
paths = [p for p in all_paths if p not in args.exclude]
assert len(paths) <= 20 and all(p.startswith('public/') for p in paths)
expected = {p: {'sha256': sha256(source(p)).hexdigest(), 'bytes': len(source(p))} for p in paths}
start = time.monotonic()
started_at = datetime.now(timezone.utc).isoformat()
deadline = start + 50
maximum_bytes_per_file = 2 * 1024 * 1024

def verify(path):
    t0 = time.monotonic()
    item = {'source_path': path, 'expected_sha256': expected[path]['sha256'], 'expected_bytes': expected[path]['bytes']}
    url = 'https://streetdesignstudio.github.io/' + path.removeprefix('public/') + '?v=' + expected[path]['sha256'][:12]
    item['url'] = url
    try:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Overall verification deadline reached before request')
        req = Request(url, headers={'User-Agent': 'StreetDesignStudio-readonly-asset-verification/1.0', 'Accept-Encoding': 'identity'})
        with urlopen(req, timeout=min(12, remaining)) as response:
            item['http_status'] = response.status
            item['content_type'] = response.headers.get('Content-Type')
            item['last_modified'] = response.headers.get('Last-Modified')
            digest = sha256()
            size = 0
            while True:
                if time.monotonic() > deadline:
                    raise TimeoutError('Overall verification deadline reached during body transfer')
                chunk = response.read(65536)
                if not chunk:
                    break
                size += len(chunk)
                if size > maximum_bytes_per_file:
                    raise ValueError('Asset exceeds the verification body cap')
                digest.update(chunk)
            item['actual_sha256'] = digest.hexdigest()
            item['actual_bytes'] = size
            item['match'] = item['http_status'] == 200 and digest.hexdigest() == item['expected_sha256'] and size == item['expected_bytes']
    except Exception as exc:
        item['match'] = False
        item['error'] = type(exc).__name__ + ': ' + str(exc)
    item['wall_seconds'] = round(time.monotonic() - t0, 6)
    return item

results = []
with ThreadPoolExecutor(max_workers=4) as pool:
    for task in as_completed([pool.submit(verify, p) for p in paths]):
        item = task.result()
        results.append(item)
        print(json.dumps({'source_path': item['source_path'], 'match': item['match'], 'wall_seconds': item['wall_seconds'], 'error': item.get('error')}), flush=True)

results.sort(key=lambda i: paths.index(i['source_path']))
output = {
    'schema_version': 1,
    'method': 'Read-only concurrent HTTPS GET of public assets, compared byte-for-byte by size and SHA-256 with git show at the deployed commit. Version query uses the expected hash prefix.',
    'repository': 'https://github.com/StreetDesignStudio/streetdesignstudio.github.io',
    'source_commit': args.commit, 'started_at_utc': started_at,
    'finished_at_utc': datetime.now(timezone.utc).isoformat(),
    'wall_seconds': round(time.monotonic() - start, 6),
    'concurrency': 4, 'request_timeout_seconds': 12, 'overall_deadline_seconds': 50,
    'maximum_bytes_per_file': maximum_bytes_per_file,
    'manifest_public_asset_count': len(all_paths), 'verified_asset_count': len(results),
    'excluded_source_paths': args.exclude,
    'all_verified_assets_match': all(i['match'] for i in results),
    'downloaded_bytes': sum(i.get('actual_bytes', 0) for i in results),
    'limitations': (['Excluded paths are not covered by this verification.'] if args.exclude else []) + ['HTTP byte verification does not prove browser interaction or completion of a user download.'],
    'assets': results,
}
args.output.write_text(json.dumps(output, indent=2) + '\n')
print(json.dumps({k: output[k] for k in ('verified_asset_count', 'all_verified_assets_match', 'downloaded_bytes', 'wall_seconds')}), flush=True)
raise SystemExit(0 if output['all_verified_assets_match'] else 1)
