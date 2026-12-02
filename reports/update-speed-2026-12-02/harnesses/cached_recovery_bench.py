#!/usr/bin/env python3
"""Benchmark pinned recovery using recorded connector metadata and public assets.

No GitHub REST/GraphQL request, mutation, build, or publication is allowed.
The supplied successful deployment is pinned: this does not benchmark live
deployment discovery. Only actual artifact expiry is overridden for the
forced-expiry branch, and public asset bytes pass the production validators.
"""
from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
import shutil
import tempfile
import urllib.parse
import urllib.request
from unittest import mock

from benchmark_updates import Report, ROOT, DEFAULT_REPO, DEFAULT_SITE, hash_file, inventory_identity, modules


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trials', type=int, default=3)
    parser.add_argument('--metadata', type=Path, default=ROOT / 'recovery_metadata')
    parser.add_argument('--max-network-bytes', type=int, default=1_700_000_000)
    args = parser.parse_args()
    if not 3 <= args.trials <= 5:
        parser.error('Use 3 to 5 trials.')
    publisher, snapshots = modules(DEFAULT_REPO)
    report = Report(ROOT / 'cached_recovery_results.json', 'cached-metadata-public-release-download', args)
    metadata = {name: json.loads((args.metadata / (name + '.json')).read_text())
                for name in ('release', 'tag', 'run', 'jobs', 'artifacts')}
    run, release = metadata['run'], metadata['release']
    jobs = [job for job in metadata['jobs']['jobs'] if job['name'] == 'deploy']
    if len(jobs) != 1:
        raise RuntimeError('The supplied deployment job is ambiguous.')
    job = jobs[0]
    assert (job['run_id'], job['run_attempt'], job['head_sha'], job['status'], job['conclusion']) == (
        run['id'], run['run_attempt'], run['head_sha'], 'completed', 'success')
    assert (run['status'], run['conclusion'], run['head_branch']) == ('completed', 'success', 'main')
    supplied = dict(run, _deploy_job_id=job['id'], _deploy_started_at=job['started_at'],
                    _deploy_completed_at=job['completed_at'])
    repository = run['repository']['full_name']
    artifact_path = f"/actions/runs/{run['id']}/artifacts?per_page=100"
    tag = snapshots.snapshot_tag(run)
    assets = {asset['id']: asset for asset in release['assets']}
    recorded = {artifact_path: metadata['artifacts'],
                '/releases/tags/' + tag: release,
                f"/releases/{release['id']}/assets?per_page=100": release['assets'],
                '/git/ref/tags/' + tag: metadata['tag']}
    budget = {'reserved_bytes': 0, 'maximum_bytes': args.max_network_bytes}

    class CachedPublicAPI(publisher.GitHub):
        def __init__(self, *, expired=False):
            super().__init__(repository, '')
            self.expired = expired
            self.metadata_reads = []
            self.asset_requests = []

        def get(self, path):
            if path not in recorded:
                raise RuntimeError('Unrecorded metadata path; network API access is forbidden.')
            self.metadata_reads.append(path)
            result = copy.deepcopy(recorded[path])
            if path == artifact_path and self.expired:
                for artifact in result['artifacts']:
                    if artifact['id'] == original['id']:
                        artifact['expired'] = True
            return result

        def request(self, path):
            prefix = '/releases/assets/'
            if not path.startswith(prefix) or not path[len(prefix):].isdigit():
                raise RuntimeError('Only verified public release-asset reads are permitted.')
            asset_id = int(path[len(prefix):])
            asset = assets[asset_id]
            url = asset['browser_download_url']
            parsed = urllib.parse.urlparse(url)
            if (parsed.scheme != 'https' or parsed.hostname != 'github.com' or parsed.query or
                    parsed.username or parsed.password or
                    parsed.path != f"/{repository}/releases/download/{tag}/{asset['name']}"):
                raise RuntimeError('Unexpected public release-asset URL.')
            if budget['reserved_bytes'] + asset['size'] > budget['maximum_bytes']:
                raise RuntimeError('Public asset transfer would exceed the explicit byte budget.')
            budget['reserved_bytes'] += asset['size']
            self.asset_requests.append({'asset_id': asset_id, 'expected_bytes': asset['size']})
            return urllib.request.Request(url, headers={'User-Agent': 'StreetDesignStudio-read-only-benchmark'})

    original = publisher.run_artifact(CachedPublicAPI(), supplied)
    assert publisher.artifact_available(original)
    local_actions = ROOT / 'new_actions_artifact.zip'
    assert local_actions.stat().st_size == original['size_in_bytes']
    assert hash_file(local_actions) == original['digest'].removeprefix('sha256:')
    report.value.update({
        'baseline': {'source_commit': run['head_sha'], 'run_id': run['id'], 'run_attempt': run['run_attempt'],
                     'deploy_job_id': job['id'], 'artifact_id': original['id'],
                     'archive_bytes': original['size_in_bytes'], 'archive_digest': original['digest'],
                     'snapshot_release_id': release['id'], 'snapshot_tag': tag},
        'limitations': [
            'Production live deployment discovery was stopped by the anonymous API quota; no completed live lookup timing exists.',
            'Successful deployment proof is supplied from previously verified connector metadata, not rediscovered within these trials.',
            'Metadata reads use recorded connector responses; only the actual artifact expired flag is overridden.',
            'Release assets are downloaded through their public GitHub download URL; this is not the authenticated API endpoint timing.',
            'Client transfer performance is not GitHub-hosted runner performance; OS and service caches are uncontrolled.'
        ],
        'metadata_sha256': {name: hash_file(args.metadata / (name + '.json')) for name in metadata},
        'budget': budget})
    report.save()

    recovered = None
    try:
        for trial in range(1, args.trials + 1):
            api = CachedPublicAPI(expired=True)
            def recover():
                with mock.patch.object(publisher, 'deployed_run', return_value=copy.deepcopy(supplied)):
                    selected, result = publisher.deployed_baseline(api, 0, repo=DEFAULT_REPO, head=run['head_sha'])
                assert selected['id'] == run['id'] and selected['run_attempt'] == run['run_attempt']
                assert result['storage'] == 'release' and result['id'] == original['id']
                assert result['digest'] == original['digest'] and result['size_in_bytes'] == original['size_in_bytes']
                return result
            recovered = report.measure('forced_expiry_selection_cached_metadata_public_receipt', trial, recover,
                lambda result: {'cached_metadata_reads': len(api.metadata_reads),
                                'public_asset_requests': api.asset_requests, 'forced_expiry': True,
                                'archive_digest': result['digest']})
        expected = publisher.file_hashes(DEFAULT_SITE)
        for trial in range(1, args.trials + 1):
            api = CachedPublicAPI()
            with tempfile.TemporaryDirectory(prefix='public-recovery-', dir=ROOT) as temporary:
                archive = Path(temporary) / 'archive.zip'
                report.measure('public_release_archive_transfer_and_digest', trial,
                    lambda: api.download(recovered, archive),
                    lambda _: {'bytes': archive.stat().st_size, 'archive_digest': recovered['digest'],
                               'public_asset_requests': api.asset_requests})
                assert archive.stat().st_size == local_actions.stat().st_size
                assert hash_file(archive) == hash_file(local_actions)
                if trial == 1:
                    destination = Path(temporary) / 'site'
                    report.measure('recovered_archive_extraction', trial,
                                   lambda: publisher.unpack_artifact(archive, destination))
                    actual = report.measure('recovered_full_file_inventory', trial,
                        lambda: publisher.file_hashes(destination), lambda result: {'files': len(result)})
                    if actual != expected:
                        raise RuntimeError('Recovered archive changes the published file set or bytes.')
                    report.value['recovery_inventory'] = {'files': len(actual),
                        'html_files': sum(path.endswith('.html') for path in actual),
                        'expanded_bytes': sum(path.stat().st_size for path in destination.rglob('*') if path.is_file()),
                        'inventory_sha256': inventory_identity(actual),
                        'all_published_files_unchanged': True, 'exact_new_actions_zip_match': True}
                    shutil.copyfile(archive, ROOT / 'verified_recovery_archive.zip')
                    (ROOT / 'verified_recovery_receipt.json').write_bytes(snapshots.canonical(recovered['recovery_receipt']))
                    report.save()
    except Exception as error:
        report.value['stopped'] = {'type': type(error).__name__,
                                  'message': str(error) if isinstance(error, RuntimeError) else type(error).__name__}
        report.save()
        raise
    report.complete()


if __name__ == '__main__':
    main()
