#!/usr/bin/env python3
"""Deterministic, hash-verified transport bundles for website illustrations.

The ZIP files are a repository transport format. Published images remain
individual files under public/illustrations/. Restoration never replaces an
existing file whose contents differ from the manifest.

Only the Python standard library is required.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tempfile
from typing import Iterable
import zipfile

REPO_ROOT = Path(__file__).resolve().parents[1]
MAX_BUNDLE_BYTES = 2_000_000
BUNDLE_DIR = 'data/illustrations/bundles'
MANIFEST_PATH = BUNDLE_DIR + '/manifest.json'
SOURCE_ALLOWLIST_PATH = BUNDLE_DIR + '/source-allowlist.json'
PREFIXES = {
    'rendered': ('public/illustrations/',),
    'source': ('data/illustrations/source-assets/',
               'data/illustrations/section-flagships/'),
}
SHA256_RE = re.compile(r'^[0-9a-f]{64}$')
ZIP_NAME_RE = re.compile(r'^(rendered|source)-[0-9]{3,5}-([0-9a-f]{16})\.zip$')
FIXED_TIMESTAMP = (1980, 1, 1, 0, 0, 0)


class BundleError(RuntimeError):
    """An actionable refusal that preserves existing files."""


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _kind(kind: str) -> str:
    if kind not in PREFIXES:
        raise BundleError(f'Unknown bundle kind {kind!r}; choose rendered or source.')
    return kind


def _relative(value: str, kind: str | None = None) -> str:
    if not isinstance(value, str) or not value or '\\' in value or ':' in value:
        raise BundleError(f'Invalid repository-relative path: {value!r}')
    if any(ord(c) < 32 for c in value):
        raise BundleError(f'Control character in repository-relative path: {value!r}')
    path = PurePosixPath(value)
    if path.is_absolute() or value != path.as_posix() or any(p in ('.', '..') for p in path.parts):
        raise BundleError(f'Unsafe repository-relative path: {value!r}')
    if kind is not None and not any(value.startswith(p) and len(value) > len(p) for p in PREFIXES[_kind(kind)]):
        raise BundleError(f'{kind} bundle cannot contain {value!r}.')
    return value


def _safe_path(root: Path, relative: str) -> Path:
    """Reject symlinks and non-directory parent components, including dangling links."""
    relative = _relative(relative)
    current = root
    parts = PurePosixPath(relative).parts
    for i, part in enumerate(parts):
        current = current / part
        try:
            mode = current.lstat().st_mode
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(mode):
            raise BundleError(f'Refusing a symlink in the bundle path: {current}')
        if i < len(parts) - 1 and not stat.S_ISDIR(mode):
            raise BundleError(f'Expected a directory at {current}; move the conflicting local file aside after review.')
    return current


def _mkdir_safe(root: Path, relative: str) -> Path:
    current = root
    for part in PurePosixPath(_relative(relative)).parts:
        current = current / part
        if current.is_symlink():
            raise BundleError(f'Refusing a symlink directory: {current}')
        current.mkdir(exist_ok=True)
        if not stat.S_ISDIR(current.lstat().st_mode):
            raise BundleError(f'Expected an ordinary directory: {current}')
    return current


def _ordinary_bytes(path: Path) -> bytes:
    try:
        mode = path.lstat().st_mode
    except FileNotFoundError as e:
        raise BundleError(f'Missing required file: {path}') from e
    if not stat.S_ISREG(mode):
        raise BundleError(f'Expected an ordinary file, not a link or special file: {path}')
    return path.read_bytes()


def _atomic_metadata(root: Path, relative: str, data: bytes) -> None:
    """Only pack updates its own manifest/allowlist; restore never calls this."""
    path = _safe_path(root, relative)
    _mkdir_safe(root, PurePosixPath(relative).parent.as_posix())
    if path.exists() and not path.is_file():
        raise BundleError(f'Metadata path is occupied by a directory: {path}')
    with tempfile.NamedTemporaryFile(prefix='.illustrations-', dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        _safe_path(root, relative)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _json_bytes(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode('utf-8')


def _validate_manifest(data: dict) -> dict:
    if not isinstance(data, dict) or data.get('format_version') != 1 or data.get('compression') != 'stored':
        raise BundleError('Unsupported illustration bundle manifest. Repack with the current utility.')
    limit = data.get('max_bundle_bytes')
    if type(limit) is not int or not 1 <= limit <= MAX_BUNDLE_BYTES:
        raise BundleError('Invalid archive size limit in the bundle manifest.')
    if not isinstance(data.get('bundles'), list) or not isinstance(data.get('kinds'), dict):
        raise BundleError('Malformed illustration bundle manifest.')
    seen_paths, seen_bundles = set(), set()
    counts = {k: {'file_count': 0, 'total_bytes': 0, 'bundle_count': 0} for k in PREFIXES}
    for bundle in data['bundles']:
        if not isinstance(bundle, dict):
            raise BundleError('Malformed bundle record.')
        kind = _kind(bundle.get('kind'))
        relative = _relative(bundle.get('path'))
        if PurePosixPath(relative).parent.as_posix() != BUNDLE_DIR:
            raise BundleError(f'Archive is outside the permitted bundle directory: {relative}')
        name = ZIP_NAME_RE.fullmatch(PurePosixPath(relative).name)
        digest = bundle.get('sha256', '')
        if not isinstance(digest, str) or not SHA256_RE.fullmatch(digest):
            raise BundleError(f'Invalid archive hash: {relative}')
        if not name or name[1] != kind or name[2] != digest[:16]:
            raise BundleError(f'Archive name does not match its kind/hash: {relative}')
        size = bundle.get('size_bytes')
        if type(size) is not int or not 22 <= size <= limit:
            raise BundleError(f'Invalid or oversized archive record: {relative}')
        if relative in seen_bundles:
            raise BundleError(f'Duplicate archive record: {relative}')
        seen_bundles.add(relative)
        members = bundle.get('members')
        if not isinstance(members, list) or not members:
            raise BundleError(f'Archive has no valid member list: {relative}')
        counts[kind]['bundle_count'] += 1
        for member in members:
            if not isinstance(member, dict):
                raise BundleError(f'Malformed member in {relative}')
            path = _relative(member.get('path'), kind)
            mh, ms = member.get('sha256', ''), member.get('size_bytes')
            if not isinstance(mh, str) or not SHA256_RE.fullmatch(mh):
                raise BundleError(f'Invalid member hash: {path}')
            if type(ms) is not int or not 0 <= ms <= limit:
                raise BundleError(f'Invalid member size: {path}')
            if path in seen_paths:
                raise BundleError(f'Duplicate or cross-kind member path: {path}')
            seen_paths.add(path)
            counts[kind]['file_count'] += 1
            counts[kind]['total_bytes'] += ms
    for kind, summary in data['kinds'].items():
        _kind(kind)
        if summary != counts[kind] or not summary['file_count']:
            raise BundleError(f'{kind} summary disagrees with the member records.')
    for kind in PREFIXES:
        if counts[kind]['file_count'] and kind not in data['kinds']:
            raise BundleError(f'Missing {kind} summary in manifest.')
    return data


def _load(root: Path, required: bool = True) -> dict:
    path = _safe_path(root, MANIFEST_PATH)
    if not path.exists():
        if required:
            raise BundleError(f'Missing bundle manifest: {path}. Commit the bundle metadata and archives first.')
        return {'format_version': 1, 'compression': 'stored', 'max_bundle_bytes': MAX_BUNDLE_BYTES, 'bundles': [], 'kinds': {}}
    try:
        return _validate_manifest(json.loads(_ordinary_bytes(path)))
    except (ValueError, TypeError, KeyError) as e:
        if isinstance(e, BundleError):
            raise
        raise BundleError(f'Cannot read bundle manifest {path}: {e}') from e


def _allowlist(value, root: Path) -> list[str]:
    if value is None:
        value = _safe_path(root, SOURCE_ALLOWLIST_PATH)
        if not value.exists():
            raise BundleError('Source packing requires an explicit traced allowlist. Pass --allowlist artifacts/illustrations/source-usage.json; the full supplied library is never selected automatically.')
    if isinstance(value, (str, Path)):
        path = Path(value)
        if not path.is_absolute():
            path = root / path
        try:
            value = json.loads(path.read_text())
        except (OSError, ValueError) as e:
            raise BundleError(f'Cannot read source allowlist {path}: {e}') from e
    if isinstance(value, dict):
        value = value.get('files')
    if not isinstance(value, (list, tuple)):
        raise BundleError('The source allowlist must be a list, or an object with a files list.')
    result = set()
    for row in value:
        relative = row.get('path') if isinstance(row, dict) else row
        result.add(_relative(relative, 'source'))
    # These are the explicit, stable inputs required by the three generators.
    result.add('data/illustrations/source-assets/source-catalog.json')
    for p in _safe_path(root, 'data/illustrations/source-assets/fonts').iterdir():
        if p.suffix.lower() == '.ttf' or p.name == 'OFL.txt':
            result.add(p.relative_to(root).as_posix())
    result.update('data/illustrations/section-flagships/' + n + ext
                  for n in ('street-section-60ft', 'bike-zone-rideable-width')
                  for ext in ('.png', '.svg'))
    if not result:
        raise BundleError('The source allowlist is empty.')
    return sorted(result)


def _inputs(kind: str, root: Path, allowlist=None) -> list[str]:
    if kind == 'source':
        return _allowlist(allowlist, root)
    base = _safe_path(root, 'public/illustrations')
    if not base.is_dir():
        raise BundleError(f'Rendered illustrations are not present: {base}')
    result = []
    for path in sorted(base.rglob('*')):
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise BundleError(f'Refusing a symlink or special file while packing: {path}')
        result.append(_relative(path.relative_to(root).as_posix(), kind))
    if not result:
        raise BundleError('There are no rendered illustrations to pack.')
    return result


def _zip_bytes(group: list[tuple[dict, bytes]]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_STORED, allowZip64=False) as archive:
        for member, payload in group:
            info = zipfile.ZipInfo(member['path'], date_time=FIXED_TIMESTAMP)
            info.compress_type = zipfile.ZIP_STORED
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            info.internal_attr = 0
            info.extra = b''
            info.comment = b''
            archive.writestr(info, payload)
    return out.getvalue()


def pack(kind: str, *, repo_root: Path | str | None = None, allowlist=None,
         max_bundle_bytes: int = MAX_BUNDLE_BYTES) -> dict:
    """Pack one kind without deleting hydrated assets or old content-addressed ZIPs."""
    kind = _kind(kind)
    root = Path(repo_root or REPO_ROOT).resolve()
    if type(max_bundle_bytes) is not int or not 256 <= max_bundle_bytes <= MAX_BUNDLE_BYTES:
        raise BundleError(f'max_bundle_bytes must be between 256 and {MAX_BUNDLE_BYTES}.')
    data = _load(root, required=False)
    if data['bundles'] and data['max_bundle_bytes'] != max_bundle_bytes:
        raise BundleError('The requested limit differs from the existing manifest. Keep one archive limit for both groups.')
    paths = _inputs(kind, root, allowlist)
    groups, current, size = [], [], 22
    for relative in paths:
        payload = _ordinary_bytes(_safe_path(root, relative))
        member = {'path': relative, 'size_bytes': len(payload), 'sha256': _digest(payload)}
        # Stored ZIP: local header + central directory entry + UTF-8 names.
        cost = len(payload) + 76 + 2 * len(relative.encode('utf-8'))
        if cost + 22 > max_bundle_bytes:
            raise BundleError(f'{relative} cannot fit in a {max_bundle_bytes:,}-byte archive ({len(payload):,} source bytes). Reduce that asset before packing; it will not be split or silently omitted.')
        if current and size + cost > max_bundle_bytes:
            groups.append(current)
            current, size = [], 22
        current.append((member, payload))
        size += cost
    if current:
        groups.append(current)
    _mkdir_safe(root, BUNDLE_DIR)
    records = []
    for number, group in enumerate(groups, start=1):
        payload = _zip_bytes(group)
        if len(payload) > max_bundle_bytes:
            raise BundleError(f'Archive size accounting exceeded its limit: {len(payload)} bytes.')
        digest = _digest(payload)
        relative = f'{BUNDLE_DIR}/{kind}-{number:03d}-{digest[:16]}.zip'
        target = _safe_path(root, relative)
        if target.exists():
            if _digest(_ordinary_bytes(target)) != digest:
                raise BundleError(f'Existing archive differs from its content-addressed name: {target}. Review it before repacking.')
        else:
            # Exclusive create protects a concurrently created local file.
            try:
                with target.open('xb') as f:
                    f.write(payload)
            except FileExistsError:
                if _digest(_ordinary_bytes(target)) != digest:
                    raise BundleError(f'Archive appeared with different contents: {target}')
        records.append({'kind': kind, 'path': relative, 'sha256': digest,
                        'size_bytes': len(payload), 'members': [m for m, _ in group]})
    data['bundles'] = sorted([b for b in data['bundles'] if b['kind'] != kind] + records, key=lambda b: (b['kind'], b['path']))
    data['max_bundle_bytes'] = max_bundle_bytes
    data['kinds'][kind] = {'bundle_count': len(records), 'file_count': len(paths),
                          'total_bytes': sum(m['size_bytes'] for b in records for m in b['members'])}
    _validate_manifest(data)
    if kind == 'source':
        _atomic_metadata(root, SOURCE_ALLOWLIST_PATH, _json_bytes({
            'format_version': 1, 'files': paths,
            'entries': [m for b in records for m in b['members']],
            'selection': 'Traced runtime image dependencies, font/license files, pruned catalog, and authored flagship PNG/SVG pairs.'}))
    _atomic_metadata(root, MANIFEST_PATH, _json_bytes(data))
    return {'kind': kind, **data['kinds'][kind],
            'archive_bytes': sum(b['size_bytes'] for b in records),
            'largest_archive_bytes': max(b['size_bytes'] for b in records),
            'manifest': MANIFEST_PATH}


def _verified_payloads(root: Path, kind: str, manifest: dict) -> list[tuple[dict, bytes]]:
    records = [b for b in manifest['bundles'] if b['kind'] == kind]
    if not records:
        raise BundleError(f'No {kind} bundles are recorded. Pack the finalized {kind} group before restoring it.')
    result = []
    for bundle in records:
        path = _safe_path(root, bundle['path'])
        raw = _ordinary_bytes(path)
        if len(raw) != bundle['size_bytes'] or _digest(raw) != bundle['sha256']:
            raise BundleError(f'Archive SHA-256 or size mismatch: {path}. Restore the committed archive before continuing.')
        expected = {m['path']: m for m in bundle['members']}
        try:
            with zipfile.ZipFile(io.BytesIO(raw), 'r') as archive:
                infos = archive.infolist()
                names = [i.filename for i in infos]
                if len(names) != len(set(names)) or set(names) != set(expected):
                    raise BundleError(f'Archive member list differs from its manifest: {path}')
                for info in infos:
                    _relative(info.filename, kind)
                    member = expected[info.filename]
                    if (info.is_dir() or not stat.S_ISREG(info.external_attr >> 16)
                            or info.flag_bits & 1 or info.compress_type != zipfile.ZIP_STORED
                            or info.file_size != member['size_bytes']):
                        raise BundleError(f'Unexpected member type, encryption, compression or size: {info.filename}')
                    payload = archive.read(info)
                    if len(payload) != member['size_bytes'] or _digest(payload) != member['sha256']:
                        raise BundleError(f'Member SHA-256 mismatch: {info.filename}. Repack from reviewed source files.')
                    result.append((member, payload))
        except (zipfile.BadZipFile, RuntimeError, OSError) as e:
            if isinstance(e, BundleError):
                raise
            raise BundleError(f'Cannot verify archive {path}: {e}') from e
    return result


def verify(kind: str = 'rendered', *, repo_root: Path | str | None = None) -> dict:
    """Verify archives and every member without creating or changing hydrated files."""
    kind = _kind(kind)
    root = Path(repo_root or REPO_ROOT).resolve()
    manifest = _load(root)
    payloads = _verified_payloads(root, kind, manifest)
    return {'kind': kind, 'files_verified': len(payloads),
            'bundles_verified': manifest['kinds'][kind]['bundle_count']}


def _install_missing(root: Path, member: dict, payload: bytes) -> bool:
    relative = member['path']
    parent = _mkdir_safe(root, PurePosixPath(relative).parent.as_posix())
    target = _safe_path(root, relative)
    with tempfile.NamedTemporaryFile(prefix='.illustration-restore-', dir=parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(payload)
            f.flush()
            if hasattr(os, 'fchmod'):
                os.fchmod(f.fileno(), 0o644)
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        _safe_path(root, relative)
        # Hard-link publication is atomic and refuses to replace an existing name.
        try:
            os.link(tmp, target, follow_symlinks=False)
        except FileExistsError:
            if _digest(_ordinary_bytes(_safe_path(root, relative))) == member['sha256']:
                return False
            raise BundleError(f'A differing local file appeared during restore: {target}. It was not overwritten.')
        except OSError as e:
            raise BundleError(f'Could not atomically restore {target}: {e}. Use a local filesystem that supports hard links; existing files were not replaced.') from e
        return True
    finally:
        tmp.unlink(missing_ok=True)


def restore(kind: str = 'rendered', *, repo_root: Path | str | None = None) -> dict:
    """Hydrate missing files only, after archive/member and existing-file checks.

    Existing identical files are untouched. Any differing file or symlink stops
    the operation before installation begins. A concurrent differing file also
    blocks its own installation and is never overwritten.
    """
    kind = _kind(kind)
    root = Path(repo_root or REPO_ROOT).resolve()
    manifest = _load(root)
    members = [m for b in manifest['bundles'] if b['kind'] == kind for m in b['members']]
    if not members:
        raise BundleError(f'No {kind} bundles are recorded. Pack that finalized group first.')
    present, conflicts = set(), []
    for member in members:
        path = _safe_path(root, member['path'])
        if path.exists():
            raw = _ordinary_bytes(path)
            if len(raw) == member['size_bytes'] and _digest(raw) == member['sha256']:
                present.add(member['path'])
            else:
                conflicts.append(member['path'])
    if conflicts:
        sample = '\n  '.join(conflicts[:8])
        extra = f'\n  ...and {len(conflicts)-8} more' if len(conflicts) > 8 else ''
        raise BundleError(f'Restore refused to overwrite {len(conflicts)} differing local file(s):\n  {sample}{extra}\nReview and commit those edits, or move the files aside before retrying. No files were restored.')
    # Validate every byte before any hydrated output is written.
    payloads = _verified_payloads(root, kind, manifest)
    restored = 0
    for member, payload in payloads:
        if member['path'] not in present:
            restored += int(_install_missing(root, member, payload))
    return {'kind': kind, 'files_restored': restored,
            'files_already_present': len(members) - restored,
            'bundles_verified': manifest['kinds'][kind]['bundle_count']}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('pack', 'restore', 'verify'))
    parser.add_argument('kind', choices=('rendered', 'source'), nargs='?', default='rendered')
    parser.add_argument('--allowlist', help='Source packing only: traced JSON files list.')
    parser.add_argument('--repo-root', type=Path, default=REPO_ROOT)
    args = parser.parse_args()
    try:
        if args.action == 'pack':
            result = pack(args.kind, repo_root=args.repo_root, allowlist=args.allowlist)
        else:
            if args.allowlist:
                parser.error('--allowlist is only used when packing source bundles.')
            result = {'restore': restore, 'verify': verify}[args.action](args.kind, repo_root=args.repo_root)
        print(json.dumps(result, indent=2))
        return 0
    except (BundleError, OSError) as e:
        parser.exit(2, f'Illustration bundles: {e}\n')


if __name__ == '__main__':
    raise SystemExit(main())
