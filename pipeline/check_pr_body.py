"""Check a pull request description before opening the PR, and again on GitHub.

    python3 pipeline/check_pr_body.py body.md     # before `gh api .../pulls -F body=@body.md`
    python3 pipeline/check_pr_body.py             # in Actions: reads the pull request event
"""
import json
import os
import re
import sys

REQUIRED = ('Outcome / user job', 'Acceptance criteria', 'Changed paths / source of truth',
            'Validation evidence', 'Source / engineering provenance',
            'Risks / blockers / next step', 'Release state')
STATES = 'implemented|checked|committed|pr|merged|deployed|verified|blocked'
CONTRACT_START = '2026-12-04T09:15:00Z'


def problems(body):
    found = []
    for heading in REQUIRED:
        match = re.search(r'(?ms)^##\s+' + re.escape(heading) + r'\s*\n(.*?)(?=^##\s+|\Z)', body)
        if not match:
            found.append(f'Missing section: ## {heading}')
            continue
        text = re.sub(r'<!--.*?-->', '', match.group(1), flags=re.S).strip()
        if not text or text.lower() in {'n/a', 'tbd', 'todo', 'done'}:
            found.append(f'Section needs real content: ## {heading}')
        elif heading == 'Validation evidence' and not re.search(r'\b(PASS|FAIL|BLOCKED|NOT RUN)\b', text, re.I):
            found.append('Validation evidence needs PASS/FAIL/BLOCKED/NOT RUN and environment')
        elif heading == 'Release state' and not re.match(rf'[-*`_\s]*({STATES})\b', text, re.I):
            found.append('Release state must start with one of: ' + STATES.replace('|', ', '))
    return found


def main():
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding='utf-8') as source:
            body = source.read()
    else:
        with open(os.environ['GITHUB_EVENT_PATH'], encoding='utf-8') as source:
            pull = json.load(source)['pull_request']
        if pull['created_at'] < CONTRACT_START:
            print('PASS: this pull request predates the description contract.')
            return 0
        body = pull.get('body') or ''
    found = problems(body.replace('\r\n', '\n'))
    if found:
        print('FAIL: pull request description is incomplete:')
        print('\n'.join(' - ' + item for item in found))
        print('Copy .github/pull_request_template.md, fill every section, then edit the description. No new commit is needed.')
        return 1
    print('PASS: all description sections are present. This does not verify the claims in them.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
