"""Publish the original illustration collection and place relevant examples in articles.

Illustrations supplement the publisher's content. They never replace an agency
sheet, official sign face, citation, or paragraph. Example dimensions are not
promoted to design requirements.
"""
from __future__ import annotations

import hashlib
import html
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/illustrations'
PUBLIC = ROOT / 'public'
START = '<!-- studio-illustrations:start -->'
END = '<!-- studio-illustrations:end -->'
MDX_START = '{/* studio-illustrations:start */}'
MDX_END = '{/* studio-illustrations:end */}'
SOURCE_NAMES = {
    'crosswalks': 'Crosswalks', 'accessibility': 'Walking and accessibility',
    'school-zones': 'School streets', 'bikeways': 'Bikeways', 'transit': 'Transit',
    'curb-parking-loading': 'Curb and parking', 'speed-and-calming': 'Traffic calming',
    'signals': 'Signals', 'striping-intersections': 'Street geometry and markings',
    'street-name-and-guide-signs': 'Wayfinding', 'temporary-traffic-control': 'Work zones',
    'rail-crossings': 'Rail crossings',
}
VIEW_NAMES = {'section': 'Section', 'plan': 'Plan', 'detail': 'Detail',
              'axonometric': 'Axonometric', 'perspective': 'Street view'}
TOPIC_PATTERNS = {
    'bikeways': r'\bbikeway|\bbicycle|\bbike\b|cycle.track|cycling|shared.use.path',
    'transit': r'\bbus\b|\btransit\b|\bbrt\b|boarding|busway',
    'crosswalks': r'crosswalk|pedestrian.crossing|refuge.island|safety.island|curb.extension|crossing.island|raised.crossing|sidewalk.extension',
    'accessibility': r'sidewalk|curb.ramp|accessib|pedestrian.access|pedestrian.route|detectable',
    'curb-parking-loading': r'parking|curb.paint|curb.color|curbside|loading|parklet|passenger.pick.up|passenger.drop.off',
    'speed-and-calming': r'traffic.calming|speed.hump|speed.table|speed.cushion|chicane|roundabout|traffic.circle|raised.intersection|raised.crosswalk|raised.crossing|diverter',
    'striping-intersections': r'lane.width|lane.reconfigur|road.diet|street.section|street.dimension|lane.allocation|street.geometry|street.design|intersection.design|turn.lane|lane.line|striping|(?:bikeway|bicycle).marking',
    'school-zones': r'school',
    'temporary-traffic-control': r'temporary.pedestrian|temporary.bikeway|pedestrian.detour|bicycle.detour|work.zone|work.area|worksite.traffic|\bwtcp\b',
}

