"""Prepare a bounded release from the last successfully deployed Pages artifact.

This is deliberately opt-in per release: an exact baseline commit, complete
source-delta hashes, and explicit output operations are required. Missing
artifacts and unaccounted-for changes block publication; they never select a
full rebuild. Only an explicit manual workflow request may select that path.
No source import, media rendering, or external publication happens here.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import http.client
from html.parser import HTMLParser
import importlib.util
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile


MANIFEST = 'data/reference/targeted-release.json'
WORKFLOW = '.github/workflows/deploy.yml'
ARTIFACT_NAMES = {'github-pages', 'github-pages-targeted'}
LIMIT = 1_000_000_000
BACKEND_PATHS = {
    WORKFLOW, MANIFEST, 'pipeline/targeted_publish.py', 'pipeline/test_targeted_publish.py',
    'pipeline/pages_snapshot.py', 'pipeline/test_pages_snapshot.py',
    'pipeline/test_catalog_vector_previews_browser.py',
    'pipeline/test_sds_autolisp_runtime.py',
    'integrations/deployment/DEPLOYMENT_BACKEND.md',
    'AGENTS.md', '.github/workflows/agent-evidence.yml', '.github/pull_request_template.md',
    'pipeline/pr_checks.py', 'pipeline/check_pr_body.py', 'pipeline/test_pr_checks.py',
}


NOT_PUBLISHED = ('Merging this change does not publish it: it carries no new focused release. '
                 'The live site changes with the next release that covers it, or with a manual full build.')


class FocusedReleaseBlocked(Exception):
    """The focused release cannot prove it covers this entire change."""


# Existing validation helpers retain their exception name, but this now blocks
# publication; it never requests or authorizes a full build.
FullBuildRequired = FocusedReleaseBlocked


class RetryableReleaseError(Exception):
    """A temporary service failure exhausted this operation's bounded retries."""


class SupersededReleaseError(Exception):
    """This checked-out source is no longer current main."""


def require(ok, message):
    if not ok:
        raise FullBuildRequired(message)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def relative(value):
    require(isinstance(value, str) and value and '\\' not in value,
            'Invalid relative path')
    path = PurePosixPath(value)
    require(not path.is_absolute() and '..' not in path.parts and
            str(path) == value and not any(ord(c) < 32 for c in value),
            'Unsafe relative path')
    return path


def git(repo, *args, check=True):
    result = subprocess.run(['git', '-C', str(repo), *args],
                            capture_output=True, check=False)
    if check:
        require(result.returncode == 0, 'Git baseline verification failed')
    return result


def blob(repo, revision, path):
    result = git(repo, 'show', f'{revision}:{path}', check=False)
    return result.stdout if result.returncode == 0 else None


def manifest_digest(manifest):
    value = dict(manifest)
    value.pop('checksum', None)
    return digest(json.dumps(value, sort_keys=True, separators=(',', ':')).encode())


def seal_manifest(repo, path):
    """Hash an explicitly listed source delta; never auto-approve extra paths."""
    manifest = json.loads(path.read_text())
    base = manifest['baseline_commit']
    require(re.fullmatch(r'[0-9a-f]{40}', base or '') is not None, 'Invalid baseline commit')
    for source in manifest['changes']:
        relative(source)
        before = blob(repo, base, source)
        current = repo / source
        if source == MANIFEST:
            after = '$manifest'
        elif not current.exists():
            after = None
        else:
            after = digest(current.read_bytes())
        manifest['changes'][source] = {
            'before': digest(before) if before is not None else None, 'after': after}
    # Subsequent figure releases reuse the reviewed renderer and earlier asset
    # bundles. Bind those immutable inputs separately from the exact delta.
    inputs = manifest.get('source_inputs', {})
    require(isinstance(inputs, dict), 'Invalid immutable source inputs')
    for source in inputs:
        relative(source)
        require(source not in manifest['changes'], 'Source input also appears in changes')
        before = blob(repo, base, source)
        current = repo / source
        require(before is not None and current.is_file() and not current.is_symlink()
                and current.read_bytes() == before, 'Immutable source differs from baseline')
        inputs[source] = digest(before)
    require(MANIFEST in manifest['changes'], 'Include the release manifest itself')
    manifest['checksum'] = manifest_digest(manifest)
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    return manifest


def backend_only(manifest):
    """Permit unchanged output only for an explicitly bounded backend delta."""
    if 'backend_only' not in manifest:
        return False
    require(type(manifest['backend_only']) is bool, 'Invalid backend-only flag')
    if not manifest['backend_only']:
        return False
    require(manifest.get('operations') == [], 'Backend-only releases cannot change output')
    changes = manifest.get('changes')
    require(isinstance(changes, dict) and changes and MANIFEST in changes and
            set(changes) <= BACKEND_PATHS, 'Backend-only source delta is not permitted')
    require(not manifest.get('source_inputs'), 'Backend-only releases cannot include build inputs')
    return True


