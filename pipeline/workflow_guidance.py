"""Practical assignment routes and source-linked previews for existing guidance.

The helpers add editorial navigation without changing any source provision,
dimension, figure, or existing anchor. The same markup feeds authored pages,
topic generation, and bounded patches against a verified deployed artifact.
"""
from __future__ import annotations

import argparse
from html import escape
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
START = '<!-- workflow-guidance:start -->'
END = '<!-- workflow-guidance:end -->'
TOPICS = ('accessibility', 'crosswalks', 'curb-parking-loading', 'transit')
LANE_ROUTE = 'bulletins/lane-widths/index.html'


def link(url, label, base=''):
    target = base + url if url.startswith('/') else url
    return f'<a href="{escape(target, quote=True)}">{escape(label)}</a>'


def guide_markup(base=''):
    a = lambda url, label: link(url, label, base)
    cards = [
        ('workflow-width', 'Choose an applicable width',
         'Check a proposed restriping section.',
         [
             f'Identify the street owner and project limits in {a("/agencies/", "Agencies")}. Separate any segment with a different reviewing agency.',
             f'Open the {a("/bulletins/lane-widths/", "lane-width comparison")}, choose the lane function, and follow the source for that agency and project type.',
             'Read the measurement datum, qualifying conditions, and minimum or desirable status. Account for the adjacent curb, parking, bikeway, and transit use before fixing the section.',
         ],
         'A dimensioned section with the governing row, source, and any exception question identified.'),
        ('workflow-sign-set', 'Assemble a sign set',
         'Prepare the signs for a crossing concept.',
         [
             f'Use the {a("/topics/crosswalks/", "crossing decision guide")} to establish the control and selected treatment before choosing the signs.',
             f'Find each code in {a("/signs/", "Signs")}. Read its governing provision, California status, size choices, and any companion plaque.',
             f'Check the placement drawing, then collect the required blocks in the {a("/cad/", "CAD Store")}. Keep the sign schedule consistent with the selected codes and sizes.',
         ],
         'A checked list of sign codes, sizes, quantities, placement references, and matching DWG files.'),
        ('workflow-local-detail', 'Find a local construction detail',
         'Locate the sheet for a curb ramp or bus stop.',
         [
             f'Choose the street agency in {a("/agencies/", "Agencies")}; for a stop, identify the {a("/transit/", "transit operator")} as well.',
             f'Filter {a("/details/", "Drawings and details")} by agency, document, and topic. Open the individual sheet and read its notes and related sheets.',
             f'Check the edition in {a("/sources/", "Sources and versions")} and resolve the ramp, curb, drainage, or signal interfaces before placing the detail in the plan set.',
         ],
         'The detail number, edition, sheet notes, and a short list of interfaces to coordinate.'),
    ]
    rendered = []
    for identity, title, assignment, steps, output in cards:
        rendered.append(
            f'<article id="{identity}"><h3>{escape(title)}</h3>'
            f'<p class="workflow-assignment">{escape(assignment)}</p><ol>'
            + ''.join('<li>' + step + '</li>' for step in steps)
            + f'</ol><p class="workflow-output"><strong>Take forward:</strong> {escape(output)}</p></article>')
    examples = [
        ('assignment-la-crossing', 'Review an LA crossing',
         'Confirm the crossing control and street owner. Work from the treatment decision to its markings, ramp connections, and visibility checks.',
         [('/ladot/marked-crosswalks/', 'LADOT crossing criteria'),
          ('/ca-mutcd/3c/', 'Crosswalk markings'),
          ('/topics/accessibility/', 'Accessible route'),
          ('/ladot/curb-paint/#where-red-curb-goes', 'Visibility at the curb')],
         'A crossing concept with a source for the treatment and the adjoining ramp and curb decisions.'),
        ('assignment-stop-bikeway', 'Fit a stop beside a bikeway',
         'Start with the operator, bus doors, and boarding location. Trace the passenger and bicycle paths before selecting the curb or island detail.',
         [('/transit/', 'Operator guide'),
          ('/topics/transit/', 'Stop decision guide'),
          ('/bulletins/caltrans-dib-89-02/', 'Separated bikeway guidance'),
          ('/topics/accessibility/', 'Boarding access')],
         'A coordinated stop sketch and questions for the operator and street agency.'),
        ('assignment-ramp-retrofit', 'Check a curb-ramp retrofit',
         'Trace the existing sidewalk, ramp, crossing, and far-side landing. Record the site constraints before selecting the detail.',
         [('/topics/accessibility/', 'Route review'),
          ('/bulletins/caltrans-dib-82-06/', 'Caltrans accessibility guidance'),
          ('/details/caltrans/caltrans-std-plans-2026-a88a/', 'Curb-ramp sheet'),
          ('/ca-mutcd/4k/', 'Accessible signals')],
         'A route sketch with the selected detail, source notes, and unresolved field conditions.'),
    ]
    assignments = []
    for identity, title, intro, routes, output in examples:
        assignments.append(
            f'<article id="{identity}"><h3>{escape(title)}</h3><p>{escape(intro)}</p>'
            '<ol class="assignment-steps">'
            + ''.join('<li>' + a(url, label) + '</li>' for url, label in routes)
            + f'</ol><p class="workflow-output"><strong>Finish with:</strong> {escape(output)}</p></article>')
    return (
        START + '\n<section class="workflow-guidance" aria-labelledby="start-with-a-task">'
        '<h2 id="start-with-a-task">Start with a task</h2>'
        '<p>Choose the result you need. Follow the source through to the drawing or record you will use in the plan set.</p>'
        '<div class="assignment-routes">' + ''.join(rendered) + '</div></section>\n'
        '<section class="workflow-guidance" aria-labelledby="representative-assignments">'
        '<h2 id="representative-assignments">Try a representative assignment</h2>'
        '<p>These routes show the order of decisions for a first pass. Keep the project location, reviewing agency, and existing conditions beside you.</p>'
        '<div class="assignment-routes">' + ''.join(assignments) + '</div></section>\n' + END)