# A topic is a navigation category, not proof that an image explains an article.
# The first matching rule below identifies the article's specific subject; every
# image expression in that rule is required. Combined subjects therefore stay
# combined (accessible parking cannot match ordinary parking plus a sidewalk).
# Unknown or unillustrated subjects intentionally receive no inline panel.
ARTICLE_SUBJECTS = (
    (r'accessible.parking', (r'accessible parking|parking access aisle',)),
    (r'(?:bicycle|bike).*(?:signal|detector|pushbutton)',
     (r'\b(?:bicycle|bike)\b', r'\b(?:signals?|detectors?|pushbuttons?)\b')),
    (r'accessible.pedestrian.signal|\baps\b', (r'accessible pedestrian signals?|\baps\b',)),
    (r'parking.*sign|sign.*parking', (r'parking', r'\bsigns?\b')),
    (r'(?:warning.sign|priority.loop|unit.cabinet|mast.arm)',
     (r'warning sign|priority loop|unit cabinet|mast arm',)),
    (r'parking.meter|parking.tee', (r'parking meter|parking tee',)),
    (r'motorcycle.parking', (r'motorcycle parking',)),
    (r'shared.mobility.parking', (r'shared mobility parking',)),
    (r'off.street.parking|parking.*(?:structure|garage)|compact.parking',
     (r'off street parking|parking structure|parking garage|compact parking',)),
    (r'(?:bicycle|bike).parking', (r'bicycle parking|bike parking|bicycle rack|bike corral',)),
    (r'(?:sidewalk|pathway|rail).*grade.crossing', (r'grade crossing',)),
    (r'bicycle.obstruction.marking', (r'bicycle obstruction marking',)),
    (r'marking.*\bstop\b|\bstop\b.*marking', (r'stop legend|stop pavement marking',)),
    (r'arrow.*(?:bike|bicycle)|(?:bike|bicycle).*arrow', (r'\b(?:bike|bicycle)\b', r'\barrow\b')),
    (r'\bslow.school.xing\b', (r'slow school xing',)),
    (r'contrast.striping', (r'contrast striping',)),
    (r'channelized.right.turn', (r'channelized right turn',)),
    (r'truck.apron', (r'truck apron',)),
    (r'roundabout|traffic.circle', (r'roundabout|traffic circle',)),
    (r'sidewalk.joint|curb.*joint|sidewalk.*replacement',
     (r'sidewalk joint|curb joint|sidewalk replacement',)),
    (r'(?:bus|boarding).*ramp|ramp.*(?:bus|boarding)', (r'\bbus\b|boarding', r'\bramp\b')),
    (r'(?:tree.well|planter).*bus.stop', (r'tree|planter', r'bus stop')),
    (r'(?:bikeway|bicycle|bike).*drainage', (r'bikeway|bicycle|bike', r'drainage|inlet')),
    (r'(?:temporary|work.zone|work.area|worksite|\bwtcp\b)',
     (r'temporary|work zone|work area|sidewalk bypass',)),
    (r'protected.intersection', (r'protected intersection|protected.*junction|protected.*corner',)),
    (r'parking.protected', (r'parking protected',)),
    (r'two.way.(?:cycle.track|bikeway)', (r'two way cycle track|two way.*bikeway|two way.*cycling',)),
    (r'buffered.(?:bike|bicycle)', (r'buffered bike|buffered bicycle|bicycle buffer',)),
    (r'raised.(?:bike|bicycle|cycle)', (r'raised bikeway|raised bike|raised.*track',)),
    (r'protected.(?:bike|bicycle)|separated.bikeway|class.iv|cycle.track',
     (r'protected|curb separated|bikeway separation|cycle track|raised bikeway',)),
    (r'bike.box|bicycle.box', (r'bike box|bicycle box',)),
    (r'two.stage.*turn', (r'two stage.*turn',)),
    (r'(?:bikeway|bicycle|bike).*driveway|driveway.*(?:bikeway|bicycle|bike)',
     (r'bikeway|bicycle|bike', r'driveway')),
    (r'(?:bikeway|bicycle|bike).*marking',
     (r'bikeway|bicycle|bike|bicycling', r'marking|pavement|lane line|bicycle buffer|plan buffered bike lane')),
    (r'boarding.island', (r'boarding island|transit boarding island',)),
    (r'bus.bulb', (r'bus bulb',)),
    (r'(?:bus|transit).stop|bus.boarding', (r'bus stop|transit stop|bus boarding|boarding island',)),
    (r'(?:bus|transit).lane.*marking', (r'bus priority lane|bus lane', r'\bplan\b|marking')),
    (r'(?:bus|transit).lane|busway', (r'bus lane|bus priority lane|transit lane',)),
    (r'detectable.warning|truncated.dome', (r'detectable warning|truncated dome',)),
    (r'curb.ramp|corner.ramp', (r'curb ramp|parallel ramp|perpendicular ramp|aligned ramps',)),
    (r'raised.cross(?:ing|walk)', (r'raised crossing|raised crosswalk',)),
    (r'speed.hump.*speed.cushion|speed.cushion.*speed.hump', (r'speed hump|speed cushion',)),
    (r'speed.hump', (r'speed hump',)),
    (r'speed.cushion', (r'speed cushion',)),
    (r'speed.table', (r'speed table',)),
    (r'chicane', (r'chicane',)),
    (r'diverter', (r'diverter|diagonal.*filter',)),
    (r'curb.extension|sidewalk.extension', (r'curb extension|sidewalk extension',)),
    (r'(?:pedestrian|crossing|refuge|safety).island|pedestrian.refuge|island.passageway',
     (r'pedestrian refuge|crossing refuge|refuge island|refuge opening|refuge connection',)),
    (r'high.visibility.crosswalk|continental.crosswalk', (r'high visibility crossing|continental crosswalk',)),
    (r'crosswalk|pedestrian.crossing', (r'crosswalk|pedestrian crossing|high visibility crossing|continuous crossing route',)),
    (r'daylighting|corner.visibility', (r'daylighting|corner visibility|crossing visibility',)),
    (r'angle.parking|angled.parking', (r'angled parking|degree.*parking',)),
    (r'parallel.parking', (r'parallel parking',)),
    (r'parklet', (r'parklet',)),
    (r'red.curb', (r'daylighting|curb extension|corner visibility',)),
    (r'curb.paint|curb.color', (r'daylighting|curb loading|curb extension',)),
    (r'passenger.*(?:drop.off|pick.up|loading)', (r'passenger loading|passenger pickup|passenger pick up',)),
    (r'loading|pick.up|drop.off', (r'loading|passenger pickup|pick up',)),
    (r'lane.width', (r'\bsection\b|rideable width|vehicle operating envelope|general lane',)),
    (r'lane.reconfigur|road.diet', (r'four lane to three lane|lane reallocation|parking reallocation|lane allocation',)),
    (r'turn.lane|turn.pocket', (r'turn lane|turn pocket|intersection lane use',)),
    (r'lane.line|intersection.striping|striping.treatment', (r'lane line|intersection lane use|directional arrow',)),
    (r'shared.use.path|bicycle.boulevard|neighborhood.greenway',
     (r'shared use path|shared path|bicycle boulevard|neighborhood greenway',)),
    (r'school', (r'school',)),
    (r'sidewalk|pedestrian.route|pedestrian.access|accessibility',
     (r'sidewalk|clear.*route|curb ramp|accessible crossing',)),
    (r'\bbikeway|\bbicycle|\bbike\b|cycling', (r'bikeway|bicycle|bike|cycle track|cycling',)),
    (r'\btransit\b', (r'transit|bus|boarding',)),
    (r'parking', (r'parallel parking|angled parking|parking stall|parking reallocation',)),
    (r'traffic.calming', (r'speed hump|speed table|speed cushion|chicane|diverter|raised crossing',)),
    (r'street.section|street.dimension', (r'^section\b',)),
    (r'street.geometry|street.design|lane.allocation',
     (r'^section\b|intersection lane use|turn pocket',)),
)

