"""Agency identity: a mark for every issuing agency, so a page shows whose standard it is at a glance.

Marks come from the agencies' own published documents on this site (guide covers and sheet title blocks), the
agencies' websites, or public-domain seals on Wikimedia Commons (data/reference/agency-mark-sources.json). An agency
with no mark from any of these gets a lettered badge in its own colour. Every mark links to the
agency's profile, the one home for that agency.
"""
import json
import re
from html import escape
from pathlib import Path

BASE = ''
MODES = Path('public/data/agency-modes.json')

# key: (image, source of the mark)
MARKS = {
    'la-boe': ('city-of-la', 'City of Los Angeles seal, LADOT MPP 531 cover'),
    'glendora': ('glendora', 'City of Glendora seal, Standard Designs title block'),
    'la-metro': ('la-metro', 'Metro Transit Service Policy cover'),
    'octa': ('octa', 'OCTA Transit-Supportive Design Guidelines cover'),
    'mts': ('mts', 'MTS Designing for Transit cover'),
    'omnitrans': ('omnitrans', 'Omnitrans Transit Design Guidelines cover'),
    'riverside-transit': ('riverside-transit', 'RTA Bus Stop Design Guidelines cover'),
    'gold-coast': ('gold-coast', 'Gold Coast Transit District Bus Stop Guidelines cover'),
    'ictc': ('ictc', 'ICTC Bus Stop Design and Safety Guideline Handbook cover'),
    'burbank': ('burbank', 'Wikimedia Commons, public domain'),
    'pasadena': ('pasadena', 'Wikimedia Commons, public domain'),
    'long-beach': ('long-beach', 'Wikimedia Commons, public domain'),
    'palmdale': ('palmdale', 'Wikimedia Commons, public domain'),
    'torrance': ('torrance', 'Wikimedia Commons, public domain'),
    'santa-monica': ('santa-monica', 'Wikimedia Commons, public domain'),
    'west-hollywood': ('west-hollywood', 'Wikimedia Commons, public domain'),
    'culver-city': ('culver-city', 'Wikimedia Commons, public domain'),
    'anaheim': ('anaheim', 'Wikimedia Commons, public domain'),
    'chula-vista': ('chula-vista', 'Wikimedia Commons, public domain'),
    'city-of-riverside': ('city-of-riverside', 'Wikimedia Commons, public domain'),
    'city-of-san-bernardino': ('city-of-san-bernardino', 'Wikimedia Commons, public domain'),
    'city-of-san-diego': ('city-of-san-diego', 'Wikimedia Commons, public domain'),
    'escondido': ('escondido', 'Wikimedia Commons, public domain'),
    'fontana': ('fontana', 'Wikimedia Commons, public domain'),
    'irvine': ('irvine', 'Wikimedia Commons, public domain'),
    'moreno-valley': ('moreno-valley', 'Wikimedia Commons, public domain'),
    'ontario': ('ontario', 'Wikimedia Commons, public domain'),
    'santa-ana': ('santa-ana', 'Wikimedia Commons, public domain'),
    'imperial-county': ('imperial-county', 'Wikimedia Commons, public domain'),
    'los-angeles-county-public-works': ('los-angeles-county-public-works', 'Wikimedia Commons, public domain'),
    'orange-county-public-works': ('orange-county-public-works', 'Wikimedia Commons, public domain'),
    'riverside-county': ('riverside-county', 'Wikimedia Commons, public domain'),
    'san-bernardino-county': ('san-bernardino-county', 'Wikimedia Commons, public domain'),
    'san-diego-county': ('san-diego-county', 'Wikimedia Commons, public domain'),
    'u-s-access-board': ('u-s-access-board', 'Wikimedia Commons, public domain'),
    'sandag': ('sandag', 'Wikimedia Commons, public domain'),
    'fhwa': ('fhwa', 'Wikimedia Commons, public domain'),
    'ventura-county': ('ventura-county', 'Wikimedia Commons, public domain'),
    'ladot': ('ladot', 'Wikimedia Commons, public domain'),
    'caltrans': ('caltrans', 'Caltrans website'),
}
# Badge colours for the five agencies that already carry a heading colour; the rest take a stable hue.
INK = {'caltrans': '#123b65', 'fhwa': '#14334a', 'u-s-access-board': '#392963', 'la-boe': '#234a4d', 'ladot': '#1c3847'}
SHORT = {'u-s-access-board': 'USAB', 'los-angeles-county-public-works': 'LACPW', 'orange-county-public-works': 'OCPW',
         'san-diego-regional-standards': 'SDRS', 'city-of-san-bernardino': 'SB', 'city-of-san-diego': 'SD',
         'city-of-riverside': 'RIV', 'caltrans': 'CT', 'la-boe': 'BOE', 'sandag': 'SANDAG'}


