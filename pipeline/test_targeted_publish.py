"""Publication safety regressions; these do not build or publish the site."""
import io
import http.client
import json
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import unittest
import urllib.error
from types import SimpleNamespace
from unittest.mock import Mock, patch
import zipfile

from pipeline import targeted_publish as release
from pipeline import illustration_release as illustration
from pipeline import studio_illustrations as studio


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.command('init', '-q')
        self.command('config', 'user.name', 'Focused publication test')
        self.command('config', 'user.email', 'test@example.invalid')
        (self.repo / 'source.css').write_text('before')
        (self.repo / 'retained.svg').write_text('reviewed retained artwork')
        self.commit('baseline')
        self.base = self.command('rev-parse', 'HEAD')
        (self.repo / 'source.css').write_text('after')
        self.manifest = {
            'version': 1, 'repository': 'owner/site', 'baseline_commit': self.base,
            'changes': {
                'source.css': {'before': release.digest(b'before'), 'after': release.digest(b'after')},
                release.MANIFEST: {'before': None, 'after': '$manifest'},
            },
            'operations': [],
        }
        self.manifest['checksum'] = release.manifest_digest(self.manifest)
        target = self.repo / release.MANIFEST
        target.parent.mkdir(parents=True)
        target.write_text(json.dumps(self.manifest))
        self.commit('focused release')
        self.head = self.command('rev-parse', 'HEAD')

    def command(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args],
                                       stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, message):
        self.command('add', '.')
        self.command('commit', '-qm', message)

    def validate(self, **kwargs):
        values = dict(repo=self.repo, manifest=self.manifest, base=self.base,
                      head=self.head, repository='owner/site')
        values.update(kwargs)
        return release.validate_manifest(**values)

    def test_exact_commit_and_hashes_are_eligible(self):
        self.validate()

    def test_unlisted_source_change_requires_full_build(self):
        (self.repo / 'unrelated.py').write_text('changed subsystem')
        self.commit('unrelated change')
        with self.assertRaisesRegex(release.FullBuildRequired, 'completely covered'):
            self.validate(head=self.command('rev-parse', 'HEAD'))

    def test_hash_mismatch_requires_full_build(self):
        self.manifest['changes']['source.css']['after'] = '0' * 64
        self.manifest['checksum'] = release.manifest_digest(self.manifest)
        with self.assertRaises(release.FullBuildRequired):
            self.validate()

    def test_changed_baseline_requires_full_build(self):
        with self.assertRaisesRegex(release.FullBuildRequired, 'baseline changed'):
            self.validate(base=self.head)

    def test_non_ancestor_requires_full_build(self):
        self.command('checkout', '--orphan', 'unrelated-history')
        self.commit('different history')
        with self.assertRaisesRegex(release.FullBuildRequired, 'not an ancestor'):
            self.validate(head=self.command('rev-parse', 'HEAD'))

    def test_dirty_checkout_cannot_supply_output(self):
        (self.repo / 'source.css').write_text('not the committed bytes')
        with self.assertRaisesRegex(release.FullBuildRequired, 'Checkout differs'):
            self.validate()

    def delete_in_release(self, path, retire):
        (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / path).write_text('old download')
        self.commit('add download')
        self.base = self.command('rev-parse', 'HEAD')
        (self.repo / path).unlink()
        self.manifest['baseline_commit'] = self.base
        self.manifest['changes'] = {
            path: {'before': release.digest(b'old download'), 'after': None},
            release.MANIFEST: {'before': release.digest(
                (self.repo / release.MANIFEST).read_bytes()), 'after': '$manifest'}}
        self.manifest['operations'] = (
            [{'type': 'retire_public', 'paths': [path]}] if retire else [])
        self.manifest['checksum'] = release.manifest_digest(self.manifest)
        (self.repo / release.MANIFEST).write_text(json.dumps(self.manifest))
        self.commit('retire download')
        self.head = self.command('rev-parse', 'HEAD')

    def test_retired_public_download_may_be_deleted(self):
        self.delete_in_release('public/downloads/old.lsp', retire=True)
        self.validate()

    def test_unretired_deletion_requires_full_build(self):
        self.delete_in_release('public/downloads/old.lsp', retire=False)
        with self.assertRaisesRegex(release.FullBuildRequired, 'Source deletions'):
            self.validate()

    def test_retire_removes_only_the_listed_deployed_download(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'downloads').mkdir()
            (root / 'downloads' / 'old.lsp').write_text('old download')
            (root / 'downloads' / 'kept.lsp').write_text('kept')
            manifest = {'changes': {'public/downloads/old.lsp': {
                'before': release.digest(b'old download'), 'after': None}},
                'operations': [{'type': 'retire_public', 'paths': ['public/downloads/old.lsp']}]}
            release.apply_operations(root, root, manifest)
            self.assertFalse((root / 'downloads' / 'old.lsp').exists())
            self.assertTrue((root / 'downloads' / 'kept.lsp').exists())
            manifest['operations'] = [{'type': 'retire_public', 'paths': ['public/index.html']}]
            with self.assertRaisesRegex(release.FullBuildRequired, 'Only public downloads and command figures'):
                release.apply_operations(root, root, manifest)

    def commit_inputs(self, inputs):
        self.manifest['source_inputs'] = inputs
        self.manifest['checksum'] = release.manifest_digest(self.manifest)
        (self.repo / release.MANIFEST).write_text(json.dumps(self.manifest))
        self.commit('bind immutable release inputs')
        self.head = self.command('rev-parse', 'HEAD')

    def test_unchanged_reviewed_input_is_hash_bound(self):
        self.commit_inputs({'retained.svg': release.digest(b'reviewed retained artwork')})
        self.validate()
        self.assertEqual(release.checked_source(self.repo, self.manifest, 'retained.svg'),
                         self.repo / 'retained.svg')

    def test_forged_immutable_input_hash_is_rejected(self):
        self.commit_inputs({'retained.svg': '0' * 64})
        with self.assertRaisesRegex(release.FullBuildRequired, 'Immutable source hash mismatch'):
            self.validate()

    def test_dirty_immutable_input_is_rejected(self):
        self.commit_inputs({'retained.svg': release.digest(b'reviewed retained artwork')})
        (self.repo / 'retained.svg').write_text('unreviewed replacement')
        with self.assertRaisesRegex(release.FullBuildRequired, 'Immutable source checkout differs'):
            self.validate()
        with self.assertRaisesRegex(release.FullBuildRequired, 'Output source hash mismatch'):
            release.checked_source(self.repo, self.manifest, 'retained.svg')

    def test_changed_source_cannot_be_declared_immutable(self):
        self.commit_inputs({'source.css': release.digest(b'after')})
        with self.assertRaisesRegex(release.FullBuildRequired, 'Source input also appears in changes'):
            self.validate()


class ArtifactTests(unittest.TestCase):
    def archive(self, root, members):
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w') as tar:
            for name, content, kind in members:
                info = tarfile.TarInfo(name)
                info.type = kind
                info.size = len(content) if kind == tarfile.REGTYPE else 0
                info.linkname = '../outside' if kind == tarfile.SYMTYPE else ''
                tar.addfile(info, io.BytesIO(content) if info.size else None)
        path = root / 'artifact.zip'
        with zipfile.ZipFile(path, 'w') as archive:
            archive.writestr('artifact.tar', buffer.getvalue())
        return path

    def test_valid_artifact_preserves_old_asset_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            archive = self.archive(root, [('index.html', b'home', tarfile.REGTYPE),
                                          ('old/face.webp', b'asset', tarfile.REGTYPE)])
            destination = root / 'dist'
            release.unpack_artifact(archive, destination)
            self.assertEqual((destination / 'old/face.webp').read_bytes(), b'asset')

    def test_traversal_and_symlinks_are_rejected(self):
        for name, kind in [('../outside', tarfile.REGTYPE), ('link', tarfile.SYMTYPE)]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                archive = self.archive(root, [(name, b'bad', kind)])
                with self.assertRaises(release.FullBuildRequired):
                    release.unpack_artifact(archive, root / 'dist')

    def test_successful_build_without_deployment_is_not_baseline(self):
        class API:
            repository = 'owner/site'

            def get(self, path):
                if path == '/actions/runs?branch=main&per_page=30':
                    return {'workflow_runs': [{
                        'id': 1, 'head_branch': 'main', 'head_sha': 'a' * 40,
                        'event': 'push', 'status': 'completed',
                        'conclusion': 'success', 'path': release.WORKFLOW,
                        'repository': {'id': 1, 'full_name': self.repository},
                        'head_repository': {'id': 1, 'full_name': self.repository},
                    }]}
                if path == '/deployments?environment=github-pages&per_page=30':
                    return []
                return {'jobs': [{'name': 'build', 'conclusion': 'success',
                                  'completed_at': '2026-01-01T00:00:00Z'}]}

        with self.assertRaisesRegex(release.FullBuildRequired, 'No successful Pages deployment'):
            release.deployed_baseline(API(), 2)

    def test_job_named_deploy_without_pages_success_is_not_a_baseline(self):
        class API:
            repository = 'owner/site'

            def get(self, path):
                if path == '/deployments?environment=github-pages&per_page=30':
                    return []
                raise AssertionError('Unlinked workflow/job must not be queried as deployment proof')

        with self.assertRaisesRegex(release.FullBuildRequired, 'No successful Pages deployment'):
            release.deployed_baseline(API(), 5)


class DeploymentDiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.responses = {
            '/actions/runs?branch=main&per_page=30': {'workflow_runs': []},
            '/deployments?environment=github-pages&per_page=30': [],
        }
        self.requests = []
        self.add_run(1, listed=True)

    def add_run(self, identifier, *, listed=False):
        run = {
            'id': identifier, 'run_attempt': 1, 'head_sha': f'{identifier:040x}', 'head_branch': 'main',
            'event': 'push', 'status': 'completed', 'conclusion': 'success',
            'path': release.WORKFLOW, 'repository': {'id': 1, 'full_name': 'owner/site'},
            'head_repository': {'id': 1, 'full_name': 'owner/site'},
        }
        self.responses[f'/actions/runs/{identifier}'] = run
        self.responses[f'/actions/runs/{identifier}/attempts/1'] = run
        self.responses[f'/actions/runs/{identifier}/jobs?filter=latest&per_page=100'] = {
            'jobs': [{'id': identifier + 100, 'run_id': identifier, 'run_attempt': 1,
                      'head_sha': run['head_sha'], 'name': 'deploy', 'status': 'completed',
                      'conclusion': 'success', 'started_at': f'2026-12-02T00:{identifier:02}:00Z',
                      'completed_at': f'2026-12-02T00:{identifier:02}:00Z'}]}
        self.responses[f'/actions/jobs/{identifier + 100}'] = self.responses[
            f'/actions/runs/{identifier}/jobs?filter=latest&per_page=100']['jobs'][0]
        self.responses[f'/actions/runs/{identifier}/artifacts?per_page=100'] = {
            'artifacts': [{'id': identifier + 200, 'name': 'github-pages-targeted',
                          'expired': False, 'expires_at': '2999-01-01T00:00:00Z',
                          'digest': 'sha256:' + 'a' * 64, 'size_in_bytes': 1024,
                          'created_at': '2026-12-02T00:00:00Z',
                          'workflow_run': {'id': identifier, 'head_sha': run['head_sha'],
                                           'repository_id': 1, 'head_repository_id': 1}}]}
        if listed:
            self.responses['/actions/runs?branch=main&per_page=30']['workflow_runs'].append(run)
        return run

    def add_deployment(self, identifier, *, state='success', url=None):
        run = self.responses[f'/actions/runs/{identifier}']
        record = {'id': identifier + 300, 'environment': 'github-pages', 'sha': run['head_sha']}
        self.responses['/deployments?environment=github-pages&per_page=30'].append(record)
        self.responses[f"/deployments/{record['id']}/statuses?per_page=100"] = [{
            'state': state, 'created_at': f'2026-12-02T00:{identifier:02}:00Z',
            'log_url': url or f'https://github.com/owner/site/actions/runs/{identifier}/job/{identifier + 100}',
        }]
        return record

    def discover(self, current_run=9):
        owner = self

        class API:
            repository = 'owner/site'

            def get(self, path):
                owner.requests.append(path)
                if path not in owner.responses:
                    raise urllib.error.HTTPError('https://api.github.com' + path, 404, 'missing', {}, None)
                return owner.responses[path]

        return release.deployed_baseline(API(), current_run)

    def test_pages_record_recovers_success_omitted_from_every_run_collection(self):
        latest = self.add_run(2)
        self.add_deployment(2)
        selected, artifact = self.discover()
        self.assertEqual(selected['id'], latest['id'])
        self.assertEqual(selected['_deploy_job_id'], latest['id'] + 100)
        self.assertEqual(artifact['workflow_run']['head_sha'], latest['head_sha'])
        self.assertIn('/actions/runs/2/attempts/1', self.requests)
        self.assertNotIn('/actions/runs/1/artifacts?per_page=100', self.requests)

    def test_pages_record_refreshes_stale_collection_metadata(self):
        latest = self.add_run(2)
        self.responses['/actions/runs?branch=main&per_page=30']['workflow_runs'].append(
            dict(latest, status='in_progress', conclusion=None))
        self.add_deployment(2)
        self.assertEqual(self.discover()[0]['id'], 2)

    def test_failed_pending_and_current_runs_cannot_supersede_success(self):
        self.add_run(2)
        self.add_deployment(2)
        for identifier, state, status, conclusion in [
            (3, 'failure', 'completed', 'failure'),
            (4, 'in_progress', 'in_progress', None),
        ]:
            run = self.add_run(identifier, listed=True)
            run.update(status=status, conclusion=conclusion)
            self.add_deployment(identifier, state=state, url='https://foreign.invalid/untrusted')
        self.add_run(9, listed=True)
        current = self.add_deployment(9)
        self.responses[f"/deployments/{current['id']}/statuses?per_page=100"].append(
            {'state': 'in_progress', 'created_at': '2026-12-02T02:00:00Z'})
        self.assertEqual(self.discover()[0]['id'], 2)
        for identifier in (3, 4, 9):
            self.assertNotIn(f'/actions/runs/{identifier}', self.requests)
            self.assertNotIn(f'/actions/runs/{identifier}/jobs?filter=latest&per_page=100', self.requests)

    def test_successful_foreign_or_malformed_urls_fail_closed(self):
        self.add_run(2)
        record = self.add_deployment(2)
        status = self.responses[f"/deployments/{record['id']}/statuses?per_page=100"][0]
        for url in [
            'https://github.com/other/site/actions/runs/2/job/102',
            'https://github.com.evil.invalid/owner/site/actions/runs/2/job/102',
            'http://github.com/owner/site/actions/runs/2/job/102',
            'https://user@github.com/owner/site/actions/runs/2/job/102',
            'https://github.com:443/owner/site/actions/runs/2/job/102',
            'https://github.com/owner/site/actions/runs/2/job/102?extra=1',
            'https://github.com/owner/site/actions/runs/2/job/102#fragment',
            'https://github.com/owner/site/actions/runs/2',
            'https://github.com/owner/site/actions/runs/0/job/102',
            '',
        ]:
            with self.subTest(url=url):
                status['log_url'] = url
                with self.assertRaisesRegex(release.FullBuildRequired, 'unverifiable run URL'):
                    self.discover()

    def test_deployment_sha_must_match_verified_run(self):
        self.add_run(2)
        self.add_deployment(2)['sha'] = 'f' * 40
        with self.assertRaisesRegex(release.FullBuildRequired, 'commit differs'):
            self.discover()

    def test_strictly_older_legacy_links_cannot_block_a_verified_newer_deployment(self):
        old = self.add_deployment(1)
        statuses = self.responses[f"/deployments/{old['id']}/statuses?per_page=100"]
        statuses.append({'state': 'inactive', 'created_at': '2026-12-02T03:00:00Z'})
        self.add_run(2)
        self.add_deployment(2)
        for url in ('', 'https://foreign.invalid/actions/runs/1/job/101'):
            with self.subTest(url=url):
                statuses[0]['log_url'] = url
                self.assertEqual(self.discover()[0]['id'], 2)
                self.assertNotIn('/actions/runs/1', self.requests)

    def test_strictly_older_ineligible_workflow_is_superseded_by_verified_success(self):
        self.add_deployment(1)
        self.responses['/actions/runs/1']['path'] = '.github/workflows/legacy.yml'
        self.add_run(2)
        self.add_deployment(2)
        self.assertEqual(self.discover()[0]['id'], 2)
        self.assertNotIn('/actions/runs/1', self.requests)

    def test_newer_or_tied_unverifiable_success_cannot_be_ignored(self):
        self.add_run(2)
        self.add_deployment(2)
        old = self.add_deployment(1)
        status = self.responses[f"/deployments/{old['id']}/statuses?per_page=100"][0]
        for timestamp in ('2026-12-02T00:02:00Z', '2026-12-02T00:03:00Z'):
            for url in ('', 'https://foreign.invalid/actions/runs/1/job/101'):
                with self.subTest(timestamp=timestamp, url=url):
                    status.update(created_at=timestamp, log_url=url)
                    with self.assertRaisesRegex(release.FullBuildRequired, 'unverifiable run URL'):
                        self.discover()

    def test_missing_or_invalid_success_time_cannot_be_treated_as_old(self):
        self.add_run(2)
        self.add_deployment(2)
        old = self.add_deployment(1)
        status = self.responses[f"/deployments/{old['id']}/statuses?per_page=100"][0]
        status['log_url'] = ''
        for timestamp in (None, '', 'not-a-date', '2026-12-02T00:01:00'):
            with self.subTest(timestamp=timestamp):
                status['created_at'] = timestamp
                with self.assertRaisesRegex(release.FullBuildRequired, 'timestamp is missing or invalid'):
                    self.discover()

    def test_inactive_record_retains_its_verified_success(self):
        self.add_run(2)
        record = self.add_deployment(2)
        self.responses[f"/deployments/{record['id']}/statuses?per_page=100"].insert(
            0, {'state': 'inactive', 'created_at': '2026-12-02T01:00:00Z'})
        self.assertEqual(self.discover()[0]['id'], 2)

    def test_unresolved_newer_status_cannot_roll_back_to_an_older_artifact(self):
        self.add_run(2)
        record = self.add_deployment(2)
        statuses = self.responses[f"/deployments/{record['id']}/statuses?per_page=100"]
        for state in ('failure', 'error', 'in_progress'):
            with self.subTest(state=state):
                statuses.append({'state': state, 'created_at': '2026-12-02T01:00:00Z'})
                with self.assertRaisesRegex(release.FullBuildRequired, 'unresolved newer status'):
                    self.discover()
                statuses.pop()

    def test_discovered_run_keeps_all_workflow_identity_checks(self):
        latest = self.add_run(2)
        self.add_deployment(2)
        for override in [
            {'id': 7}, {'head_branch': 'other'}, {'event': 'pull_request'},
            {'status': 'in_progress'}, {'conclusion': 'failure'},
            {'path': '.github/workflows/other.yml'},
            {'repository': {'id': 1, 'full_name': 'foreign/site'}},
            {'head_repository': {'id': 1, 'full_name': 'foreign/site'}},
        ]:
            with self.subTest(override=override):
                self.responses['/actions/runs/2/attempts/1'] = dict(latest, **override)
                with self.assertRaisesRegex(release.FullBuildRequired, 'not eligible'):
                    self.discover()

    def test_status_must_link_an_actually_successful_deploy_job(self):
        self.add_run(2)
        record = self.add_deployment(2)
        self.responses[f"/deployments/{record['id']}/statuses?per_page=100"][0]['log_url'] = (
            'https://github.com/owner/site/actions/runs/2/job/999')
        with self.assertRaisesRegex(release.FullBuildRequired, 'successful deploy job'):
            self.discover()
        self.responses[f"/deployments/{record['id']}/statuses?per_page=100"][0]['log_url'] = (
            'https://github.com/owner/site/actions/runs/2/job/102')
        self.responses['/actions/runs/2/jobs?filter=latest&per_page=100']['jobs'][0]['conclusion'] = 'failure'
        with self.assertRaisesRegex(release.FullBuildRequired, 'successful deploy job'):
            self.discover()
        job = self.responses['/actions/runs/2/jobs?filter=latest&per_page=100']['jobs'][0]
        job.update(conclusion='success', status='in_progress')
        with self.assertRaisesRegex(release.FullBuildRequired, 'successful deploy job'):
            self.discover()

    def test_missing_or_expired_baseline_uses_only_its_exact_snapshot(self):
        self.add_run(2)
        self.add_deployment(2)
        path = '/actions/runs/2/artifacts?per_page=100'
        original = self.responses[path]['artifacts'][0]
        class SnapshotError(Exception):
            pass
        for values in ([], [dict(original, expired=True)]):
            with self.subTest(expired=bool(values)):
                self.responses[path] = {'artifacts': values}
                recover = Mock(return_value={'id': 202, 'storage': 'release'})
                module = SimpleNamespace(SnapshotError=SnapshotError, recover_baseline=recover)
                with patch.object(release, 'snapshot_module', return_value=module):
                    run, artifact = self.discover()
                self.assertEqual(run['id'], 2)
                self.assertEqual(artifact['storage'], 'release')
                self.assertEqual(recover.call_args.args[1]['id'], 2)
                self.assertEqual(recover.call_args.kwargs['expected_artifact'], values[0] if values else None)
                self.assertNotIn('/actions/runs/1/artifacts?per_page=100', self.requests)

    def test_invalid_or_ambiguous_artifact_cannot_use_snapshot_to_bypass_proof(self):
        self.add_run(2)
        self.add_deployment(2)
        path = '/actions/runs/2/artifacts?per_page=100'
        artifact = self.responses[path]['artifacts'][0]
        for values, message in [
            ([artifact, dict(artifact, id=999)], 'ambiguous'),
            ([dict(artifact, workflow_run={'id': 1})], 'does not belong'),
            ([dict(artifact, digest=None)], 'digest unavailable'),
            ([dict(artifact, size_in_bytes=release.LIMIT * 2)], 'size unavailable'),
        ]:
            with self.subTest(message=message):
                self.responses[path] = {'artifacts': values}
                with patch.object(release, 'snapshot_module') as recover, \
                        self.assertRaisesRegex(release.FullBuildRequired, message):
                    self.discover()
                recover.assert_not_called()

    def test_later_failed_rerun_does_not_invalidate_the_live_earlier_attempt(self):
        live = self.add_run(2)
        self.add_deployment(2)
        self.responses['/actions/runs/2'] = dict(live, run_attempt=2, conclusion='failure')
        self.responses['/actions/runs/2/jobs?filter=latest&per_page=100'] = {
            'jobs': [{'id': 999, 'name': 'deploy', 'conclusion': 'failure'}]}
        selected, _ = self.discover()
        self.assertEqual(selected['run_attempt'], 1)
        self.assertNotIn('/actions/runs/2', self.requests)
        self.assertIn('/actions/jobs/102', self.requests)
        self.assertIn('/actions/runs/2/attempts/1', self.requests)

    def test_unlinked_newer_deploy_job_does_not_override_pages_evidence(self):
        self.add_run(2)
        self.add_deployment(2)
        self.add_run(3, listed=True)
        self.assertEqual(self.discover()[0]['id'], 2)
        self.assertNotIn('/actions/runs?branch=main&per_page=30', self.requests)
        self.assertNotIn('/actions/jobs/103', self.requests)

    def test_exact_attempt_and_job_source_are_required(self):
        self.add_run(2)
        self.add_deployment(2)
        job = self.responses['/actions/jobs/102']
        original = dict(job)
        for changes, message in [
            ({'run_id': 3}, 'successful deploy job'),
            ({'run_attempt': 0}, 'successful deploy job'),
            ({'head_sha': 'f' * 40}, 'commit differs'),
            ({'name': 'build'}, 'successful deploy job'),
        ]:
            with self.subTest(changes=changes):
                job.update(changes)
                with self.assertRaisesRegex(release.FullBuildRequired, message):
                    self.discover()
                job.clear()
                job.update(original)

    def test_older_page_can_recover_baseline_after_many_failed_deployments(self):
        self.add_deployment(1)
        records = self.responses['/deployments?environment=github-pages&per_page=30']
        self.responses['/deployments?environment=github-pages&per_page=30&page=2'] = records[:]
        failures = [{'id': 400 + number, 'environment': 'github-pages'} for number in range(30)]
        self.responses['/deployments?environment=github-pages&per_page=30'] = failures
        for record in failures:
            self.responses[f"/deployments/{record['id']}/statuses?per_page=100"] = []
        self.assertEqual(self.discover()[0]['id'], 1)

    def test_later_rerun_artifact_cannot_replace_the_live_baseline_bytes(self):
        self.add_run(2)
        self.add_deployment(2)
        path = '/actions/runs/2/artifacts?per_page=100'
        old = self.responses[path]['artifacts'][0]
        newer = dict(old, id=999, created_at='2026-12-02T00:03:00Z')
        self.responses[path]['artifacts'] = [old, newer]
        self.assertEqual(self.discover()[1]['id'], old['id'])
        self.responses[path]['artifacts'] = [newer]
        class SnapshotError(Exception):
            pass
        recover = Mock(return_value={'id': old['id'], 'storage': 'release'})
        module = SimpleNamespace(SnapshotError=SnapshotError, recover_baseline=recover)
        with patch.object(release, 'snapshot_module', return_value=module):
            self.assertEqual(self.discover()[1]['id'], old['id'])
        self.assertIsNone(recover.call_args.kwargs['expected_artifact'])
        self.assertEqual(recover.call_args.args[1]['run_attempt'], 1)

    def test_malformed_artifact_time_cannot_be_assumed_older(self):
        self.add_run(2)
        self.add_deployment(2)
        artifact = self.responses['/actions/runs/2/artifacts?per_page=100']['artifacts'][0]
        for timestamp in (None, '', '2026-12-02T00:00:00', 'invalid'):
            with self.subTest(timestamp=timestamp):
                artifact['created_at'] = timestamp
                with self.assertRaisesRegex(release.FullBuildRequired, 'Artifact creation timestamp'):
                    self.discover()

    def test_current_candidate_selection_does_not_inherit_deployed_attempt_cutoff(self):
        run = self.add_run(2)
        artifact = self.responses['/actions/runs/2/artifacts?per_page=100']['artifacts'][0]
        artifact['created_at'] = '2026-12-02T00:03:00Z'
        api = SimpleNamespace(get=lambda path: self.responses[path])
        self.assertEqual(release.run_artifact(api, run, expected_name='github-pages-targeted')['id'], artifact['id'])

    def test_conflicting_successes_at_same_time_are_ambiguous(self):
        self.add_deployment(1)
        self.add_run(2)
        record = self.add_deployment(2)
        self.responses[f"/deployments/{record['id']}/statuses?per_page=100"][0]['created_at'] = (
            '2026-12-02T00:01:00Z')
        with self.assertRaisesRegex(release.FullBuildRequired, 'ambiguous'):
            self.discover()


class TextReplacementTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.output = self.repo / 'dist'
        self.output.mkdir()
        self.baseline = {'a.html': b'<main>ALPHA old</main>',
                         'b.html': b'<main>ALPHA old</main>',
                         'kept.svg': b'retained publisher image'}
        for name, value in self.baseline.items():
            (self.output / name).write_bytes(value)

    def manifest(self, patches):
        source = self.repo / 'patches.json'
        source.write_text(json.dumps(patches))
        return {'changes': {'patches.json': {'after': release.digest(source.read_bytes())}},
                'operations': [{'type': 'text_replacements', 'source': 'patches.json'}]}

    def apply(self, patches, output=None):
        return release.apply_operations(self.repo, output or self.output, self.manifest(patches))

    def assert_unchanged(self):
        self.assertEqual({path.name: path.read_bytes() for path in self.output.iterdir()}, self.baseline)

    def test_grouped_and_single_paths_preserve_order_and_match_expanded_legacy_patches(self):
        patches = [
            {'paths': ['a.html', 'b.html'], 'before': 'ALPHA', 'after': 'BETA'},
            {'path': 'a.html', 'before': 'BETA', 'after': 'GAMMA', 'count': 1},
            {'paths': ['a.html', 'b.html'], 'before': 'old', 'after': 'new', 'expectedCount': 1},
            {'path': 'b.html', 'before': 'BETA', 'after': 'DELTA'},
        ]
        legacy = []
        for item in patches:
            for name in item.get('paths', [item.get('path')]):
                legacy.append({**{key: value for key, value in item.items() if key not in {'path', 'paths'}},
                               'path': name})
        other = self.repo / 'legacy'
        other.mkdir()
        for name, value in self.baseline.items():
            (other / name).write_bytes(value)
        writes, reads = [], []
        original_write, original_read = Path.write_bytes, Path.read_text

        def observe_write(path, data):
            if path.parent == self.output:
                writes.append(path.name)
            return original_write(path, data)

        def observe_read(path, *args, **kwargs):
            if path.parent == self.output:
                reads.append(path.name)
            return original_read(path, *args, **kwargs)

        manifest = self.manifest(patches)
        with patch.object(Path, 'write_bytes', observe_write), patch.object(Path, 'read_text', observe_read):
            grouped_changes = release.apply_operations(self.repo, self.output, manifest)
        self.assertEqual(writes, ['a.html', 'b.html'])
        self.assertEqual(reads, ['a.html', 'b.html'])
        self.assertEqual(grouped_changes, self.apply(legacy, other))
        self.assertEqual((self.output / 'a.html').read_bytes(), b'<main>GAMMA new</main>')
        self.assertEqual((self.output / 'b.html').read_bytes(), b'<main>DELTA new</main>')
        self.assertEqual({path.name: path.read_bytes() for path in self.output.iterdir()},
                         {path.name: path.read_bytes() for path in other.iterdir()})
        self.assertEqual(grouped_changes['a.html']['before'], release.digest(self.baseline['a.html']))

    def test_one_bad_page_blocks_all_writes_in_the_operation(self):
        patches = [
            {'path': 'a.html', 'before': 'ALPHA', 'after': 'first pending edit'},
            {'paths': ['a.html', 'b.html'], 'before': 'first pending edit', 'after': 'final'},
        ]
        manifest = self.manifest(patches)
        with patch.object(Path, 'write_bytes', side_effect=AssertionError('No output write is allowed')):
            with self.assertRaisesRegex(release.FullBuildRequired, 'baseline mismatch'):
                release.apply_operations(self.repo, self.output, manifest)
        self.assert_unchanged()

    def test_path_lists_reject_ambiguity_duplicates_patterns_and_unsafe_names(self):
        cases = [
            {}, {'path': 'a.html', 'paths': ['b.html']}, {'paths': 'a.html'}, {'paths': []},
            {'paths': ['a.html', 'a.html']}, {'paths': ['a.html', None]}, {'path': ['a.html']},
            {'paths': ['../a.html']}, {'paths': ['/a.html']}, {'paths': ['nested//a.html']},
            {'paths': ['nested\\a.html']}, {'paths': ['*.html']}, {'paths': ['a?.html']},
            {'paths': ['[ab].html']}, {'paths': ['missing.html']}, {'paths': ['kept.svg']},
        ]
        for case in cases:
            with self.subTest(case=case):
                patches = [{'path': 'a.html', 'before': 'ALPHA', 'after': 'BETA'},
                           {**case, 'before': 'old', 'after': 'new'}]
                with self.assertRaises(release.FullBuildRequired):
                    self.apply(patches)
                self.assert_unchanged()

    def test_invalid_fragments_counts_and_collection_block_before_any_write(self):
        for replacement in [
            {'before': '', 'after': 'new'}, {'before': None, 'after': 'new'},
            {'before': 'old', 'after': None}, {'before': 'old', 'after': 'old'},
            {'before': 'old', 'after': 'new', 'expectedCount': '1'},
            {'before': 'old', 'after': 'new', 'expectedCount': True},
            {'before': 'old', 'after': 'new', 'expectedCount': -1},
            {'before': 'old', 'after': 'new', 'expectedCount': 2},
        ]:
            with self.subTest(replacement=replacement):
                with self.assertRaises(release.FullBuildRequired):
                    self.apply([{'paths': ['a.html', 'b.html'], **replacement}])
                self.assert_unchanged()
        for collection in ({'path': 'a.html'}, ['a.html'], [None]):
            with self.subTest(collection=collection):
                with self.assertRaises(release.FullBuildRequired):
                    self.apply(collection)
                self.assert_unchanged()

    def test_grouped_source_still_requires_the_exact_bound_input_hash(self):
        manifest = self.manifest([{'paths': ['a.html', 'b.html'], 'before': 'old', 'after': 'new'}])
        (self.repo / 'patches.json').write_text('[]')
        with self.assertRaisesRegex(release.FullBuildRequired, 'source hash mismatch'):
            release.apply_operations(self.repo, self.output, manifest)
        self.assert_unchanged()


