"""Integrity, recovery, write reconciliation, and transport regressions."""
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

from pipeline import pages_snapshot as snapshot
from pipeline.targeted_publish import GitHub, RetryableReleaseError


REPOSITORY = 'Example/site'
SOURCE, WRITER, HEAD = '1' * 40, '2' * 40, '3' * 40
ARCHIVE = b'An exact uploaded Pages archive, including its original ZIP container.'


def source_run():
    repository = {'full_name': REPOSITORY, 'id': 101}
    return {'id': 41, 'run_attempt': 1, 'head_sha': SOURCE, 'head_branch': 'main',
            'event': 'push', 'path': snapshot.WORKFLOW, 'repository': repository,
            'head_repository': dict(repository)}


def source_artifact(run=None):
    run = run or source_run()
    return {'id': 71, 'name': 'github-pages-targeted', 'size_in_bytes': len(ARCHIVE),
            'digest': 'sha256:' + snapshot.sha256(ARCHIVE), 'expired': False,
            'workflow_run': {'id': run['id'], 'head_sha': run['head_sha'], 'head_branch': 'main',
                             'repository_id': 101, 'head_repository_id': 101}}


def http_error(code, headers=None):
    return urllib.error.HTTPError('https://api.github.com/example', code, 'test', headers or {}, None)


class FakeAPI(GitHub):
    def __init__(self):
        super().__init__(REPOSITORY, 'test-token')
        self.tags, self.releases, self.asset_bytes = {}, {}, {}
        self.main = WRITER
        self.gets, self.downloads = [], []

    def get(self, path):
        self.gets.append(path)
        if path == '/git/ref/heads/main':
            return {'object': {'sha': self.main}}
        if path.startswith('/git/ref/tags/'):
            tag = path.removeprefix('/git/ref/tags/')
            if tag not in self.tags:
                raise http_error(404)
            return {'ref': 'refs/tags/' + tag, 'object': {'type': 'commit', 'sha': self.tags[tag]}}
        if path.startswith('/compare/'):
            before, after = path.removeprefix('/compare/').split('...')
            ahead = (before, after) in {(SOURCE, WRITER), (WRITER, HEAD), (SOURCE, HEAD)}
            return {'status': 'ahead' if ahead else 'diverged',
                    'base_commit': {'sha': before}, 'merge_base_commit': {'sha': before if ahead else 'f' * 40}}
        if path.startswith('/releases/tags/'):
            tag = path.removeprefix('/releases/tags/')
            for release in self.releases.values():
                if release['tag_name'] == tag and not release['draft']:
                    return copy.deepcopy(release)
            raise http_error(404)
        if path.startswith('/releases/'):
            identifier = int(path.split('/')[2])
            if identifier not in self.releases:
                raise http_error(404)
            release = self.releases[identifier]
            return copy.deepcopy(release['assets'] if '/assets?' in path else release)
        raise AssertionError('Unexpected read: ' + path)

    def download(self, artifact, target):
        self.downloads.append(artifact['id'])
        target.write_bytes(ARCHIVE)


