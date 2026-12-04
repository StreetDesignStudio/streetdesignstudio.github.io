"""Consistent agency labels, without changing source names or stable route IDs.

Use short names in controls, cards, breadcrumbs and related links. Agency profile
headings use the full name. Original publisher names remain searchable aliases.
"""
import json
import re
from html import escape, unescape
from pathlib import Path

NAMES = {
    'caltrans': ('Caltrans', 'California Department of Transportation'),
    'fhwa': ('FHWA', 'Federal Highway Administration'),
    'u-s-access-board': ('U.S. Access Board', 'U.S. Access Board'),
    'ladot': ('LADOT', 'Los Angeles Department of Transportation'),
    'la-boe': ('LA BOE', 'Los Angeles Bureau of Engineering'),
    'la-metro': ('LA Metro', 'Los Angeles County Metropolitan Transportation Authority'),
    'los-angeles-county-public-works': ('LA County PW', 'Los Angeles County Public Works'),
    'orange-county-public-works': ('OC Public Works', 'Orange County Public Works'),
    'octa': ('OCTA', 'Orange County Transportation Authority'),
    'mts': ('San Diego MTS', 'San Diego Metropolitan Transit System'),
    'riverside-transit': ('RTA', 'Riverside Transit Agency'),
    'gold-coast': ('GCTD', 'Gold Coast Transit District'),
    'ictc': ('ICTC', 'Imperial County Transportation Commission'),
    'omnitrans': ('Omnitrans', 'Omnitrans'),
    'sandag': ('SANDAG', 'San Diego Association of Governments'),
    'san-diego-regional-standards': ('SD Regional Standards', 'San Diego Regional Standards'),
    'san-bernardino-county': ('San Bernardino County', 'County of San Bernardino'),
    'san-diego-county': ('San Diego County', 'County of San Diego'),
    'riverside-county': ('Riverside County', 'County of Riverside'),
    'ventura-county': ('Ventura County', 'County of Ventura'),
    'imperial-county': ('Imperial County', 'County of Imperial'),
}
CITY_KEYS = {
    'anaheim', 'burbank', 'chula-vista', 'city-of-riverside',
    'city-of-san-bernardino', 'city-of-san-diego', 'culver-city',
    'escondido', 'fontana', 'gardena', 'glendora', 'huntington-beach',
    'irvine', 'long-beach', 'moreno-valley', 'ontario', 'oxnard',
    'palmdale', 'pasadena', 'santa-ana', 'santa-monica', 'torrance',
    'west-hollywood',
}
MODES = Path('public/data/agency-modes.json')


def names_for(key, source_name):
    if key in NAMES:
        return NAMES[key]
    if key in CITY_KEYS or source_name.startswith('City of '):
        short = source_name.removeprefix('City of ')
        return short, 'City of ' + short
    return source_name, source_name


def short_name(key, source_name):
    return names_for(key, source_name)[0]


def normalize_agency_modes(path=MODES):
    """Keep original source spelling and routes; add explicit display identities."""
    path = Path(path)
    modes = json.loads(path.read_text())
    for key, mode in modes.items():
        original = mode.get('sourceName', mode['name'])
        short, full = names_for(key, original)
        aliases = list(dict.fromkeys([original, mode['name'], short, full,
                                     *mode.get('aliases', [])]))
        mode.update(name=short, shortName=short, fullName=full,
                    sourceName=original, aliases=aliases)
    path.write_text(json.dumps(modes, ensure_ascii=False, indent=2) + '\n')
    return modes


def standardize_agency_labels(root, lookup):
    """Change interface labels only; never rewrite quoted publisher transcripts."""
    modes = normalize_agency_modes()
    targets = {}
    aliases = {}
    for key, mode in modes.items():
        targets[mode['home']] = mode
        targets['/transit/' + key + '/'] = mode
        for name in mode['aliases']:
            aliases[name] = mode['name']
            lookup.setdefault(name, []).append([mode['name'] + ' · agency library', mode['home']])

    def visible_text(text, mode):
        parts = re.split(r'(<[^>]+>)', text)
        for i in range(0, len(parts), 2):
            value = unescape(parts[i])
            for name in sorted(mode['aliases'], key=len, reverse=True):
                value = re.sub(r'(?<!\w)' + re.escape(name) + r'(?!\w)', mode['name'], value)
            parts[i] = escape(value, quote=False)
        return ''.join(parts)

    # Search result labels follow the same short names as navigation. Keep the
    # original strings as search keys, and retain all publisher text in pages.
    roots = sorted(((prefix, mode) for mode in modes.values() for prefix in mode['roots']),
                   key=lambda item: len(item[0]), reverse=True)
    for hits in lookup.values():
        for i, hit in enumerate(hits):
            mode = next((mode for prefix, mode in roots if hit[1].startswith(prefix)), None)
            if mode:
                hits[i] = [unescape(visible_text(hit[0], mode)), *hit[1:]]

    def anchor(match):
        attrs, href, body = match.groups()
        mode = targets.get(unescape(href))
        if not mode:
            return match[0]
        if not re.search(r'\btitle=', attrs):
            attrs += ' title="' + escape(mode['fullName'], quote=True) + '"'
        return '<a' + attrs + '>' + visible_text(body, mode) + '</a>'

    pattern = re.compile(r'<a(\s[^>]*?\bhref="([^"]+)"[^>]*)>(.*?)</a>', re.S)
    for page in Path(root).rglob('*.md*'):
        text = page.read_text()
        updated = pattern.sub(anchor, text)
        # Filter values remain unchanged so existing URLs and saved choices work.
        def option(match):
            label = unescape(match[2]).strip()
            return match[1] + escape(aliases.get(label, label)) + '</option>'
        updated = re.sub(r'(<option\b[^>]*>)([^<]+)</option>', option, updated)
        for key, mode in modes.items():
            updated = re.sub(r'(<button\b[^>]*\bdata-set-mode="' + re.escape(key) +
                             r'"[^>]*>).*?(</button>)',
                             lambda m: m[1] + 'Use ' + escape(mode['name']) + ' mode' + m[2], updated)
        if updated != text:
            page.write_text(updated)
    return modes