def validate_manifest(repo, manifest, base, head, repository):
    backend_only(manifest)
    require(manifest.get('version') == 1, 'Unsupported release manifest')
    require(manifest.get('repository') == repository, 'Repository mismatch')
    require(re.fullmatch(r'[0-9a-f]{40}', base or '') is not None,
            'Invalid baseline commit')
    require(manifest.get('baseline_commit') == base, 'Deployed baseline changed')
    require(git(repo, 'merge-base', '--is-ancestor', base, head,
                check=False).returncode == 0, 'Baseline is not an ancestor')
    require(manifest.get('checksum') == manifest_digest(manifest),
            'Manifest checksum mismatch')
    changes = manifest.get('changes', {})
    require(isinstance(changes, dict) and changes, 'Missing source changes')
    retired = {path for operation in manifest.get('operations', [])
               if operation.get('type') == 'retire_public'
               for path in operation.get('paths', [])}
    changed = git(repo, 'diff', '--name-only', '--no-renames', '-z', base, head).stdout
    actual = {p.decode() for p in changed.split(b'\0') if p}
    require(actual == set(changes), 'Source delta is not completely covered')
    for path, hashes in changes.items():
        relative(path)
        before = blob(repo, base, path)
        after = blob(repo, head, path)
        require(isinstance(hashes, dict) and set(hashes) == {'before', 'after'},
                'Invalid source hash entry')
        require(hashes['before'] == (digest(before) if before is not None else None),
                f'Baseline source hash mismatch: {path}')
        if after is None:
            # Only retired public downloads may leave the source tree in a
            # focused release; other deletions are not authorized by this manifest.
            require(path in retired and hashes['after'] is None and
                    not (repo / path).exists(), 'Source deletions are not authorized by this focused release')
            continue
        if path == MANIFEST:
            require(hashes['after'] == '$manifest' and
                    json.loads(after) == manifest, 'Manifest content mismatch')
        else:
            require(hashes['after'] == digest(after), f'Source hash mismatch: {path}')
        current = repo / path
        require(current.is_file() and not current.is_symlink() and
                current.read_bytes() == after, f'Checkout differs from commit: {path}')
    require(MANIFEST in changes, 'A new explicit manifest is required')
    inputs = manifest.get('source_inputs', {})
    require(isinstance(inputs, dict), 'Invalid immutable source inputs')
    for path, checksum in inputs.items():
        relative(path)
        require(path not in changes, 'Source input also appears in changes')
        before, after = blob(repo, base, path), blob(repo, head, path)
        require(before is not None and after == before and checksum == digest(before),
                f'Immutable source hash mismatch: {path}')
        current = repo / path
        require(current.is_file() and not current.is_symlink() and
                current.read_bytes() == before, f'Immutable source checkout differs: {path}')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class GitHub:
    MAX_ATTEMPTS = 4
    RETRY_BUDGET = 120
    MAX_RETRY_DELAY = 30
    MAX_RETRY_SLEEP = 60
    TRANSIENT_STATUS = {408, 429, 500, 502, 503, 504}

    def __init__(self, repository, token):
        require(re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository or '')
                is not None, 'Invalid repository')
        self.repository = repository
        self.root = f'https://api.github.com/repos/{repository}'
        self.token = token

    def request(self, path):
        require(path.startswith('/') and not path.startswith('//'), 'Invalid API path')
        return urllib.request.Request(self.root + path, headers={
            'Accept': 'application/vnd.github+json',
            'Authorization': f'Bearer {self.token}',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'StreetDesignStudio-targeted-release',
        })

    @classmethod
    def temporary(cls, error):
        if isinstance(error, urllib.error.HTTPError):
            headers = error.headers or {}
            return (error.code in cls.TRANSIENT_STATUS or
                    error.code == 403 and (headers.get('Retry-After') is not None or
                                           headers.get('X-RateLimit-Remaining') == '0'))
        return isinstance(error, (urllib.error.URLError, TimeoutError, ConnectionError,
                                  http.client.IncompleteRead, http.client.RemoteDisconnected))

    @classmethod
    def retry_delay(cls, error, attempt):
        delay = min(2 ** (attempt - 1), cls.MAX_RETRY_DELAY)
        if isinstance(error, urllib.error.HTTPError):
            headers = error.headers or {}
            after = headers.get('Retry-After')
            try:
                if after is not None:
                    try:
                        value = float(after)
                    except ValueError:
                        value = (parsedate_to_datetime(after) - datetime.now(timezone.utc)).total_seconds()
                elif headers.get('X-RateLimit-Remaining') == '0':
                    value = float(headers['X-RateLimit-Reset']) - time.time()
                else:
                    value = delay
                if math.isfinite(value):
                    # A server-provided delay is a minimum. The caller must
                    # stop if it cannot honor it; never retry earlier.
                    delay = max(0, value)
            except (KeyError, TypeError, ValueError, OverflowError):
                pass
        return delay

    @staticmethod
    def remaining_timeout(deadline, maximum):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Release request budget exhausted')
        return min(maximum, remaining)

    def retry(self, operation, label):
        deadline, slept = time.monotonic() + self.RETRY_BUDGET, 0
        for attempt in range(1, self.MAX_ATTEMPTS + 1):
            try:
                self.remaining_timeout(deadline, 30)
                return operation(deadline)
            except Exception as error:
                if not self.temporary(error):
                    raise
                kind = f'HTTP {error.code}' if isinstance(error, urllib.error.HTTPError) else type(error).__name__
                remaining = deadline - time.monotonic()
                delay = self.retry_delay(error, attempt)
                if (attempt == self.MAX_ATTEMPTS or delay > self.MAX_RETRY_DELAY or
                        remaining <= delay or slept + delay > self.MAX_RETRY_SLEEP):
                    raise RetryableReleaseError(
                        f'{label} is temporarily unavailable ({kind}) after {attempt} attempts. '
                        'Re-run the current workflow when GitHub recovers.') from None
                print(f'::warning::{label} temporarily unavailable ({kind}); '
                      f'retrying attempt {attempt + 1}/{self.MAX_ATTEMPTS} in {delay:g}s.')
                time.sleep(delay)
                slept += delay

    def get(self, path):
        def read(deadline):
            with urllib.request.urlopen(self.request(path),
                                        timeout=self.remaining_timeout(deadline, 30)) as response:
                return json.load(response)
        return self.retry(read, 'GitHub API request')

    def download(self, artifact, target):
        if artifact.get('storage') == 'release':
            module = snapshot_module()
            try:
                return module.download_snapshot(self, artifact, target)
            except module.SnapshotError as error:
                raise FocusedReleaseBlocked(str(error)) from None
        expected = artifact.get('digest', '')
        require(re.fullmatch(r'sha256:[0-9a-f]{64}', expected or '') is not None,
                'Artifact digest unavailable')
        try:
            return self.retry(lambda deadline: self.download_once(artifact, target, expected, deadline),
                              'Pages artifact download')
        except Exception:
            target.unlink(missing_ok=True)
            raise

    def download_once(self, artifact, target, expected, deadline):
        # Restart temporary output and obtain a fresh signed URL for every
        # attempt. Repository credentials never go to the storage host.
        opener = urllib.request.build_opener(NoRedirect)
        try:
            opener.open(self.request(f"/actions/artifacts/{artifact['id']}/zip"),
                        timeout=self.remaining_timeout(deadline, 30))
        except urllib.error.HTTPError as response:
            if self.temporary(response):
                raise
            require(response.code == 302, 'Artifact download is unavailable')
            location = response.headers.get('Location', '')
        else:
            raise FocusedReleaseBlocked('Expected a signed artifact download')
        parsed = urllib.parse.urlparse(location)
        require(parsed.scheme == 'https' and parsed.hostname and not parsed.username,
                'Invalid artifact download URL')
        count, checksum = 0, hashlib.sha256()
        with urllib.request.urlopen(location, timeout=self.remaining_timeout(deadline, 60)) as response, target.open('wb') as out:
            read = getattr(response, 'read1', response.read)
            while True:
                self.remaining_timeout(deadline, 60)
                chunk = read(1024 * 1024)
                if not chunk:
                    break
                count += len(chunk)
                require(count <= LIMIT + 100_000_000, 'Artifact download exceeds budget')
                checksum.update(chunk)
                out.write(chunk)
        require(checksum.hexdigest() == expected.removeprefix('sha256:'),
                'Downloaded artifact digest mismatch')


def snapshot_module():
    # Direct script execution places pipeline/ on sys.path; unit tests import
    # this module as pipeline.targeted_publish. Keep both entry points usable.
    if __package__:
        from . import pages_snapshot
    else:
        import pages_snapshot
    return pages_snapshot


def deployment_time(value):
    require(isinstance(value, str), 'Pages success timestamp is missing or invalid')
    try:
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError as error:
        raise FocusedReleaseBlocked('Pages success timestamp is missing or invalid') from error
    require(parsed.tzinfo is not None, 'Pages success timestamp is missing or invalid')
    return parsed.astimezone(timezone.utc)


