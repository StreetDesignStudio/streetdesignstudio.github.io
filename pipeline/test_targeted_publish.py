"""Publication safety regressions; these do not build or publish the site."""
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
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

    def test_unfiltered_discovery_uses_latest_successful_deployment(self):
        def run(identifier, **overrides):
            return dict({
                'id': identifier, 'head_branch': 'main', 'head_sha': str(identifier) * 40,
                'event': 'push', 'status': 'completed', 'conclusion': 'success',
                'path': release.WORKFLOW,
                'repository': {'id': 1, 'full_name': 'owner/site'},
                'head_repository': {'id': 1, 'full_name': 'owner/site'},
            }, **overrides)

        old, latest = run(1), run(2)
        responses = {
            # Reproduce the observed API inconsistency: only the unfiltered
            # collection includes the latest successful deployment.
            '/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=30':
                {'workflow_runs': [old]},
            '/actions/runs?branch=main&per_page=30': {'workflow_runs': [
                run(5), run(4, status='in_progress', conclusion=None),
                run(3, path='.github/workflows/other.yml'), latest, old,
            ]},
            '/deployments?environment=github-pages&per_page=30': [],
        }
        for value, completed in ((old, '2026-12-01T23:55:32Z'),
                                 (latest, '2026-12-02T00:23:05Z')):
            identifier = value['id']
            responses[f'/actions/runs/{identifier}/jobs?filter=latest&per_page=100'] = {
                'jobs': [{'name': 'deploy', 'status': 'completed', 'conclusion': 'success',
                          'completed_at': completed}]}
            responses[f'/actions/runs/{identifier}/artifacts?per_page=100'] = {
                'artifacts': [{'id': identifier + 10, 'name': 'github-pages-targeted',
                    'expired': False, 'expires_at': '2999-01-01T00:00:00Z',
                    'workflow_run': {'id': identifier, 'head_sha': value['head_sha'],
                                     'repository_id': 1, 'head_repository_id': 1}}]}

        class API:
            repository = 'owner/site'

            def __init__(self):
                self.requests = []

            def get(self, path):
                self.requests.append(path)
                return responses[path]

        api = API()
        selected, artifact = release.deployed_baseline(api, 5)
        self.assertEqual(selected['id'], latest['id'])
        self.assertEqual(artifact['workflow_run']['head_sha'], latest['head_sha'])
        self.assertEqual(api.requests, [
            '/actions/runs?branch=main&per_page=30',
            '/deployments?environment=github-pages&per_page=30',
            '/actions/runs/2/jobs?filter=latest&per_page=100',
            '/actions/runs/1/jobs?filter=latest&per_page=100',
            '/actions/runs/2/artifacts?per_page=100',
        ])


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
            'id': identifier, 'head_sha': f'{identifier:040x}', 'head_branch': 'main',
            'event': 'push', 'status': 'completed', 'conclusion': 'success',
            'path': release.WORKFLOW, 'repository': {'id': 1, 'full_name': 'owner/site'},
            'head_repository': {'id': 1, 'full_name': 'owner/site'},
        }
        self.responses[f'/actions/runs/{identifier}'] = run
        self.responses[f'/actions/runs/{identifier}/jobs?filter=latest&per_page=100'] = {
            'jobs': [{'id': identifier + 100, 'name': 'deploy', 'status': 'completed',
                      'conclusion': 'success',
                      'completed_at': f'2026-12-02T00:{identifier:02}:00Z'}]}
        self.responses[f'/actions/runs/{identifier}/artifacts?per_page=100'] = {
            'artifacts': [{'id': identifier + 200, 'name': 'github-pages-targeted',
                          'expired': False, 'expires_at': '2999-01-01T00:00:00Z',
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
                return owner.responses[path]

        return release.deployed_baseline(API(), current_run)

    def test_pages_record_recovers_success_omitted_from_every_run_collection(self):
        latest = self.add_run(2)
        self.add_deployment(2)
        selected, artifact = self.discover()
        self.assertEqual(selected, latest)
        self.assertEqual(artifact['workflow_run']['head_sha'], latest['head_sha'])
        self.assertIn('/actions/runs/2', self.requests)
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
                self.responses['/actions/runs/2'] = dict(latest, **override)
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

    def test_newest_deployment_cannot_fall_back_to_older_usable_artifact(self):
        self.add_run(2)
        self.add_deployment(2)
        path = '/actions/runs/2/artifacts?per_page=100'
        artifact = self.responses[path]['artifacts'][0]
        for artifacts, message in [
            ([], 'missing or ambiguous'),
            ([dict(artifact, expired=True)], 'expired'),
            ([dict(artifact, workflow_run={'id': 1})], 'does not belong'),
        ]:
            with self.subTest(message=message):
                self.responses[path] = {'artifacts': artifacts}
                with self.assertRaisesRegex(release.FullBuildRequired, message):
                    self.discover()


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

    def test_fallback_emits_full_and_never_publishes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            manifest = root / release.MANIFEST
            manifest.parent.mkdir(parents=True)
            manifest.write_text('{}')
            output = root / 'output'
            with patch.object(Path, 'cwd', return_value=root), \
                    patch('sys.argv', ['targeted_publish.py']), \
                    patch.dict('os.environ', {'GITHUB_OUTPUT': str(output),
                          'GITHUB_REF': 'refs/heads/main', 'GITHUB_REPOSITORY': 'owner/site',
                          'GITHUB_TOKEN': 'test', 'GITHUB_SHA': 'a' * 40, 'GITHUB_RUN_ID': '2',
                          'FORCE_FULL': 'false'}, clear=True), \
                    patch.object(release, 'prepare', side_effect=release.FullBuildRequired('unknown delta')):
                release.main()
            self.assertEqual(output.read_text(), 'mode=full\n')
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


if __name__ == '__main__':
    unittest.main()
