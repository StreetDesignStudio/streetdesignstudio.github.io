#!/usr/bin/env python3
"""Read-only network checkout experiment; writes only isolated benchmark directories."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import signal
import statistics
import subprocess
import sys
import time

WORK = Path(__file__).resolve().parent
SOURCE = WORK.parent / 'site-backend'
HEAD = '5a87cb894f24fd279e70ecd031ae1d5cf6bc0ca4'
ANCESTORS = [
    '9285de5a7801411bb0384fdb05afa80426c4fc22',
    '0ef7ed55bf67ca382a06108b3f8e44495bb5b04b',
    '29de31b791d6b1a3c09aea467d696ba7a7345dff',
]
REMOTE = 'https://github.com/StreetDesignStudio/streetdesignstudio.github.io.git'
STAMP = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
BASE = WORK / ('sparse_checkout_trials_' + STAMP)
OUTPUT = WORK / 'sparse_checkout_trials.json'
OBJECT_BUDGET = 450_000_000  # Leave 50 MB of the requested cap for protocol/metadata overhead.
ENV = dict(os.environ, GIT_TERMINAL_PROMPT='0', PYTHONDONTWRITEBYTECODE='1', GIT_LFS_SKIP_SMUDGE='1')


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def object_bytes():
    return sum(p.stat().st_size for p in BASE.glob('trial_*/.git/objects/**/*') if p.is_file())


def stat_tree(path):
    files = [p for p in path.rglob('*') if p.is_file()]
    return {'files': len(files), 'logical_bytes': sum(p.stat().st_size for p in files),
            'allocated_bytes': sum(p.stat().st_blocks * 512 for p in files)}


def run(repo, args, name, trial, seconds=120):
    log = BASE / (str(trial) + '_' + name + '.log')
    before = object_bytes()
    started = time.perf_counter()
    with log.open('wb') as stream:
        p = subprocess.Popen(args, cwd=repo, env=ENV, stdout=stream, stderr=stream,
                             start_new_session=True)
        reason = None
        while p.poll() is None:
            if object_bytes() > OBJECT_BUDGET:
                reason = 'Received Git object files exceeded the 450 MB safety cutoff.'
            elif time.perf_counter() - started > seconds:
                reason = 'Phase exceeded its bounded timeout.'
            elif name == 'fetch' and b'filtering not recognized' in log.read_bytes():
                reason = 'Remote ignored partial clone filtering; stopped before an unbounded fetch.'
            if reason:
                os.killpg(p.pid, signal.SIGTERM)
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(p.pid, signal.SIGKILL)
                    p.wait()
                raise RuntimeError(reason)
            time.sleep(0.1)
    elapsed = time.perf_counter() - started
    if p.returncode:
        raise RuntimeError(f'{name} failed with exit {p.returncode}; see {log.name}')
    stage = {'stage': name, 'wall_seconds': round(elapsed, 6),
             'git_object_bytes_added': object_bytes() - before, 'log': str(log)}
    print(json.dumps({'trial': trial, **stage}), flush=True)
    return stage


def git(repo, *args):
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True,
                          env=ENV, timeout=20).stdout


def verify(repo, expected_history_count):
    assert git(repo, 'rev-parse', 'HEAD').decode().strip() == HEAD
    assert git(repo, 'rev-parse', '--is-shallow-repository').decode().strip() == 'false'
    history_count = int(git(repo, 'rev-list', '--count', HEAD))
    assert history_count == expected_history_count
    for source in ANCESTORS:
        git(repo, 'merge-base', '--is-ancestor', source, HEAD)
    entries = {}
    for raw in git(repo, 'ls-tree', '-rz', HEAD).split(b'\0'):
        if not raw:
            continue
        meta, path = raw.split(b'\t', 1)
        mode, kind, oid = meta.decode().split()
        name = path.decode()
        if kind == 'blob' and ('/' not in name or name.startswith('pipeline/')):
            entries[name] = (mode, oid)
    working_files = {str(p.relative_to(repo)): p for p in repo.rglob('*')
                     if p.is_file() and '.git' not in p.relative_to(repo).parts}
    assert set(working_files) == set(entries), 'Sparse checkout materialized unexpected or missing files'
    for name, path in working_files.items():
        mode, expected = entries[name]
        content = os.readlink(path).encode() if mode == '120000' else path.read_bytes()
        actual = hashlib.sha1(b'blob ' + str(len(content)).encode() + b'\0' + content).hexdigest()
        assert actual == expected, 'Changed checked-out blob: ' + name
    imported = subprocess.run([sys.executable, '-B', '-c',
                               'from pipeline import pages_snapshot, targeted_publish; print("ok")'],
                              cwd=repo, env=ENV, check=True, capture_output=True, timeout=20)
    assert imported.stdout.strip() == b'ok'
    assert not git(repo, 'status', '--porcelain', '--untracked-files=no').strip()
    return {'full_history': True, 'history_commit_count': history_count,
            'verified_ancestor_shas': ANCESTORS, 'checked_out_blobs_identical': True,
            'checked_out_file_count': len(entries), 'pipeline_imports': True,
            'working_tree_clean': True,
            'working_tree_bytes': sum(p.stat().st_size for p in working_files.values())}


def main():
    BASE.mkdir(parents=True, exist_ok=False)
    expected_history_count = int(git(SOURCE, 'rev-list', '--count', HEAD))
    result = {'schema_version': 1, 'started_at': utc(), 'remote': REMOTE, 'head_sha': HEAD,
              'method': 'Fresh Git initialization, full-history fetch with blob:none, cone sparse checkout of pipeline, exact detached source checkout. No full site checkout or build.',
              'comparison_limit': 'This workspace is not a GitHub Actions runner. Compare only feasibility and transferred object size; do not claim a CI speedup from these timings.',
              'received_object_file_budget_bytes': OBJECT_BUDGET,
              'budget_note': '450 MB object-file cutoff leaves approximately 50 MB for transport and metadata overhead; object size is not an exact network-byte measurement.',
              'git_version': git(SOURCE, '--version').decode().strip(), 'trials': []}
    try:
        for trial in range(1, 4):
            repo = BASE / ('trial_' + str(trial))
            repo.mkdir()
            started = time.perf_counter()
            subprocess.run(['git', 'init', '--initial-branch=main', str(repo)], env=ENV,
                           check=True, capture_output=True, timeout=10)
            git(repo, 'remote', 'add', 'origin', REMOTE)
            for key, value in [('gc.auto', '0'), ('core.hooksPath', '/dev/null'),
                               ('remote.origin.promisor', 'true'),
                               ('remote.origin.partialclonefilter', 'blob:none')]:
                git(repo, 'config', key, value)
            stages = [run(repo, ['git', 'fetch', '--force', '--prune', '--no-tags',
                                '--no-recurse-submodules', '--filter=blob:none', '--progress',
                                'origin', '+refs/heads/*:refs/remotes/origin/*',
                                '+refs/tags/*:refs/tags/*'], 'fetch', trial)]
            stages.append(run(repo, ['git', 'sparse-checkout', 'set', '--cone', 'pipeline'],
                              'sparse_setup', trial, 30))
            stages.append(run(repo, ['git', 'checkout', '--detach', HEAD], 'checkout', trial))
            checkout_wall = time.perf_counter() - started
            verification_start = time.perf_counter()
            checks = verify(repo, expected_history_count)
            entry = {'trial': trial, 'directory': str(repo), 'stages': stages,
                     'setup_fetch_checkout_wall_seconds': round(checkout_wall, 6),
                     'verification_wall_seconds': round(time.perf_counter()-verification_start, 6),
                     'checks': checks, 'git_directory': stat_tree(repo/'.git'),
                     'cumulative_received_git_object_bytes': object_bytes()}
            result['trials'].append(entry)
            OUTPUT.write_text(json.dumps(result, indent=2) + '\n')
            print(json.dumps({'trial_complete': trial, 'wall_seconds': round(checkout_wall, 6),
                              'git_bytes': entry['git_directory']['logical_bytes'],
                              'checks': checks}), flush=True)
    except Exception as error:
        result['error'] = str(error)
        result['completed_at'] = utc()
        result['cumulative_received_git_object_bytes'] = object_bytes()
        OUTPUT.write_text(json.dumps(result, indent=2) + '\n')
        raise
    times = [r['setup_fetch_checkout_wall_seconds'] for r in result['trials']]
    result['summary'] = {'trials': len(times), 'min_seconds': min(times),
                         'median_seconds': statistics.median(times), 'max_seconds': max(times),
                         'cumulative_received_git_object_bytes': object_bytes()}
    result['completed_at'] = utc()
    OUTPUT.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({'saved': str(OUTPUT), 'summary': result['summary']}), flush=True)


if __name__ == '__main__':
    main()