class OutputTests(unittest.TestCase):
    def test_failed_operation_leaves_current_dist_unmodified(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            deployed = root / 'dist'
            deployed.mkdir()
            (deployed / 'index.html').write_text('current deployment')
            candidate = root / 'candidate'
            candidate.mkdir()
            (candidate / 'index.html').write_text('candidate')
            with self.assertRaises(release.FullBuildRequired):
                release.apply_operations(root, candidate, {'changes': {},
                    'operations': [{'type': 'unknown'}]})
            self.assertEqual((deployed / 'index.html').read_text(), 'current deployment')

    def test_json_patch_guards_old_values_and_preserves_other_records(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            output = root / 'dist'
            output.mkdir()
            (output / 'catalog.json').write_text('{"old":1,"keep":{"value":2}}')
            source = root / 'patch.json'
            source.write_text(json.dumps([{'path': 'catalog.json', 'edits': [
                {'pointer': '/old', 'before': 1, 'after': 3}]}]))
            manifest = {'changes': {'patch.json': {'before': None,
                'after': release.digest(source.read_bytes())}},
                'operations': [{'type': 'json_patch', 'source': 'patch.json'}]}
            release.apply_operations(root, output, manifest)
            self.assertEqual(json.loads((output / 'catalog.json').read_text()),
                             {'old': 3, 'keep': {'value': 2}})
            with self.assertRaisesRegex(release.FullBuildRequired, 'baseline value mismatch'):
                release.apply_operations(root, output, manifest)

    def test_invalid_release_blocks_without_publishing_or_selecting_full(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            manifest = root / release.MANIFEST
            manifest.parent.mkdir(parents=True)
            manifest.write_text('{}')
            output = root / 'output'
            with patch.object(Path, 'cwd', return_value=root), \
                    patch('sys.argv', ['targeted_publish.py']), \
                    patch.dict('os.environ', {'GITHUB_OUTPUT': str(output),
                          'GITHUB_REF': 'refs/heads/main', 'GITHUB_EVENT_NAME': 'push', 'GITHUB_REPOSITORY': 'owner/site',
                          'GITHUB_TOKEN': 'test', 'GITHUB_SHA': 'a' * 40, 'GITHUB_RUN_ID': '2',
                          'FORCE_FULL': 'false'}, clear=True), \
                    patch.object(release, 'prepare', side_effect=release.FullBuildRequired('unknown delta')):
                with self.assertRaises(SystemExit) as exit_status:
                    release.main()
                self.assertEqual(exit_status.exception.code, 1)
            self.assertEqual(output.read_text(), 'mode=blocked\n')
            self.assertFalse((root / 'dist').exists())


class ReleaseModeTests(unittest.TestCase):
    def run_mode(self, event='push', ref='refs/heads/main', force='false', error=None,
                 present=True, receipt=None):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            if present:
                manifest = root / release.MANIFEST
                manifest.parent.mkdir(parents=True)
                manifest.write_text('{}')
            output = root / 'output'
            env = {'GITHUB_OUTPUT': str(output), 'GITHUB_REF': ref, 'GITHUB_EVENT_NAME': event,
                   'GITHUB_REPOSITORY': 'owner/site', 'GITHUB_TOKEN': 'test',
                   'GITHUB_SHA': 'a' * 40, 'GITHUB_RUN_ID': '2', 'FORCE_FULL': force}
            with patch.object(Path, 'cwd', return_value=root), patch('sys.argv', ['targeted_publish.py']), \
                    patch.dict(os.environ, env, clear=True), \
                    patch.object(release, 'prepare', side_effect=error,
                                 return_value=receipt or {'outputs': {'a.js': {}}, 'head_commit': 'a' * 40}) as prepare:
                code = 0
                try:
                    release.main()
                except SystemExit as stopped:
                    code = stopped.code
            return output.read_text().strip(), code, prepare.call_count

    def test_only_explicit_manual_main_request_can_choose_full(self):
        for event, ref, force, expected in [
            ('workflow_dispatch', 'refs/heads/main', 'true', ('mode=full', 0, 0)),
            ('push', 'refs/heads/main', 'true', ('mode=blocked', 1, 0)),
            ('pull_request', 'refs/pull/4/merge', 'true', ('mode=check', 0, 0)),
            ('pull_request', 'refs/heads/main', 'true', ('mode=check', 0, 0)),
            ('workflow_dispatch', 'refs/heads/topic', 'true', ('mode=check', 0, 0)),
            ('schedule', 'refs/heads/main', 'true', ('mode=check', 0, 0)),
        ]:
            with self.subTest(event=event, ref=ref, force=force):
                self.assertEqual(self.run_mode(event, ref, force), expected)

    def test_normal_push_and_unchecked_manual_request_remain_incremental(self):
        for event in ('push', 'workflow_dispatch'):
            self.assertEqual(self.run_mode(event=event), ('mode=fast', 0, 1))

    def test_missing_manifest_blocks_instead_of_building(self):
        self.assertEqual(self.run_mode(present=False), ('mode=blocked', 1, 0))

    def test_validation_network_and_unknown_errors_never_fall_back_to_full(self):
        for error, mode in [
            (release.FocusedReleaseBlocked('invalid provenance'), 'blocked'),
            (ValueError('malformed API body'), 'blocked'),
            (urllib.error.HTTPError('https://api.invalid/private-token', 403, 'forbidden', {}, None), 'blocked'),
            (release.RetryableReleaseError('temporary failure'), 'retry'),
            (release.SupersededReleaseError('newer main'), 'superseded'),
        ]:
            with self.subTest(error=type(error).__name__):
                self.assertEqual(self.run_mode(error=error), ('mode=' + mode, 1, 1))


class PullRequestPreviewTests(unittest.TestCase):
    """A pull request proves its release against the live site before it can be merged."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name)
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'user.name', 'Preview test')
        self.git('config', 'user.email', 'test@example.invalid')
        self.main = self.commit({release.MANIFEST: '{}', 'public/a.js': 'let a = 1;'})

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, files):
        for path, text in files.items():
            target = self.repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text)
        self.git('add', '.')
        self.git('commit', '-qm', 'change')
        return self.git('rev-parse', 'HEAD')

    def pull(self, files):
        """The merge commit GitHub checks out for a pull request: first parent is main."""
        self.git('checkout', '-qb', 'topic')
        self.commit(files)
        self.git('checkout', '-q', 'main')
        self.git('merge', '-q', '--no-ff', 'topic', '-m', 'merge')
        return self.git('rev-parse', 'HEAD')

    def run_main(self, event, head, before='', **prepare):
        output = self.repo / 'output'
        output.unlink(missing_ok=True)
        env = {'GITHUB_OUTPUT': str(output), 'GITHUB_EVENT_NAME': event, 'GITHUB_REPOSITORY': 'owner/site',
               'GITHUB_REF': 'refs/heads/main' if event == 'push' else 'refs/pull/4/merge', 'GITHUB_TOKEN': 'test',
               'GITHUB_SHA': head, 'GITHUB_RUN_ID': '2', 'GITHUB_EVENT_BEFORE': before,
               'PATH': os.environ['PATH']}
        with patch.object(Path, 'cwd', return_value=self.repo), patch('sys.argv', ['targeted_publish.py']), \
                patch.dict(os.environ, env, clear=True), patch.object(release, 'prepare', **prepare) as mocked:
            code = 0
            try:
                release.main()
            except SystemExit as stopped:
                code = stopped.code
        return output.read_text().strip(), code, mocked

    def test_release_in_a_pull_request_is_applied_but_never_publishable(self):
        head = self.pull({release.MANIFEST: '{"version": 1}'})
        receipt = {'outputs': {}, 'baseline_commit': 'b' * 40}
        mode, code, prepare = self.run_main('pull_request', head, return_value=receipt)
        self.assertEqual((mode, code), ('mode=preview', 0))
        self.assertTrue(prepare.call_args.kwargs['preview'])

    def test_stale_release_fails_in_the_pull_request(self):
        head = self.pull({release.MANIFEST: '{"version": 1}'})
        mode, code, _ = self.run_main('pull_request', head, side_effect=release.FocusedReleaseBlocked('Deployed baseline changed'))
        self.assertEqual((mode, code), ('mode=blocked', 1))

    def test_change_without_a_release_is_pending_and_never_prepared(self):
        head = self.pull({'public/a.js': 'let a = 2;'})
        for event, before, expected in (('pull_request', '', 'mode=check'), ('push', self.main, 'mode=pending')):
            mode, code, prepare = self.run_main(event, head, before)
            self.assertEqual((mode, code, prepare.call_count), (expected, 0, 0))

    def test_push_with_a_release_or_unknown_history_still_publishes_or_blocks(self):
        head = self.commit({release.MANIFEST: '{"version": 1}'})
        for before in (self.main, '', '0' * 40):
            mode, code, _ = self.run_main('push', head, before, side_effect=release.FocusedReleaseBlocked('stale'))
            self.assertEqual((mode, code), ('mode=blocked', 1))

    def test_preview_needs_the_merge_commit_to_sit_on_current_main(self):
        head = self.pull({release.MANIFEST: '{"version": 1}'})
        api = Mock()
        run, artifact = {'id': 1, 'run_attempt': 1, 'head_sha': self.main}, {'id': 9}
        api.get.return_value = {'object': {'sha': self.main}}
        with patch.object(release, 'deployed_baseline', return_value=(run, artifact)), \
                patch.object(release, 'validate_manifest'), patch.object(release, 'unpack_artifact'), \
                patch.object(release, 'apply_operations', return_value={}):
            release.prepare(self.repo, self.repo / release.MANIFEST, api, head, 2, self.repo / 'dist', preview=True)
            api.get.return_value = {'object': {'sha': 'c' * 40}}
            with self.assertRaisesRegex(release.SupersededReleaseError, 'update the branch'):
                release.prepare(self.repo, self.repo / release.MANIFEST, api, head, 2, self.repo / 'dist2', preview=True)


class RetryTests(unittest.TestCase):
    def setUp(self):
        self.api = release.GitHub('owner/site', 'private-token')

    @staticmethod
    def http(code, headers=None):
        return urllib.error.HTTPError('https://storage.invalid/?signed=private-token', code,
                                      'temporary private-token', headers or {}, None)

    def test_temporary_api_failure_retries_and_returns_verified_response(self):
        with patch.object(release.urllib.request, 'urlopen', side_effect=[
                self.http(503), io.BytesIO(b'{"ok":true}')]) as request, \
                patch.object(release.time, 'sleep') as sleep:
            self.assertEqual(self.api.get('/test'), {'ok': True})
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once_with(1)

    def test_rate_limit_minimum_is_honored(self):
        with patch.object(release.urllib.request, 'urlopen', side_effect=[
                self.http(429, {'Retry-After': '4'}), io.BytesIO(b'{}')]), \
                patch.object(release.time, 'sleep') as sleep:
            self.api.get('/test')
        sleep.assert_called_once_with(4)

    def test_excessive_retry_after_stops_without_early_retry(self):
        for headers in ({'Retry-After': '300'},
                        {'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1031'}):
            with self.subTest(headers=headers), \
                    patch.object(release.urllib.request, 'urlopen', side_effect=self.http(403, headers)) as request, \
                    patch.object(release.time, 'time', return_value=1000), \
                    patch.object(release.time, 'sleep') as sleep, \
                    self.assertRaises(release.RetryableReleaseError):
                self.api.get('/test')
            self.assertEqual(request.call_count, 1)
            sleep.assert_not_called()

    def test_missing_permissions_and_not_found_are_not_retried(self):
        for code in (401, 403, 404):
            with self.subTest(code=code), \
                    patch.object(release.urllib.request, 'urlopen', side_effect=self.http(code)) as request, \
                    patch.object(release.time, 'sleep') as sleep, \
                    self.assertRaises(urllib.error.HTTPError):
                self.api.get('/test')
            self.assertEqual(request.call_count, 1)
            sleep.assert_not_called()

    def test_attempt_budget_and_logs_do_not_expose_urls_or_tokens(self):
        log = io.StringIO()
        with patch.object(release.urllib.request, 'urlopen', side_effect=self.http(502)) as request, \
                patch.object(release.time, 'sleep') as sleep, patch('sys.stdout', log), \
                self.assertRaises(release.RetryableReleaseError) as stopped:
            self.api.get('/test')
        self.assertEqual(request.call_count, 4)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2, 4])
        self.assertNotIn('private-token', log.getvalue() + str(stopped.exception))
        self.assertNotIn('storage.invalid', log.getvalue() + str(stopped.exception))

    def test_elapsed_budget_blocks_another_attempt(self):
        operation = Mock()
        with patch.object(release.time, 'monotonic', side_effect=[0, 121, 122]), \
                patch.object(release.time, 'sleep') as sleep, \
                self.assertRaises(release.RetryableReleaseError):
            self.api.retry(operation, 'Bounded test')
        operation.assert_not_called()
        sleep.assert_not_called()

    def test_total_sleep_budget_is_bounded(self):
        with patch.object(release.urllib.request, 'urlopen', side_effect=self.http(429, {'Retry-After': '30'})) as request, \
                patch.object(release.time, 'sleep') as sleep, \
                self.assertRaises(release.RetryableReleaseError):
            self.api.get('/test')
        self.assertEqual(request.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    def test_timeout_and_incomplete_read_are_retryable(self):
        for error in (self.http(408), urllib.error.URLError('network'), TimeoutError(),
                      http.client.IncompleteRead(b'partial'), http.client.RemoteDisconnected()):
            with self.subTest(error=type(error).__name__), \
                    patch.object(release.urllib.request, 'urlopen', side_effect=[error, io.BytesIO(b'{}')]), \
                    patch.object(release.time, 'sleep'):
                self.assertEqual(self.api.get('/test'), {})

    def test_artifact_retry_uses_fresh_signed_url_and_restarts_partial_output(self):
        class Interrupted(io.BytesIO):
            def __init__(self):
                super().__init__(b'wrong partial archive')
                self.reads = 0
            def read1(self, size):
                self.reads += 1
                if self.reads == 1:
                    return self.read(5)
                raise http.client.IncompleteRead(b'partial')

        good = b'the complete verified archive'
        artifact = {'id': 7, 'digest': 'sha256:' + release.digest(good)}
        opener = Mock()
        opener.open.side_effect = [self.http(302, {'Location': 'https://storage.invalid/first'}),
                                   self.http(302, {'Location': 'https://storage.invalid/fresh'})]
        with tempfile.TemporaryDirectory() as temporary, \
                patch.object(release.urllib.request, 'build_opener', return_value=opener), \
                patch.object(release.urllib.request, 'urlopen', side_effect=[Interrupted(), io.BytesIO(good)]) as download, \
                patch.object(release.time, 'sleep'):
            target = Path(temporary) / 'pages.zip'
            self.api.download(artifact, target)
            self.assertEqual(target.read_bytes(), good)
        self.assertEqual(opener.open.call_count, 2)
        self.assertEqual([call.args[0] for call in download.call_args_list],
                         ['https://storage.invalid/first', 'https://storage.invalid/fresh'])
        self.assertTrue(all(isinstance(call.args[0], str) for call in download.call_args_list))

    def test_failed_download_discards_partial_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / 'pages.zip'
            def interrupted(*args):
                target.write_bytes(b'partial')
                raise TimeoutError()
            with patch.object(self.api, 'download_once', side_effect=interrupted), \
                    patch.object(release.time, 'sleep'), self.assertRaises(release.RetryableReleaseError):
                self.api.download({'id': 7, 'digest': 'sha256:' + 'a' * 64}, target)
            self.assertFalse(target.exists())


class BackendOnlyTests(unittest.TestCase):
    def manifest(self, **overrides):
        value = {'backend_only': True, 'operations': [],
                 'changes': {release.MANIFEST: {'after': '$manifest'},
                             'pipeline/targeted_publish.py': {'after': 'a' * 64}}}
        value.update(overrides)
        return value

    def test_backend_only_operation_preserves_every_file(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'index.html').write_bytes(b'unchanged published reader')
            (root / 'asset.bin').write_bytes(bytes(range(256)))
            before = release.file_hashes(root)
            self.assertEqual(release.apply_operations(root, root, self.manifest()), {})
            self.assertEqual(release.file_hashes(root), before)

    def test_public_content_build_inputs_and_operations_cannot_hide_in_backend_mode(self):
        cases = [self.manifest(backend_only='true'),
                 self.manifest(operations=[{'type': 'copy_public', 'paths': ['public/a.js']}]),
                 self.manifest(source_inputs={'package-lock.json': 'a' * 64})]
        for path in ('public/a.js', 'src/content/example.md', 'package.json',
                     'pipeline/build.py', 'integrations/other.md'):
            value = self.manifest()
            value['changes'][path] = {'after': 'a' * 64}
            cases.append(value)
        for value in cases:
            with self.subTest(value=value), self.assertRaises(release.FocusedReleaseBlocked):
                release.backend_only(value)

    def test_backend_only_still_requires_full_source_hash_and_checkout_proof(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo = Path(temporary)
            def git(*args):
                return subprocess.check_output(['git', '-C', str(repo), *args],
                                               stderr=subprocess.DEVNULL).decode().strip()
            git('init', '-q')
            git('config', 'user.name', 'Backend proof test')
            git('config', 'user.email', 'test@example.invalid')
            (repo / 'baseline.txt').write_text('published source')
            git('add', '.')
            git('commit', '-qm', 'baseline')
            base = git('rev-parse', 'HEAD')
            path = repo / 'pipeline/targeted_publish.py'
            path.parent.mkdir()
            path.write_text('reviewed backend source')
            manifest = self.manifest(version=1, repository='owner/site', baseline_commit=base)
            target = repo / release.MANIFEST
            target.parent.mkdir(parents=True)
            target.write_text(json.dumps(manifest))
            manifest = release.seal_manifest(repo, target)
            git('add', '.')
            git('commit', '-qm', 'backend repair')
            head = git('rev-parse', 'HEAD')
            release.validate_manifest(repo, manifest, base, head, 'owner/site')
            path.write_text('unreviewed edit')
            with self.assertRaisesRegex(release.FocusedReleaseBlocked, 'Checkout differs'):
                release.validate_manifest(repo, manifest, base, head, 'owner/site')

    def test_stale_head_stops_before_baseline_discovery_or_preparation(self):
        api = Mock()
        api.get.return_value = {'object': {'sha': 'b' * 40}}
        with tempfile.TemporaryDirectory() as temporary, \
                patch.object(release, 'deployed_baseline') as baseline, \
                self.assertRaises(release.SupersededReleaseError):
            root = Path(temporary)
            release.prepare(root, root / 'missing.json', api, 'a' * 40, 1, root / 'dist')
        baseline.assert_not_called()

    def test_main_advance_during_preparation_prevents_dist_promotion(self):
        api = Mock(repository='owner/site')
        api.get.side_effect = [{'object': {'sha': 'a' * 40}}, {'object': {'sha': 'b' * 40}}]
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            manifest = root / 'manifest.json'
            manifest.write_text(json.dumps(self.manifest()))
            with patch.object(release, 'deployed_baseline', return_value=(
                    {'id': 1, 'run_attempt': 1, 'head_sha': 'c' * 40}, {'id': 2})), \
                    patch.object(release, 'validate_manifest'), patch.object(release, 'unpack_artifact'), \
                    patch.object(release, 'apply_operations', return_value={}), \
                    self.assertRaises(release.SupersededReleaseError):
                release.prepare(root, manifest, api, 'a' * 40, 3, root / 'dist')
            self.assertFalse((root / 'dist').exists())


class IllustrationReleaseTests(unittest.TestCase):
    """Publication fixtures include publisher art and retained source clauses."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.output, self.art = self.root / 'dist', self.root / 'art'
        self.output.mkdir()
        self.art.mkdir()
        self.old = [self.row('old-axonometric', view='axonometric'), self.row('old-plan')]
        self.old[0]['placements'] = ['/', '/guidance/']
        self.old[1]['placements'] = ['/retire-only/']
        self.new = self.row('new-dimensioned', dimensioned=True)
        self.new['source_clause'] = {'text': 'The clear width is at least 48 inches.'}
        self.new['source_placements'] = [{'page': '/guidance/', 'anchor': 'width',
            'match': 'The clear width is at least 48 inches', 'supplement': True}]
        self.new['vector'] = '/illustrations/plates/new-dimensioned.svg'
        for row in self.old:
            self.artwork(row, self.output)
        self.artwork(self.new, self.art)
        self.old_catalog = {'version': 2, 'count': len(self.old), 'images': self.old}
        self.put(self.output, illustration.CATALOG_PATH, json.dumps(self.old_catalog).encode())
        self.put(self.output, 'index.html', self.html('<p>Publisher introduction.</p>' +
            '<a class="studio-visual-home" href="/topics/"><img src="' + self.old[0]['src'] +
            '"><span>Old decorative hero</span></a>').encode())
        self.publisher = ('<div class="standard"><h2 id="width">Width</h2>'
            '<p>The clear width is at least <del>36</del>48 inches.</p>'
            '<ol><li>Keep the published list and its numbering.</li></ol></div>'
            '<figure id="official"><img src="/figs/original.svg"><figcaption>Figure 1. '
            'Original agency dimensions.</figcaption></figure>')
        self.put(self.output, 'guidance/index.html', self.html(self.publisher +
                 self.old_block(self.old[0])).encode())
        self.put(self.output, 'retire-only/index.html', self.html(
            '<p>Keep this entire source paragraph.</p>' + self.old_block(self.old[1])).encode())
        self.put(self.output, 'illustrations/index.html', self.html(
            '<div data-illustration-redirect data-manifest="/data/design-illustrations.json?v=123abc">'
            '<p><a href="/topics/">Continue</a></p></div>').encode())
        self.put(self.output, 'untouched/index.html', self.html('<p>Unchanged publisher reader.</p>').encode())
        self.put(self.output, 'figs/original.svg', b'original agency artwork')
        self.sources = {
            'data/catalog.json': json.dumps({'version': 2, 'count': 1, 'images': [self.new]}).encode(),
            'data/audit.json': json.dumps({'retained_ids': [],
                                          'retired_ids': [row['id'] for row in self.old]}).encode(),
        }
        self.sources['data/art.zip'] = self.archive()
        self.config = illustration.build_config(self.output, 'data/catalog.json',
            self.sources['data/catalog.json'], 'data/audit.json', ['data/art.zip'], self.art, studio)

    @staticmethod
    def put(root, name, content):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    @staticmethod
    def html(reader):
        return '<html><head><title>Publisher</title></head><body><nav>Keep shell</nav>' + \
               '<div class="layout"><div class="sl-markdown-content">' + reader + \
               '</div></div><footer>Keep footer</footer></body></html>'

    @staticmethod
    def row(identifier, view='plan', dimensioned=False):
        return {'id': identifier, 'title': 'Measured clear width', 'description': 'A dimensioned relationship.',
                'alt': 'Width measured between the two boundaries.', 'view': view,
                'width': 1000, 'height': 700, 'topics': ['accessibility'], 'keywords': ['width'],
                'category': 'Access', 'dimensioned': dimensioned, 'concept': True,
                'source_urls': ['https://example.invalid/official'],
                'src': '/illustrations/plates/' + identifier + '.webp',
                'thumb': '/illustrations/plates/thumbs/' + identifier + '.webp'}

    def artwork(self, row, root):
        for field in illustration.ASSET_FIELDS:
            if not row.get(field):
                continue
            value = (row['id'] + ':' + field).encode()
            self.put(root, row[field][1:], value)
            if field == 'src':
                row['sha256'] = release.digest(value)
            if field in ('src', 'thumb'):
                row[field + '_url'] = row[field] + '?v=' + release.digest(value)[:12]

    @staticmethod
    def old_block(row):
        return studio.START + '<figure class="studio-inline-figure" data-illustration-id="' + \
               row['id'] + '"><img src="' + row['thumb'] + '"></figure>' + studio.END

    def archive(self, extra=None, symlink=False):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as packed:
            for path in self.art.rglob('*'):
                if not path.is_file():
                    continue
                name = path.relative_to(self.art).as_posix()
                if symlink and name.endswith('.svg'):
                    info = zipfile.ZipInfo(name)
                    info.create_system = 3
                    info.external_attr = (stat.S_IFLNK | 0o777) << 16
                    packed.writestr(info, '../outside')
                else:
                    packed.writestr(name, path.read_bytes())
            if extra:
                packed.writestr(*extra)
        return buffer.getvalue()

    def plan(self):
        return illustration.prepare_release(self.output, self.config, self.sources.__getitem__, studio)

    def test_refresh_preserves_publisher_bytes_and_uses_exact_source(self):
        before = (self.output / 'guidance/index.html').read_text()
        plan = self.plan()
        after = plan['writes']['guidance/index.html'].decode()
        start, end = illustration.reader_bounds(after)
        preserved, _ = illustration.strip_generated(after[start:end], {self.new['id']},
                                                     illustration.catalog_assets([self.new]), studio)
        self.assertEqual(preserved, self.publisher)
        self.assertIn('data-illustration-id="new-dimensioned"', after)
        self.assertLess(after.index('</ol></div>'), after.index('data-illustration-id="new-dimensioned"'))
        self.assertIn('<nav>Keep shell</nav>', after)
        self.assertNotIn('studio-visual-home', plan['writes']['index.html'].decode())
        self.assertNotIn('untouched/index.html', plan['writes'])
        self.assertEqual(set(plan['removals']), illustration.catalog_assets(self.old))
        self.assertNotIn('figs/original.svg', plan['removals'])
        self.assertEqual((self.output / 'guidance/index.html').read_text(), before)
        catalog = json.loads(plan['writes'][illustration.CATALOG_PATH])
        self.assertEqual(catalog['images'][0]['placements'], ['/guidance/'])
        self.assertEqual(plan['coverage']['count'], 1)

    def test_dimensioned_note_supplement_stays_outside_collapsed_source(self):
        reader = ('<h2 id="sheet-7">Sheet 7</h2><figure>Official sheet</figure>'
                  '<details class="ocr"><summary>Page notes</summary>'
                  '<ol><li>The minimum width of shadow is 9 feet.</li></ol></details>'
                  '<h2 id="next">Next section</h2>')
        target = {'page': '/guidance/', 'anchor': 'sheet-7',
                  'match': 'The minimum width of shadow is 9 feet.', 'supplement': True}
        boundary = studio.find_target(reader, target)
        self.assertEqual(boundary, reader.index('</details>') + len('</details>'))

    def test_missing_anchor_and_changed_baseline_fail_before_writing(self):
        self.new['source_placements'][0]['anchor'] = 'absent'
        self.sources['data/catalog.json'] = json.dumps({'count': 1, 'images': [self.new]}).encode()
        with self.assertRaisesRegex(illustration.ReleaseError, 'Exact source placement failed'):
            self.plan()
        self.new['source_placements'][0]['anchor'] = 'width'
        self.sources['data/catalog.json'] = json.dumps({'count': 1, 'images': [self.new]}).encode()
        path = self.output / 'guidance/index.html'
        path.write_text(path.read_text() + '<!-- unreviewed publisher edit -->')
        with self.assertRaisesRegex(illustration.ReleaseError, 'Reader baseline checksum differs'):
            self.plan()

    def test_extra_generated_page_cannot_escape_the_route_whitelist(self):
        self.put(self.output, 'unreviewed/index.html', self.html(self.old_block(self.old[0])).encode())
        with self.assertRaisesRegex(illustration.ReleaseError, 'Unlisted reader'):
            self.plan()

    def test_retired_asset_references_and_uncataloged_deletions_are_rejected(self):
        self.put(self.output, 'untouched/index.html', self.html('<img src="' + self.old[0]['src'] + '">').encode())
        with self.assertRaisesRegex(illustration.ReleaseError, 'Unchanged reader references retired'):
            self.plan()
        self.config['retired_assets']['figs/original.svg'] = release.digest(b'original agency artwork')
        with self.assertRaisesRegex(illustration.ReleaseError, 'Retired asset whitelist differs'):
            self.plan()

    def test_archive_traversal_symlinks_and_unlisted_members_are_rejected(self):
        for extra, symlink in [(('../outside', b'unsafe'), False),
                               (('figs/original.svg', b'replacement'), False), (None, True)]:
            with self.subTest(extra=extra, symlink=symlink):
                self.sources['data/art.zip'] = self.archive(extra, symlink)
                with self.assertRaises(illustration.ReleaseError):
                    self.plan()

    def test_active_catalog_cannot_reintroduce_a_retired_projection(self):
        self.new['view'] = 'axonometric'
        self.sources['data/catalog.json'] = json.dumps({'count': 1, 'images': [self.new]}).encode()
        with self.assertRaisesRegex(illustration.ReleaseError, 'retired projection'):
            self.plan()

    def test_targeted_operation_is_hash_bound_and_removes_only_cataloged_assets(self):
        repo = self.root / 'repo'
        repo.mkdir()
        sources = dict(self.sources)
        sources['data/config.json'] = json.dumps(self.config).encode()
        source_repo = Path(__file__).resolve().parents[1]
        for name in ('pipeline/illustration_release.py', 'pipeline/studio_illustrations.py'):
            sources[name] = (source_repo / name).read_bytes()
        for name, content in sources.items():
            self.put(repo, name, content)
        manifest = {'changes': {name: {'after': release.digest(value)} for name, value in sources.items()},
                    'operations': [{'type': 'illustration_refresh', 'source': 'data/config.json'}]}
        manifest['changes'].pop('data/art.zip')
        with self.assertRaisesRegex(release.FullBuildRequired, 'not hash-bound'):
            release.apply_operations(repo, self.output, manifest)
        self.assertTrue((self.output / self.old[0]['src'][1:]).exists())
        manifest['changes']['data/art.zip'] = {'after': release.digest(sources['data/art.zip'])}
        changes = release.apply_operations(repo, self.output, manifest)
        self.assertFalse((self.output / self.old[0]['src'][1:]).exists())
        self.assertEqual(changes[self.old[0]['src'][1:]]['after'], None)
        self.assertEqual((self.output / 'figs/original.svg').read_bytes(), b'original agency artwork')


class PagefindReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo, self.output = self.root / 'repo', self.root / 'dist'
        self.repo.mkdir()
        self.output.mkdir()
        lock = {'packages': {'node_modules/pagefind': {'version': '1.6.0'}}}
        (self.repo / 'package-lock.json').write_text(json.dumps(lock))
        self.entry = {'version': '1.6.0', 'languages': {'en': {'page_count': 2}}}
        IllustrationReleaseTests.put(self.output, 'pagefind/pagefind-entry.json', json.dumps(self.entry).encode())
        IllustrationReleaseTests.put(self.output, 'pagefind/pagefind.js', b'// previous runtime')
        IllustrationReleaseTests.put(self.output, 'pagefind/fragment/en_old.pf_fragment', b'old generated fragment')
        (self.output / 'index.html').write_text('<html>Publisher content</html>')
        self.config = {'version': 1, 'package_version': '1.6.0',
            'package_lock_sha256': release.digest((self.repo / 'package-lock.json').read_bytes()),
            'baseline_entry_sha256': release.digest((self.output / 'pagefind/pagefind-entry.json').read_bytes())}
        self.binary = self.root / 'pagefind'
        self.cli()

    def cli(self, mutate=False, version='1.6.0'):
        self.binary.write_text('#!/usr/bin/env python3\nimport json,sys\nfrom pathlib import Path\n'
            'if "--version" in sys.argv:\n print("pagefind ' + version + '");sys.exit(0)\n'
            'output=Path(sys.argv[sys.argv.index("--output-path")+1]);output.mkdir()\n'
            '(output/"pagefind-entry.json").write_text(' + repr(json.dumps(self.entry)) + ')\n'
            '(output/"pagefind.js").write_text("// rebuilt runtime")\n'
            '(output/"fragment").mkdir();(output/"fragment/en_new.pf_fragment").write_text("new fragment")\n' +
            ('(Path(sys.argv[sys.argv.index("--site")+1])/"index.html").write_text("unexpected mutation")\n'
             if mutate else ''))
        self.binary.chmod(0o755)

    def plan(self):
        with patch.dict(os.environ, {'PAGEFIND_BIN': str(self.binary)}):
            return release.prepare_pagefind(self.repo, self.output, self.config)

    def test_search_refresh_replaces_only_the_pagefind_namespace(self):
        plan = self.plan()
        self.assertEqual(set(plan['removals']), {'pagefind/fragment/en_old.pf_fragment'})
        self.assertIn('pagefind/fragment/en_new.pf_fragment', plan['writes'])
        self.assertNotIn('index.html', plan['writes'])
        self.assertEqual((self.output / 'index.html').read_text(), '<html>Publisher content</html>')
        self.assertTrue((self.output / 'pagefind/fragment/en_old.pf_fragment').exists())

    def test_version_baseline_and_outside_mutation_are_rejected(self):
        self.cli(version='1.5.0')
        with self.assertRaisesRegex(release.FullBuildRequired, 'CLI version differs'):
            self.plan()
        self.cli(mutate=True)
        with self.assertRaisesRegex(release.FullBuildRequired, 'outside its generated namespace'):
            self.plan()
        self.cli()
        (self.output / 'pagefind/pagefind-entry.json').write_text('changed baseline')
        with self.assertRaisesRegex(release.FullBuildRequired, 'baseline entry checksum differs'):
            self.plan()

    def test_unrecognized_pagefind_files_and_wrong_operation_order_are_rejected(self):
        IllustrationReleaseTests.put(self.output, 'pagefind/publisher-document.pdf', b'publisher asset')
        with self.assertRaisesRegex(release.FullBuildRequired, 'baseline namespace contains an unrecognized file'):
            self.plan()
        source = self.repo / 'pagefind-config.json'
        source.write_text(json.dumps(self.config))
        manifest = {'changes': {'pagefind-config.json': {'after': release.digest(source.read_bytes())}},
                    'operations': [{'type': 'reindex_pagefind', 'source': 'pagefind-config.json'},
                                   {'type': 'unknown'}]}
        with self.assertRaisesRegex(release.FullBuildRequired, 'must follow every content operation'):
            release.apply_operations(self.repo, self.output, manifest)


    def test_production_baseline_entry_is_exactly_pinned(self):
        observed = (
            b'{"version":"1.6.0","languages":{"en":{"hash":'
            b'"en_30c8799771","wasm":"en","page_count":2862'
            b'}},"include_characters":["_","\xe2\x80\xbf","\xe2\x81\x80","\xe2\x81\x94'
            b'","\xef\xb8\xb3","\xef\xb8\xb4","\xef\xb9\x8d","\xef\xb9\x8e","\xef\xb9\x8f","\xef\xbc\xbf"]}'
        )
        self.assertEqual(len(observed), 174)
        self.assertEqual(release.digest(observed),
                         'feac4e7dcabbe59009cb52de6a2c9ee3e6951946cc981b43f526108f907c00b2')
        self.assertEqual(json.loads(observed)['languages']['en'], {'hash': 'en_30c8799771', 'wasm': 'en', 'page_count': 2862})
        config = json.loads((Path(__file__).resolve().parents[1] /
                             'data/reference/pagefind-release.json').read_text())
        self.assertEqual(config['baseline_entry_sha256'], release.digest(observed))


class StatePagesReleaseTests(unittest.TestCase):
    def test_active_state_pages_release_binds_its_renderer(self):
        project = Path(__file__).resolve().parents[1]
        manifest = json.loads((project / release.MANIFEST).read_text())
        if not any(operation['type'] == 'state_pages' for operation in manifest['operations']):
            return
        release.checked_source(project, manifest, 'pipeline/build_state_pages.py')
        release.checked_source(project, manifest, 'pipeline/state_parity.py')

    def test_state_pages_operation_runs_before_pagefind_reindex(self):
        with tempfile.TemporaryDirectory(prefix='sds-targeted-states-') as tmp:
            root = Path(tmp)
            repo = root / 'repo'
            output = root / 'dist'
            repo.mkdir()
            output.mkdir()
            project = Path(__file__).resolve().parents[1]
            for rel in (
                'pipeline/build_state_pages.py',
                'public/js/west-index.json',
                'public/js/west-wsdot-m201004.json',
                'public/js/west-wsdot-k801002.json',
                'public/js/west-beaverton-2086.json',
                'public/js/west-oak-lodge.json',
                'public/js/west-sfpuc-rwh.json',
                'public/js/west-washington-county-6111.json',
                'public/js/west-pierce-pcg11.json',
                'public/js/west-seattle-400-2023.json',
                'public/js/west-seattle-500-2023.json',
                'public/js/west-seattle-600-2023.json',
                'public/js/west-seattle-700-2023.json',
                'public/js/west-oregon-city.json',
                'public/js/west-dublin-cd805.json',
                'public/js/west-pierce-pcg12.json',
                'public/js/west-sbmwd-w63.json',
                'public/js/west-washington-county-6801.json',
                'public/js/west-medford-cd972.json',
                'public/js/west-lidi-curb-120.json',
                'public/js/west-sherwood-s3.json',
                'public/js/west-oakland-gi-8.json',
                'public/js/west-pierce-pcg13-15.json',
                'public/js/west-pierce-section-g-supports.json',
                'public/js/west-portland-sw302.json',
                'public/js/west-portland-sw304.json',
                'public/js/west-portland-sw300-series.json',
                'public/css/state-pages.css',
                'public/js/state-pages.js',
                'package-lock.json',
            ):
                IllustrationReleaseTests.put(repo, rel, (project / rel).read_bytes())

            from pipeline import test_state_pages as tsp
            IllustrationReleaseTests.put(output, 'guide/index.html', tsp.sample_starlight_shell().encode())
            IllustrationReleaseTests.put(output, 'regions/index.html', tsp.sample_regions_html().encode())
            IllustrationReleaseTests.put(output, 'index.html', b'<html>Home</html>')
            IllustrationReleaseTests.put(output, 'data/search-catalog.json', b'[]')
            entry = {'version': '1.6.0', 'languages': {'en': {'hash': 'en_old', 'wasm': 'en', 'page_count': 2}}}
            IllustrationReleaseTests.put(output, 'pagefind/pagefind-entry.json', json.dumps(entry).encode())
            IllustrationReleaseTests.put(output, 'pagefind/pagefind.js', b'// old runtime')

            pf_cfg = {
                'version': 1,
                'package_version': '1.6.0',
                'package_lock_sha256': release.digest((repo / 'package-lock.json').read_bytes()),
                'baseline_entry_sha256': release.digest((output / 'pagefind/pagefind-entry.json').read_bytes()),
            }
            IllustrationReleaseTests.put(repo, 'data/reference/pagefind-release.json', json.dumps(pf_cfg).encode())

            pf_bin = root / 'pagefind'
            after_entry = {'version': '1.6.0', 'languages': {'en': {'hash': 'en_new', 'wasm': 'en', 'page_count': 84}}}
            pf_bin.write_text(
                '#!/usr/bin/env python3\nimport json,sys\nfrom pathlib import Path\n'
                'if "--version" in sys.argv:\n print("pagefind 1.6.0");sys.exit(0)\n'
                'site=Path(sys.argv[sys.argv.index("--site")+1])\n'
                'assert (site/"states/washington/city-of-seattle/index.html").is_file()\n'
                'out=Path(sys.argv[sys.argv.index("--output-path")+1]);out.mkdir()\n'
                '(out/"pagefind-entry.json").write_text(' + repr(json.dumps(after_entry)) + ')\n'
                '(out/"pagefind.js").write_text("// rebuilt runtime")\n'
            )
            pf_bin.chmod(0o755)

            manifest = {
                'changes': {
                    rel: {'after': release.digest((repo / rel).read_bytes())}
                    for rel in (
                        'pipeline/build_state_pages.py',
                        'public/css/state-pages.css',
                        'public/js/state-pages.js',
                        'data/reference/pagefind-release.json',
                    )
                },
                'source_inputs': {
                    'public/js/west-index.json': release.digest((repo / 'public/js/west-index.json').read_bytes()),
                    'public/js/west-wsdot-m201004.json': release.digest((repo / 'public/js/west-wsdot-m201004.json').read_bytes()),
                    'public/js/west-wsdot-k801002.json': release.digest((repo / 'public/js/west-wsdot-k801002.json').read_bytes()),
                    'public/js/west-beaverton-2086.json': release.digest((repo / 'public/js/west-beaverton-2086.json').read_bytes()),
                    'public/js/west-oak-lodge.json': release.digest((repo / 'public/js/west-oak-lodge.json').read_bytes()),
                    'public/js/west-sfpuc-rwh.json': release.digest((repo / 'public/js/west-sfpuc-rwh.json').read_bytes()),
                    'public/js/west-washington-county-6111.json': release.digest((repo / 'public/js/west-washington-county-6111.json').read_bytes()),
                    'public/js/west-pierce-pcg11.json': release.digest((repo / 'public/js/west-pierce-pcg11.json').read_bytes()),
                    'public/js/west-seattle-400-2023.json': release.digest((repo / 'public/js/west-seattle-400-2023.json').read_bytes()),
                    'public/js/west-seattle-500-2023.json': release.digest((repo / 'public/js/west-seattle-500-2023.json').read_bytes()),
                    'public/js/west-seattle-600-2023.json': release.digest((repo / 'public/js/west-seattle-600-2023.json').read_bytes()),
                    'public/js/west-seattle-700-2023.json': release.digest((repo / 'public/js/west-seattle-700-2023.json').read_bytes()),
                    'public/js/west-oregon-city.json': release.digest((repo / 'public/js/west-oregon-city.json').read_bytes()),
                    'public/js/west-dublin-cd805.json': release.digest((repo / 'public/js/west-dublin-cd805.json').read_bytes()),
                    'public/js/west-pierce-pcg12.json': release.digest((repo / 'public/js/west-pierce-pcg12.json').read_bytes()),
                    'public/js/west-sbmwd-w63.json': release.digest((repo / 'public/js/west-sbmwd-w63.json').read_bytes()),
                    'public/js/west-washington-county-6801.json': release.digest((repo / 'public/js/west-washington-county-6801.json').read_bytes()),
                    'public/js/west-medford-cd972.json': release.digest((repo / 'public/js/west-medford-cd972.json').read_bytes()),
                    'public/js/west-lidi-curb-120.json': release.digest((repo / 'public/js/west-lidi-curb-120.json').read_bytes()),
                    'public/js/west-sherwood-s3.json': release.digest((repo / 'public/js/west-sherwood-s3.json').read_bytes()),
                    'public/js/west-oakland-gi-8.json': release.digest((repo / 'public/js/west-oakland-gi-8.json').read_bytes()),
                    'public/js/west-pierce-pcg13-15.json': release.digest((repo / 'public/js/west-pierce-pcg13-15.json').read_bytes()),
                    'public/js/west-pierce-section-g-supports.json': release.digest((repo / 'public/js/west-pierce-section-g-supports.json').read_bytes()),
                    'public/js/west-portland-sw302.json': release.digest((repo / 'public/js/west-portland-sw302.json').read_bytes()),
                    'public/js/west-portland-sw304.json': release.digest((repo / 'public/js/west-portland-sw304.json').read_bytes()),
                    'public/js/west-portland-sw300-series.json': release.digest((repo / 'public/js/west-portland-sw300-series.json').read_bytes()),
                },
                'operations': [
                    {'type': 'state_pages', 'expected_pages': 91, 'expected_records': 7537, 'minimum_sidebar_pages': 1},
                    {'type': 'reindex_pagefind', 'source': 'data/reference/pagefind-release.json'},
                ],
            }
            with patch.dict(os.environ, {'PAGEFIND_BIN': str(pf_bin)}):
                changed = release.apply_operations(repo, output, manifest)
            self.assertIn('states/index.html', changed)
            self.assertIn('states/washington/city-of-seattle/index.html', changed)
            seattle = (output / 'states/washington/city-of-seattle/index.html').read_text()
            for term in ('Historical 2023 edition', '#page=274', '#page=289', '#page=290', '#page=317',
                         '421 — SIDEWALK WITH MONOLITHIC CURB', '2023-Standard-Plans.pdf#page=202',
                         '2026-Standard-Plans.pdf#page=208'):
                self.assertIn(term, seattle)
            self.assertIn('states/washington/pierce-county/index.html', changed)
            pierce_html = (output / 'states/washington/pierce-county/index.html').read_text()
            self.assertIn('6422#page=2', pierce_html)
            self.assertIn('83958/PCG12', pierce_html)
            for sheet,source in ((3, 83959), (4, 83960), (5, 83961)):
                self.assertIn(f'6422#page={sheet}', pierce_html)
                self.assertIn(f'{source}/PCG1{sheet}', pierce_html)
            for sheet,source,stem in ((6, 83962, 'PCG21'), (7, 83963, 'PCG22'), (8, 83964, 'PCG3'), (9, 83965, 'PCG4')):
                self.assertIn(f'6422#page={sheet}', pierce_html)
                self.assertIn(f'{source}/{stem}', pierce_html)
            self.assertIn('states/oregon/oregon-city/index.html', changed)
            self.assertIn('states/oregon/city-of-medford/index.html', changed)
            self.assertIn('states/oregon/city-of-sherwood/index.html', changed)
            self.assertIn('states/oregon/pbot/index.html', changed)
            portland_bes = 'states/oregon/portland-bureau-of-environmental-services/index.html'
            self.assertIn(portland_bes, changed)
            self.assertIn('2025-green-street-typical-details-sw-300s/download#page=4',
                          (output / portland_bes).read_text(encoding='utf-8'))
            self.assertIn('states/oregon/oak-lodge-water-services/index.html', changed)
            self.assertIn('states/oregon/washington-county/index.html', changed)
            oakland_page = 'states/california/oakland/index.html'
            self.assertIn(oakland_page, changed)
            self.assertIn('app-f-gsi-details_10242025_final.pdf#page=13',
                          (output / oakland_page).read_text(encoding='utf-8'))
            self.assertIn('states/california/city-of-dublin/index.html', changed)
            self.assertIn('states/california/city-of-sacramento/index.html', changed)
            self.assertIn('states/california/monterey-stormwater-education-alliance/index.html', changed)
            self.assertIn('states/california/city-of-san-bernardino-municipal-water-department/index.html', changed)
            self.assertIn('regions/index.html', changed)
            self.assertIn('data/pagefind-release-coverage.json', changed)
            receipt = json.loads((output / 'data/pagefind-release-coverage.json').read_text())
            self.assertEqual(receipt['pages_before'], 2)
            self.assertEqual(receipt['pages_after'], 84)

    def test_state_pages_suite_passes(self):
        from pipeline import test_state_pages as tsp
        suite = unittest.defaultTestLoader.loadTestsFromModule(tsp)
        result = unittest.TestResult()
        suite.run(result)
        self.assertTrue(result.wasSuccessful(), result.failures + result.errors)


if __name__ == '__main__':
    unittest.main()
