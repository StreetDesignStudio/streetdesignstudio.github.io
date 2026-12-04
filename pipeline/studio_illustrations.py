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
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote, urlsplit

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
              'elevation': 'Elevation', 'plan / section': 'Plan and section'}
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
    from illustrations_build import prepare_artwork
    prepare_artwork()
    from illustration_curation import active_rows
    rows = active_rows()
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
        row['src_url'] = row['src'] + '?v=' + digest[:12]
        thumb_digest = hashlib.sha256((PUBLIC / row['thumb'].lstrip('/')).read_bytes()).hexdigest()
        row['thumb_url'] = row['thumb'] + '?v=' + thumb_digest[:12]
        row.setdefault('credit', 'Original composition using the supplied F&P street assets and their multiview supplements.')
        row['keywords'] = list(dict.fromkeys(row.get('keywords', [])))
        row['source_urls'] = [s for s in row.get('source_urls', []) if s.startswith('https://')]
    return rows


def attrs(value):
    return html.escape(str(value), quote=True)


def strip_previous(text):
    for start, end in ((START, END), (MDX_START, MDX_END)):
        # Remove exactly the whitespace inserted by marked(), preserving the
        # source's own paragraph and heading boundaries on repeat builds.
        text = re.sub(r'\n\n' + re.escape(start) + r'.*?' + re.escape(end) + r'\n\n', '', text, flags=re.S)
        # Preserve blank lines: adjacent Markdown headings must remain headings.
        text = re.sub(re.escape(start) + r'.*?' + re.escape(end), '', text, flags=re.S)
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


def asset_url(row, field):
    return row.get(field + '_url', row[field])


def figure_readable_notes(row):
    """Expose diagram labels as real text, independently of rendered pixel size.

    A 1600-pixel plate may fit a phone, but its 20-pixel callouts cannot.
    Dimension rules retain their source status; annotations retain the text
    attached to the actual numbered marker in the illustration renderer.
    """
    entries=[]
    rules=row.get('dimension_rules') or []
    if isinstance(rules,list):
        for item in rules:
            if not isinstance(item,dict) or not item.get('label'):
                continue
            label=html.escape(str(item['label']))
            status=html.escape(str(item.get('status','illustrated')))
            entries.append(f'<li><strong>{label}</strong> <span>({status})</span></li>')
    if not entries:
        for note in row.get('annotations') or []:
            if not isinstance(note,dict) or not note.get('text'):
                continue
            title=html.escape(str(note.get('title','Figure callout')))
            body=html.escape(str(note['text']))
            number=html.escape(str(note.get('number','')))
            entries.append(f'<li><strong>{number} {title}</strong> — {body}</li>')
    # Retained cross-section plates have real, ordered physical allocations
    # even when they do not have source-text dimension_rules. Present these
    # widths as selectable text, so shrinking the raster is not information loss.
    bands=(row.get('dimensions') or {}).get('bands') or []
    if not entries and bands:
        total=float((row.get('dimensions') or {}).get('total_ft',0))
        actual=sum(float(b['width_ft']) for b in bands)
        if abs(total-actual)>0.01:
            raise ValueError('Section band widths do not sum to total: '+row['id'])
        entries=[f'<li><strong>Overall allocation shown: {total:g} ft</strong> <span>(illustrative, not a minimum)</span></li>']
        for band in bands:
            amount=float(band['width_ft'])
            name=html.escape(str(band['label']))
            entries.append(f'<li><strong>{amount:g} ft {name}</strong></li>')
    # Publisher-anchored signal and marking diagrams carry their numerical
    # relationships in measurements, even without separate dimension_rules.
    # Make the actual recorded labels accessible beside the source image.
    measurements=(row.get('dimensions') or {}).get('measurements') or []
    seen={str(rule.get('label','')).strip().casefold()
          for rule in rules if isinstance(rule,dict)}
    for measure in measurements:
        if not isinstance(measure,dict) or not measure.get('label'):
            continue
        label_raw=str(measure['label']).strip()
        if label_raw.casefold() in seen:
            continue
        seen.add(label_raw.casefold())
        label=html.escape(label_raw)
        statuses=measure.get('statuses') or []
        status=(', '.join(str(s) for s in statuses) if statuses else
                'illustrated value; check source conditions')
        sources=measure.get('source_ids') or []
        cite=(' · source '+', '.join(html.escape(str(x)) for x in sources)
              if sources else '')
        entries.append(f'<li><strong>{label}</strong> '
                       f'<span>({html.escape(status)}{cite})</span></li>')
    if not entries:
        return ''
    title=('Dimensions and their status' if rules else
           'Numbered figure notes' if row.get('annotations') else
           'Facility widths from left to right' if bands else
           'Diagram dimensions and rule status')
    return ('<details class="studio-figure-readable">'
            f'<summary>Read {html.escape(title).lower()} as text</summary>'
            f'<ol>{"".join(entries)}</ol></details>')