# Some legacy filenames embed their manual's name in the final slug as well as
# the parent folder. An administrative/legal title still is not a design topic.
NON_DESIGN_SUBJECT = re.compile(
    r'\b(?:rights?|liability|municipal code|statutes?|records|real property|'
    r'acquisition|relinquishment|final acceptance|plan review|checklist|'
    r'wind speed|mast arm loading)\b|\bpages?\s+\d', re.I)


def load_collection():
    from illustration_bundles import restore
    restore(kind='rendered')
    rows = []
    for family in ('banners', 'sections', 'plans', 'details'):
        path = DATA / (family + '.json')
        payload = json.loads(path.read_text())
        if isinstance(payload, dict):
            payload = payload.get('images', payload.get('items', []))
        rows.extend(payload)
    assert len(rows) == 500, f'Expected 500 distinct illustrations, found {len(rows)}'
    ids, images = set(), set()
    for row in rows:
        assert row['id'] not in ids, f'Duplicate illustration ID: {row["id"]}'
        ids.add(row['id'])
        for field in ('title', 'description', 'alt', 'category', 'view', 'src', 'thumb'):
            assert isinstance(row.get(field), str) and row[field].strip(), (row['id'], field)
        assert row['view'] in VIEW_NAMES, (row['id'], row['view'])
        assert row.get('concept') is True, row['id']
        assert row.get('width', 0) > 0 and row.get('height', 0) > 0, row['id']
        assert row.get('topics') and set(row['topics']) <= set(SOURCE_NAMES), row['id']
        for field in ('src', 'thumb'):
            assert row[field].startswith('/illustrations/'), (row['id'], field)
            assert (PUBLIC / row[field].lstrip('/')).is_file(), row[field]
        digest = hashlib.sha256((PUBLIC / row['src'].lstrip('/')).read_bytes()).hexdigest()
        assert digest not in images, f'Duplicate image bytes: {row["id"]}'
        images.add(digest)
        row['sha256'] = digest
        row['bytes'] = (PUBLIC / row['src'].lstrip('/')).stat().st_size
        row.setdefault('credit', 'Original composition using the supplied F&P street assets and their multiview supplements.')
        row['keywords'] = list(dict.fromkeys(row.get('keywords', [])))
        row['source_urls'] = [s for s in row.get('source_urls', []) if s.startswith('https://')]
    return rows


