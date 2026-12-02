"""Preserve and recover exact Pages archives without rebuilding the site.

An archive tag is pinned to the guarded main commit that first stores it. The
receipt separately identifies the source run/attempt and artifact. Recovery
still requires the caller's independently verified successful Pages deployment;
a release, tag, or receipt never establishes deployment success on its own.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request


WORKFLOW = '.github/workflows/deploy.yml'
ARTIFACT_NAMES = {'github-pages', 'github-pages-targeted'}
ARCHIVE_LIMIT = 1_100_000_000
RECEIPT_LIMIT = 8192
BODY = ('Exact Pages archive for recovery. The receipt identifies the deployed '
        'source separately from this archive tag\'s main-branch anchor. '
        'Only an independently verified successful Pages deployment is eligible for recovery.')


class SnapshotError(Exception):
    """Recovery cannot prove the exact published site's archive."""


def require(condition, message):
    if not condition:
        raise SnapshotError(message)


def positive(value):
    return type(value) is int and value > 0


def valid_sha(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{40}', value) is not None


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':')) + '\n').encode()


def file_identity(path):
    size, checksum = 0, hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1 << 20), b''):
            size += len(block)
            require(size <= ARCHIVE_LIMIT, 'Snapshot archive exceeds the byte budget')
            checksum.update(block)
    return size, checksum.hexdigest()


def run_context(api, run):
    repository = run.get('repository', {})
    source = run.get('head_repository', {})
    require(repository.get('full_name') == api.repository and
            source.get('full_name') == api.repository and
            positive(repository.get('id')) and source.get('id') == repository['id'],
            'Snapshot source repository mismatch')
    require(positive(run.get('id')) and positive(run.get('run_attempt')) and
            valid_sha(run.get('head_sha')) and run.get('path') == WORKFLOW and
            run.get('head_branch') == 'main' and run.get('event') in {'push', 'workflow_dispatch'},
            'Invalid snapshot source run or attempt')
    return dict(version=1, repository=api.repository, repository_id=repository['id'],
                workflow=WORKFLOW, branch='main', event=run['event'],
                source_commit=run['head_sha'], run_id=run['id'], run_attempt=run['run_attempt'])


def artifact_context(run, artifact):
    origin = artifact.get('workflow_run', {})
    expected_repository = run.get('repository', {}).get('id')
    require(positive(artifact.get('id')) and artifact.get('name') in ARTIFACT_NAMES and
            positive(artifact.get('size_in_bytes')) and artifact['size_in_bytes'] <= ARCHIVE_LIMIT,
            'Invalid snapshot source artifact')
    require(origin.get('id') == run['id'] and origin.get('head_sha') == run['head_sha'] and
            origin.get('repository_id') == expected_repository and
            origin.get('head_repository_id') == expected_repository and
            origin.get('head_branch') == 'main', 'Snapshot artifact origin mismatch')
    checksum = artifact.get('digest', '')
    require(isinstance(checksum, str) and re.fullmatch(r'sha256:[0-9a-f]{64}', checksum),
            'Snapshot artifact SHA-256 is unavailable')
    return dict(id=artifact['id'], name=artifact['name'], size=artifact['size_in_bytes'],
                sha256=checksum.removeprefix('sha256:'))


def snapshot_tag(run):
    require(positive(run.get('id')) and positive(run.get('run_attempt')) and valid_sha(run.get('head_sha')),
            'Invalid snapshot tag context')
    return f"pages-recovery-{run['id']}-{run['run_attempt']}-{run['head_sha'][:12]}"


def archive_name(receipt):
    return f"pages-sha256-{receipt['artifact']['sha256']}.zip"


def receipt_name(receipt):
    return f'pages-receipt-sha256-{sha256(canonical(receipt))}.json'


def make_receipt(api, run, artifact, writer):
    require(valid_sha(writer), 'Invalid archive writer commit')
    return dict(run_context(api, run), writer_commit=writer, artifact=artifact_context(run, artifact))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