def card(row, compact=False, hidden=False):
    full, thumb = asset_url(row, 'src'), asset_url(row, 'thumb')
    source = row.get('source_urls', [''])[0]
    source_label = html.escape(row.get('source_label', 'Official source'))
    citation = (' · <a href="'+attrs(source)+'">'+source_label+'</a>') if source else ''
    vector = (' · <a href="'+attrs(row['vector'])+'" download>Download SVG</a>') if row.get('vector') else ''
    enlarge = (' · <a href="'+attrs(full)+'" data-illustration-open="'+attrs(row['id'])+'">Enlarge diagram</a>')
    qualifier = 'Dimensioned explanation' if row.get('dimensioned') else 'Illustrative example'
    readable = figure_readable_notes(row)
    return (f'<figure class="studio-inline-figure" id="illustration-{attrs(row["id"])}" '
            f'data-illustration-id="{attrs(row["id"])}"' + (' hidden' if hidden else '') + '>'
            f'<a class="studio-visual-image" href="{attrs(full)}" data-illustration-open="{attrs(row["id"])}" '
            f'aria-label="Enlarge: {attrs(row["title"])}">'
            f'<img src="{attrs(thumb)}" srcset="{attrs(thumb)} 480w, {attrs(full)} {row["width"]}w" '
            'sizes="(max-width: 640px) 94vw, (max-width: 1120px) 86vw, (max-width: 1680px) 1100px, 1480px" '
            f'data-full-src="{attrs(full)}" width="{row["width"]}" height="{row["height"]}" '
            f'alt="{attrs(row["alt"])}" loading="lazy" decoding="async" /></a>'
            f'<figcaption><strong>{html.escape(row["title"])}</strong>'
            f'<p>{html.escape(row["description"])}</p>'
            + readable +
            '<span class="studio-figure-caption-meta">'+qualifier+' · '
            + VIEW_NAMES[row['view']] + enlarge + citation + vector + '</span></figcaption></figure>')


def plain(value):
    value = re.sub(r'<[^>]*>', ' ', value)
    value = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', value)
    return html.unescape(re.sub(r'\s+', ' ', value)).strip()


def recipe_metadata(row):
    """Named renderers store their metadata on the figure itself."""
    recipe = row.get('recipe')
    if recipe is None or isinstance(recipe, str):
        return {}
    if not isinstance(recipe, dict):
        raise ValueError(f'Unexpected illustration recipe on {row.get("id", "unknown figure")}: {type(recipe).__name__}')
    return recipe


def family_key(row):
    value = (row.get('family_label') or row.get('family') or recipe_metadata(row).get('family')
             or (row.get('keywords') or [row['title']])[0])
    value = re.sub(r'^(?:axo|section|plan)-', '', value)
    return normalized(value)


