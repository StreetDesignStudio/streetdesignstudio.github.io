"""Agency identity: a mark for every issuing agency, so a page shows whose standard it is at a glance.

Marks come from the agencies' own published documents already on this site (guide covers and sheet title blocks).
An agency whose documents carry no reusable mark gets a lettered badge in its own colour. Every mark links to the
agency's profile, the one home for that agency.
"""
import json
import re
from html import escape
from pathlib import Path

BASE = '/SoCal-Super-Standards'
MODES = Path('public/data/agency-modes.json')

# key: (image, source of the mark)
MARKS = {
    'ladot': ('city-of-la', 'City of Los Angeles seal, LADOT MPP 531 cover'),
    'la-boe': ('city-of-la', 'City of Los Angeles seal, LADOT MPP 531 cover'),
    'glendora': ('glendora', 'City of Glendora seal, Standard Designs title block'),
    'la-metro': ('la-metro', 'Metro Transit Service Policy cover'),
    'octa': ('octa', 'OCTA Transit-Supportive Design Guidelines cover'),
    'mts': ('mts', 'MTS Designing for Transit cover'),
    'omnitrans': ('omnitrans', 'Omnitrans Transit Design Guidelines cover'),
    'riverside-transit': ('riverside-transit', 'RTA Bus Stop Design Guidelines cover'),
    'gold-coast': ('gold-coast', 'Gold Coast Transit District Bus Stop Guidelines cover'),
    'ictc': ('ictc', 'ICTC Bus Stop Design and Safety Guideline Handbook cover'),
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


def mark(key, name, size=''):
    """The agency's mark: its own logo when a document of it carries one, otherwise a lettered badge."""
    cls = 'agency-mark' + (' ' + size if size else '')
    if key in MARKS:
        image, _ = MARKS[key]
        return f'<span class="{cls} logo"><img src="{BASE}/figs/agencies/{image}.webp" alt="{escape(name)}" loading="lazy" /></span>'
    colour = INK.get(key, f'hsl({hue(key)} 38% 32%)')
    return f'<span class="{cls} badge" style="--mark:{colour}" aria-hidden="true">{escape(letters(key, name))}</span>'


def strip(modes, keys):
    return '<div class="agency-strip">' + ''.join(
        f'<a href="{escape(modes[k]["home"])}">{mark(k, modes[k]["name"], "small")}<span>{escape(modes[k]["name"])}</span></a>'
        for k in keys if k in modes) + '</div>'


HOME = ['caltrans', 'fhwa', 'u-s-access-board', 'ladot', 'la-boe', 'la-metro', 'los-angeles-county-public-works',
        'octa', 'mts', 'omnitrans', 'riverside-transit', 'gold-coast', 'ictc', 'long-beach', 'pasadena', 'glendora']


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
    directory.write_text(text)