def deployed_run(api, current_run):
    """Prove the live deployment through its exact successful job and attempt.

    A generic successful Actions run, or a job merely named deploy, is not
    evidence of Pages publication. Rerunning a workflow also changes its latest
    metadata; the exact job linked by the Pages success status remains the
    authoritative source for the deployed attempt.
    """
    run_url = re.compile(r'https://github\.com/' + re.escape(api.repository)
                         + r'/actions/runs/([1-9][0-9]*)/job/([1-9][0-9]*)')
    successes = []
    # Failed releases can push a still-live deployment out of the first page.
    # Bound discovery and stop when the recent deployment page contains success.
    for page in range(1, 11):
        path = '/deployments?environment=github-pages&per_page=30'
        if page > 1:
            path += f'&page={page}'
        records = api.get(path)
        require(isinstance(records, list), 'Invalid Pages deployment collection')
        for record in records:
            if record.get('environment') != 'github-pages':
                continue
            identifier = record.get('id')
            require(type(identifier) is int and identifier > 0, 'Invalid Pages deployment record')
            statuses = api.get(f'/deployments/{identifier}/statuses?per_page=100')
            require(isinstance(statuses, list) and len(statuses) < 100,
                    'Invalid or truncated Pages deployment statuses')
            for status in statuses:
                if status.get('state') != 'success':
                    continue
                match = run_url.fullmatch(status.get('log_url') or '')
                if match and int(match.group(1)) == current_run:
                    continue
                successes.append((deployment_time(status.get('created_at')), record, statuses, match))
        if successes or len(records) < 30:
            break
    require(successes, 'No successful Pages deployment is available within the discovery budget')

    verified, verified_time = [], None
    for timestamp, record, statuses, match in sorted(successes, key=lambda item: item[0], reverse=True):
        # Strictly older legacy metadata cannot override a proven newer site.
        # Unknown/tied/newer success evidence must still be validated.
        if verified_time is not None and timestamp < verified_time:
            continue
        latest = max(statuses, key=lambda value: deployment_time(value.get('created_at')))
        require(latest.get('state') in {'success', 'inactive'},
                'Previously successful Pages deployment has an unresolved newer status')
        require(match is not None, 'Successful Pages deployment has an unverifiable run URL')
        run_id, job_id = map(int, match.groups())
        try:
            job = api.get(f'/actions/jobs/{job_id}')
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            raise FocusedReleaseBlocked('Pages status does not identify a successful deploy job') from None
        attempt = job.get('run_attempt')
        require(job.get('id') == job_id and job.get('run_id') == run_id and
                type(attempt) is int and attempt > 0 and job.get('name') == 'deploy' and
                job.get('status') == 'completed' and job.get('conclusion') == 'success' and
                job.get('started_at') and job.get('completed_at'),
                'Pages status does not identify a successful deploy job')
        started, completed = deployment_time(job['started_at']), deployment_time(job['completed_at'])
        require(started <= completed, 'Pages deploy job timestamps are inconsistent')
        run = api.get(f'/actions/runs/{run_id}/attempts/{attempt}')
        require(run.get('id') == run_id and run.get('run_attempt') == attempt and
                run.get('head_branch') == 'main' and
                run.get('event') in {'push', 'workflow_dispatch'} and
                run.get('status') == 'completed' and run.get('conclusion') == 'success' and
                run.get('path') == WORKFLOW and
                run.get('repository', {}).get('full_name') == api.repository and
                run.get('head_repository', {}).get('full_name') == api.repository and
                type(run.get('repository', {}).get('id')) is int and
                run['repository']['id'] > 0 and
                run.get('head_repository', {}).get('id') == run['repository']['id'],
                'Successful Pages deployment run is not eligible')
        require(re.fullmatch(r'[0-9a-f]{40}', record.get('sha') or '') is not None and
                record['sha'] == run.get('head_sha') == job.get('head_sha'),
                'Pages deployment commit differs from its workflow run or job')
        verified.append(dict(run, _deploy_job_id=job_id,
                             _deploy_started_at=job['started_at'],
                             _deploy_completed_at=job['completed_at']))
        verified_time = timestamp
    identities = {(run['id'], run['run_attempt'], run['head_sha']) for run in verified}
    require(len(identities) == 1, 'Latest Pages deployment is ambiguous')
    return verified[0]


def run_artifact(api, run, expected_name=None):
    """Return the sole Pages artifact, even if expired; never guess among copies."""
    if expected_name is not None:
        require(expected_name in ARTIFACT_NAMES, 'Unexpected Pages artifact name')
    data = api.get(f"/actions/runs/{run['id']}/artifacts?per_page=100")
    values = data.get('artifacts')
    require(isinstance(values, list) and len(values) < 100, 'Invalid or truncated artifact collection')
    candidates = [value for value in values if value.get('name') in ARTIFACT_NAMES]
    if cutoff := run.get('_deploy_started_at'):
        cutoff = deployment_time(cutoff)
        eligible = []
        for value in candidates:
            try:
                created = deployment_time(value.get('created_at'))
            except FocusedReleaseBlocked:
                raise FocusedReleaseBlocked('Artifact creation timestamp is missing or invalid') from None
            # A run-wide artifact collection can contain output from a later
            # failed rerun at the same source SHA. Such bytes were not inputs
            # to this exact successful deploy job. A deploy-only retry may
            # legitimately use an older artifact, which remains eligible.
            if created <= cutoff:
                eligible.append(value)
        candidates = eligible
    require(len(candidates) <= 1, 'Latest deployed artifact is ambiguous')
    if not candidates:
        return None
    artifact = candidates[0]
    require(expected_name is None or artifact.get('name') == expected_name,
            'Pages artifact name differs from the requested publication path')
    require(type(artifact.get('id')) is int and artifact['id'] > 0, 'Invalid Pages artifact identity')
    receipt = artifact.get('workflow_run', {})
    require(receipt.get('id') == run['id'] and receipt.get('head_sha') == run['head_sha'] and
            receipt.get('repository_id') == run['repository']['id'] and
            receipt.get('head_repository_id') == run['repository']['id'],
            'Artifact does not belong to the deployed repository and commit')
    require(re.fullmatch(r'sha256:[0-9a-f]{64}', artifact.get('digest') or '') is not None,
            'Artifact digest unavailable')
    require(type(artifact.get('size_in_bytes')) is int and
            0 < artifact['size_in_bytes'] <= LIMIT + 100_000_000,
            'Artifact size unavailable or exceeds budget')
    return artifact


def artifact_available(artifact):
    if artifact is None or artifact.get('expired') is True:
        return False
    require(artifact.get('expired') is False, 'Artifact expiry state unavailable')
    value = artifact.get('expires_at')
    require(isinstance(value, str), 'Artifact expiry time unavailable')
    try:
        expires = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError as error:
        raise FocusedReleaseBlocked('Artifact expiry time invalid') from error
    require(expires.tzinfo is not None, 'Artifact expiry time invalid')
    return expires > datetime.now(timezone.utc)


def deployed_baseline(api, current_run, repo=None, head=None):
    run = deployed_run(api, current_run)
    artifact = run_artifact(api, run)
    if artifact_available(artifact):
        return run, artifact
    module = snapshot_module()
    try:
        recovered = module.recover_baseline(api, run, expected_artifact=artifact, head=head, repo=repo)
    except module.SnapshotError as error:
        raise FocusedReleaseBlocked(str(error)) from None
    return run, recovered


def unpack_artifact(archive, destination):
    """Only regular files/directories; reject traversal, links, and oversized tarballs."""
    with zipfile.ZipFile(archive) as zipped:
        require(zipped.namelist() == ['artifact.tar'], 'Unexpected Pages archive layout')
        entry = zipped.getinfo('artifact.tar')
        require(entry.file_size <= LIMIT + 100_000_000, 'Pages archive exceeds budget')
        with zipped.open(entry) as stream, tarfile.open(fileobj=stream, mode='r|*') as tar:
            total, seen = 0, set()
            for member in tar:
                name = member.name.removeprefix('./').rstrip('/')
                if not name or name == '.':
                    continue
                relative(name)
                require(name not in seen, 'Duplicate archive path')
                seen.add(name)
                require(member.isfile() or member.isdir(), 'Links or special archive files')
                target = destination / name
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                total += member.size
                require(total <= LIMIT, 'Site exceeds size budget')
                target.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as source, target.open('wb') as output:
                    shutil.copyfileobj(source, output)
    require((destination / 'index.html').is_file(), 'Pages artifact lacks its home page')


class HTMLSignature(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text, self.ids, self.hrefs, self.srcs, self.lists = [], Counter(), Counter(), Counter(), 0
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {'script', 'style'}:
            self.hidden += 1
        if 'id' in attrs:
            self.ids[attrs['id']] += 1
        if tag == 'a' and 'href' in attrs:
            self.hrefs[attrs['href']] += 1
        if 'src' in attrs:
            self.srcs[attrs['src']] += 1
        if tag == 'ol' and 'ilist-explicit' in attrs.get('class', '').split():
            self.lists += 1

    def handle_endtag(self, tag):
        if tag in {'script', 'style'}:
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, value):
        if not self.hidden:
            self.text.append(value)

    def signature(self):
        return re.sub(r'\s+', '', ''.join(self.text)), self.ids, self.hrefs


