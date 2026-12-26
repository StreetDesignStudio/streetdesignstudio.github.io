"""The public AutoLISP library: every listed file exists, matches its checksum and is in its ZIP."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / 'public/cad/autolisp/library'
COMMANDS = ROOT / 'public/downloads/autolisp/commands'
DATA = json.loads((LIBRARY / 'data/curated-ui.json').read_text())
TOOLS = DATA['tools']


class Library(unittest.TestCase):
    def test_every_tool_downloads(self):
        self.assertGreaterEqual(len(TOOLS), 500)
        self.assertEqual(len({tool['id'] for tool in TOOLS}), len(TOOLS))
        for tool in TOOLS:
            with self.subTest(tool=tool['cmd']):
                if tool['dl']:
                    data = (LIBRARY / tool['dl']).read_bytes()
                    self.assertEqual(sha256(data).hexdigest(), tool['sha'])
                else:
                    self.assertRegex(tool['durl'], r'(?i)^https://\S+\.lsp$')

    def test_stored_files_are_listed_and_licensed(self):
        listed = {tool['dl'] for tool in TOOLS if tool['dl']}
        stored = {path.relative_to(LIBRARY).as_posix() for path in (LIBRARY / 'hosted').rglob('*') if path.is_file()}
        self.assertEqual(listed, stored)
        for tool in TOOLS:
            if tool['st'] == 'SAVED':
                self.assertTrue((LIBRARY / tool['lf']).is_file(), tool['cmd'])
                self.assertIn(tool['lic'], {'MIT', 'Apache-2.0', 'GPL-3.0'})

    def test_sds_commands_match_the_command_page(self):
        for tool in TOOLS:
            if tool['st'] == 'SDS':
                self.assertEqual((LIBRARY / tool['dl']).read_bytes(), (COMMANDS / tool['fn']).read_bytes(), tool['fn'])

    def test_zips_hold_the_listed_files(self):
        by_job = {}
        for tool in TOOLS:
            if tool['dl']:
                family = {'SDS': 'sds', 'RECREATE': 'sds'}.get(tool['st'], tool['fam'])
                by_job.setdefault((tool['job'], family), []).append(tool['sha'])
        seen = set()
        for job in DATA['jobs']:
            for family, pack in job['zips'].items():
                with ZipFile(LIBRARY / pack['path']) as archive:
                    self.assertIn('LICENCES.txt', archive.namelist())
                    names = [name for name in archive.namelist() if name.lower().endswith('.lsp')]
                    hashes = Counter(sha256(archive.read(name)).hexdigest() for name in names)
                self.assertEqual(hashes, Counter(by_job[job['id'], family]), pack['path'])
                self.assertEqual(len(names), pack['files'])
                self.assertEqual((LIBRARY / pack['path']).stat().st_size, pack['bytes'])
                seen.add((job['id'], family))
        self.assertEqual(seen, set(by_job))

    def test_sds_error_handlers_never_call_command(self):
        # AutoCAD 2015 and later refuse (command) inside *error*.
        for path in (LIBRARY / 'hosted/sds-recreated').glob('*.lsp'):
            text = re.sub(r'"(?:\\.|[^"\\])*"|;[^\n]*', '""', path.read_text(encoding='latin1'))
            for match in re.finditer(r'\(defun\s+\*error\*', text):
                depth, end = 0, match.start()
                for end in range(match.start(), len(text)):
                    depth += (text[end] == '(') - (text[end] == ')')
                    if depth == 0:
                        break
                self.assertNotRegex(text[match.start():end], r'\(command\s', path.name)

    def test_guarded_commands_do_not_use_entmod(self):
        # Autodesk's AutoLISP reference: entmod cannot modify a viewport entity.
        for name in ('SDSVPTWIST', 'SDSVPSET', 'SDSVPSYNC', 'SDSVPTHW', 'SDSVPFRZ', 'SDSXREPATH'):
            text = (LIBRARY / f'hosted/sds-recreated/{name}.lsp').read_text(encoding='latin1')
            self.assertNotIn('(entmod', text, name)

    def test_detach_and_reattach_converters_stay_out_of_public_downloads(self):
        held = {'SDSXOVRLY', 'SDSXATTACH'}
        self.assertFalse(held & {tool['cmd'].upper() for tool in TOOLS})
        self.assertFalse(held & {path.stem.upper() for path in (LIBRARY / 'hosted').rglob('*.lsp')})
        with ZipFile(LIBRARY / 'zips/sds-xrefs.zip') as archive:
            self.assertFalse(held & {Path(name).stem.upper() for name in archive.namelist()})
            licenses = archive.read('LICENCES.txt').decode()
            for command in held:
                self.assertNotIn(command, licenses)

    def test_page_has_one_section_identity(self):
        # check_atlas.py requires this of every page in the full build.
        self.assertEqual((LIBRARY / 'index.html').read_text().count('data-section-identity='), 1)

    def test_counts_match_the_page(self):
        self.assertEqual(DATA['counts']['totalTools'], len(TOOLS))
        jobs = Counter(tool['job'] for tool in TOOLS)
        self.assertEqual({job['id']: job['total'] for job in DATA['jobs']}, dict(jobs))
        page = (ROOT / 'src/content/docs/cad/autolisp.md').read_text()
        self.assertIn(f'{len(TOOLS)} tools sorted by {len(DATA["jobs"])} street design jobs', page)


if __name__ == '__main__':
    unittest.main()