class FakeStore(snapshot.SnapshotStore):
    def __init__(self, api=None, head=WRITER):
        api = api or FakeAPI()
        super().__init__(api, head=head, guard=self.current_main)
        self.writes, self.readbacks = [], []
        self.fail_after = None

    def current_main(self):
        snapshot.require(self.api.main == self.head, 'Superseded test writer')

    def json_request(self, method, url, value, deadline):
        if url == 'https://api.github.com/graphql':
            matching = [r for r in self.api.releases.values() if r['tag_name'] == value['variables']['tag']]
            found = {'databaseId': matching[0]['id'], 'isDraft': matching[0]['draft']} if matching else None
            return {'data': {'repository': {'release': found}}}
        self.writes.append((method, url, copy.deepcopy(value)))
        if method == 'POST' and url.endswith('/git/refs'):
            tag = value['ref'].removeprefix('refs/tags/')
            if tag in self.api.tags:
                raise http_error(422)
            self.api.tags[tag] = value['sha']
            result = {'ref': value['ref'], 'object': {'type': 'commit', 'sha': value['sha']}}
            stage = 'tag'
        elif method == 'POST' and url.endswith('/releases'):
            identifier = 501 + len(self.api.releases)
            result = dict(value, id=identifier, target_commitish='main', assets=[],
                          upload_url=f'https://uploads.github.com/repos/{REPOSITORY}/releases/{identifier}/assets{{?name,label}}')
            self.api.releases[identifier] = result
            stage = 'create'
        elif method == 'PATCH':
            identifier = int(url.rsplit('/', 1)[1])
            self.api.releases[identifier].update(value)
            result = self.api.releases[identifier]
            stage = 'publish'
        else:
            raise AssertionError('Unexpected mutation')
        if self.fail_after == stage:
            self.fail_after = None
            raise http_error(503)
        return copy.deepcopy(result)

    def upload_once(self, release, name, path, deadline):
        data = path.read_bytes()
        identifier = 1001 + len(self.api.asset_bytes)
        asset = {'id': identifier, 'name': name, 'state': 'uploaded', 'size': len(data),
                 'digest': 'sha256:' + snapshot.sha256(data)}
        self.writes.append(('UPLOAD', name, len(data)))
        self.api.releases[release['id']]['assets'].append(asset)
        self.api.asset_bytes[identifier] = data
        if self.fail_after == 'upload':
            self.fail_after = None
            raise http_error(503)
        return dict(asset)

    def binary_once(self, asset, target, limit, deadline):
        self.readbacks.append(asset['id'])
        data = self.api.asset_bytes[asset['id']]
        snapshot.require(len(data) == asset['size'] and len(data) <= limit and
                         'sha256:' + snapshot.sha256(data) == asset['digest'], 'Corrupt fixture asset')
        target.write_bytes(data)


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.run, self.artifact, self.store = source_run(), source_artifact(), FakeStore()
        self.sleep = patch('pipeline.targeted_publish.time.sleep')
        self.sleep.start()
        self.addCleanup(self.sleep.stop)

    def preserve(self):
        return self.store.ensure(self.run, self.artifact)

    def alter_receipt(self, **updates):
        release = self.store.api.releases[501]
        asset = next(a for a in release['assets'] if a['name'].startswith('pages-receipt-'))
        receipt = json.loads(self.store.api.asset_bytes[asset['id']])
        receipt.update(updates)
        data = snapshot.canonical(receipt)
        self.store.api.asset_bytes[asset['id']] = data
        asset.update(name=snapshot.receipt_name(receipt), size=len(data), digest='sha256:' + snapshot.sha256(data))

    def test_bootstrap_old_source_is_bound_separately_from_writer(self):
        saved = self.preserve()
        receipt = saved['recovery_receipt']
        self.assertEqual(SOURCE, receipt['source_commit'])
        self.assertEqual(WRITER, receipt['writer_commit'])
        self.assertEqual(WRITER, self.store.api.tags[snapshot.snapshot_tag(self.run)])
        self.assertEqual(ARCHIVE, self.store.api.asset_bytes[saved['release_asset']['id']])
        creation = next(w for w in self.store.writes if w[0] == 'POST' and w[1].endswith('/releases'))
        self.assertNotIn('target_commitish', creation[2])
        self.assertEqual('false', creation[2]['make_latest'])
        self.assertFalse(self.store.api.releases[501]['draft'])
        self.assertEqual(2, len(self.store.api.releases[501]['assets']))

    def test_matching_published_snapshot_is_reused_without_mutation(self):
        first = self.preserve()
        writes, downloads = list(self.store.writes), list(self.store.api.downloads)
        self.assertEqual(first, self.preserve())
        self.assertEqual(writes, self.store.writes)
        self.assertEqual(downloads, self.store.api.downloads)

    def test_expired_artifact_recovers_the_same_snapshot(self):
        expected = self.preserve()
        self.artifact['expired'] = True
        recovered = self.store.load(self.run, self.artifact)
        self.assertEqual(expected['digest'], recovered['digest'])
        self.assertEqual(self.artifact['id'], recovered['id'])

    def test_missing_artifact_recovers_only_the_verified_run(self):
        expected = self.preserve()
        self.assertEqual(expected, self.store.load(self.run))
        newer = dict(self.run, id=42)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'no published recovery'):
            self.store.load(newer)
        self.assertFalse(any(path == '/releases' for path in self.store.api.gets))

    def test_draft_is_not_a_recoverable_deployment(self):
        self.preserve()
        self.store.api.releases[501]['draft'] = True
        with self.assertRaises(snapshot.SnapshotError):
            self.store.load(self.run)

    def test_supplied_release_response_is_revalidated(self):
        self.preserve()
        original = self.store.api.releases[501]
        for key, value in [('id', False), ('tag_name', 'unrelated-tag'), ('prerelease', True), ('draft', True)]:
            with self.subTest(field=key):
                supplied = dict(original, **{key: value})
                with self.assertRaises(snapshot.SnapshotError):
                    self.store.load(self.run, release=supplied)

    def test_receipt_rejects_cross_source_repository_run_and_attempt(self):
        mutations = [('repository', 'Another/site'), ('repository_id', 999), ('run_id', 99),
                     ('run_attempt', 2), ('source_commit', '4' * 40), ('workflow', 'other.yml'),
                     ('event', 'pull_request'), ('version', True)]
        for field, value in mutations:
            with self.subTest(field=field):
                self.store = FakeStore()
                self.preserve()
                self.alter_receipt(**{field: value})
                with self.assertRaises(snapshot.SnapshotError):
                    self.store.load(self.run)

    def test_source_artifact_identity_must_match_when_metadata_survives(self):
        self.preserve()
        changed = dict(self.artifact, id=72)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'differs from'):
            self.store.load(self.run, changed)

    def test_tag_movement_is_rejected(self):
        self.preserve()
        self.store.api.tags[snapshot.snapshot_tag(self.run)] = HEAD
        with self.assertRaisesRegex(snapshot.SnapshotError, 'tag anchor changed'):
            self.store.load(self.run)

    def test_writer_must_descend_from_source_and_precede_current_main(self):
        self.preserve()
        self.alter_receipt(writer_commit='f' * 40)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'ancestry mismatch'):
            self.store.load(self.run)
        self.store = FakeStore(head=SOURCE)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'ancestry mismatch'):
            self.store.ancestry(SOURCE, WRITER)

    def test_published_archive_missing_digest_is_rejected(self):
        self.preserve()
        self.store.api.releases[501]['assets'][0].pop('digest')
        with self.assertRaises(snapshot.SnapshotError):
            self.store.load(self.run)

    def test_extra_or_duplicate_snapshot_assets_are_rejected(self):
        self.preserve()
        self.store.api.releases[501]['assets'].append(dict(self.store.api.releases[501]['assets'][0]))
        with self.assertRaises(snapshot.SnapshotError):
            self.store.load(self.run)

    def test_historical_target_draft_is_not_retargeted_or_modified(self):
        self.preserve()
        self.store.api.releases[501].update(draft=True, target_commitish=SOURCE)
        writes = list(self.store.writes)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'historical target'):
            self.preserve()
        self.assertEqual(writes, self.store.writes)

    def test_interrupted_draft_can_resume_with_original_tag_anchor(self):
        self.preserve()
        self.store.api.releases[501]['draft'] = True
        self.store.api.main = HEAD
        self.store.head = HEAD
        resumed = self.preserve()
        self.assertEqual(WRITER, resumed['recovery_receipt']['writer_commit'])
        self.assertEqual(WRITER, self.store.api.tags[resumed['snapshot_tag']])

    def test_conflicting_draft_assets_are_preserved_and_blocked(self):
        self.preserve()
        release = self.store.api.releases[501]
        release['draft'] = True
        release['assets'][0]['name'] = 'unrelated.zip'
        before = copy.deepcopy(release)
        with self.assertRaisesRegex(snapshot.SnapshotError, 'conflicting assets'):
            self.preserve()
        self.assertEqual(before, release)

    def test_stale_writer_cannot_create_even_the_initial_tag(self):
        self.store.api.main = HEAD
        with self.assertRaisesRegex(snapshot.SnapshotError, 'Superseded'):
            self.preserve()
        self.assertEqual({}, self.store.api.tags)
        self.assertEqual([], self.store.writes)

    def test_uncertain_writes_reconcile_without_duplicate_mutations(self):
        for phase in ('tag', 'create', 'upload', 'publish'):
            with self.subTest(phase=phase):
                self.store = FakeStore()
                self.store.fail_after = phase
                self.preserve()
                self.assertEqual(1, len(self.store.api.tags))
                self.assertEqual(1, len(self.store.api.releases))
                self.assertEqual(2, len(self.store.api.asset_bytes))
                self.assertEqual(1, sum(w[0] == 'PATCH' for w in self.store.writes))
                self.assertEqual(2, sum(w[0] == 'UPLOAD' for w in self.store.writes))

    def test_unknown_write_outcome_never_blindly_resends(self):
        events = []

        def operation(deadline):
            events.append('write')
            raise http_error(503)

        def reconcile():
            events.append('lookup')
            return None

        with self.assertRaises(RetryableReleaseError):
            self.store.write(operation, reconcile, 'Test mutation')
        self.assertEqual(1, events.count('write'))
        self.assertEqual(3, events.count('lookup'))

    def test_retry_after_is_honored_before_reconciliation(self):
        events = []

        def operation(deadline):
            events.append('write')
            raise http_error(503, {'Retry-After': '10'})

        def reconcile():
            events.append('lookup')
            return {'found': True}

        with patch('pipeline.targeted_publish.time.sleep', side_effect=lambda delay: events.append(('wait', delay))):
            self.assertEqual({'found': True}, self.store.write(operation, reconcile, 'Test mutation'))
        self.assertEqual(['write', ('wait', 10.0), 'lookup'], events)

    def test_excessive_server_delay_makes_no_followup_request(self):
        calls = []

        def operation(deadline):
            raise http_error(503, {'Retry-After': '300'})

        with self.assertRaises(RetryableReleaseError):
            self.store.write(operation, lambda: calls.append('lookup'), 'Test mutation')
        self.assertEqual([], calls)

    def test_permanent_permission_failure_is_not_retried_or_reconciled(self):
        calls = []

        def operation(deadline):
            calls.append('write')
            raise http_error(403)

        with self.assertRaises(urllib.error.HTTPError):
            self.store.write(operation, lambda: calls.append('lookup'), 'Test mutation')
        self.assertEqual(['write'], calls)

    def test_rate_limited_validation_response_is_not_followed_early(self):
        calls = []

        def operation(deadline):
            raise http_error(422, {'Retry-After': '60'})

        with self.assertRaises(snapshot.SnapshotError):
            self.store.write(operation, lambda: calls.append('lookup'), 'Test mutation')
        self.assertEqual([], calls)

    def test_source_artifact_repository_and_size_must_be_proven(self):
        broken = copy.deepcopy(self.artifact)
        broken['workflow_run']['head_repository_id'] = 102
        with self.assertRaises(snapshot.SnapshotError):
            self.store.ensure(self.run, broken)
        broken = dict(self.artifact, size_in_bytes=snapshot.ARCHIVE_LIMIT + 1)
        with self.assertRaises(snapshot.SnapshotError):
            self.store.ensure(self.run, broken)