def topic_guidance(slug, base=''):
    a = lambda url, label: link(url, label, base)
    decisions = {
        'accessibility': (
            [
                ('Trace the complete route',
                 f'Follow the sidewalk, landing, ramp, crossing, and destination as one route. Use {a("/bulletins/caltrans-dib-82-06/", "Caltrans accessibility guidance")} and the {a("/ada/curb-ramps/", "Access Board curb-ramp reference")} to identify the applicable checks.'),
                ('Choose the detail after checking the site',
                 f'Record grades, curb alignment, drainage, and obstructions. Compare the {a("/details/caltrans/caltrans-std-plans-2026-a88a/", "curb-ramp sheet")} with the {a("/details/caltrans/caltrans-std-plans-2026-a88b/", "island passageway sheet")} where an island is part of the route.'),
                ('Resolve the interfaces',
                 f'Coordinate {a("/ca-mutcd/4k/", "accessible pedestrian signals")} where signals are involved. At a stop, also read the {a("/bulletins/caltrans-dib-82-06/#2025-supplement-transit-stops", "transit-stop supplement")} and the operator’s requirements.'),
            ],
            'A route sketch, the applicable detail and source notes, and the field conditions that still need resolution.'),
        'crosswalks': (
            [
                ('Establish the crossing context',
                 f'Identify the control, lane arrangement, speed context, pedestrian demand, and sight lines. For an LA project, start with {a("/ladot/marked-crosswalks/", "LADOT crossing criteria")}; use {a("/fhwa/step-uncontrolled-crossings/", "FHWA STEP")} for the uncontrolled-crossing treatment review.'),
                ('Select the treatment before the pattern',
                 f'Record the treatment decision, then check {a("/ca-mutcd/3c/", "crosswalk markings")}. If a beacon is proposed, open the applicable {a("/ca-mutcd/4j/", "PHB")} or {a("/ca-mutcd/4l/", "RRFB")} provisions and linked figures.'),
                ('Connect the crossing to its surroundings',
                 f'Check the ramp alignment and pedestrian route with {a("/topics/accessibility/", "Accessibility")}, and coordinate {a("/ladot/curb-paint/#where-red-curb-goes", "LA curb and visibility guidance")} on LA streets.'),
            ],
            'A crossing concept with the treatment rationale, governing references, and ramp and visibility coordination.'),
        'curb-parking-loading': (
            [
                ('Define who uses the curb and when',
                 f'Record the intended parking, freight, passenger, accessible, or transit use and its operating period. For LA zones, start with {a("/ladot/curb-paint/", "curb colors and hours")}; elsewhere, start with the {a("/agencies/", "street agency")}.'),
                ('Check both ends and the adjoining route',
                 f'Review crossings, driveways, ramps, and boarding access together. Follow the applicable {a("/ladot/curb-paint/#where-red-curb-goes", "LA crossing-clearance reference")} and {a("/bulletins/ca-accessible-parking-2026/", "accessible-parking guidance")} for the selected use.'),
                ('Make the plan communicate the operation',
                 f'Match the curb limits, hours, signs, and accessible route. Use {a("/signs/", "the sign records")} and the agency’s detail; coordinate any bus-stop interface with {a("/transit/", "the transit operator")}.'),
            ],
            'A curb-use plan with operating hours, sign references, and the access or clearance questions to resolve.'),
        'transit': (
            [
                ('Start with the operator and vehicle',
                 f'Open the {a("/transit/", "operator’s design guide")}. Confirm the stop location, bus door arrangement, and operating needs with the operator and the street owner.'),
                ('Trace boarding and bicycle access',
                 f'Follow the passenger route from the sidewalk to boarding and check any bikeway crossing. Read the {a("/bulletins/caltrans-dib-82-06/#2025-supplement-transit-stops", "accessibility supplement")} and relevant {a("/bulletins/caltrans-dib-89-02/", "separated-bikeway guidance")} before settling the layout.'),
                ('Coordinate the street details',
                 f'For an LA bus bulb, check {a("/details/ladot/mpp-531-s-523-0/", "the LADOT sheet")}. Review {a("/ca-mutcd/3e/", "preferential-lane markings")} and {a("/bulletins/lane-widths/", "the applicable lane-width row")} alongside the stop design.'),
            ],
            'A stop sketch with a continuous boarding route and a coordinated list of operator, curb, bikeway, and marking decisions.'),
    }
    if slug not in decisions:
        return ''
    steps, output = decisions[slug]
    identity = 'practice-' + slug
    return (
        f'<section class="workflow-guidance" data-guidance-topic="{slug}" aria-labelledby="{identity}">'
        f'<h2 id="{identity}">Work through the decision</h2><ol>'
        + ''.join(f'<li><strong>{escape(title)}.</strong> {body}</li>' for title, body in steps)
        + f'</ol><p class="workflow-output"><strong>Review output:</strong> {escape(output)}</p></section>')


