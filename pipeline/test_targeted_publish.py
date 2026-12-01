"""Publication safety regressions; these do not build or publish the site."""
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from pipeline import targeted_publish as release


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.command('init', '-q')
        self.command('config', 'user.name', 'Focused publication test')
        self.command('config', 'user.email', 'test@example.invalid')
        (self.repo / 'source.css').write_text('before')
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
                if '/workflows/' in path:
                    return {'workflow_runs': [{
                        'id': 1, 'head_branch': 'main', 'head_sha': 'a' * 40,
                        'event': 'push', 'conclusion': 'success', 'path': release.WORKFLOW,
                        'repository': {'id': 1, 'full_name': self.repository},
                        'head_repository': {'id': 1, 'full_name': self.repository},
                    }]}
                return {'jobs': [{'name': 'build', 'conclusion': 'success',
                                  'completed_at': '2026-01-01T00:00:00Z'}]}

        with self.assertRaisesRegex(release.FullBuildRequired, 'No successful Pages deployment'):
            release.deployed_baseline(API(), 2)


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


if __name__ == '__main__':
    unittest.main()
