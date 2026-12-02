#!/usr/bin/env python3
"""Read-only update benchmarks; never build, upload, dispatch, or publish.

Local runs operate on temporary copies of a verified published site. Network
runs use only GETs and verified downloads, and require --allow-network-read.
The private Pages recovery writer is never called. Results are checkpointed
after every trial. Filesystem caches are not cleared or otherwise controlled.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import copy
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parent
WORK = ROOT.parent
DEFAULT_REPO = WORK / 'site-backend'
DEFAULT_ARCHIVE = WORK / 'pages-baseline-9285de5a.zip'
DEFAULT_SITE = WORK / 'backend-baseline-files'
BASELINE_SIZE = 250_266_957
BASELINE_SHA256 = 'bba4861606cc4b9b8aabb54f4883d5d0d9f9f8b5e155772b56277e2fda5cfdf6'
COPY_PATHS = ['public/js/sign-cart.js', 'public/js/sign-cart-worker.js',
              'public/js/sign-cart-zip.js', 'public/js/site.js', 'public/js/sign-cart.css']


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def hash_file(path):
    checksum = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b''):
            checksum.update(chunk)
    return checksum.hexdigest()


def inventory_identity(hashes):
    return hashlib.sha256(json.dumps(hashes, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def summarize(rows):
    stages = {}
    for name in sorted({row['stage'] for row in rows}):
        samples = [row for row in rows if row['stage'] == name]
        times = [row['wall_seconds'] for row in samples]
        stages[name] = {'trials': len(samples), 'median_seconds': statistics.median(times),
                        'min_seconds': min(times), 'max_seconds': max(times),
                        'median_cpu_seconds': statistics.median(row['cpu_seconds'] for row in samples)}
        if all('api_calls' in row for row in samples):
            stages[name]['api_calls_each_trial'] = [row['api_calls'] for row in samples]
        if all('bytes' in row for row in samples):
            stages[name]['bytes_each_trial'] = [row['bytes'] for row in samples]
    return stages


class Report:
    def __init__(self, path, kind, args):
        self.path = path
        self.value = {'version': 1, 'kind': kind, 'started_at': timestamp(),
                      'environment': {'python': platform.python_version(),
                                      'platform': platform.platform(), 'cpu_count': os.cpu_count(),
                                      'cache_control': 'OS/filesystem caches uncontrolled; repeated trials may be warm',
                                      'cpu_scope': 'Python process CPU only; wall time includes child JavaScript syntax checks'},
                      'arguments': {key: str(value) if isinstance(value, Path) else value
                                    for key, value in vars(args).items()},
                      'trials': []}
        self.save()

    def save(self):
        self.value['summary'] = summarize(self.value['trials'])
        temporary = self.path.with_suffix(self.path.suffix + '.tmp')
        temporary.write_text(json.dumps(self.value, indent=2) + '\n')
        temporary.replace(self.path)

    def measure(self, stage, trial, function, details=None):
        wall, cpu = time.perf_counter(), time.process_time()
        try:
            result = function()
        except Exception as error:
            self.value.setdefault('incomplete_trials', []).append({
                'stage': stage, 'trial': trial, 'wall_seconds': time.perf_counter() - wall,
                'cpu_seconds': time.process_time() - cpu, 'error_type': type(error).__name__})
            self.save()
            raise
        row = {'stage': stage, 'trial': trial, 'wall_seconds': time.perf_counter() - wall,
               'cpu_seconds': time.process_time() - cpu}
        if details is not None:
            row.update(details(result))
        self.value['trials'].append(row)
        self.save()
        print(json.dumps(row), flush=True)
        return result

    def complete(self):
        self.value['completed_at'] = timestamp()
        self.save()
        print(json.dumps({'report': str(self.path), 'summary': self.value['summary']}, indent=2), flush=True)


def modules(repo):
    sys.path.insert(0, str(repo))
    from pipeline import targeted_publish, pages_snapshot
    return targeted_publish, pages_snapshot


def local(args):
    release, _ = modules(args.repo)
    report = Report(args.output or ROOT / 'local_results.json', 'local', args)
    if args.archive.stat().st_size != BASELINE_SIZE or hash_file(args.archive) != BASELINE_SHA256:
        raise SystemExit('The local baseline archive does not match its verified Actions digest.')
    baseline = release.file_hashes(args.site)
    files = sorted(path for path in args.site.rglob('*') if path.is_file())
    size = sum(path.stat().st_size for path in files)
    report.value['baseline'] = {'archive_bytes': BASELINE_SIZE, 'archive_sha256': BASELINE_SHA256,
                                'files': len(baseline), 'html_files': sum(path.suffix == '.html' for path in files),
                                'expanded_bytes': size, 'inventory_sha256': inventory_identity(baseline)}
    report.value['module_sha256'] = hash_file(args.repo / 'pipeline/targeted_publish.py')
    report.save()
    print(json.dumps({'baseline': report.value['baseline']}), flush=True)

    # Extraction is measured independently of fixture cleanup and checks.
    for trial in range(1, args.trials + 1):
        report.measure('archive_sha256', trial, lambda: hash_file(args.archive),
                       lambda result: {'bytes': BASELINE_SIZE, 'verified': result == BASELINE_SHA256})
        with tempfile.TemporaryDirectory(prefix='extract-', dir=ROOT) as temporary:
            destination = Path(temporary) / 'dist'
            report.measure('verified_archive_extraction', trial,
                           lambda: release.unpack_artifact(args.archive, destination),
                           lambda _: {'files': len(baseline), 'expanded_bytes': size})
            extracted = report.measure('full_file_integrity_inventory', trial,
                                      lambda: release.file_hashes(destination),
                                      lambda hashes: {'files': len(hashes), 'bytes': size,
                                                      'inventory_sha256': inventory_identity(hashes)})
            if extracted != baseline:
                raise RuntimeError('Extraction changed the published file set or bytes.')

    backend_manifest = {'backend_only': True, 'operations': [],
                        'changes': {release.MANIFEST: {'after': '$manifest'},
                                    'pipeline/targeted_publish.py': {'after': '0' * 64}}}
    with tempfile.TemporaryDirectory(prefix='operations-', dir=ROOT) as temporary:
        temporary = Path(temporary)
        destination, fixture = temporary / 'dist', temporary / 'source'
        shutil.copytree(args.site, destination)
        fixture.mkdir()
        for source_name in COPY_PATHS:
            source = fixture / source_name
            source.parent.mkdir(parents=True, exist_ok=True)
            original = args.site / source_name.removeprefix('public/')
            source.write_bytes(original.read_bytes() + b'\n/* Read-only benchmark fixture. */\n')
        for trial in range(1, args.trials + 1):
            result = report.measure('backend_only_apply', trial,
                                    lambda: release.apply_operations(fixture, destination, backend_manifest),
                                    lambda outputs: {'changed_files': len(outputs), 'site_files': len(baseline)})
            if result:
                raise RuntimeError('Backend-only fixture changed a published file.')
        if release.file_hashes(destination) != baseline:
            raise RuntimeError('Backend-only benchmark failed file preservation.')
        for count in (1, 5):
            paths = COPY_PATHS[:count]
            manifest = {'changes': {path: {'after': hash_file(fixture / path)} for path in paths},
                        'operations': [{'type': 'copy_public', 'paths': paths}]}
            for trial in range(1, args.trials + 1):
                # Restore only our test copies outside the timed operation.
                for name in paths:
                    relative = name.removeprefix('public/')
                    shutil.copyfile(args.site / relative, destination / relative)
                result = report.measure(f'copy_{count}_public_assets', trial,
                                        lambda: release.apply_operations(fixture, destination, manifest),
                                        lambda outputs: {'changed_files': len(outputs),
                                                         'source_bytes': sum((fixture / path).stat().st_size for path in paths),
                                                         'site_files': len(baseline)})
                if set(result) != {path.removeprefix('public/') for path in paths}:
                    raise RuntimeError('Asset copy changed an unapproved path.')
            final = release.file_hashes(destination)
            changed = {path for path in baseline if final.get(path) != baseline[path]}
            if changed != {path.removeprefix('public/') for path in paths} or final.keys() != baseline.keys():
                raise RuntimeError('Asset copy changed the baseline outside the expected asset set.')
            for name in paths:
                relative = name.removeprefix('public/')
                shutil.copyfile(args.site / relative, destination / relative)
    if release.file_hashes(args.site) != baseline:
        raise RuntimeError('The immutable local published baseline was modified.')
    report.complete()


def network(args):
    if not args.allow_network_read:
        raise SystemExit('Network benchmarks require --allow-network-read after the initial repair publishes.')
    release, snapshot = modules(args.repo)
    report = Report(args.output or ROOT / 'network_results.json', 'network-read-only', args)
    report.value['limitations'] = ['Client transfer rates are not GitHub-hosted runner transfer rates.',
                                   'No upload or publication is performed; CI timings provide those costs.',
                                   'Anonymous API quotas can limit the lookup series; partial trials are reported honestly.',
                                   'Forced-expiry trials replay freshly captured deployment evidence and override only expiry.']
    quota = {'remaining': None, 'reset': None}
    evidence = {}

    class ReadOnlyAPI(release.GitHub):
        def __init__(self):
            super().__init__(args.repository, os.environ.get('GITHUB_TOKEN', ''))
            self.calls, self.request_paths = [], []

        def request(self, path):
            if quota['remaining'] is not None:
                if quota['remaining'] < 1:
                    raise RuntimeError('API quota exhausted; no additional request was sent.')
                quota['remaining'] -= 1
            self.request_paths.append(path)
            request = super().request(path)
            if not self.token:
                request.remove_header('Authorization')
            return request

        def note_quota(self, headers):
            remaining, reset = headers.get('X-RateLimit-Remaining'), headers.get('X-RateLimit-Reset')
            if remaining is not None and str(remaining).isdigit():
                remaining = int(remaining)
                # Keep a conservative local count when cache headers are stale.
                quota['remaining'] = remaining if quota['remaining'] is None else min(quota['remaining'], remaining)
            if reset is not None and str(reset).isdigit():
                quota['reset'] = int(reset)

        def get(self, path):
            start, count = time.perf_counter(), len(self.request_paths)
            def read(deadline):
                try:
                    with urllib.request.urlopen(self.request(path),
                            timeout=self.remaining_timeout(deadline, 30)) as response:
                        self.note_quota(response.headers)
                        return json.load(response)
                except urllib.error.HTTPError as error:
                    self.note_quota(error.headers or {})
                    raise
            try:
                value = self.retry(read, 'Read-only benchmark API request')
                evidence[path] = copy.deepcopy(value)
                return value
            finally:
                self.calls.append({'path': path, 'seconds': time.perf_counter() - start,
                                   'attempts': len(self.request_paths) - count})
                report.value['api_quota'] = dict(quota)
                report.value['last_api_attempt'] = {'calls': self.calls, 'request_paths': self.request_paths}
                report.save()
                (ROOT / 'live_api_evidence.partial.json').write_text(json.dumps(evidence, indent=2) + '\n')

    def discover(api):
        run = release.deployed_run(api, 0)
        artifact = release.run_artifact(api, run)
        if not release.artifact_available(artifact):
            raise RuntimeError('The normal Actions baseline is unavailable; comparison needs a common live baseline.')
        return run, artifact

    identity, last_run, last_artifact, lookup_cost = None, None, None, None
    try:
        for trial in range(1, args.trials + 1):
            if lookup_cost is not None and quota['remaining'] is not None and quota['remaining'] < lookup_cost + 15:
                report.value.setdefault('unavailable', []).append({
                    'stage': 'baseline_provenance_lookup', 'remaining_trials': args.trials - trial + 1,
                    'reason': 'Insufficient anonymous API allowance to repeat lookup and preserve the recovery verification budget.'})
                break
            api = ReadOnlyAPI()
            run, artifact = report.measure('baseline_provenance_lookup', trial, lambda: discover(api),
                                          lambda value: {'api_calls': len(api.request_paths),
                                                          'requests': api.calls, 'run_id': value[0]['id'],
                                                          'run_attempt': value[0]['run_attempt'],
                                                          'artifact_id': value[1]['id']})
            lookup_cost = len(api.request_paths)
            current = (run['id'], run['run_attempt'], run['head_sha'], artifact['id'], artifact['digest'])
            if identity is not None and identity != current:
                raise RuntimeError('The live baseline changed during the series; do not combine different releases.')
            identity, last_run, last_artifact = current, run, artifact
        report.value['baseline'] = {'run_id': last_run['id'], 'run_attempt': last_run['run_attempt'],
                                    'source_commit': last_run['head_sha'], 'artifact_id': last_artifact['id'],
                                    'archive_bytes': last_artifact['size_in_bytes'], 'archive_digest': last_artifact['digest']}
        (ROOT / 'live_api_evidence.json').write_text(json.dumps(evidence, indent=2) + '\n')
        proof_evidence = copy.deepcopy(evidence)
        artifact_path = f"/actions/runs/{last_run['id']}/artifacts?per_page=100"
        head = subprocess.check_output(['git', '-C', str(args.repo), 'rev-parse', 'HEAD'], text=True).strip()

        tag_path = '/releases/tags/' + snapshot.snapshot_tag(last_run)
        class ExpiredEvidenceAPI(ReadOnlyAPI):
            def get(self, path):
                if path == tag_path and getattr(self, 'published_release', None) is not None:
                    return copy.deepcopy(self.published_release)
                if path in proof_evidence:
                    value = copy.deepcopy(proof_evidence[path])
                    if path == artifact_path:
                        for artifact in value['artifacts']:
                            if artifact['id'] == last_artifact['id']:
                                artifact['expired'] = True
                    return value
                return super().get(path)

        recovered = None
        for trial in range(1, args.trials + 1):
            if quota['remaining'] is not None and quota['remaining'] < 5:
                report.value.setdefault('unavailable', []).append({
                    'stage': 'forced_expiry_recovery_selection', 'remaining_trials': args.trials - trial + 1,
                    'reason': 'API allowance cannot cover the next recovery verification.'})
                break
            api = ExpiredEvidenceAPI()
            def recover_expired():
                # Confirm this exact published tag exists with GET before the
                # production fallback can enter draft reconciliation. No POSTs.
                published = api.get(tag_path)
                if published.get('draft') is not False:
                    raise RuntimeError('The baseline recovery release is not published.')
                api.published_release = published
                selected, restored = release.deployed_baseline(api, 0, repo=args.repo, head=head)
                if (selected['id'], selected['run_attempt'], selected['head_sha']) != identity[:3]:
                    raise RuntimeError('Forced expiry selected the wrong deployed baseline.')
                if restored.get('storage') != 'release' or restored['digest'] != last_artifact['digest']:
                    raise RuntimeError('Forced expiry did not recover the exact Actions archive.')
                return restored
            recovered = report.measure('forced_expiry_recovery_selection', trial, recover_expired,
                                       lambda value: {'api_calls': len(api.request_paths), 'requests': api.calls,
                                                       'snapshot_tag': value['snapshot_tag'],
                                                       'archive_bytes': value['size_in_bytes'],
                                                       'replayed_provenance': True, 'forced_expiry': True})
        if recovered is None:
            raise RuntimeError('No verified recovery artifact is available for transfer trials.')
        source_types = [('release_archive_transfer_and_readback', recovered)]
        if os.environ.get('GITHUB_TOKEN'):
            source_types.insert(0, ('actions_archive_transfer', last_artifact))
        else:
            report.value.setdefault('unavailable', []).append({
                'stage': 'actions_archive_transfer',
                'reason': 'Direct Actions ZIP requires authenticated API access; no token is supplied. Use one connector download for equality verification.'})
        planned = last_artifact['size_in_bytes'] * args.trials * len(source_types)
        if planned > args.max_network_bytes:
            raise RuntimeError(f'Transfer series would read {planned} bytes, beyond the explicit benchmark budget.')
        report.value['planned_archive_transfer_bytes'] = planned
        report.save()
        for label, artifact in source_types:
            for trial in range(1, args.trials + 1):
                api = ReadOnlyAPI()
                with tempfile.TemporaryDirectory(prefix='network-', dir=ROOT) as temporary:
                    target = Path(temporary) / 'archive.zip'
                    report.measure(label, trial, lambda: api.download(artifact, target),
                                   lambda _: {'api_calls': len(api.request_paths), 'bytes': target.stat().st_size,
                                              'verified_digest': artifact['digest']})
                    if label == 'release_archive_transfer_and_readback' and trial == 1:
                        destination = Path(temporary) / 'site'
                        release.unpack_artifact(target, destination)
                        actual = release.file_hashes(destination)
                        expected = release.file_hashes(args.site)
                        if actual != expected:
                            raise RuntimeError('Recovered archive differs from the published file inventory.')
                        report.value['recovery_inventory'] = {'files': len(actual),
                            'html_files': sum(path.endswith('.html') for path in actual),
                            'expanded_bytes': sum(path.stat().st_size for path in destination.rglob('*') if path.is_file()),
                            'inventory_sha256': inventory_identity(actual), 'all_published_bytes_equal': True}
                        shutil.copyfile(target, ROOT / 'verified_recovery_archive.zip')
                        report.save()
    except Exception as error:
        report.value['stopped'] = {'type': type(error).__name__, 'message': str(error) if isinstance(error, RuntimeError) else type(error).__name__,
                                   'at': timestamp(), 'api_quota': dict(quota)}
        report.save()
        raise
    report.complete()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['local', 'network'])
    parser.add_argument('--repo', type=Path, default=DEFAULT_REPO)
    parser.add_argument('--archive', type=Path, default=DEFAULT_ARCHIVE)
    parser.add_argument('--site', type=Path, default=DEFAULT_SITE)
    parser.add_argument('--repository', default='StreetDesignStudio/streetdesignstudio.github.io')
    parser.add_argument('--trials', type=int, default=3)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--allow-network-read', action='store_true')
    parser.add_argument('--max-network-bytes', type=int, default=2_000_000_000)
    args = parser.parse_args()
    if not 3 <= args.trials <= 5:
        parser.error('Use 3 to 5 measured trials.')
    if args.mode == 'local':
        local(args)
    else:
        network(args)


if __name__ == '__main__':
    main()