def lane_decision(base=''):
    a = lambda url, label: link(url, label, base)
    return (
        '<details class="workflow-guidance workflow-instructions">'
        '<summary id="choose-the-applicable-row">How to choose the applicable row</summary>'
        '<ol><li><strong>Locate the project.</strong> Establish the street owner and project type before choosing a column.</li>'
        '<li><strong>Match the lane function.</strong> Check speed context, turning use, transit, parking, and the adjoining bikeway. Read the qualifying notes with the value.</li>'
        '<li><strong>Check what is measured.</strong> Keep minimum, desirable, and exception criteria distinct. Confirm the stripe, curb, gutter, or usable-width datum in the linked source.</li></ol>'
        '<p>The compact diagrams illustrate the agency named in each caption. '
        'Open a diagram for its assumptions and original source; the comparison cells retain the published values. '
        + a('/guide/#workflow-width', 'Follow the width-check workflow') + '.</p></details>')


# Each preview is already source-verified in the existing illustration manifests.
# A caption names the relevant agency so an example does not imply one shared
# standard across the three comparison columns.
ROW_DIAGRAMS = {
    'Through lane, low speed': ('dimension-lane-interior-speed-budget', 'LA speed rows'),
    'Through lane, 40 mph and up': ('dimension-lane-interior-speed-budget', 'LA speed rows'),
    'Truck or bus route lane': ('dimension-lane-transit-bus-only-versus-busy-route', 'LA mixed and bus-only lanes'),
    'Left-turn lane': ('dimension-lane-transit-dib94-large-vehicle-turn-and-transit', 'DIB 94 turn and transit lanes'),
    'Two-way left-turn lane': ('dimension-lane-transit-twltl-constrained-stripe-gap', 'LADOT constrained example'),
    'Curb lane, no parking': ('dimension-lane-curb-flowline-gutter', 'LADOT measurement datum'),
    'Curb lane with parking': ('dimension-lane-parking-composite-width', 'LADOT parking envelope'),
    'Bus lane': ('dimension-lane-transit-bus-only-versus-busy-route', 'LA mixed and bus-only lanes'),
    'Bike lane at curb': ('dimension-lane-bike-ladot-curb-gutter-datum', 'LADOT gutter datum'),
    'Floor below which it is an exception': ('dimension-lane-vehicle-body-mirror-envelope', 'DIB 94 lane-floor explanation'),
    'Standard (new construction and most projects)': ('dimension-lane-hdm-traveled-way-roadbed', 'HDM width components'),
    'Evacuation routes': ('dimension-lane-evacuation-rural-town-condition', 'DIB 93 conditional town case'),
    'Single point interchange': ('dimension-lane-transit-spi-curved-turn-width', 'DIB 92 turn-lane datum'),
}