def html_signature(html):
    result = HTMLSignature()
    result.feed(html)
    return result


def checked_source(repo, manifest, path):
    relative(path)
    changed = manifest['changes'].get(path)
    expected = changed['after'] if changed else manifest.get('source_inputs', {}).get(path)
    require(expected is not None and path != MANIFEST, 'Output source is not hash-bound')
    source = repo / path
    require(source.is_file() and not source.is_symlink(), 'Output source unavailable')
    require(digest(source.read_bytes()) == expected,
            'Output source hash mismatch')
    return source


def release_module(repo, manifest, path, name):
    source = checked_source(repo, manifest, path)
    spec = importlib.util.spec_from_file_location(name, source)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def pagefind_member(path):
    """Only files produced in Pagefind's own namespace may be retired."""
    relative(path)
    return bool(re.fullmatch(
        r'pagefind/(?:pagefind(?:-(?:component-ui|highlight|modular-ui|ui|worker))?\.(?:js|css)|'
        r'pagefind-entry\.json|wasm\.[\w-]+\.pagefind|pagefind\.[\w-]+\.pf_meta|'
        r'(?:fragment/[\w-]+\.pf_fragment|index/[\w-]+\.pf_index|filter/[\w-]+\.pf_filter))', path))


def file_hashes(root, *, exclude_pagefind=False):
    result = {}
    for path in sorted(root.rglob('*')):
        if not path.is_file():
            continue
        name = path.relative_to(root).as_posix()
        if exclude_pagefind and name.startswith('pagefind/'):
            continue
        require(not path.is_symlink(), 'Generated artifact contains a symbolic link')
        result[name] = digest(path.read_bytes())
    return result


def prepare_pagefind(repo, destination, config):
    """Reindex in a new temporary namespace and return bounded output changes."""
    require(config.get('version') == 1 and config.get('package_version') == '1.6.0',
            'Unsupported focused Pagefind version')
    lock = repo / 'package-lock.json'
    require(lock.is_file() and not lock.is_symlink() and
            digest(lock.read_bytes()) == config.get('package_lock_sha256'),
            'Pagefind package lock checksum differs')
    packages = json.loads(lock.read_text()).get('packages', {})
    require(packages.get('node_modules/pagefind', {}).get('version') == config['package_version'],
            'Pagefind version differs from the committed package lock')
    previous = {'pagefind/' + path: value for path, value in file_hashes(destination / 'pagefind').items()}
    require(previous and all(pagefind_member(path) for path in previous),
            'Pagefind baseline namespace contains an unrecognized file')
    require(previous.get('pagefind/pagefind-entry.json') == config.get('baseline_entry_sha256'),
            'Pagefind baseline entry checksum differs')
    old_entry = json.loads((destination / 'pagefind/pagefind-entry.json').read_text())
    require(old_entry.get('version') == config['package_version'],
            'Deployed Pagefind version differs')
    old_count = sum(value['page_count'] for value in old_entry.get('languages', {}).values())
    require(old_count > 0, 'Deployed Pagefind index is empty')
    binary = os.environ.get('PAGEFIND_BIN', str(repo / 'node_modules/.bin/pagefind'))
    require(Path(binary).is_file(), 'Pinned Pagefind CLI is not installed')
    version = subprocess.run([binary, '--version'], capture_output=True, text=True, timeout=30)
    require(version.returncode == 0 and
            re.fullmatch(r'pagefind\s+1\.6\.0', version.stdout.strip(), re.I),
            'Installed Pagefind CLI version differs')
    publisher_hashes = file_hashes(destination, exclude_pagefind=True)
    with tempfile.TemporaryDirectory(prefix='targeted-pagefind-') as temporary:
        output = Path(temporary) / 'pagefind'
        completed = subprocess.run(
            [binary, '--site', str(destination), '--output-path', str(output)],
            capture_output=True, text=True, timeout=300)
        require(completed.returncode == 0, 'Pagefind reindex failed')
        require(file_hashes(destination, exclude_pagefind=True) == publisher_hashes,
                'Pagefind modified files outside its generated namespace')
        require({'pagefind/' + path: value for path, value in
                 file_hashes(destination / 'pagefind').items()} == previous,
                'Pagefind modified the deployed index before validation')
        generated = {'pagefind/' + path: value for path, value in file_hashes(output).items()}
        require(generated and all(pagefind_member(path) for path in generated) and
                'pagefind/pagefind-entry.json' in generated and 'pagefind/pagefind.js' in generated,
                'Pagefind generated an incomplete or unexpected namespace')
        entry = json.loads((output / 'pagefind-entry.json').read_text())
        count = sum(value['page_count'] for value in entry.get('languages', {}).values())
        require(entry.get('version') == config['package_version'] and count >= old_count,
                'Pagefind reindex lost indexed pages')
        writes = {path: (output / path.removeprefix('pagefind/')).read_bytes()
                  for path in generated if generated[path] != previous.get(path)}
    removals = {path: value for path, value in previous.items() if path not in generated}
    receipt = {'version': 1, 'package_version': config['package_version'],
               'pages_before': old_count, 'pages_after': count,
               'files_before': len(previous), 'files_after': len(generated),
               'retired_files': len(removals), 'non_pagefind_files_unchanged': True,
               'entry_sha256': generated['pagefind/pagefind-entry.json'],
               'namespace_before': previous, 'namespace_after': generated}
    writes['data/pagefind-release-coverage.json'] = (json.dumps(receipt, indent=2) + '\n').encode()
    return {'writes': writes, 'removals': removals}


RETIRABLE = ('downloads', 'cad/autolisp/ill')