FAMILY_LABELS = {
    'parking protected bike': 'Parking-protected bikeways',
    'parking protected bikeway': 'Parking-protected bikeways',
    'boarding island': 'Transit boarding islands', 'transit boarding island': 'Transit boarding islands',
    'boarding': 'Transit boarding islands', 'boarding access': 'Boarding access',
    'curb loading': 'Loading zones', 'loading': 'Loading zones',
    'curb extension': 'Curb extensions', 'curb extensions': 'Curb extensions',
    'pedestrian refuge': 'Pedestrian refuge islands', 'refuges': 'Pedestrian refuge islands',
    'two way cycle track': 'Two-way cycle tracks',
    'buffered bike lane': 'Buffered bike lanes', 'neighborhood greenway': 'Neighborhood greenways',
    'school frontage': 'School frontages', 'sidewalk zones': 'Sidewalk zones',
    'daylighting': 'Crosswalk visibility', 'corner visibility': 'Corner visibility',
    'make every foot work': 'A 60-foot street allocation',
    'measure the space people can ride': 'Usable bicycle operating space',
    'rideable': 'Usable bicycle operating space', 'passing': 'Bicycle passing space',
    'doors': 'Door opening and access space', 'profiles': 'Vertical traffic calming',
    'marking meaning': 'Marking patterns and meaning', 'vehicles': 'Vehicle operating space',
    'pinchpoints': 'Pedestrian pinch points', 'waiting': 'Pedestrian waiting space',
    'transitions': 'Bikeway transitions', 'side streets': 'Side street crossings',
    'drainage': 'Bikeway drainage', 'rack access': 'Bicycle rack access',
    'bikeparking': 'Bicycle parking', 'furniture': 'Sidewalk furniture',
    'separation': 'Bikeway separation', 'planting': 'Planting and pedestrian clearance',
    'maintenance': 'Bikeway maintenance access', 'frontage': 'Frontage access',
}


def family_label(row):
    key = family_key(row)
    return FAMILY_LABELS.get(key, key[:1].upper() + key[1:])


def home_topic(row):
    key = family_key(row)
    rules = (
        (r'temporary|work zone', 'temporary-traffic-control'),
        (r'school', 'school-zones'), (r'rail', 'rail-crossings'),
        (r'transit|boarding|bus|stop amenities', 'transit'),
        (r'crossing|crosswalk|refuge|curb extension|daylighting|corner visibility', 'crosswalks'),
        (r'calm|hump|cushion|chicane|diverter|profile', 'speed-and-calming'),
        (r'lane allocation|lane use|turn lane|turn pocket|one way allocation|vehicle|marking meaning|four lane', 'striping-intersections'),
        (r'signal|waiting', 'signals'),
        (r'loading|passenger|parking reallocation|curbside public|door|parklet', 'curb-parking-loading'),
        (r'bike|bicycle|cycle|rideable|passing|greenway|rack|separation|drainage', 'bikeways'),
        (r'sidewalk|walking|frontage|pedestrian|planting|furniture|path|trail|promenade|pinchpoint|ramp|public realm', 'accessibility'),
    )
    for pattern, topic in rules:
        if re.search(pattern, key):
            return topic
    return row['topics'][0]


def marked(path, block):
    start, end = (MDX_START, MDX_END) if path.suffix == '.mdx' else (START, END)
    return '\n\n' + start + '\n' + block + '\n' + end + '\n\n'


def comparison(rows, group_id):
    dimensioned = all(row.get('dimensioned') for row in rows)
    options = ''.join(f'<option value="{attrs(row["id"])}">{html.escape(row["title"])}</option>' for row in rows)
    control = (f'<label class="studio-comparison-picker">Explore examples<select data-illustration-select '
               f'aria-controls="{attrs(group_id)}-figures">{options}</select></label>') if len(rows) > 1 and not dimensioned else ''
    # Distinct dimensioned details stay visible and can be linked individually.
    # A short index makes a cluster beside a source table easy to navigate.
    index = ''
    if dimensioned and len(rows) >= 3:
        links = ''.join(f'<li><a href="#illustration-{attrs(row["id"])}">'
                        f'{html.escape(row["title"])}</a></li>' for row in rows)
        index = ('<nav class="note-box studio-figure-index" aria-label="Dimensioned figures in this section">'
                 f'<strong>{len(rows)} dimensioned figures in this section</strong><ul>{links}</ul></nav>')
    grouping = ' data-illustration-group' if control else ''
    return (f'<div class="studio-inline-comparison" id="{attrs(group_id)}"{grouping}>'
            + index + control + f'<div id="{attrs(group_id)}-figures" class="studio-comparison-figures">'
            + ''.join(card(row) for row in rows) + '</div></div>')