def illustration_index():
    rows = {}
    for name in ('dimensioned-lane-vehicle', 'dimensioned-lane-transit', 'dimensioned-lane-bikeway'):
        for row in json.loads((ROOT / 'data/illustrations' / (name + '.json')).read_text()):
            rows[row['id']] = row
    return rows


def row_diagram(identity, caption, rows, base=''):
    row = rows[identity]
    if not row.get('source_verified') or not row.get('official_source_urls'):
        raise ValueError('Unverified row diagram: ' + identity)
    source = row['official_source_urls'][0]
    return (
        f'<figure class="row-diagram" data-row-diagram="{escape(identity, quote=True)}">'
        f'<a href="{escape(base + row["src"], quote=True)}" data-illustration-open="{escape(identity, quote=True)}" '
        f'aria-label="{escape("Enlarge diagram: " + row["title"], quote=True)}">'
        f'<img src="{escape(base + row["src"], quote=True)}" width="{row["width"]}" height="{row["height"]}" loading="lazy" '
        f'alt="{escape(row["title"], quote=True)}"></a>'
        '<figcaption>' + escape(caption) + '<br>'
        + link(base + row['src'], 'Enlarge') + ' · '
        + link(source, 'Official source') + '</figcaption></figure>')


def augment_lane_tables(text, base=''):
    """Append previews to label cells; all original table text stays intact."""
    rows = illustration_index()
    for label, (identity, caption) in ROW_DIAGRAMS.items():
        before = '<td>' + escape(label) + '</td>'
        if before not in text:
            continue  # Already augmented, or this is not the matching table.
        if text.count(before) != 1:
            raise ValueError('Ambiguous lane comparison label: ' + label)
        after = '<td><span class="row-label">' + escape(label) + '</span>' + row_diagram(identity, caption, rows, base) + '</td>'
        text = text.replace(before, after, 1)
    return text


def compact_dimensioned_galleries(text):
    """Keep full figures/anchors inside the existing repeat-build markers."""
    pattern = re.compile(r'(<!-- studio-illustrations:start -->)(.*?)(<!-- studio-illustrations:end -->)', re.S)
    def wrap(match):
        body = match[2]
        if 'data-guidance-gallery' in body:
            return match[0]
        count = len(re.findall(r'<figure\b[^>]*\bid="illustration-dimension-', body))
        if not count:
            return match[0]
        return (match[1] + '\n<details class="workflow-reference-gallery" data-guidance-gallery>'
                '<summary>Full dimensioned diagrams and source notes · ' + str(count) + ' figures</summary>'
                + body + '</details>\n' + match[3])
    return pattern.sub(wrap, text)


