"""Presentation-only grouping for the existing AutoLISP catalog and focused release patches.

Command articles retain their text, IDs, illustrations, and download links. The same
transform works on the authored Markdown HTML and a verified Pages artifact; it does
not run the site build or touch any AutoLISP program.
"""
from html import escape
from pathlib import Path
import argparse
import hashlib
import json
import re


ALTERNATE_OF = {
    'bqsela': 'bqsel', 'tqsela': 'tqsel', 'dqsela': 'dqsel', 'annosela': 'annosel',
    'geoqsela': 'geoqsel', 'linqsela': 'linqsel', 'arcqsela': 'arcqsel',
    'plqsela': 'plqsel', 'lqsela': 'lqsel', 'hqsela': 'hqsel',
    'rtax': 'rta', 'txtmrgrot': 'txtmrg', 'vplaythawall': 'vplaythw',
    'imgsr': 'imgsc', 'brkspine': 'brkall', 'mpjc': 'mpj',
    'ezblkzero': 'blkzero', 'bn0': 'blkzero', 'radpick': 'radtag',
    'xradpick': 'radtag', 'dtaper': 'dcombo', 'vpla': 'vpl', 'vpua': 'vpu',
    'imgd2b': 'd2b', 'xrla': 'xrl',
}

SECTION = re.compile(
    r'(<details class="cad-more lisp-sec" id="([^"]+)"[^>]*>)'
    r'(<summary>.*?</summary>\s*)(<div class="lisp-grid">)(.*?)(</div></details>)', re.S)
ARTICLE = re.compile(r'<article class="lisp-card" data-lisp-row(?:="")? id="cmd-([^"]+)"[^>]*>.*?</article>', re.S)
SETTINGS = re.compile(r'<p class="lisp-set"><b>Settings: ([^<]+)</b>.*?</p>', re.S)
START = '<h2 id="commands">Commands by what they do</h2>'
END = '<h2 id="suites">Download by suite</h2>'
MARKER = 'data-lisp-catalog="tasks-v1"'
ASSET = re.compile(r'(?:href|src)="/js/autolisp\.(?:js|css)(?:\?[^"]*)?"')


def replace_once(text, before, after):
    if text.count(before) != 1:
        raise ValueError(f'Expected one catalog fragment: {before[:70]}')
    return text.replace(before, after, 1)


def catalog_region(text):
    start = text.index(START)
    end = text.index(END, start)
    return text[start:end]


def version_assets(text, repo):
    def replace(match):
        attribute, value = match[0].split('=', 1)
        route = value.strip('"').split('?', 1)[0]
        version = hashlib.sha256((repo / 'public' / route.lstrip('/')).read_bytes()).hexdigest()[:12]
        return f'{attribute}="{route}?v={version}"'
    result, count = ASSET.subn(replace, text)
    if count != 2:
        raise ValueError('Expected one AutoLISP stylesheet and one script')
    return result


