"""Verify lane-vehicle source placements on the current rendered site.

This is the second half of the generation gate. A historical Pages snapshot
is not a build input. Generated diagram text cannot prove its own source
placement; only the rendered article, without the generated diagram groups,
can supply the matching passage and governing anchor.
"""
from __future__ import annotations

from collections import Counter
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
GALLERY = './/details[contains(concat(" ",normalize-space(@class)," ")," workflow-reference-gallery ")]'
IGNORED = ('.//script|.//style|.//template|.//nav|.//del|.//*[@hidden]'
           '|.//*[@aria-hidden="true"]|.//figure[@data-row-diagram]')
HEADINGS = {'h2', 'h3', 'h4', 'h5', 'h6'}
PAGE = re.compile(r'p[0-9]+')


def normalized(value):
    return re.sub(r'[^a-z0-9]+', ' ', value.lower()).strip()


def read_article(path):
    """Keep the position of each visible illustration, excluding its own text."""
    articles = html.parse(str(path)).xpath(ARTICLE)
    if len(articles) != 1:
        raise ValueError(f'Expected one rendered article, found {len(articles)}')
    article = articles[0]
    counts = Counter(fig.get('data-illustration-id') for fig in article.xpath(GENERATED))
    for element in article.xpath(IGNORED):
        element.drop_tree()

    figures = {}
    blocks = article.xpath(f'{GALLERY}|{GROUP}|{GENERATED}')
    block_set = set(blocks)
    for block in blocks:
        if any(parent in block_set for parent in block.iterancestors()):
            continue
        marker = html.Element('sds-placement')
        marker.tail = block.tail
        for fig in ([block] if block.tag == 'figure' else block.xpath(GENERATED)):
            key = fig.get('data-illustration-id')
            if counts[key] == 1:
                figures[key] = marker
        block.getparent().replace(block, marker)
    return article, figures, {el: i for i, el in enumerate(article.iter())}


def in_source_section(order, anchor, source, marker):
    """Bound a source and its diagram by the same manual page or article heading."""
    is_page = PAGE.fullmatch(anchor.get('id')) is not None
    # An imported section may use a separate, empty marker before its heading.
    if not is_page and anchor.tag == 'span' and not (anchor.tail or '').strip():
        following = anchor.xpath('following::*[1]')
        if following and following[0] in order and following[0].tag in HEADINGS:
            anchor = following[0]
    start = order[anchor]
    if order[source] < start and anchor not in source.iterdescendants():
        return False
    for element, position in order.items():
        if not start < position <= order[marker]:
            continue
        if is_page:
            if element.tag == 'span' and PAGE.fullmatch(element.get('id', '')):
                return False
        elif element.tag in HEADINGS:
            return False
    return start <= order[marker]


def matches_source(order, marker, anchor, phrase):
    # The insertion code lifts each group outside its governing paragraph,
    # source provision, list or table. A gallery occupies the same position.
    previous = marker.xpath('preceding-sibling::*[not(self::sds-placement)][1]')
    if not previous:
        return False
    source = previous[0]
    if anchor is not None and not in_source_section(order, anchor, source, marker):
        return False
    passage = normalized(' '.join(source.itertext()))
    return f' {phrase} ' in f' {passage} '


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
                article, figures, order = cache[path]
                marker = figures.get(row['id'])
                anchors = article.xpath('.//*[@id=$anchor]', anchor=anchor) if anchor else []
                result['anchor_found'] = not anchor or len(anchors) == 1
                result['figure_found'] = marker is not None
                if result['anchor_found'] and result['figure_found']:
                    result['match_found'] = matches_source(order, marker, anchors[0] if anchors else None, phrase)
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