def apply_operations(repo, destination, manifest):
    only_backend = backend_only(manifest)
    original_paths = {p.relative_to(destination).as_posix()
                      for p in destination.rglob('*') if p.is_file()}
    changes = {}
    allowed_removed = set()

    def write(path, data):
        relative(path)
        target = destination / path
        before = digest(target.read_bytes()) if target.is_file() else None
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        if target.suffix == '.js':
            # Pagefind ships browser modules in .js files. The artifact has no
            # package.json, so parse those bytes as modules on Node 20 as well.
            syntax = (subprocess.run(['node', '--input-type=module', '--check'],
                                     input=data, capture_output=True)
                      if path.startswith('pagefind/') else
                      subprocess.run(['node', '--check', str(target)], capture_output=True))
            require(syntax.returncode == 0, 'Patched JavaScript syntax is invalid')
        if path not in changes:
            changes[path] = {'before': before}
        changes[path]['after'] = digest(data)

    def remove_generated(path, expected, namespace):
        relative(path)
        require(path.startswith(namespace + '/'), 'Removal is outside its generated namespace')
        target = destination / path
        require(target.is_file() and not target.is_symlink() and
                digest(target.read_bytes()) == expected,
                'Generated output removal baseline mismatch')
        require(path not in changes, 'A generated output is both replaced and removed')
        target.unlink()
        changes[path] = {'before': expected, 'after': None}
        allowed_removed.add(path)

    operations = manifest.get('operations', [])
    require(operations or only_backend, 'No focused output operations')
    for operation in operations:
        kind = operation.get('type')
        if kind == 'copy_public':
            for path in operation['paths']:
                require(path.startswith('public/'), 'Copy must come from public assets')
                source = checked_source(repo, manifest, path)
                write(path.removeprefix('public/'), source.read_bytes())
        elif kind == 'ladot_drawing_search':
            module = release_module(repo, manifest, 'pipeline/ladot_search.py', 'targeted_ladot_search')
            checked_source(repo, manifest, module.SOURCE)
            for name in ('search', 'site', 'reference-tools', 'jurisdiction'):
                path = f'js/{name}.js'
                require(checked_source(repo, manifest, 'public/' + path).read_bytes() ==
                        (destination / path).read_bytes(), 'LADOT search runtime was not staged')
            module.publish(destination, write)
        elif kind == 'expanded_tool_pack':
            # Keep the large native master in one place. Rebuild the offline ZIP
            # from this exact deployed drawing and the two reviewed archives.
            import io
            folder = 'downloads/cad-tools/v2392/'
            prefix = 'BLOCK-LIBRARIES/'
            master = (destination / 'downloads/sign-blocks/master.dwg').read_bytes()
            require(digest(master) == '8078a15259513a5a3d59b19e385f58712d6eed23d9f1202c3e5f7c4a25dbbbcf',
                    'Expanded sign master revision changed')
            extras = checked_source(repo, manifest, 'data/reference/palette-source-libraries.zip')
            tools = checked_source(repo, manifest, 'public/' + folder + 'TOOL-PALETTES-ONLY.zip')
            libraries = {prefix + name + '-LIBRARY.dwg' for name in
                         ('PAVEMENT-MARKING', 'STRIPING-PLAN', 'SIGNAL', 'SIGNAL-PLAN', 'SURVEY')}
            output = io.BytesIO()
            with zipfile.ZipFile(extras) as drawings, zipfile.ZipFile(tools) as palettes, zipfile.ZipFile(output, 'w') as pack:
                require(set(drawings.namelist()) == libraries and len(drawings.infolist()) == 5, 'Bad DWG sources')
                require(len(set(palettes.namelist())) == len(palettes.infolist()) and
                        'TOOL-PALETTES/AcTpCatalog.atc' in palettes.namelist(), 'Bad palette catalog')
                require(sum(f.file_size for z in (drawings, palettes) for f in z.infolist()) < 64_000_000,
                        'Unexpected size of palette inputs')
                def add_member(name, content):
                    relative(name)
                    info = zipfile.ZipInfo(name, (2026, 12, 16, 0, 0, 0))
                    pack.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED)
                add_member(prefix + 'SOCAL-SIGN-CATALOG.dwg', master)
                for name in drawings.namelist():
                    add_member(name, drawings.read(name))
                for name in palettes.namelist():
                    require(name.startswith('TOOL-PALETTES/') or name in ('INSTALL.txt', 'SIZE-NOTES.txt'),
                            'Unexpected palette member')
                    add_member(prefix + name, palettes.read(name))
            write(folder + 'CAD-TOOL-PALETTES.zip', output.getvalue())
        elif kind == 'sign_card_anchors':
            checked_source(repo, manifest, 'pipeline/sign_catalog_groups.py')
            module = release_module(repo, manifest, 'pipeline/sign_library.py', 'targeted_sign_library')
            options = json.loads((destination / module.CATALOG).read_bytes())
            extra = [r for r in options if r.get('chartImage', '').startswith('/signs/extra/')]
            require(len(extra) == operation['count'] == module.link_chart_faces(destination, write, extra),
                    'Sign card count differs from the reviewed set')
            module.refresh_scripts(destination, write)
        elif kind == 'sign_library':
            # Keep every source dependency in the release hash manifest. No CAD
            # encoder or network request is necessary on the publication runner.
            for name in ('sign_names', 'sign_catalog_groups', 'current_catalog', 'search_catalog',
                         'municipal_scope', 'sign_completeness', 'sign_collection'):
                checked_source(repo, manifest, 'pipeline/' + name + '.py')
            module = release_module(repo, manifest, 'pipeline/sign_library.py', 'targeted_sign_library')
            collection = release_module(repo, manifest, 'pipeline/sign_collection.py', 'targeted_sign_collection')
            for path in (*collection.SOURCES, collection.PIN, collection.PATCH,
                         *module.PACK_PARTS, module.REGISTRY, module.STORAGE,
                         'data/reference/ttc/c30ca.webp', 'data/reference/ttc/c30aca.webp'):
                checked_source(repo, manifest, path)
            counts = module.publish(repo, destination, write)
            require(counts == (operation['options'], operation['cards']),
                    'Native sign inventory or illustrated card count differs from the release')
            module.refresh_scripts(destination, write)
        elif kind == 'library_shell':
            # Only insert the presentation bootstrap on Starlight documents.
            # Standalone development apps and all binary files stay byte-identical.
            for asset in ('js/library.js', 'js/library.css'):
                source = checked_source(repo, manifest, 'public/' + asset)
                require((destination / asset).read_bytes() == source.read_bytes(),
                        'Library runtime was not staged')
            marker = b'<script src="/js/library.js?v=1"></script>'
            updated = set()
            for path in sorted(original_paths):
                if not path.endswith('.html'):
                    continue
                content = (destination / path).read_bytes()
                if b'src="/js/site.js' not in content:
                    continue
                require(content.count(b'</head>') == 1 and marker not in content,
                        'Ambiguous library document head: ' + path)
                write(path, content.replace(b'</head>', marker + b'</head>'))
                updated.add(path)
            require({'index.html', 'cad/index.html', 'guides/index.html', 'signs/index.html',
                     'signs/cad/index.html', 'signals/cad/index.html', 'markings/cad/index.html',
                     'search/index.html'} <= updated, 'Missing library entry point')
        elif kind == 'retire_public':
            for path in operation['paths']:
                space = next((n for n in RETIRABLE if path.startswith('public/' + n + '/')), None)
                require(space is not None, 'Only public downloads and command figures can be retired')
                entry = manifest['changes'].get(path)
                require(entry is not None and entry['after'] is None and
                        entry['before'] is not None, 'Retired download is not a listed deletion')
                remove_generated(path.removeprefix('public/'), entry['before'], space)
        elif kind == 'copy_files':
            for item in operation['files']:
                source = checked_source(repo, manifest, item['source'])
                write(item['path'], source.read_bytes())
        elif kind == 'replace_file':
            source = checked_source(repo, manifest, operation['source'])
            target = destination / relative(operation['path'])
            require(target.is_file() and digest(target.read_bytes()) == operation['before'],
                    'Replacement output baseline mismatch')
            write(operation['path'], source.read_bytes())
        elif kind == 'text_replacements':
            source = checked_source(repo, manifest, operation['source'])
            patches = json.loads(source.read_text())
            require(isinstance(patches, list), 'Text replacements must be a list')
            pending = {}
            for patch in patches:
                require(isinstance(patch, dict) and ('path' in patch) != ('paths' in patch),
                        'Text replacement requires exactly one of path or paths')
                values = [patch['path']] if 'path' in patch else patch['paths']
                require(isinstance(values, list) and values,
                        'Text replacement paths must be a nonempty list')
                paths = [str(relative(value)) for value in values]
                require(len(paths) == len(set(paths)) and
                        all(not any(char in path for char in '*?[]') for path in paths),
                        'Text replacement paths must be unique explicit files')
                before, after = patch.get('before'), patch.get('after')
                count = patch.get('expectedCount', patch.get('count', 1))
                require(isinstance(before, str) and before and isinstance(after, str) and
                        before != after and type(count) is int and count >= 0,
                        'Invalid text replacement fragment or count')
                for path in paths:
                    target = destination / path
                    require(target.suffix in {'.html', '.css', '.js'} and target.is_file(),
                            'Text output missing or unsupported')
                    if path not in pending:
                        pending[path] = target.read_text()
                    old = pending[path]
                    require(old.count(before) == count, 'Text fragment baseline mismatch')
                    pending[path] = old.replace(before, after)
            # Shared shell edits can touch thousands of pages. Validate the
            # complete ordered operation in memory, then write each file once.
            for path, text in pending.items():
                write(path, text.encode())
        elif kind == 'json_patch':
            source = checked_source(repo, manifest, operation['source'])
            for patch in json.loads(source.read_text()):
                path = str(relative(patch['path']))
                target = destination / path
                require(path.endswith('.json') and target.is_file(), 'JSON output missing')
                data = json.loads(target.read_text())
                for edit in patch.get('edits', [patch]):
                    require(edit['pointer'].startswith('/') and edit['pointer'] != '/',
                            'Invalid JSON pointer')
                    parts = [p.replace('~1', '/').replace('~0', '~')
                             for p in edit['pointer'].split('/')[1:]]
                    parent = data
                    for part in parts[:-1]:
                        parent = parent[int(part)] if isinstance(parent, list) else parent[part]
                    key = int(parts[-1]) if isinstance(parent, list) else parts[-1]
                    require(parent[key] == edit['before'], 'JSON baseline value mismatch')
                    if edit.get('remove') is True:
                        del parent[key]
                    else:
                        parent[key] = edit['after']
                write(path, (json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode())
        elif kind == 'illustration_refresh':
            refresh = release_module(repo, manifest, 'pipeline/illustration_release.py',
                                     'targeted_illustration_release')
            studio = release_module(repo, manifest, 'pipeline/studio_illustrations.py',
                                    'targeted_studio_illustrations')
            config = json.loads(checked_source(repo, manifest, operation['source']).read_text())
            try:
                plan = refresh.prepare_release(
                    destination, config,
                    lambda path: checked_source(repo, manifest, path).read_bytes(), studio)
            except refresh.ReleaseError as error:
                raise FullBuildRequired(str(error)) from error
            require(not set(plan['writes']) & set(plan['removals']),
                    'Illustration output is both replaced and removed')
            for path, data in plan['writes'].items():
                write(path, data)
            for path, expected in plan['removals'].items():
                remove_generated(path, expected, 'illustrations')
        elif kind == 'state_pages':
            checked_source(repo, manifest, 'public/js/west-index.json')
            checked_source(repo, manifest, 'public/css/state-pages.css')
            checked_source(repo, manifest, 'public/js/state-pages.js')
            module = release_module(repo, manifest, 'pipeline/build_state_pages.py', 'targeted_state_pages')
            result = module.publish_targeted(repo, destination, write)
            require(result['pages_written'] == operation['expected_pages'] and
                    result['total_records'] == operation['expected_records'] and
                    result['sidebar_updated'] >= operation.get('minimum_sidebar_pages', 1),
                    'State pages output counts differ from the reviewed release')
        elif kind == 'reindex_pagefind':
            require(operation is operations[-1], 'Pagefind reindex must follow every content operation')
            config = json.loads(checked_source(repo, manifest, operation['source']).read_text())
            plan = prepare_pagefind(repo, destination, config)
            for path, data in plan['writes'].items():
                write(path, data)
            for path, expected in plan['removals'].items():
                remove_generated(path, expected, 'pagefind')
        elif kind == 'legal_lists':
            module = checked_source(repo, manifest, 'pipeline/inline_lists.py')
            spec = importlib.util.spec_from_file_location('targeted_inline_lists', module)
            formatter = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(formatter)
            stylesheet = operation['stylesheet']
            require(stylesheet == 'public/css/legal-lists.css', 'Unexpected list stylesheet')
            if stylesheet in manifest['changes']:
                css = checked_source(repo, manifest, stylesheet)
                write(stylesheet.removeprefix('public/'), css.read_bytes())
            else:
                css = destination / stylesheet.removeprefix('public/')
                require(css.is_file() and css.read_bytes() ==
                        blob(repo, manifest['baseline_commit'], stylesheet),
                        'Existing list stylesheet differs from the deployed baseline source')
            required = set(operation['required_pages'])
            require(set(operation.get('required_labels', {})) == required,
                    'Required manual labels must be explicit')
            changed_pages = set()
            all_readers = operation.get('scope') == 'all_readers'
            require(all_readers or set(operation['roots']) <= {'ca-mutcd', 'mutcd', 'wa-mutcd', 'or-mutcd'},
                    'Unexpected manual root')
            grouping = release_module(repo, manifest, 'pipeline/sign_catalog_groups.py',
                                      'targeted_reader_bounds') if all_readers else None
            list_auditor = release_module(repo, manifest, 'pipeline/check_inline_lists.py',
                                          'targeted_list_coverage') if all_readers else None
            roots = ['.'] if all_readers else operation['roots']
            scanned, candidate_classes = 0, Counter()
            for root in roots:
                for page in sorted((destination / root).rglob('*.html')):
                    old = page.read_text()
                    if all_readers:
                        bounds = grouping.MarkdownContentRange(old)
                        if bounds.start is None or bounds.end is None:
                            continue
                        reader = old[bounds.start:bounds.end]
                        formatted_reader = formatter.listify(reader)
                        audit = list_auditor.audit_document(page.relative_to(destination).as_posix(),
                                                           formatted_reader, transform=False)
                        require(not audit['errors'],
                                f'Global list audit failed: {page.relative_to(destination)}: ' +
                                ', '.join(audit['errors']))
                        candidate_classes.update(row['status'] for row in audit['candidates'])
                        new = old[:bounds.start] + formatted_reader + old[bounds.end:]
                    else:
                        new = formatter.listify(old)
                    scanned += 1
                    if new == old:
                        continue
                    before, after = html_signature(old), html_signature(new)
                    old_text = re.sub(r'\s+', '', formatter.visible_text(old))
                    new_text = re.sub(r'\s+', '', formatter.visible_text(new))
                    require(old_text == new_text and before.ids == after.ids and
                            before.hrefs == after.hrefs,
                            f'List text, numbering, or links changed: {page.relative_to(destination)}')
                    repeated = (formatter.listify(formatted_reader) == formatted_reader
                                if all_readers else formatter.listify(new) == new)
                    require(repeated, 'List formatter is not idempotent')
                    before_items = len(re.findall(r'<li\b[^>]*\bdata-marker=', old))
                    after_items = len(re.findall(r'<li\b[^>]*\bdata-marker=', new))
                    require(after.lists > before.lists or after_items > before_items,
                            'List transformation created no semantic lists or items')
                    link = '<link rel="stylesheet" href="/css/legal-lists.css">'
                    require(old.count('</head>') == 1, 'Manual HTML head is ambiguous')
                    if link not in new:
                        new = new.replace('</head>', link + '</head>', 1)
                    path = page.relative_to(destination).as_posix()
                    if path in required:
                        labels = set(re.findall(r'<li\b[^>]*\bdata-marker="([^"]+)"', new))
                        require(set(operation['required_labels'][path]) <= labels,
                                'Required legal list labels are missing')
                    write(path, new.encode())
                    changed_pages.add(path)
            require(required and required <= changed_pages, 'Required manual regressions were not repaired')
            if all_readers:
                require(scanned >= operation.get('minimum_readers', 1),
                        'Global reader inventory is unexpectedly incomplete')
                write('data/list-format-coverage.json', (json.dumps({
                    'baselineCommit': manifest['baseline_commit'],
                    'scope': 'Every published reader page',
                    'readerPagesChecked': scanned,
                    'changedPages': sorted(changed_pages),
                    'changedPageCount': len(changed_pages),
                    'classifiedSourcePatternsPreserved': dict(candidate_classes),
                    'unclassifiedMarkerRuns': 0,
                    'recognizedFlatListRuns': 0,
                    'checks': ['visible wording and printed labels preserved',
                               'IDs and links preserved', 'idempotent formatting',
                               'every reader checked for residual marker runs'],
                    'semanticReview': 'Pattern-based structural verification; no claim that every list boundary has been manually reviewed',
                }, indent=2) + '\n').encode())
        elif kind == 'global_sign_catalog':
            from lxml import html
            grouping = release_module(repo, manifest, 'pipeline/sign_catalog_groups.py',
                                      'targeted_global_sign_groups')
            index = json.loads((destination / 'data/signs-index.json').read_text())
            plans = json.loads((destination / 'data/plan-signs.json').read_text())
            options = json.loads((destination / 'data/sign-block-options.json').read_text())
            canonical = {row['url'].split('#', 1)[0]: row['code'] for row in index.values()}
            names = {row['url'].split('#', 1)[0]: row.get('descriptor', '') for row in index.values()}
            for row in plans:
                if '#' not in row['url']:
                    canonical.setdefault(row['url'], row['code'])
            chart = destination / 'signs/index.html'
            old = chart.read_text()
            new = grouping.coalesce_sign_cards(old, canonical_codes=canonical,
                                              drawing_options=options, canonical_names=names)
            before, after = html.fromstring(old), html.fromstring(new)
            selector = './/a[contains(concat(" ",normalize-space(@class)," ")," scard ")]'
            old_cards, cards = before.xpath(selector), after.xpath(selector)
            paths = [a.get('href').split('#', 1)[0] for a in cards]
            require(len(paths) == len(set(paths)), 'Duplicate primary sign entries remain')
            require(all(a.xpath('.//img[@src and string-length(@src)>0]') for a in cards),
                    'A primary sign card still lacks artwork')
            selected = lambda tree: set(tree.xpath('.//*[@data-cart-select]/@data-cart-select'))
            require(selected(before) == selected(after), 'Chart grouping lost a native sign choice')
            require(set(before.xpath('.//@id')) <= set(after.xpath('.//@id')),
                    'Chart grouping lost a page anchor')
            require(grouping.coalesce_sign_cards(new, canonical_codes=canonical,
                                                drawing_options=options, canonical_names=names) == new,
                    'Global chart grouping is not idempotent')
            require(len(cards) == operation['expected_chart_cards'],
                    'Global chart inventory differs from reviewed result')
            write('signs/index.html', new.encode())
            cad = destination / 'signs/cad/index.html'
            old = cad.read_text()
            new = grouping.coalesce_cad_rows(old)
            before, after = html_signature(old), html_signature(new)
            require(before.ids == after.ids and before.hrefs == after.hrefs and before.srcs == after.srcs,
                    'Global CAD grouping changed source links, images, or anchors')
            old_tree, new_tree = html.fromstring(old), html.fromstring(new)
            require(selected(old_tree) == selected(new_tree), 'CAD grouping lost a native sign choice')
            rows = new_tree.xpath('.//ul[contains(concat(" ",normalize-space(@class)," ")," cad-records ")]/li')
            require(len(rows) == operation['expected_cad_rows'],
                    'Global CAD inventory differs from reviewed result')
            require(grouping.coalesce_cad_rows(new) == new, 'Global CAD grouping is not idempotent')
            write('signs/cad/index.html', new.encode())
            details_checked, details_changed = 0, 0
            for page in sorted((destination / 'signs').glob('*/index.html')):
                if page.parent.name == 'cad':
                    continue
                old = page.read_text()
                details_checked += 1
                new = grouping.collapse_sign_versions(old)
                if new == old:
                    continue
                before, after = html_signature(old), html_signature(new)
                require(before.ids + Counter({'plan-versions': 1}) == after.ids and
                        before.hrefs == after.hrefs and before.srcs == after.srcs,
                        'Sign detail grouping changed links, images, or anchors')
                words = lambda parts: Counter(re.findall(r'\w+|[^\w\s]', ' '.join(parts)))
                require(words(before.text) + words(['Plan versions and source records']) == words(after.text),
                        'Sign detail grouping changed source wording')
                require(grouping.collapse_sign_versions(new) == new,
                        'Sign detail grouping is not idempotent')
                write(page.relative_to(destination).as_posix(), new.encode())
                details_changed += 1
            require(details_changed >= operation.get('minimum_detail_groups', 1),
                    'Global sign detail grouping is unexpectedly incomplete')
            write('data/sign-grouping-coverage.json', (json.dumps({
                'baselineCommit': manifest['baseline_commit'],
                'chartCardsBefore': len(old_cards), 'primaryChartCardsAfter': len(cards),
                'primaryCardsWithoutArtwork': 0, 'duplicatePrimarySignPages': 0,
                'nativeChoicesRetained': len(selected(old_tree)),
                'cadTopLevelRowsAfter': len(rows), 'detailPagesChecked': details_checked,
                'detailPagesGrouped': details_changed,
            }, indent=2) + '\n').encode())
            completeness = release_module(repo, manifest, 'pipeline/sign_completeness.py',
                                          'targeted_global_sign_coverage')
            evidence = json.loads(checked_source(repo, manifest, operation['verification_source']).read_text())
            require(evidence.get('baselineCommit') == manifest['baseline_commit'],
                    'Artwork audit evidence belongs to another deployment')
            previous = json.loads((destination / 'data/sign-completeness.json').read_text())
            receipt = completeness.refresh_public_receipt(
                previous, chart.read_text(), cad.read_text(), index, plans, options,
                verified_native_files=evidence.get('verifiedNativeFiles', 0),
                verification_evidence=evidence)
            require(not receipt['failures'], 'Global sign coverage has unresolved structural failures')
            write('data/sign-completeness.json', (json.dumps(receipt, ensure_ascii=False, indent=2) + '\n').encode())
        elif kind == 'r5_2_catalog':
            module = checked_source(repo, manifest, 'pipeline/sign_catalog_groups.py')
            spec = importlib.util.spec_from_file_location('targeted_sign_groups', module)
            grouping = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(grouping)
            page = destination / 'signs/index.html'
            old = page.read_text()
            new = grouping.coalesce_truck_cards(old)

            def cards(source):
                truck, other = [], []
                for match in grouping.CARD.finditer(source):
                    attrs = grouping.Anchor(match.group()).attrs
                    if re.search(r'/signs/r5-2/(?:#.*)?$', attrs.get('href', '')):
                        truck.append(attrs)
                    else:
                        other.append(match.group())
                return truck, other

            old_truck, old_other = cards(old)
            new_truck, new_other = cards(new)
            require(len(old_truck) > 1 and len(new_truck) == 1 and old_other == new_other,
                    'Truck grouping changed other sign cards or left duplicates')
            aliases = {alias for attrs in old_truck
                       for alias in [attrs.get('data-code', ''),
                                     *attrs.get('data-aliases', '').split('|')] if alias}
            require(aliases <= set(new_truck[0].get('data-aliases', '').split('|')),
                    'Truck grouping lost a source alias')
            require(grouping.coalesce_truck_cards(new) == new,
                    'Truck grouping is not idempotent')
            require(html_signature(old).ids == html_signature(new).ids,
                    'Truck grouping removed an existing anchor')
            write('signs/index.html', new.encode())
        elif kind == 'r5_2_detail':
            module = checked_source(repo, manifest, 'pipeline/sign_catalog_groups.py')
            spec = importlib.util.spec_from_file_location('targeted_sign_detail', module)
            grouping = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(grouping)
            page = destination / 'signs/r5-2/index.html'
            old = page.read_text()
            new = grouping.collapse_truck_versions(old)
            before, after = html_signature(old), html_signature(new)
            require(before.ids + Counter({'plan-versions': 1}) == after.ids and
                    before.hrefs == after.hrefs and before.srcs == after.srcs,
                    'Truck detail grouping changed source links, images, or anchors')
            words = lambda parts: Counter(re.findall(r'\w+|[^\w\s]', ' '.join(parts)))
            require(words(before.text) + words(['Plan versions and source records']) == words(after.text),
                    'Truck detail grouping changed source text')
            require(grouping.collapse_truck_versions(new) == new and
                    '<details id="plan-versions"' in new,
                    'Truck detail grouping is incomplete or not idempotent')
            write('signs/r5-2/index.html', new.encode())
        elif kind == 'r5_2_cad':
            module = checked_source(repo, manifest, 'pipeline/sign_catalog_groups.py')
            spec = importlib.util.spec_from_file_location('targeted_cad_groups', module)
            grouping = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(grouping)
            page = destination / 'signs/cad/index.html'
            old = page.read_text()
            new = grouping.coalesce_truck_cad_rows(old)
            before, after = html_signature(old), html_signature(new)
            require(before.ids == after.ids and before.hrefs == after.hrefs and before.srcs == after.srcs,
                    'Truck CAD grouping changed source links, images, or anchors')
            require('data-truck-versions="1"' not in old and
                    new.count('data-truck-versions="1"') == 1 and
                    new.count('data-cad-version="1"') > 0,
                    'Truck CAD grouping did not group source versions')
            require(grouping.coalesce_truck_cad_rows(new) == new,
                    'Truck CAD grouping is not idempotent')
            rows = re.compile(r'<li\b[^>]*\bid="block-[^"]+"[^>]*>.*?</li>', re.S)
            other = lambda html: [row for row in rows.findall(html)
                                   if not re.search(r'href="/signs/r5-2/(?:#[^"]*)?"', row)]
            require(other(old) == other(new), 'Truck CAD grouping changed unrelated CAD rows')
            write('signs/cad/index.html', new.encode())
        else:
            raise FullBuildRequired('Unknown output operation')
    final_paths = {p.relative_to(destination).as_posix()
                   for p in destination.rglob('*') if p.is_file()}
    require(original_paths - final_paths == allowed_removed,
            'Release removed an unapproved output path or retained a retired asset')
    require(changes or only_backend, 'Focused release produced no changes')
    require(sum(p.stat().st_size for p in destination.rglob('*') if p.is_file()) <= LIMIT,
            'Focused release exceeds the site size budget')
    return changes


def manifest_changed(repo, before, after):
    """True or False when Git can compare the two commits, None when it cannot."""
    code = git(repo, 'diff', '--quiet', before, after, '--', MANIFEST, check=False).returncode
    return {0: False, 1: True}.get(code)


def prepare(repo, manifest_path, api, head, run_id, dist, preview=False):
    """Build the release. A preview does the same for a pull request's merge commit and never publishes."""
    expected = git(repo, 'rev-parse', head + '^1').stdout.decode().strip() if preview else head

    def require_current_main():
        if api.get('/git/ref/heads/main')['object']['sha'] != expected:
            raise SupersededReleaseError(
                'main moved after this check started; update the branch from main so the check runs again.' if preview else
                'A newer main commit exists; this run must not build or publish.')

    require_current_main()
    manifest = json.loads(manifest_path.read_text())
    run, artifact = deployed_baseline(api, run_id, repo=repo, head=head)
    validate_manifest(repo, manifest, run['head_sha'], head, api.repository)
    with tempfile.TemporaryDirectory(prefix='targeted-pages-') as temporary:
        temporary = Path(temporary)
        archive, candidate = temporary / 'pages.zip', temporary / 'dist'
        candidate.mkdir()
        api.download(artifact, archive)
        unpack_artifact(archive, candidate)
        changes = apply_operations(repo, candidate, manifest)
        require_current_main()
        require(not dist.exists(), 'Output directory already exists')
        shutil.move(candidate, dist)
    return {'baseline_run': run['id'], 'baseline_attempt': run['run_attempt'],
            'baseline_commit': run['head_sha'], 'artifact_id': artifact['id'],
            'baseline_storage': artifact.get('storage', 'actions'),
            'head_commit': head, 'backend_only': backend_only(manifest), 'outputs': changes}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', default=MANIFEST)
    parser.add_argument('--seal-manifest', action='store_true',
                        help='Fill hashes for the already-listed local source changes; does not publish')
    args = parser.parse_args()
    mode, reason = 'blocked', 'No matching focused-release manifest; automatic full builds are disabled.'
    repo = Path.cwd()
    if args.seal_manifest:
        seal_manifest(repo, repo / args.manifest)
        print('Sealed explicit source hashes; review and commit the manifest with the change.')
        return
    try:
        event = os.environ.get('GITHUB_EVENT_NAME', '')
        force_full = os.environ.get('FORCE_FULL', '').lower() == 'true'
        if (event == 'pull_request' or os.environ.get('GITHUB_REF') != 'refs/heads/main' or
                event not in {'push', 'workflow_dispatch'}):
            mode, reason = 'check', 'Verification only; this event/reference cannot publish.'
            if event == 'pull_request':
                head = os.environ['GITHUB_SHA']
                changed = manifest_changed(repo, head + '^1', head)
                if changed:
                    mode = 'blocked'  # until the release is proven below
                    api = GitHub(os.environ['GITHUB_REPOSITORY'], os.environ['GITHUB_TOKEN'])
                    receipt = prepare(repo, repo / args.manifest, api, head,
                                      int(os.environ['GITHUB_RUN_ID']), repo / 'dist', preview=True)
                    mode, reason = 'preview', (f"This release applies cleanly to the live site ({receipt['baseline_commit'][:9]}). "
                                               'Merge before anything else merges, or run this check again first.')
                elif changed is False:
                    reason = NOT_PUBLISHED
        elif event == 'push' and manifest_changed(repo, os.environ.get('GITHUB_EVENT_BEFORE') or 'unknown',
                                                  os.environ.get('GITHUB_SHA') or 'unknown') is False:
            mode, reason = 'pending', NOT_PUBLISHED
        elif force_full:
            require(event == 'workflow_dispatch', 'A full build requires an explicit manual workflow request.')
            mode, reason = 'full', 'Full build explicitly requested through the manual workflow input.'
        else:
            require((repo / args.manifest).is_file(),
                    'No focused-release manifest; automatic full builds are disabled.')
            api = GitHub(os.environ['GITHUB_REPOSITORY'], os.environ['GITHUB_TOKEN'])
            receipt = prepare(repo, repo / args.manifest, api, os.environ['GITHUB_SHA'],
                              int(os.environ['GITHUB_RUN_ID']), repo / 'dist')
            (repo / 'targeted-release-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
            mode, reason = 'fast', (f"Verified {len(receipt['outputs'])} changed outputs" if receipt['outputs']
                                    else 'Verified backend-only release; all published files are unchanged')
    except FocusedReleaseBlocked as error:
        reason = str(error)
    except RetryableReleaseError as error:
        mode, reason = 'retry', str(error)
    except SupersededReleaseError as error:
        mode, reason = 'superseded', str(error)
    except Exception as error:
        # Network/API/data failures cannot publish a partial candidate. Do not
        # echo exception URLs: signed download URLs may contain credentials.
        reason = f'Focused release unavailable ({type(error).__name__})'
    if mode == 'blocked' and os.environ.get('GITHUB_EVENT_NAME') == 'pull_request':
        reason += ('. Merging now would fail to publish. Update the branch from main, set baseline_commit to the commit '
                   'that is live, correct the operations, run `python3 pipeline/targeted_publish.py --seal-manifest`, and push.')
    print(f'{mode}: {reason}')
    if os.environ.get('GITHUB_ACTIONS') == 'true' and mode not in {'fast', 'full', 'preview'}:
        print(f"::{'notice' if mode == 'check' else 'warning' if mode == 'pending' else 'error'}::{reason}")
    if output := os.environ.get('GITHUB_OUTPUT'):
        with open(output, 'a') as stream:
            stream.write(f'mode={mode}\n')
    if summary := os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(summary, 'a') as stream:
            stream.write(f'## Publication path\n\n**{mode}** — {reason}\n')
    if mode in {'blocked', 'retry', 'superseded'}:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
