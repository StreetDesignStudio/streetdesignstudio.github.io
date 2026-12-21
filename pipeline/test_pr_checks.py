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