def guide_source(text, base=''):
    text = re.sub(re.escape(START) + r'.*?' + re.escape(END) + r'\s*', '', text, flags=re.S)
    head, sep, body = text.partition('\n---\n')
    if not sep:
        raise ValueError('Guide frontmatter boundary is missing')
    if 'data-guidance-source-examples' not in body:
        body, count = re.subn(
            r'<div class="mgrid">.*?</div>',
            lambda m: '<details class="workflow-reference-gallery" data-guidance-source-examples>'
                      '<summary>See examples of source documents and drawing sheets</summary>' + m[0] + '</details>',
            body, count=1, flags=re.S)
        if count != 1:
            raise ValueError('Guide source-example gallery is missing')
    return head + sep + '\n' + guide_markup(base) + '\n\n' + body.lstrip()


def apply_reference_guidance(root, base=''):
    """Called after topic_reader; later figure insertion uses the gallery hook."""
    path = Path(root) / 'bulletins/lane-widths.md'
    if path.exists():
        text = augment_lane_tables(path.read_text(), base)
        if 'id="choose-the-applicable-row"' not in text:
            text = text.replace('<table class="btab">', lane_decision(base) + '\n\n<table class="btab">', 1)
        # Keep long comparison values together, but give the table its own
        # horizontally scrollable viewport. It must not compress source diagrams.
        if 'class="sds-lane-table-scroll"' not in text:
            match = re.search(r'<table class="btab">.*?</table>', text, re.S)
            if match:
                table = match.group(0)
                region = ('<div class="sds-lane-table-scroll" tabindex="0" role="region" '
                          'aria-label="Lane width comparison table; scroll horizontally for all columns">'
                          + table + '</div>')
                text = text[:match.start()] + region + text[match.end():]
        path.write_text(compact_dimensioned_galleries(text))


def make_patches(baseline):
    baseline = Path(baseline)
    patches = []

    def add(path, before, after):
        content = (baseline / path).read_text()
        if before == after or not before or content.count(before) != 1:
            raise ValueError('Patch is not a unique change: ' + path)
        patches.append({'path': path, 'before': before, 'after': after, 'expectedCount': 1})

    guide = (baseline / 'guide/index.html').read_text()
    gallery = re.search(r'<div class="mgrid">.*?</div>', guide, re.S)
    if not gallery:
        raise ValueError('Deployed guide gallery is missing')
    add('guide/index.html', gallery[0],
        guide_markup() + '<details class="workflow-reference-gallery" data-guidance-source-examples>'
        '<summary>See examples of source documents and drawing sheets</summary>' + gallery[0] + '</details>')
    for slug in TOPICS:
        path = 'topics/' + slug + '/index.html'
        content = (baseline / path).read_text()
        nav = re.search(r'<nav class="topic-tasks".*?</nav>', content, re.S)
        if not nav:
            raise ValueError('Topic task navigation is missing: ' + slug)
        add(path, nav[0], nav[0] + topic_guidance(slug))
    lane = (baseline / LANE_ROUTE).read_text()
    tables = re.findall(r'<table class="btab">.*?</table>', lane, re.S)
    if len(tables) != 2:
        raise ValueError('Expected the two existing lane comparison tables')
    for number, table in enumerate(tables):
        changed = augment_lane_tables(table)
        if number == 0:
            changed = lane_decision() + changed
        add(LANE_ROUTE, table, changed)
    for match in re.finditer(r'<!-- studio-illustrations:start -->.*?<!-- studio-illustrations:end -->', lane, re.S):
        changed = compact_dimensioned_galleries(match[0])
        if changed != match[0]:
            add(LANE_ROUTE, match[0], changed)
    return patches


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path, help='Verified deployed artifact tree; read only')
    parser.add_argument('--patches', type=Path, help='Write bounded text replacements')
    parser.add_argument('--update-guide', action='store_true', help='Update the authored guide from shared markup')
    args = parser.parse_args()
    if args.update_guide:
        guide = ROOT / 'src/content/docs/guide/index.md'
        guide.write_text(guide_source(guide.read_text()))
    if args.baseline:
        if not args.patches:
            parser.error('--baseline requires --patches')
        patches = make_patches(args.baseline)
        args.patches.write_text(json.dumps(patches, ensure_ascii=False, indent=2) + '\n')
        print(f'Wrote {len(patches)} bounded replacements across {len({p["path"] for p in patches})} pages.')
    elif args.patches:
        parser.error('--patches requires --baseline')


if __name__ == '__main__':
    main()
