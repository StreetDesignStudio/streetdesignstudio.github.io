import contextlib
import io
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_pr_body
import pr_checks

ROOT = Path(__file__).resolve().parents[1]


def body(**changes):
    text = {name: 'Real content' for name in check_pr_body.REQUIRED}
    text.update({'Validation evidence': 'unit tests: PASS, Python 3.12', 'Release state': 'pr'}, **changes)
    return ''.join(f'## {name}\n{value}\n\n' for name, value in text.items() if value is not None)


class DescriptionTests(unittest.TestCase):
    def test_complete_description_passes(self):
        self.assertEqual(check_pr_body.problems(body()), [])
        self.assertEqual(check_pr_body.problems('Intro line\n\n' + body(**{'Release state': '- **PR**, not merged'})), [])

    def test_each_gap_is_reported(self):
        for name in check_pr_body.REQUIRED:
            for value in (None, 'TBD', '<!-- hint -->'):
                self.assertEqual(len(check_pr_body.problems(body(**{name: value}))), 1, (name, value))
        self.assertTrue(check_pr_body.problems(body(**{'Validation evidence': 'looks fine'})))
        self.assertTrue(check_pr_body.problems(body(**{'Release state': 'ready'})))

    def test_template_has_every_heading_and_is_not_accepted_unfilled(self):
        template = (ROOT / '.github/pull_request_template.md').read_text()
        for name in check_pr_body.REQUIRED:
            self.assertIn('## ' + name, template)
        self.assertTrue(check_pr_body.problems(template))


class CompanionTests(unittest.TestCase):
    def test_provenance_does_not_change_sign_candidate_geometry(self):
        import gzip
        from test_blocklab_catalog_parity import sign_candidate_digest
        row = dict(units='in', width=24, height=36, bounds=[0, 0, 24, 36])
        text = '0\nMTEXT\n5\nAC1\n8\n0\n7\nSeriesC\n1\nA B\n62\n1\n10\n12\n'
        def screen(data=text, **changes):
            return sign_candidate_digest(gzip.compress(data.encode()), {**row, **changes})
        ref = screen()
        self.assertIsNotNone(ref)
        self.assertEqual(ref, screen(text.replace('AC1', 'FF3'), code='other', id='alias'))
        for old, new in [('A B', 'A  B'), ('SeriesC', 'SeriesD'), ('10\n12', '10\n13'),
                         ('62\n1', '62\n2'), ('8\n0', '8\n1')]:
            self.assertNotEqual(ref, screen(text.replace(old, new)))
        self.assertNotEqual(ref, screen(units='ft'))
        self.assertNotEqual(ref, screen(width=30))
        self.assertNotEqual(ref, screen(height=48))
        self.assertIsNone(screen(text + '1\n'))
        self.assertIsNone(screen('0\nINSERT\n'))

    def test_catalog_screen_separates_vertex_records_from_graphics(self):
        import gzip
        from test_blocklab_catalog_parity import companion_screen
        stream = ('0\nPOLYLINE\n70\n1\n0\nVERTEX\n0\nSEQEND\n0\nHATCH\n92\n2\n73\n1\n'
                  '0\nMTEXT\n7\nSeriesB\n0\nENDSEC\n')
        counts, flags, styles = companion_screen(gzip.compress(stream.encode()))
        self.assertEqual(counts, {'POLYLINE': 1, 'HATCH': 1, 'MTEXT': 1})
        self.assertFalse(flags)
        self.assertEqual(styles, {'SeriesB': 1})

    def test_open_and_unsupported_geometry(self):
        import gzip
        from test_blocklab_catalog_parity import companion_screen
        stream = b'0\nLWPOLYLINE\n70\n0\n0\nHATCH\n92\n0\n0\nARC\n8\nHidden\n'
        _, flags, _ = companion_screen(gzip.compress(stream))
        self.assertEqual(flags['type ARC'], 1)
        self.assertEqual(flags['nonzero layer'], 1)
        self.assertEqual(flags['open polyline'], 1)
        self.assertEqual(flags['missing or nonpolyline hatch path'], 1)


class RunnerTests(unittest.TestCase):
    def test_every_failure_is_reported_in_one_run(self):
        commands = [[sys.executable, '-c', f'print("seen {n}"); raise SystemExit({n})'] for n in (0, 1, 2)]
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(pr_checks.run_all(commands, commands[1:2]), 1)
        self.assertEqual(output.getvalue().count('::error::'), 3)
        self.assertIn('1 of 4 checks passed', output.getvalue())

    def test_every_listed_check_exists(self):
        for command in pr_checks.SAFEGUARDS + pr_checks.STATIC + pr_checks.BROWSER:
            for part in command:
                if part.endswith(('.py', '.mjs', '.js')):
                    self.assertTrue((ROOT / part).is_file(), part)


if __name__ == '__main__':
    unittest.main()