class TransportTests(unittest.TestCase):
    def setUp(self):
        self.api = GitHub(REPOSITORY, 'must-stay-on-api')
        self.store = snapshot.SnapshotStore(self.api)
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.target = Path(self.directory.name) / 'download.zip'
        self.asset = {'id': 71, 'name': 'pages.zip', 'state': 'uploaded', 'size': len(ARCHIVE),
                      'digest': 'sha256:' + snapshot.sha256(ARCHIVE)}

    def test_archive_upload_streams_with_explicit_length_after_data_assignment(self):
        self.target.write_bytes(ARCHIVE)
        release = {'id': 501, 'upload_url': f'https://uploads.github.com/repos/{REPOSITORY}/releases/501/assets{{?name,label}}'}
        observed = []

        class Opener:
            def open(inner, request, timeout):
                observed.append(request)
                self.assertTrue(hasattr(request.data, 'read'))
                self.assertEqual(str(len(ARCHIVE)), request.get_header('Content-length'))
                self.assertEqual(ARCHIVE, request.data.read())
                return io.BytesIO(json.dumps(self.asset).encode())

        with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=Opener()):
            result = self.store.upload_once(release, 'pages.zip', self.target, float('inf'))
        self.assertEqual(71, result['id'])
        self.assertEqual('Bearer must-stay-on-api', observed[0].get_header('Authorization'))

    def test_redirect_download_drops_repository_token(self):
        requests = []

        class Opener:
            def open(inner, request, timeout):
                requests.append(request)
                if len(requests) == 1:
                    raise http_error(302, {'Location': 'https://release-assets.githubusercontent.com/archive.zip?signed=yes'})
                return io.BytesIO(ARCHIVE)

        with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=Opener()):
            self.store.download(self.asset, self.target)
        self.assertEqual(ARCHIVE, self.target.read_bytes())
        self.assertEqual('Bearer must-stay-on-api', requests[0].get_header('Authorization'))
        self.assertIsNone(requests[1].get_header('Authorization'))

    def test_unexpected_storage_redirect_is_rejected_without_egress(self):
        requests = []

        class Opener:
            def open(inner, request, timeout):
                requests.append(request)
                raise http_error(302, {'Location': 'https://untrusted.example/archive.zip'})

        with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=Opener()):
            with self.assertRaises(snapshot.SnapshotError):
                self.store.download(self.asset, self.target)
        self.assertEqual(1, len(requests))
        self.assertFalse(self.target.exists())

    def test_tampered_or_truncated_download_is_deleted(self):
        for body in (ARCHIVE[:-1], b'x' * len(ARCHIVE), ARCHIVE + b'x'):
            with self.subTest(size=len(body)):
                opener = type('Opener', (), {'open': lambda inner, request, timeout: io.BytesIO(body)})()
                with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=opener):
                    with self.assertRaises(snapshot.SnapshotError):
                        self.store.download(self.asset, self.target)
                self.assertFalse(self.target.exists())

    def test_interrupted_download_restarts_output_and_gets_fresh_api_redirect(self):
        requests = []

        class Broken(io.BytesIO):
            def read1(inner, size=-1):
                if inner.tell():
                    raise ConnectionResetError('test interruption')
                return super().read1(5)

        class Opener:
            def open(inner, request, timeout):
                requests.append(request)
                return Broken(ARCHIVE) if len(requests) == 1 else io.BytesIO(ARCHIVE)

        with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=Opener()), \
                patch('pipeline.targeted_publish.time.sleep'):
            self.store.download(self.asset, self.target)
        self.assertEqual(2, len(requests))
        self.assertEqual(ARCHIVE, self.target.read_bytes())

    def test_json_request_uses_remaining_deadline(self):
        timeouts = []

        class Opener:
            def open(inner, request, timeout):
                timeouts.append(timeout)
                return io.BytesIO(b'{}')

        with patch('pipeline.pages_snapshot.urllib.request.build_opener', return_value=Opener()), \
                patch.object(self.api, 'remaining_timeout', return_value=1.25) as budget:
            self.store.json_request('POST', self.api.root + '/releases', {}, 123.0)
        budget.assert_called_once_with(123.0, 30)
        self.assertEqual([1.25], timeouts)


if __name__ == '__main__':
    unittest.main()
