"""Prepare explicit, grouped HTML replacements for the production-workflow UI.

This reads a verified deployed directory and the reviewed source tree. It does
not build pages, fetch data, or publish. Every output path and old fragment is
listed, so the focused publisher can reject any unexpected baseline.
"""
from __future__ import annotations

import argparse
import ast
from collections import OrderedDict
import hashlib
from html import escape
import json
from pathlib import Path
import re


def source_home(repo):
    tree = ast.parse((repo / 'pipeline/workbench.py').read_text())
    names = {'home_tasks', 'home_cad', 'home_icon', 'home_page'}
    selected = ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef)
                              and n.name in names], type_ignores=[])
    namespace = {'BASE': '', 'escape': escape}
    exec(compile(selected, 'workbench home fragments', 'exec'), namespace)
    return namespace['home_page']('')


def fragment(text, pattern):
    matches = list(re.finditer(pattern, text, re.S))
    if len(matches) != 1:
        raise ValueError(f'Expected one fragment: {pattern}, found {len(matches)}')
    return matches[0].group()


def prepare(repo, baseline):
    grouped = OrderedDict()
    touched = set()
    home = source_home(repo)
    tools_source = (repo / 'src/content/docs/tools/index.md').read_text()
    tools_body = fragment(tools_source, r'<div class="design-tools">.*?</div>')
    scripts = {p.stem: hashlib.sha256(p.read_bytes()).hexdigest()[:12]
               for p in (repo / 'public/js').glob('*.js')}
    stylesheet = hashlib.sha256((repo / 'public/css/production-workflows.css').read_bytes()).hexdigest()[:12]
    changed_common = ('jurisdiction', 'search', 'site', 'sliders', 'page-tools', 'panel')

    def add(path, before, after, count=1):
        if before == after:
            return
        key = (before, after, count)
        grouped.setdefault(key, []).append(path)
        touched.add(path)

    for page in sorted(baseline.rglob('*.html')):
        text = page.read_text()
        path = page.relative_to(baseline).as_posix()
        if '/js/site.js?' not in text:
            continue
        if text.count('</head>') != 1:
            raise ValueError(f'Ambiguous HTML head: {path}')
        add(path, '</head>', f'<link rel="stylesheet" href="/css/production-workflows.css?v={stylesheet}"></head>')

        common = fragment(text, r'<script src="/js/jurisdiction\.js\?[^>]*>.*?<script src="/js/illustrations\.js\?[^>]*></script>')
        updated = common
        for name in changed_common:
            updated, n = re.subn(r'(/js/' + re.escape(name) + r'\.js\?v=)[^"\s]+',
                                 lambda m: m[1] + scripts[name], updated)
            if n != 1:
                raise ValueError(f'Missing common script {name}: {path}')
        add(path, common, updated)

        before = '<select data-pref="panels"><option value="auto">Show sidebars</option><option value="focus">Focus on document</option></select>'
        after = '<select data-pref="panels"><option value="focus">Compact · page contents</option><option value="auto">Show both sidebars</option></select>'
        if before in text:
            add(path, before, after)

        before = '<span class="nav-group">Find a reference</span>'
        after = ('<span class="nav-group">Start a task</span>'
                 '<a href="/bulletins/lane-widths/">Find an applicable width</a>'
                 '<a href="/signs/">Assemble a sign set</a>'
                 '<a href="/regions/">Find a local detail</a>'
                 '<a href="/guide/">Walk through an assignment</a>' + before)
        if before in text:
            add(path, before, after)
        before = '<summary aria-label="Page navigation">Navigate</summary>'
        if before in text:
            add(path, before, '<summary aria-label="Page contents and nearby pages">Page contents</summary>')

        nav = re.search(r'<nav class="cad-tabs"[^>]*>.*?</nav>', text, re.S)
        if nav:
            before = nav.group()
            links = ''.join(f'<a href="{url}">{label}</a>' for url, label in
                            [('/cad/autolisp/', 'AutoLISP'), ('/cad/burbank/', 'Burbank')]
                            if f'href="{url}"' not in before)
            if links:
                anchor = '</a>'
                signals = before.find('href="/signals/cad/"')
                end = before.index(anchor, signals) + len(anchor) if signals >= 0 else before.index('</nav>')
                add(path, before, before[:end] + links + before[end:])

        if path == 'index.html':
            for pattern in [r'<nav class="studio-journeys".*?</nav>',
                            r'<nav class="studio-shortcuts".*?</nav>',
                            r'<nav class="studio-cad-extras".*?</nav>',
                            r'<div class="studio-intro">.*?</div>',
                            r'<div class="ql-samples".*?</div>']:
                add(path, fragment(text, pattern), fragment(home, pattern))
        if path == 'tools/index.html':
            add(path, fragment(text, r'<div class="design-tools">.*?</div>'), tools_body)

    # Verify the complete ordered transformation before emitting any patch file.
    patches = [{'paths': paths, 'before': before, 'after': after, 'expectedCount': count}
               for (before, after, count), paths in grouped.items()]
    cache = {}
    for patch in patches:
        for path in patch['paths']:
            old = cache.setdefault(path, (baseline / path).read_text())
            if old.count(patch['before']) != patch['expectedCount']:
                raise ValueError(f'Unexpected repeated fragment: {path}')
            cache[path] = old.replace(patch['before'], patch['after'])
    return patches, {'html_files': len(touched), 'replacement_groups': len(patches),
                     'per_file_edits': sum(len(p['paths']) for p in patches)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path, required=True)
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--output', type=Path, default=Path('data/reference/ux-shell-patches.json'))
    args = parser.parse_args()
    patches, stats = prepare(args.repo, args.baseline)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(patches, ensure_ascii=False, separators=(',', ':')) + '\n')
    stats['patch_bytes'] = args.output.stat().st_size
    print(json.dumps(stats))


if __name__ == '__main__':
    main()