def section_bounds(text, position):
    headings = list(re.finditer(r'^#{2,6}\s+[^\n]+$|<h[2-6]\b[^>]*>.*?</h[2-6]>', text, re.M))
    before = [m.start() for m in headings if m.start() <= position]
    after = [m.start() for m in headings if m.start() > position]
    return (before[-1] if before else 0, after[0] if after else len(text))


def existing_figure(text, start, end):
    passage = text[start:end]
    return bool(re.search(r'<(?:figure|img)\b|!\[[^]]*\]\(', passage, re.I)
                or re.search(r'\bFigures?\s+\d', plain(passage), re.I))


def safe_boundary(text, endpoint):
    """Lift a paragraph boundary out of lists, tables and source provision boxes."""
    tokens = list(re.finditer(r'<(/?)([a-z][a-z0-9]*)\b[^>]*>', text, re.I))
    stack = []
    void = {'img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'base', 'embed'}
    for token in tokens:
        if token.start() >= endpoint:
            break
        tag = token[2].lower()
        if token[1]:
            if tag in stack:
                stack = stack[:len(stack) - 1 - stack[::-1].index(tag)]
        elif tag not in void and not token[0].endswith('/>'):
            stack.append(tag)
    # Explanations must remain outside official Standard/Guidance/Support
    # containers, and must not split tables, list items, or links. Imported
    # source notes may be collapsed; their explanatory figures remain visible.
    if not stack:
        return endpoint
    keep = {'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'div', 'p', 'a', 'summary', 'details'}
    protected = [i for i, tag in enumerate(stack) if tag in keep]
    if not protected:
        return endpoint
    target_depth = min(protected)
    for token in tokens:
        if token.start() < endpoint:
            continue
        tag = token[2].lower()
        if token[1] and tag in stack:
            stack = stack[:len(stack) - 1 - stack[::-1].index(tag)]
            if len(stack) <= target_depth:
                return token.end()
        elif not token[1] and tag not in void and not token[0].endswith('/>'):
            stack.append(tag)
    return None


def explicit_targets(row):
    values = row.get('source_placements', row.get('target_placements', []))
    if not values and row.get('source_page'):
        values = [{'page': row['source_page'], 'anchor': row.get('source_anchor', ''),
                   'match': row.get('source_match', '')}]
    targets = [({'page': value} if isinstance(value, str) else dict(value)) for value in values]
    # Reviewed measurement plates can explain a distinct relation beside a
    # publisher figure. The exact source phrase still controls placement.
    if row.get('dimensioned') and row.get('source_clause'):
        for target in targets:target['supplement'] = True
    return targets


def target_bounds(text, target):
    anchor = target.get('anchor') or urlsplit(target['page']).fragment
    start, end = 0, len(text)
    if anchor:
        hit = re.search(r'\bid=["\']' + re.escape(anchor) + r'["\']', text)
        if not hit:
            # Starlight removes punctuation from authored headings. A numbered
            # section such as "(Section 5.3)" therefore ends in "section-53".
            heading = next((m for m in re.finditer(r'^#{2,6}[ \t]+([^\n]+)$', text, re.M)
                            if re.sub(r'[^\w\s-]', '', plain(m[1]).lower()).replace(' ', '-') == anchor), None)
            return section_bounds(text, heading.start()) if heading else None
        if re.fullmatch(r'p\d+', anchor):
            # Imported publication pages contain their own H4/H5 headings.
            # Their stable page anchor owns all of those subsections, ending
            # at the next page, rather than ending at the first inner heading.
            start = hit.start()
            following = re.search(r'<span\b[^>]*\bid=["\']p\d+["\']', text[hit.end():])
            end = hit.end() + following.start() if following else len(text)
        else:
            start, end = section_bounds(text, hit.start())
            tag_start = text.rfind('<', 0, hit.start())
            anchor_tag = text[tag_start:text.find('>', hit.end())+1] if tag_start >= 0 else ''
            following = re.search(r'^#{2,6}\s+[^\n]+|<h[2-6]\b[^>]*>.*?</h[2-6]>', text[hit.end():], re.M | re.S)
            # Section marker spans precede their heading in both Markdown and
            # built HTML. A paragraph ID already belongs to its own section.
            if re.match(r'<span\b', anchor_tag) and following and following.start() < 240:
                start, end = section_bounds(text, hit.end() + following.start())
    return start, end


def markdown_source_target(section, phrase):
    """Keep diagrams outside the Markdown table, list or paragraph supplying a clause."""
    # Keep original offsets, but never place a diagram using a code example,
    # comment or deleted source clause.
    ignored = (r'^ {0,3}(?P<fence>`{3,}|~{3,})[^\n]*\n.*?(?:^ {0,3}(?P=fence)[ \t]*$|\Z)'
               r'|<!--.*?-->|<(?P<tag>pre|code|del)\b[^>]*>.*?</(?P=tag)>|~~[^\n]+?~~')
    visible = re.sub(ignored, lambda m: re.sub(r'[^\n]', ' ', m[0]), section, flags=re.M | re.S | re.I)
    # GFM headers and delimiter rows must have the same number of cells.
    # An escaped pipe is literal cell content. Extra body cells are not rendered.
    row = r'(?! {0,3}(?:#{1,6}[ \t]|[<>]|`{3,}|~{3,}))(?=[^\n]*\|)[^\n]+'
    table = rf'^{row}\n[ \t:|\-]+$(?:\n{row})*'
    matches = []

    def hide_table(group):
        rows = []
        for line in group[0].splitlines():
            cells = re.split(r'(?<!\\)\|', line.strip())
            if cells[0] == '':
                cells = cells[1:]
            if cells and cells[-1] == '':
                cells.pop()
            rows.append(cells)
        header, divider, *body = rows
        if (not header or len(header) != len(divider)
                or not all(re.fullmatch(r':?-+:?', cell.strip()) for cell in divider)):
            return group[0]
        if phrase and any(f' {phrase} ' in f' {normalized(plain(cell))} '
                          for cells in [header, *body] for cell in cells[:len(header)]):
            matches.append(group.span())
        # Exclude table markup from the prose fallback, which could otherwise
        # join text across cells in a table written without outer pipes.
        return re.sub(r'[^\n]', ' ', group[0])

    visible = re.sub(table, hide_table, visible, flags=re.M)
    bullet = r'(?:[-+*]|\d{1,9}[.)])[ \t]+'
    first = rf'^ {{0,3}}{bullet}'
    # Directly listed and indented continuation lines can follow a blank line.
    # An unindented prose continuation belongs to the item on the next line only.
    continuation = rf'(?:[ \t]*\n)*(?: {{0,3}}{bullet}|[ \t]+(?=\S))|(?=[A-Za-z0-9])'
    listing = rf'{first}[^\n]+(?:\n(?:{continuation})[^\n]+)*'
    for group in re.finditer(listing, visible, re.M):
        items = re.split(rf'^[ \t]*{bullet}', group[0], flags=re.M)
        if phrase and any(f' {phrase} ' in f' {normalized(plain(item))} ' for item in items):
            matches.append(group.span())
    paragraph = r'^(?![#<|>*\-\d])[A-Za-z][^\n]*(?:\n(?!\n|[#<|>*])[A-Za-z][^\n]*)*'
    for group in re.finditer(paragraph, visible, re.M):
        if len(plain(group[0])) > 35 and (not phrase or phrase in normalized(plain(group[0]))):
            matches.append(group.span())
            break
    return min(matches) if matches else None


def find_target(text, target):
    bounds = target_bounds(text, target)
    if bounds is None:
        return None
    start, end = bounds
    phrase = target.get('match', '')
    anchor = target.get('anchor') or urlsplit(target['page']).fragment
    # List normalization preserves the source wording, but moves some clauses
    # into list items. An introduction and its immediately following list can
    # also be the same original source paragraph. Keep exact phrase matching
    # for all three forms, then lift the insertion outside the entire list.
    candidates = list(re.finditer(r'<(?P<tag>p|li|td|th)\b[^>]*>.*?</(?P=tag)>',
                                  text[start:end], re.S | re.I))
    candidates += list(re.finditer(r'<p\b[^>]*>.*?</p>\s*<(?P<list>ol|ul)\b[^>]*>.*?</(?P=list)>',
                                   text[start:end], re.S | re.I))
    candidates.sort(key=lambda match: (match.start(), match.end()))
    if phrase:
        candidates = [m for m in candidates if normalized(phrase) in normalized(plain(re.sub(r'<del\b[^>]*>.*?</del>', '', m[0], flags=re.S)))]
    chosen = candidates[0].span() if candidates else None
    if chosen is None:
        chosen = markdown_source_target(text[start:end], normalized(phrase))
    if chosen is None:
        return None
    pos = start + chosen[1]
    bounds = (start, end) if anchor else section_bounds(text, start + chosen[0])
    if existing_figure(text, *bounds) and not target.get('supplement'):
        return None
    boundary = safe_boundary(text, pos)
    return boundary if boundary is not None and boundary <= bounds[1] else None


def replace_automatic_comparison(text, target):
    """Retire a generic site-added card only when an exact source figure fits.

    These cards come from visual_types.within_articles, not the publisher's
    original page. Native figures, image tags and numbered Figure references
    continue to block a new illustration through find_target().
    """
    bounds = target_bounds(text, target)
    if bounds is None:
        return text
    start, end = bounds
    passage = text[start:end]
    replacement = re.sub(r'<figure class="type-example reading-example">.*?</figure>',
                         '', passage, flags=re.S)
    if replacement == passage:
        return text
    candidate = text[:start] + replacement + text[end:]
    return candidate if find_target(candidate, target) is not None else text


def reorder_topic(text):
    # Move whole H2 sections only; never cut at a phrase inside source text.
    facility = re.search(r'^## Facility types and applications\s*$', text, re.M)
    governing = re.search(r'^## Governing sections and agency guidance\s*$', text, re.M)
    drawings = re.search(r'^## Drawings by agency\s*$', text, re.M)
    if facility and governing and drawings and facility.start() < governing.start() < drawings.start():
        return (text[:facility.start()] + text[governing.start():drawings.start()].rstrip() + '\n\n'
                + text[facility.start():governing.start()].rstrip() + '\n\n' + text[drawings.start():])
    return text


def collection_page(root, rows, revision):
    page = root / 'illustrations/index.md'
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text("""---
title: Street design topics
description: Follow each design illustration to its explanation and governing guidance.
template: splash
---

<div data-illustration-redirect data-manifest="/data/design-illustrations.json?v=""" + revision + """">
<p><a href="/topics/">Continue to street design topics</a></p>
<noscript><meta http-equiv="refresh" content="0; url=/topics/" /></noscript>
</div>
""")


def home_banner(root, rows):
    path = root / 'index.mdx'
    if not path.exists():
        path = root / 'index.md'
    if not path.exists():
        return
    # The former axonometric hero is retired with the rest of that projection.
    path.write_text(strip_previous(path.read_text()))


def build(root):
    root = Path(root)
    rows = load_collection()
    usage, placements, skipped = Counter(), [], []
    pages = {}
    for path in sorted(list(root.rglob('*.md')) + list(root.rglob('*.mdx'))):
        route, text, title = page_identity(path, root)
        if route == 'illustrations' or route.startswith('illustrations/'):
            continue
        if route.startswith('topics/'):
            text = reorder_topic(text)
        pages[route] = {'path': path, 'text': text, 'title': title, 'inserts': defaultdict(list)}

    def record(row, route, group=None):
        usage[row['id']] += 1
        placements.append({'page': ('/' + route + '/') if route else '/', 'topics': row['topics'], 'images': [row['id']],
                           'anchor': 'illustration-' + row['id'], 'group': group})

    # Replace older generic editorial cards before calculating insertion
    # offsets. The source-specific drawings retain the original-figure gate.
    for row in rows:
        for target in explicit_targets(row):
            page = pages.get(urlsplit(target['page']).path.strip('/'))
            if page:
                page['text'] = replace_automatic_comparison(page['text'], target)

    # Only exact placements can add a diagram to agency guidance.
    for row in rows:
        placed_routes = set()
        for target in explicit_targets(row):
            route = urlsplit(target['page']).path.strip('/')
            if route in placed_routes:
                continue
            page = pages.get(route)
            if not page:
                skipped.append({'image': row['id'], 'page': route, 'reason': 'target page absent'})
                continue
            boundary = find_target(page['text'], target)
            if boundary is None:
                skipped.append({'image': row['id'], 'page': route, 'reason': 'no unillustrated matching passage'})
                continue
            page['inserts'][boundary].append(row)
            record(row, route)
            placed_routes.add(route)

    # The primary topic owns each treatment explanation and its comparisons.
    groups = defaultdict(list)
    for row in rows:
        if row['id'].startswith('banner-') or explicit_targets(row):
            continue
        groups[(home_topic(row), family_label(row))].append(row)
    for topic in SOURCE_NAMES:
        route = 'topics/' + topic
        page = pages.get(route)
        if not page:
            continue
        blocks = []
        for (group_topic, label), family_rows in sorted(groups.items()):
            if group_topic != topic:
                continue
            group_id = 'treatment-' + normalized(label).replace(' ', '-')
            blocks.append('<h3 id="' + attrs(group_id) + '-heading">' + html.escape(label) + '</h3>'
                          + '<p class="studio-treatment-explanation">' + html.escape(family_rows[0]['description']) + '</p>'
                          + comparison(family_rows, group_id))
            for row in family_rows:
                record(row, route, group_id)
        if topic == 'bikeways':
            banner = next((r for r in rows if r['id'] == 'banner-protected-bikeway-street-view'), None)
            if banner:
                blocks.append(comparison([banner], 'treatment-protected-bikeway-street-view'))
                record(banner, route, 'treatment-protected-bikeway-street-view')
        if blocks:
            location = re.search(r'^## Drawings by agency\s*$', page['text'], re.M)
            endpoint = location.start() if location else len(page['text'])
            page['inserts'][endpoint].append(''.join(blocks))

    for route, page in pages.items():
        text = page['text']
        for endpoint, content in sorted(page['inserts'].items(), reverse=True):
            diagrams = [row for row in content if isinstance(row, dict)]
            blocks = [item for item in content if isinstance(item, str)]
            if diagrams:
                blocks.append(comparison(diagrams, 'passage-' + diagrams[0]['id']))
            text = text[:endpoint] + marked(page['path'], ''.join(blocks)) + text[endpoint:]
        if route == 'bulletins/lane-widths':
            from workflow_guidance import compact_dimensioned_galleries
            text = compact_dimensioned_galleries(text)
        if text != page['path'].read_text():
            page['path'].write_text(text)
    home_banner(root, rows)
    for row in rows:
        row['placements'] = list(dict.fromkeys(p['page'] for p in placements if row['id'] in p['images']))
        row['context_url'] = (row['placements'][0] if row['placements'] else '/topics/' + home_topic(row) + '/')
        if row['placements'] and not row['id'].startswith('banner-complete'):
            row['context_url'] += '?image=' + quote(row['id']) + '#illustration-' + row['id']
    data = {'version': 2, 'count': len(rows), 'topics': SOURCE_NAMES, 'views': VIEW_NAMES, 'images': rows}
    encoded = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    revision = hashlib.sha256(encoded.encode()).hexdigest()[:12]
    (PUBLIC / 'data').mkdir(exist_ok=True)
    (PUBLIC / 'data/design-illustrations.json').write_text(encoded + '\n')
    collection_page(root, rows, revision)
    page_count = len({p['page'] for p in placements})
    stats = {'count': len(rows), 'article_pages': page_count, 'inline_placements': sum(usage.values()),
             'unique_inline_images': len(usage), 'unplaced_images': [r['id'] for r in rows if not r['placements']],
             'full_image_bytes': sum(r['bytes'] for r in rows), 'skipped_source_placements': skipped,
             'categories': dict(Counter(r['category'] for r in rows)), 'views': dict(Counter(r['view'] for r in rows)),
             'placements': placements, 'revision': revision}
    report = ROOT / 'artifacts/illustrations/integration.json'
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(stats, indent=2) + '\n')
    print(f'Original illustrations: {len(rows)} images; {page_count} reference pages; {sum(usage.values())} inline placements')
    return stats


if __name__ == '__main__':
    import sys
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / '.standards/docs')