def letters(key, name):
    if key in SHORT:
        return SHORT[key]
    words = [w for w in re.split(r'[\s-]+', name) if w and w[0].isalpha() and w.lower() not in ('of', 'the', 'city', 'county')]
    if len(words) == 1:
        return words[0][:3].upper()
    return ''.join(w[0] for w in words[:3]).upper()


def hue(key):
    value = 0
    for ch in key:
        value = (value * 31 + ord(ch)) % 360
    return value


CITY_SEALS = Path('public/figs/cities')


def city_seal(place):
    return bool(place) and (CITY_SEALS / f'{place}.webp').is_file()


def place_of(key):
    try:
        return json.loads(Path('public/api/v2/profiles.json').read_text()).get(key, {}).get('place')
    except (OSError, ValueError):
        return None


def mark(key, name, size=''):
    """The agency's mark: its logo or seal when one is on file, otherwise a lettered badge."""
    cls = 'agency-mark' + (' ' + size if size else '')
    if key in MARKS:
        image, _ = MARKS[key]
        return f'<span class="{cls} logo"><img src="{BASE}/figs/agencies/{image}.webp" alt="{escape(name)}" loading="lazy" /></span>'
    place = place_of(key)
    if city_seal(place):
        return f'<span class="{cls} logo"><img src="{BASE}/figs/cities/{place}.webp" alt="{escape(name)}" loading="lazy" /></span>'
    colour = INK.get(key, f'hsl({hue(key)} 38% 32%)')
    return f'<span class="{cls} badge" style="--mark:{colour}" aria-hidden="true">{escape(letters(key, name))}</span>'


def strip(modes, keys):
    return '<div class="agency-strip">' + ''.join(
        f'<a href="{escape(modes[k]["home"])}" title="{escape(modes[k].get("fullName", modes[k]["name"]), quote=True)}">{mark(k, modes[k]["name"], "small")}<span>{escape(modes[k]["name"])}</span></a>'
        for k in keys if k in modes) + '</div>'


HOME = ['caltrans', 'fhwa', 'u-s-access-board', 'ladot', 'la-boe', 'la-metro', 'los-angeles-county-public-works',
        'octa', 'mts', 'omnitrans', 'riverside-transit', 'sandag']


def build(root):
    modes = json.loads(MODES.read_text())
    # profile heading: the mark beside the agency's kind and county
    for key, mode in modes.items():
        page = root / 'regions' / key / 'index.md'
        if page.is_file():
            text = page.read_text()
            new = text.replace('<div class="publisher-toolbar">', '<div class="publisher-toolbar">' + mark(key, mode['name'], 'large'), 1)
            page.write_text(new)
    # home: the agencies a Southern California designer meets most, as marks
    home = root / 'index.mdx'
    text = home.read_text()
    block = ('<section class="home-agencies" aria-labelledby="home-agencies-title"><h2 id="home-agencies-title">'
             f'<a href="{BASE}/regions/">Agencies</a></h2>' + strip(modes, HOME) + '</section>')
    home.write_text(text.replace('<!--home-agencies-->', block))
    # transit directory: each operator with its mark
    directory = root / 'transit' / 'index.md'
    if directory.is_file():
        text = directory.read_text()
        for key, mode in modes.items():
            url = f'{BASE}/transit/{key}/'
            text = text.replace(f'<a class="operator-entry" href="{url}">', f'<a class="operator-entry has-mark" href="{url}">{mark(key, mode["name"])}', 1)
        directory.write_text(text)
    # county directory: a mark before every agency that has a profile
    directory = root / 'regions' / 'index.md'
    text = directory.read_text()
    # one link per agency in each county: an operator listed as an agency is not listed again as its transit guidance
    def once(section):
        seen = set()
        def keep(m):
            if m[1] in seen:
                return ''
            seen.add(m[1])
            return m[0]
        return re.sub(r'<a href="([^"]+)">[^<]*</a>', keep, section[0])
    text = re.sub(r'<section class="county-group".*?</section>', once, text, flags=re.S)
    for key, mode in modes.items():
        home_url = mode['home']
        text = re.sub(r'<a href="' + re.escape(home_url) + r'">', lambda m: m[0] + mark(key, mode['name'], 'tiny'), text)
    # every municipality in the county lists carries its seal when one is on file
    def seal(m):
        return m[0] + (f'<img class="city-seal" src="{BASE}/figs/cities/{m[1]}.webp" alt="" loading="lazy" />' if city_seal(m[1]) else '')
    text = re.sub(r'<li id="city-([0-9]+)">', seal, text)
    directory.write_text(text)