def attrs(value):
    return html.escape(str(value), quote=True)


def card(row, compact=False):
    cls = 'studio-visual-card' + (' studio-visual-card-compact' if compact else '')
    return (f'<figure class="{cls}" data-illustration-id="{attrs(row["id"])}">'
            f'<a class="studio-visual-image" href="{attrs(row["src"])}" data-illustration-open="{attrs(row["id"])}" '
            f'aria-label="Open illustration: {attrs(row["title"])}">'
            f'<img src="{attrs(row["thumb"])}" srcset="{attrs(row["thumb"])} 480w, {attrs(row["src"])} {row["width"]}w" '
            'sizes="(max-width: 640px) 92vw, (max-width: 1100px) 45vw, 600px" '
            f'data-full-src="{attrs(row["src"])}" '
            f'width="{row["width"]}" height="{row["height"]}" alt="{attrs(row["alt"])}" loading="lazy" decoding="async" /></a>'
            f'<figcaption><span class="studio-visual-kind">{VIEW_NAMES[row["view"]]}</span>'
            f'<strong>{html.escape(row["title"])}</strong>'
            + ('' if compact else f'<p>{html.escape(row["description"])}</p>')
            + f'<a href="/illustrations/?image={quote(row["id"])}" data-illustration-open="{attrs(row["id"])}">View illustration</a>'
            '</figcaption></figure>')


def strip_previous(text):
    for start, end in ((START, END), (MDX_START, MDX_END)):
        text = re.sub(re.escape(start) + r'.*?' + re.escape(end) + r'\s*', '', text, flags=re.S)
    return text


def page_identity(path, root):
    route = str(path.relative_to(root)).rsplit('.', 1)[0]
    route = re.sub(r'(^|/)index$', '', route).strip('/')
    text = strip_previous(path.read_text())
    title_match = re.search(r'^title:\s*["\']?(.*?)["\']?\s*$', text, re.M)
    title = title_match[1] if title_match else route.split('/')[-1].replace('-', ' ')
    # The title controls relevance. Navigation and long manual prose must not
    # make every page appear to be about every topic.
    return route, text, html.unescape(title)


def normalized(value):
    return re.sub(r'[^a-z0-9]+', ' ', html.unescape(str(value)).lower()).strip()


def page_subject(route, title):
    # Parent folders describe the source collection, not the individual page.
    # For example, boe/street-design/... also contains property-law chapters.
    return normalized(title + ' ' + route.rsplit('/', 1)[-1])


def image_subject(row):
    # Descriptions may mention neighboring treatments. Eligibility uses the
    # depicted subject named in the title, recipe ID, and specific keywords.
    generic = {normalized(k) for k in SOURCE_NAMES} | {normalized(v) for v in SOURCE_NAMES.values()}
    keywords = [k for k in row['keywords'] if normalized(k) not in generic]
    return normalized(' '.join([row['id'], row['title'], *keywords]))


def overview_page(route):
    return (route == 'topics' or route.startswith(('topics/', 'guides/'))
            or route in {
                'transit', 'markings', 'boe/street-design',
                'ladot/marked-crosswalks', 'ladot/parking', 'ladot/mpp-531',
                'ladot/supplemental-street-design-guide', 'ladot/plan-reference',
                'ladot/work-zone-standard-plans', 'caltrans/standard-plans-2026',
            }
            or route.endswith('/standard-plans'))