def group_catalog(text):
    """Group reviewed alternate modes without rewriting existing command content."""
    if MARKER in text:
        return text
    group_counts = {}
    seen = set()

    def decorate(command, article):
        role = 'mode' if command in ALTERNATE_OF else 'task'
        attrs = f'data-lisp-role="{role}"'
        if role == 'mode':
            attrs += f' data-lisp-parent="cmd-{ALTERNATE_OF[command]}"'
        article = re.sub(r'\bdata-lisp-row(?:="")?', f'data-lisp-row {attrs}', article, count=1)
        return SETTINGS.sub(lambda m: '<details class="lisp-settings"><summary>Settings · '
                            + escape(m[1]) + '</summary>' + m[0] + '</details>', article)

    def section(match):
        opening, group, summary, grid, contents, closing = match.groups()
        rows = list(ARTICLE.finditer(contents))
        if not rows or ARTICLE.sub('', contents).strip():
            raise ValueError(f'Unexpected command markup in {group}')
        originals = {row[1]: row[0] for row in rows}
        if len(originals) != len(rows) or seen.intersection(originals):
            raise ValueError('Duplicate command ID')
        seen.update(originals)
        for command in originals:
            if command in ALTERNATE_OF and ALTERNATE_OF[command] not in originals:
                raise ValueError(f'Alternate command has no main task in its group: {command}')
        tasks = []
        for command, original in originals.items():
            if command in ALTERNATE_OF:
                continue
            article = decorate(command, original)
            modes = [key for key in originals if ALTERNATE_OF.get(key) == command]
            if modes:
                heading = 'Alternate mode' + ('s' if len(modes) > 1 else '')
                disclosure = '<details class="lisp-alternates"><summary>' + heading + ' · '
                disclosure += ', '.join(mode.upper() for mode in modes)
                disclosure += '</summary><div class="lisp-alternate-grid">'
                disclosure += ''.join(decorate(mode, originals[mode]) for mode in modes)
                disclosure += '</div></details>'
                article = replace_once(article, '<p class="lisp-foot">', disclosure + '<p class="lisp-foot">')
            tasks.append(article)
        total, primary = len(rows), len(tasks)
        group_counts[group] = (primary, total-primary)
        label = f'{primary} main tasks'
        if total > primary:
            label += f' · {total-primary} alternate mode' + ('s' if total-primary != 1 else '')
        summary = replace_once(summary, f'{total} commands', label)
        return opening + summary + grid + ''.join(tasks) + closing

    result, group_total = SECTION.subn(section, text)
    if group_total != 11 or len(seen) != 129 or set(ALTERNATE_OF) - seen:
        raise ValueError('AutoLISP catalog changed; review the grouping before applying it')
    for group, (tasks, modes) in group_counts.items():
        pattern = re.compile(r'(<a href="#' + re.escape(group) + r'"[^>]*>.*?<b>)\d+(</b></a>)')
        result, n = pattern.subn(lambda m: m[1] + f'{tasks} tasks' + m[2], result)
        if n != 1:
            raise ValueError(f'Expected one group chip for {group}')
    tasks = len(seen)-len(ALTERNATE_OF)
    count = f'{tasks} main tasks · {len(ALTERNATE_OF)} alternate modes'
    intro = ('<p class="lisp-guide">Browse ' + str(tasks) + ' main tasks. Related command variants sit under '
             '<strong>Alternate modes</strong>; configuration commands sit under <strong>Settings</strong>.</p>')
    result = replace_once(result, '<div class="lisp-find">', intro + '\n<div class="lisp-find" ' + MARKER + '>')
    result = replace_once(result, '<span class="lisp-count" data-lisp-count></span>',
                          '<span class="lisp-count" data-lisp-count role="status" aria-live="polite" aria-atomic="true">' + count + '</span>')
    return result


def write_patches(artifact, repo):
    # Imported only for release preparation; the presentation transform stays standalone.
    from search_catalog import task_alias_edits
    folder = repo / 'data/reference'
    page = 'cad/autolisp/index.html'
    before = (artifact / page).read_text()
    after = version_assets(group_catalog(before), repo)
    patches = [{'path': page, 'before': catalog_region(before), 'after': catalog_region(after), 'expectedCount': 1}]
    for old, new in zip(ASSET.findall(before), ASSET.findall(after)):
        if old != new:
            patches.append({'path': page, 'before': old, 'after': new, 'expectedCount': 1})
    (folder / 'ux-search-lisp-patches.json').write_text(json.dumps(patches, ensure_ascii=False, indent=2) + '\n')
    catalog_patches = []
    for path in [artifact / 'data/search-catalog.json', *sorted((artifact / 'data/collections').glob('*.json'))]:
        edits = task_alias_edits(json.loads(path.read_text()))
        if edits:
            catalog_patches.append({'path': path.relative_to(artifact).as_posix(), 'edits': edits})
    (folder / 'ux-search-index-patches.json').write_text(json.dumps(catalog_patches, ensure_ascii=False, indent=2) + '\n')
    return len(catalog_patches)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifact', type=Path, required=True, help='Verified baseline files; read only')
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    source = args.repo / 'src/content/docs/cad/autolisp.md'
    source.write_text(version_assets(group_catalog(source.read_text()), args.repo))
    indexes = write_patches(args.artifact, args.repo)
    print(f'Grouped 104 main tasks and 25 alternate modes; prepared exact patches for AutoLISP and {indexes} search indexes.')