class SnapshotStore:
    def __init__(self, api, *, head=None, repo=None, guard=None):
        self.api, self.head, self.repo, self.guard = api, head, repo, guard

    def json_request(self, method, url, value, deadline):
        require(url == 'https://api.github.com/graphql' or url.startswith(self.api.root + '/'),
                'Unexpected snapshot API destination')
        request = urllib.request.Request(url, data=canonical(value), method=method, headers={
            'Authorization': f'Bearer {self.api.token}', 'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'StreetDesignStudio-pages-recovery'})
        with urllib.request.build_opener(NoRedirect).open(
                request, timeout=self.api.remaining_timeout(deadline, 30)) as response:
            data = response.read(1_000_001)
        require(len(data) <= 1_000_000, 'Snapshot API response exceeds budget')
        return json.loads(data)

    def lookup(self, tag):
        try:
            release = self.api.get('/releases/tags/' + urllib.parse.quote(tag, safe=''))
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            # REST's tag endpoint is published-only. Exact GraphQL lookup also
            # finds drafts, including a create whose response was interrupted.
            owner, name = self.api.repository.split('/')
            query = {'query': 'query($owner:String!,$name:String!,$tag:String!){repository(owner:$owner,name:$name){release(tagName:$tag){databaseId isDraft}}}',
                     'variables': {'owner': owner, 'name': name, 'tag': tag}}
            result = self.api.retry(lambda deadline: self.json_request(
                'POST', 'https://api.github.com/graphql', query, deadline), 'Snapshot lookup')
            require(isinstance(result, dict) and not result.get('errors'), 'Snapshot draft lookup failed')
            repository = result.get('data', {}).get('repository')
            require(isinstance(repository, dict), 'Snapshot repository lookup failed')
            found = repository.get('release')
            if found is None:
                return None
            require(isinstance(found, dict) and positive(found.get('databaseId')) and
                    type(found.get('isDraft')) is bool, 'Invalid snapshot draft identity')
            release = self.api.get(f"/releases/{found['databaseId']}")
            require(release.get('id') == found['databaseId'] and release.get('draft') == found['isDraft'],
                    'Snapshot draft identity changed')
        require(isinstance(release, dict) and positive(release.get('id')) and
                release.get('tag_name') == tag and type(release.get('draft')) is bool and
                release.get('prerelease') is False, 'Snapshot release context mismatch')
        return release

    def tag_writer(self, tag):
        try:
            ref = self.api.get('/git/ref/tags/' + urllib.parse.quote(tag, safe=''))
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            raise
        require(ref.get('ref') == 'refs/tags/' + tag and ref.get('object', {}).get('type') == 'commit' and
                valid_sha(ref['object'].get('sha')), 'Snapshot tag is not a pinned commit')
        return ref['object']['sha']

    def ancestry(self, source, writer):
        require(valid_sha(source) and valid_sha(writer) and valid_sha(self.head),
                'Snapshot ancestry context is missing')
        for before, after in ((source, writer), (writer, self.head)):
            if before == after:
                continue
            if self.repo is not None:
                result = subprocess.run(['git', '-C', str(self.repo), 'merge-base', '--is-ancestor', before, after],
                                        capture_output=True, check=False)
                require(result.returncode == 0, 'Snapshot source/writer ancestry mismatch')
            else:
                comparison = self.api.get(f'/compare/{before}...{after}')
                require(comparison.get('status') in {'ahead', 'identical'} and
                        comparison.get('base_commit', {}).get('sha') == before and
                        comparison.get('merge_base_commit', {}).get('sha') == before,
                        'Snapshot source/writer ancestry mismatch')

    def assets(self, release):
        assets = self.api.get(f"/releases/{release['id']}/assets?per_page=100")
        require(isinstance(assets, list) and len(assets) <= 2 and
                all(isinstance(asset, dict) and positive(asset.get('id')) for asset in assets),
                'Unexpected snapshot asset collection')
        require(len({asset['id'] for asset in assets}) == len(assets) and
                len({asset.get('name') for asset in assets}) == len(assets), 'Duplicate snapshot assets')
        return assets

    @staticmethod
    def check_asset(asset, name, size, checksum):
        require(positive(asset.get('id')) and asset.get('state') == 'uploaded' and
                asset.get('name') == name and asset.get('size') == size and
                asset.get('digest') == 'sha256:' + checksum,
                'Snapshot asset identity, size, state, or digest mismatch')

    def binary_once(self, asset, target, limit, deadline):
        require(positive(asset.get('id')) and positive(asset.get('size')) and asset['size'] <= limit,
                'Snapshot asset exceeds the byte budget')
        require(re.fullmatch(r'sha256:[0-9a-f]{64}', asset.get('digest') or '') is not None,
                'Snapshot asset digest unavailable')
        request = self.api.request(f"/releases/assets/{asset['id']}")
        request.add_header('Accept', 'application/octet-stream')
        opener = urllib.request.build_opener(NoRedirect)
        try:
            response = opener.open(request, timeout=self.api.remaining_timeout(deadline, 30))
        except urllib.error.HTTPError as error:
            if error.code != 302:
                raise
            location = error.headers.get('Location', '')
            parsed = urllib.parse.urlparse(location)
            require(parsed.scheme == 'https' and parsed.hostname in {
                        'release-assets.githubusercontent.com', 'objects.githubusercontent.com'} and
                    not parsed.username and not parsed.password and parsed.port in {None, 443},
                    'Unexpected snapshot storage redirect')
            # Construct a new unauthenticated request. The repository token
            # never follows the API redirect to the storage host.
            response = opener.open(urllib.request.Request(location, headers={
                'User-Agent': 'StreetDesignStudio-pages-recovery'}),
                timeout=self.api.remaining_timeout(deadline, 60))
        size, checksum = 0, hashlib.sha256()
        with response, target.open('wb') as output:
            read = getattr(response, 'read1', response.read)
            while True:
                self.api.remaining_timeout(deadline, 60)
                chunk = read(1 << 20)
                if not chunk:
                    break
                size += len(chunk)
                require(size <= limit and size <= asset['size'], 'Snapshot download exceeds expected size')
                checksum.update(chunk)
                output.write(chunk)
        require(size == asset['size'] and 'sha256:' + checksum.hexdigest() == asset['digest'],
                'Snapshot downloaded bytes do not match the verified digest')

    def download(self, asset, target, limit=ARCHIVE_LIMIT):
        try:
            return self.api.retry(lambda deadline: self.binary_once(asset, target, limit, deadline),
                                  'Snapshot asset download')
        except Exception:
            target.unlink(missing_ok=True)
            raise

    def read_receipt(self, asset):
        require(re.fullmatch(r'pages-receipt-sha256-[0-9a-f]{64}\.json', asset.get('name') or ''),
                'Unexpected snapshot receipt filename')
        checksum = asset['name'].removeprefix('pages-receipt-sha256-').removesuffix('.json')
        self.check_asset(asset, asset['name'], asset.get('size'), checksum)
        with tempfile.TemporaryDirectory(prefix='pages-receipt-') as temporary:
            path = Path(temporary) / 'receipt.json'
            self.download(asset, path, RECEIPT_LIMIT)
            data = path.read_bytes()
        receipt = json.loads(data)
        require(isinstance(receipt, dict) and canonical(receipt) == data,
                'Snapshot receipt is not canonical JSON')
        return receipt

    def check_receipt(self, run, receipt, expected_artifact=None):
        context = run_context(self.api, run)
        require(set(receipt) == set(context) | {'writer_commit', 'artifact'} and
                all(type(receipt[key]) is type(value) and receipt[key] == value
                    for key, value in context.items()),
                'Snapshot receipt source run, attempt, or repository mismatch')
        archive = receipt.get('artifact')
        require(isinstance(archive, dict) and set(archive) == {'id', 'name', 'size', 'sha256'} and
                positive(archive.get('id')) and archive.get('name') in ARTIFACT_NAMES and
                positive(archive.get('size')) and archive['size'] <= ARCHIVE_LIMIT and
                re.fullmatch(r'[0-9a-f]{64}', archive.get('sha256') or '') is not None,
                'Invalid archived artifact receipt')
        if expected_artifact is not None:
            require(archive == artifact_context(run, expected_artifact),
                    'Snapshot differs from the source Actions artifact')
        self.ancestry(context['source_commit'], receipt.get('writer_commit'))

    def load(self, run, expected_artifact=None, *, release=None):
        tag = snapshot_tag(run)
        release = release or self.lookup(tag)
        require(isinstance(release, dict) and positive(release.get('id')) and
                release.get('tag_name') == tag and release.get('draft') is False and
                release.get('prerelease') is False,
                'The exact deployed baseline has no published recovery snapshot')
        assets = self.assets(release)
        require(len(assets) == 2, 'Published snapshot is incomplete')
        receipts = [asset for asset in assets if (asset.get('name') or '').startswith('pages-receipt-sha256-')]
        require(len(receipts) == 1, 'Snapshot receipt is missing or ambiguous')
        receipt = self.read_receipt(receipts[0])
        self.check_receipt(run, receipt, expected_artifact)
        require(self.tag_writer(tag) == receipt['writer_commit'], 'Snapshot tag anchor changed')
        archives = [asset for asset in assets if asset['id'] != receipts[0]['id']]
        archive = receipt['artifact']
        self.check_asset(archives[0], archive_name(receipt), archive['size'], archive['sha256'])
        return dict(storage='release', id=archive['id'], name=archive['name'],
                    digest='sha256:' + archive['sha256'], size_in_bytes=archive['size'],
                    release_asset=archives[0], recovery_receipt=receipt,
                    snapshot_tag=tag, snapshot_release_id=release['id'])

    def write(self, operation, reconcile, label):
        # A write is sent at most once per invocation. After an uncertain
        # response, bounded retries only reconcile the exact object. api.retry
        # honors Retry-After before any further lookup or mutation.
        uncertain = []

        def attempt(deadline):
            if uncertain:
                found = reconcile()
                if found is not None:
                    return found
                raise uncertain[0]
            require(self.guard is not None, 'Snapshot writes require a current-main guard')
            self.guard()
            try:
                return operation(deadline)
            except Exception as error:
                if self.api.temporary(error):
                    uncertain.append(error)
                elif isinstance(error, urllib.error.HTTPError) and error.code == 422:
                    if (error.headers or {}).get('Retry-After') is not None:
                        raise SnapshotError('GitHub requested a delayed retry; existing snapshot objects were preserved') from None
                    found = reconcile()
                    if found is not None:
                        return found
                    raise SnapshotError('Snapshot write conflicted; existing objects were preserved') from None
                raise

        return self.api.retry(attempt, label)

    def ensure_tag(self, run):
        tag = snapshot_tag(run)
        writer = self.tag_writer(tag)
        if writer is None:
            require(valid_sha(self.head), 'Snapshot writer main commit is unavailable')
            value = {'ref': 'refs/tags/' + tag, 'sha': self.head}
            self.write(lambda deadline: self.json_request('POST', self.api.root + '/git/refs', value, deadline),
                       lambda: self.tag_writer(tag), 'Snapshot tag creation')
            writer = self.tag_writer(tag)
            require(writer == self.head, 'New snapshot tag did not retain the guarded writer commit')
        self.ancestry(run['head_sha'], writer)
        return writer

    def upload_once(self, release, name, path, deadline):
        expected = f"https://uploads.github.com/repos/{self.api.repository}/releases/{release['id']}/assets"
        require((release.get('upload_url') or '').split('{')[0] == expected,
                'Unexpected snapshot upload destination')
        url = expected + '?' + urllib.parse.urlencode({'name': name})
        with path.open('rb') as stream:
            request = urllib.request.Request(url, method='POST')
            request.data = stream
            # urllib's data setter clears a previous Content-Length. Add it
            # after assigning the stream so 250 MB archives are not buffered.
            for key, value in {'Authorization': f'Bearer {self.api.token}',
                               'Accept': 'application/vnd.github+json',
                               'Content-Type': 'application/octet-stream',
                               'Content-Length': str(path.stat().st_size),
                               'X-GitHub-Api-Version': '2022-11-28'}.items():
                request.add_header(key, value)
            with urllib.request.build_opener(NoRedirect).open(
                    request, timeout=self.api.remaining_timeout(deadline, 60)) as response:
                data = response.read(1_000_001)
        require(len(data) <= 1_000_000, 'Snapshot upload response exceeds budget')
        return json.loads(data)

    def ensure_asset(self, release, name, path, checksum):
        size = path.stat().st_size

        def matching():
            found = [asset for asset in self.assets(release) if asset.get('name') == name]
            require(len(found) <= 1, 'Duplicate snapshot asset name')
            if found:
                self.check_asset(found[0], name, size, checksum)
                return found[0]
            return None

        asset = matching()
        if asset is None:
            require(release.get('draft') is True, 'Published snapshot assets cannot be changed')
            asset = self.write(lambda deadline: self.upload_once(release, name, path, deadline),
                               matching, 'Snapshot asset upload')
            self.check_asset(asset, name, size, checksum)
        # Verify the server's bytes while the release is still a draft. Draft
        # assets require the authenticated API, not a public download URL.
        with tempfile.TemporaryDirectory(prefix='pages-readback-') as temporary:
            self.download(asset, Path(temporary) / 'verified', ARCHIVE_LIMIT)
        return asset

    def ensure(self, run, artifact):
        run_context(self.api, run)
        tag = snapshot_tag(run)
        release = self.lookup(tag)
        if release is not None and not release['draft']:
            return self.load(run, artifact, release=release)
        if release is not None:
            require(release.get('target_commitish') == 'main',
                    'Snapshot draft has a historical target; existing draft preserved')
        require(artifact is not None and artifact.get('storage') != 'release',
                'A missing Actions baseline cannot be recreated without a published snapshot')
        expected = artifact_context(run, artifact)
        writer = self.ensure_tag(run)
        receipt = make_receipt(self.api, run, artifact, writer)
        if release is None:
            # The exact tag already exists. Omit target_commitish so creation
            # does not ask GITHUB_TOKEN to modify historical workflow files.
            value = dict(tag_name=tag, name=f"Pages recovery {run['id']}/{run['run_attempt']}",
                         body=BODY, draft=True, prerelease=False, make_latest='false')
            release = self.write(lambda deadline: self.json_request(
                'POST', self.api.root + '/releases', value, deadline),
                lambda: self.lookup(tag), 'Snapshot draft creation')
        require(release.get('tag_name') == tag and release.get('draft') is True and
                release.get('prerelease') is False and release.get('target_commitish') == 'main',
                'Snapshot draft has unexpected provenance or a historical target; existing draft preserved')
        allowed = {archive_name(receipt), receipt_name(receipt)}
        require(all(asset.get('name') in allowed for asset in self.assets(release)),
                'Snapshot draft contains conflicting assets; existing files preserved')
        with tempfile.TemporaryDirectory(prefix='pages-snapshot-') as temporary:
            temporary = Path(temporary)
            archive, receipt_file = temporary / 'pages.zip', temporary / 'receipt.json'
            self.api.download(artifact, archive)
            require(file_identity(archive) == (expected['size'], expected['sha256']),
                    'Source Pages archive changed before preservation')
            receipt_file.write_bytes(canonical(receipt))
            self.ensure_asset(release, archive_name(receipt), archive, expected['sha256'])
            self.ensure_asset(release, receipt_name(receipt), receipt_file, sha256(canonical(receipt)))
        require(len(self.assets(release)) == 2 and self.tag_writer(tag) == writer,
                'Snapshot changed before publication')

        def published():
            found = self.lookup(tag)
            return found if found is not None and found.get('draft') is False else None

        release = self.write(lambda deadline: self.json_request(
            'PATCH', self.api.root + f"/releases/{release['id']}",
            {'draft': False, 'make_latest': 'false'}, deadline), published, 'Snapshot publication')
        return self.load(run, artifact, release=release)


def recover_baseline(api, run, expected_artifact=None, *, head=None, repo=None):
    """Called only after independent latest-successful-deployment verification."""
    return SnapshotStore(api, head=head, repo=repo).load(run, expected_artifact)


def download_snapshot(api, artifact, target):
    require(artifact.get('storage') == 'release', 'Not a recovery snapshot')
    asset = artifact.get('release_asset')
    require(isinstance(asset, dict) and asset.get('size') == artifact.get('size_in_bytes') and
            asset.get('digest') == artifact.get('digest'), 'Recovery download metadata mismatch')
    return SnapshotStore(api).download(asset, Path(target))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifact-name', required=True, choices=sorted(ARTIFACT_NAMES))
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from pipeline.targeted_publish import (GitHub, RetryableReleaseError, SupersededReleaseError,
                                           FocusedReleaseBlocked, artifact_available, deployed_run,
                                           run_artifact)
    try:
        require(os.environ.get('GITHUB_REF') == 'refs/heads/main' and
                os.environ.get('GITHUB_EVENT_NAME') in {'push', 'workflow_dispatch'},
                'Only a main-branch deployment may preserve recovery snapshots')
        head = os.environ['GITHUB_SHA']
        run_id, attempt = int(os.environ['GITHUB_RUN_ID']), int(os.environ['GITHUB_RUN_ATTEMPT'])
        api = GitHub(os.environ['GITHUB_REPOSITORY'], os.environ['GITHUB_TOKEN'])

        def guard():
            if api.get('/git/ref/heads/main').get('object', {}).get('sha') != head:
                raise SupersededReleaseError('A newer main commit exists; recovery publication stopped.')

        guard()
        store = SnapshotStore(api, head=head, repo=Path.cwd(), guard=guard)
        baseline = deployed_run(api, run_id)
        previous_artifact = run_artifact(api, baseline)
        if artifact_available(previous_artifact):
            previous = store.ensure(baseline, previous_artifact)
        else:
            previous = store.load(baseline, previous_artifact)
        guard()
        current = api.get(f'/actions/runs/{run_id}/attempts/{attempt}')
        run_context(api, current)
        require(current.get('id') == run_id and current.get('run_attempt') == attempt and
                current.get('head_sha') == head and current.get('status') == 'in_progress',
                'Candidate snapshot does not belong to the running current-main workflow')
        candidate_artifact = run_artifact(api, current, expected_name=args.artifact_name)
        require(artifact_available(candidate_artifact), 'Candidate Pages artifact is unavailable')
        candidate = store.ensure(current, candidate_artifact)
        guard()
        report = {'baseline': previous['recovery_receipt'], 'candidate': candidate['recovery_receipt']}
        Path('pages-snapshot-receipt.json').write_bytes(canonical(report))
        print('Verified recovery snapshots: ' + previous['snapshot_tag'] + ', ' + candidate['snapshot_tag'])
        if summary := os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(summary, 'a') as stream:
                stream.write('## Durable Pages recovery\n\nVerified the existing deployed baseline and '
                             'the new candidate before publishing Pages.\n\n')
                for label, item in (('Baseline', previous), ('Candidate', candidate)):
                    stream.write(f"- {label}: `{item['snapshot_tag']}`; {item['size_in_bytes']:,} archive bytes.\n")
    except (SnapshotError, FocusedReleaseBlocked, RetryableReleaseError, SupersededReleaseError) as error:
        print(f'::error::{error}')
        raise SystemExit(1) from None
    except urllib.error.HTTPError as error:
        print(f'::error::Snapshot preservation failed (HTTP {error.code}); publication stopped.')
        raise SystemExit(1) from None
    except Exception as error:
        print(f'::error::Snapshot preservation failed ({type(error).__name__}); publication stopped.')
        raise SystemExit(1) from None


if __name__ == '__main__':
    main()