def topic_match(route, title):
    if route.startswith(('signs/', 'cad/', 'map/', 'illustrations/', 'sources', 'keywords', 'search')):
        return []
    if '/cad' in route or route in ('cad', 'map', 'signs', '404', 'guide', 'tools'):
        return []
    if route.startswith('topics/') and route.split('/')[-1] in SOURCE_NAMES:
        return [route.split('/')[-1]]
    explicit = {
        'bulletins/lane-widths': ['striping-intersections', 'bikeways', 'transit'],
        'bulletins/bikeway-design-comparison': ['bikeways'],
        'guides/nacto-urban-street': ['striping-intersections', 'crosswalks', 'accessibility'],
        'guides/nacto-urban-bikeway': ['bikeways'],
        'guides/nacto-transit-street': ['transit'],
        'ladot/curb-paint': ['curb-parking-loading', 'crosswalks'],
        'transit': ['transit'], 'markings': ['striping-intersections'],
        'topics': list(TOPIC_PATTERNS),
    }
    if route in explicit:
        return explicit[route]
    haystack = page_subject(route, title)
    return [topic for topic, pattern in TOPIC_PATTERNS.items() if re.search(pattern, haystack)]


def eligible_candidates(rows, route, title, topics):
    candidates = [r for r in rows if set(r['topics']) & set(topics)
                  and not r['id'].startswith('banner-')]
    if overview_page(route):
        return candidates
    subject = page_subject(route, title)
    if NON_DESIGN_SUBJECT.search(subject):
        return []
    # Give a readable article title priority over inherited words in a legacy
    # final slug (e.g. parking-standards-s-470-1, titled Street Dimensions).
    for article_subject in (normalized(title), subject):
        for article_pattern, image_patterns in ARTICLE_SUBJECTS:
            if not re.search(article_pattern, article_subject):
                continue
            candidates = [r for r in candidates
                          if all(re.search(pattern, image_subject(r)) for pattern in image_patterns)]
            if re.search(r'no bike lane|no bicycle lane', subject):
                candidates = [r for r in candidates
                              if not re.search(r'\bbikeway|\bbicycle|\bbike\b|shared temporary route', image_subject(r))]
            elif re.search(r'corner ramp replacement|curb and gutter replacement', subject):
                candidates = [r for r in candidates if re.search(r'walk|pedestrian', image_subject(r))]
            return candidates
    return []


def score(row, route, title, topics, usage=None):
    shared = set(topics) & set(row['topics'])
    if not shared:
        return -1000
    haystack = page_subject(route, title)
    value = 5 * len(shared)
    for keyword in row['keywords']:
        key = normalized(keyword)
        if len(key) > 3 and key in haystack:
            value += 3 + min(len(key.split()), 4)
    for word in re.findall(r'[a-z]{5,}', row['title'].lower()):
        if word not in ('example', 'street', 'design', 'concept') and word in haystack:
            value += 1.5
    if row['id'] == 'section-street-section-60ft' and route == 'bulletins/lane-widths':
        value += 100
    return value


def select_images(rows, route, title, topics, usage):
    # Eligibility precedes ranking and view diversity. Neither a fresh image nor
    # a different view may introduce a treatment that the article is not about.
    candidates = eligible_candidates(rows, route, title, topics)
    if not candidates:
        return []
    # Reuse breaks equal relevance scores; it never demotes a more relevant
    # illustration merely because that illustration has already been shown.
    ranked = sorted(candidates, key=lambda r: (-score(r, route, title, topics), usage[r['id']], r['id']))
    limit = 4 if route.startswith(('topics/', 'guides/')) or route in ('topics', 'transit') else 2
    selected, used_views = [], set()
    target_views = min(limit, len({r['view'] for r in candidates}))
    for row in ranked:
        if len(selected) >= limit:
            break
        if row['view'] in used_views and len(used_views) < target_views:
            continue
        selected.append(row)
        used_views.add(row['view'])
    if len(selected) < limit:
        selected += [r for r in ranked if r not in selected][:limit-len(selected)]
    if route == 'topics/bikeways':
        street_view = next(r for r in rows if r['id'] == 'banner-protected-bikeway-street-view')
        selected = [street_view] + selected[:2]
    return selected


