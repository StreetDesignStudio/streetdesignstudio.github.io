"""Verify lane-vehicle source placements on the current rendered site.

This is the second half of the generation gate. A historical Pages snapshot
is not a build input. Generated diagram text cannot prove its own source
placement; only the rendered article, without the generated diagram groups,
can supply the matching passage and governing anchor.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from lxml import html

ROOT = Path(__file__).resolve().parents[1]
ARTICLE = '//*[contains(concat(" ",normalize-space(@class)," ")," sl-markdown-content ")]'
GROUP = './/*[contains(concat(" ",normalize-space(@class)," ")," studio-inline-comparison ")]'
GENERATED = './/figure[@data-illustration-id]'
IGNORED = './/script|.//style|.//template|.//nav|.//del|.//*[@hidden]'


def normalized(value):
    return re.sub(r'[^a-z0-9]+', ' ', value.lower()).strip()


def read_article(path):
    """Capture figure counts, then remove generated claims from the source text."""
    articles = html.parse(str(path)).xpath(ARTICLE)
    if len(articles) != 1:
        raise ValueError(f'Expected one rendered article, found {len(articles)}')
    article = articles[0]
    figures = {}
    for fig in article.xpath(GENERATED):
        key = fig.get('data-illustration-id')
        if fig.get('hidden') is None:
            figures[key] = figures.get(key, 0) + 1
    for selector in (GROUP, GENERATED, IGNORED):
        for el in article.xpath(selector):
            if el.getparent() is not None:
                el.drop_tree()
    return article, figures


def verify_placements(rows, dist):
    dist = Path(dist)
    if not rows:
        raise ValueError('Empty lane-vehicle figure manifest')
    results = []
    cache = {}
    for row in rows:
        targets = row.get('source_placements')
        if not targets:
            raise ValueError(f'Missing source placements: {row["id"]}')
        for target in targets:
            route = target['page']
            parts = urlsplit(route)
            anchor = target.get('anchor') or parts.fragment
            phrase = normalized(target['match'])
            if (parts.scheme or parts.netloc or not parts.path.startswith('/')
                    or '..' in parts.path.split('/') or not phrase):
                raise ValueError(f'Invalid local source placement: {target}')
            path = dist / parts.path.strip('/') / 'index.html'
            result = {'id': row['id'], **target, 'match_found': False,
                      'anchor_found': False, 'figure_found': False}
            try:
                if path not in cache:
                    cache[path] = read_article(path)
                article, figures = cache[path]
                # Joining text nodes matches the former tag-stripping check
                # while avoiding self-confirmation by a generated caption.
                source_text = normalized(' '.join(article.itertext()))
                result.update(
                    match_found=phrase in source_text,
                    anchor_found=not anchor or bool(article.xpath('.//*[@id=$anchor]', anchor=anchor)),
                    figure_found=figures.get(row['id'], 0) == 1,
                )
            except (OSError, ValueError) as exc:
                result['error'] = str(exc)
            results.append(result)
    passed = all(r['match_found'] and r['anchor_found'] and r['figure_found']
                 for r in results)
    return {
        'figures': len(rows),
        'measurements': sum(len(r['dimensions']['measurements']) for r in rows),
        'source_placement_basis': 'Current rendered site article, excluding generated diagrams',
        'placements': results,
        'placement_pass': passed,
    }


def main():
    dist = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist'
    manifest = ROOT / 'data/illustrations/dimensioned-lane-vehicle.json'
    report = verify_placements(json.loads(manifest.read_text()), dist)
    qa = ROOT / 'artifacts/illustrations/lane-vehicle-source-placement-qa.json'
    qa.parent.mkdir(parents=True, exist_ok=True)
    qa.write_text(json.dumps(report, indent=2) + '\n')
    if not report['placement_pass']:
        failures = [r for r in report['placements'] if not
                    (r['match_found'] and r['anchor_found'] and r['figure_found'])]
        raise SystemExit('Unverified lane-vehicle placements: ' + json.dumps(failures, indent=2))
    print(f'Lane-vehicle source placement: {len(report["placements"])} placements verified')


if __name__ == '__main__':
    main()