def collection_page(root, rows, revision):
    categories = sorted(set(r['category'] for r in rows))
    options = ''.join(f'<option value="{attrs(c)}">{html.escape(c)}</option>' for c in categories)
    views = ''.join(f'<option value="{k}">{v}</option>' for k, v in VIEW_NAMES.items())
    # Lead with an intentionally mixed selection, not a block of similar views.
    by_view = {v: [r for r in rows if r['view'] == v] for v in VIEW_NAMES}
    featured = []
    for i in range(10):
        for view in ('section', 'plan', 'detail', 'axonometric', 'perspective'):
            if i < len(by_view[view]):
                featured.append(by_view[view][i])
    featured = featured[:24]
    page = root / 'illustrations/index.md'
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text('''---
title: Street design, illustrated.
description: Explore 500 original street sections, plan views and detail illustrations. Find the image that explains your design question.
template: splash
---

<div class="studio-visual-library" data-illustration-gallery data-manifest="/data/design-illustrations.json?v=''' + revision + '''">
<div class="studio-visual-intro"><p class="studio-visual-eyebrow">500 original illustrations</p><p>See how the street fits together. Explore lane allocations, crossing treatments, bikeways, transit stops and the details between them.</p></div>
<form class="studio-visual-filters" role="search" aria-label="Filter design illustrations">
<label class="studio-visual-query">Find an illustration<input type="search" name="q" placeholder="Try door buffer, curb extension or bus stop" autocomplete="off" /></label>
<label>Design topic<select name="category"><option value="">All topics</option>''' + options + '''</select></label>
<label>View<select name="view"><option value="">All views</option>''' + views + '''</select></label>
<button type="reset">Clear filters</button>
</form>
<div class="studio-visual-results"><p data-illustration-count role="status" aria-live="polite">500 illustrations</p><button type="button" data-clear-topic hidden></button></div>
<div class="studio-visual-grid" data-illustration-grid>''' + ''.join(card(r) for r in featured) + '''</div>
<div class="studio-visual-empty" data-illustration-empty hidden><h2>No matching illustrations</h2><p>Try a broader word or clear the filters.</p><button type="button" data-reset-illustrations>Clear filters</button></div>
<nav class="studio-visual-pages" aria-label="Illustration pages"><button type="button" data-visual-prev disabled>Previous</button><span data-visual-page>Page 1</span><button type="button" data-visual-next>Next</button></nav>
<p class="studio-visual-status" data-visual-status role="status" aria-live="polite"></p>
<aside class="studio-visual-note"><strong>Original concept illustrations</strong><p>Dimensions show the example illustrated. Use the linked agency guidance for project requirements. Official sheets and source figures remain in their reference pages.</p><p>Compositions use the supplied F&amp;P street assets and their multiview supplements. NACTO references inform the design explanations.</p></aside>
</div>
''')


def home_banner(root, rows):
    path = root / 'index.mdx'
    if not path.exists():
        path = root / 'index.md'
    if not path.exists():
        return
    text = strip_previous(path.read_text())
    banner = next(r for r in rows if r['id'] == 'banner-complete-street-overview')
    start, end = (MDX_START, MDX_END) if path.suffix == '.mdx' else (START, END)
    block = (start + '<a class="studio-visual-home" href="/illustrations/" '
             'aria-label="Explore 500 original street design illustrations">'
             f'<img src="{banner["src"]}" width="{banner["width"]}" height="{banner["height"]}" '
             f'alt="{attrs(banner["alt"])}" decoding="async" loading="eager" />'
             '<span class="studio-visual-home-copy"><strong>500 design illustrations</strong>'
             '<span>Explore the library <span aria-hidden="true">&rarr;</span></span></span>'
             '</a>' + end)
    # The image belongs in the existing intro, not in a second full-height hero.
    # Keep the original copy outside the markers so reruns restore it unchanged.
    intro = re.search(r'(<div class="studio-intro">.*?)(</div>)', text, re.S)
    if intro:
        text = text[:intro.start()] + intro[1] + block + intro[2] + text[intro.end():]
    else:
        text += '\n\n' + block + '\n'
    path.write_text(text)


def library_launcher(rows):
    banner = next(r for r in rows if r['id'] == 'banner-complete-street-overview')
    return (START + '\n<aside class="studio-visual-launcher" aria-label="Design illustrations">'
            '<a href="/illustrations/">'
            f'<img src="{banner["thumb"]}" width="480" height="200" alt="" loading="lazy" decoding="async" />'
            '<span><strong>Explore 500 design illustrations</strong>'
            '<span>Street sections, plans and details <span aria-hidden="true">&rarr;</span></span></span>'
            '</a></aside>\n' + END)


def build(root):
    root = Path(root)
    rows = load_collection()
    usage, placements = Counter(), []
    # Feature precise flagships early, then distribute specific variants.
    pages = list(root.rglob('*.md')) + list(root.rglob('*.mdx'))
    pages.sort(key=lambda p: (0 if '/bulletins/' in str(p) else 1, str(p)))
    for path in pages:
        route, text, title = page_identity(path, root)
        if not route or route == 'illustrations' or route.startswith('illustrations/'):
            continue
        # A repeated integration pass must also remove a previous panel when a
        # page no longer has an eligible image. Skipping it would retain the old
        # unrelated panel even though the new manifest correctly omits it.
        if START in path.read_text() or MDX_START in path.read_text():
            path.write_text(text)
        if route == 'topics':
            # This directory is already a compact overview. Its launcher opens
            # the collection without repeating a four-image article panel.
            path.write_text(text.rstrip() + '\n\n' + library_launcher(rows) + '\n')
            continue
        topics = topic_match(route, title)
        if not topics:
            continue
        selected = select_images(rows, route, title, topics, usage)
        if not selected:
            continue
        for row in selected:
            usage[row['id']] += 1
        topic = topics[0]
        start, end = (MDX_START, MDX_END) if path.suffix == '.mdx' else (START, END)
        block = (start + '\n<section class="studio-visual-related" aria-labelledby="design-illustrations" data-pagefind-ignore>'
                 '<div class="studio-visual-section-heading"><div><p class="studio-visual-eyebrow">Explore the design</p>'
                 '<h2 id="design-illustrations">Concept illustrations</h2></div>'
                 f'<a href="/illustrations/?topic={quote(topic)}">All {html.escape(SOURCE_NAMES[topic].lower())} illustrations</a></div>'
                 '<p class="studio-visual-context">Original examples to explain the street. Dimensions apply to the illustration; project requirements come from the cited guidance.</p>'
                 '<div class="studio-visual-grid studio-visual-inline">' + ''.join(card(r, True) for r in selected)
                 + '</div></section>\n' + end)
        # Append outside source passages and agency sheet controls.
        path.write_text(text.rstrip() + '\n\n' + block + '\n')
        placements.append({'page': '/' + route + '/', 'topics': topics, 'images': [r['id'] for r in selected]})
    for row in rows:
        row['placements'] = [p['page'] for p in placements if row['id'] in p['images']]
    data = {'version': 1, 'count': len(rows), 'topics': SOURCE_NAMES, 'views': VIEW_NAMES, 'images': rows}
    encoded = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    revision = hashlib.sha256(encoded.encode()).hexdigest()[:12]
    (PUBLIC / 'data').mkdir(exist_ok=True)
    (PUBLIC / 'data/design-illustrations.json').write_text(encoded + '\n')
    collection_page(root, rows, revision)
    home_banner(root, rows)
    stats = {'count': len(rows), 'article_pages': len(placements), 'inline_placements': sum(usage.values()),
             'unique_inline_images': len(usage), 'full_image_bytes': sum(r['bytes'] for r in rows),
             'categories': dict(Counter(r['category'] for r in rows)), 'views': dict(Counter(r['view'] for r in rows)),
             'placements': placements, 'revision': revision}
    report = ROOT / 'artifacts/illustrations/integration.json'
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(stats, indent=2) + '\n')
    print(f'Original illustrations: {len(rows)} images; {len(placements)} reference pages; {sum(usage.values())} inline placements')
    return stats


if __name__ == '__main__':
    import sys
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / '.standards/docs')
