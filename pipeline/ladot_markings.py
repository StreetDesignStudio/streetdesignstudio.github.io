"""LADOT marking drawings for the Pavement Marking Library.

Every LADOT standard drawing (MPP 531, the Supplemental Street Design Guide details, and the marking and
bicycle sheets of MPP 521 and the Red Book) and every Supplemental Street Design Guide figure that shows
crosswalks, bike lanes, lane striping, arrows, words, curb or parking is placed in the library category it
belongs to. check_ladot_markings.py fails the build when one is left out.
"""
import html
import re

BASE = '/SoCal-Super-Standards'
esc = lambda t: html.escape(str(t), quote=False)

# Signs, posts and signal hardware are not markings, even when an arrow or a crossing is in the title.
NOT_MARKING = re.compile(r'\bsign(s|ing)?\b(?!.*pavement)|sign post|mast ?arm|mastarm|barricade|signal heads?|'
                         r'beacons?|accessible pedestrian signal|pushbutton(?!.*bicycle)|phasing|design vehicle|'
                         r'turning|radii|decision tree|accessible route|curb ramp layout|sizing chart|classifications|'
                         r'^city of los|appendix [ab]', re.I)
# First match wins.
RULES = [
    ('bike', re.compile(r'bike|bicycl|\bpath\b|cycle track', re.I)),
    ('lines', re.compile(r'channeli[sz]ation|delineation', re.I)),
    ('calming', re.compile(r'raised|speed hump|humps?\b|traffic circle|roundabout|truck apron|chicane', re.I)),
    ('crosswalks', re.compile(r'crosswalk|crossing|limit line|stop bar|curb extension|bus bulb|pedestrian warning|'
                              r'channelized right', re.I)),
    ('arrows', re.compile(r'\barrows?\b', re.I)),
    ('words', re.compile(r'pavement marking|\bRXR\b|bus lane|stop\b', re.I)),
    ('parking', re.compile(r'parking|stall|meter|loading', re.I)),
    ('lines', re.compile(r'striping|lane|channeli[sz]ation|delineation|median|turn|intersection|jogged|skewed|'
                         r'center ?line|reduction|transition', re.I)),
]
EXTRA = {('Red Book', 'S-70.1D'), ('Red Book', 'S-72.2'),      # bicycle detector marking and bicycle pushbutton sign
         ('MPP 521', 'S-70.0')}                           # detector placement at the limit line
SOURCES = {'MPP 531', 'Supp. Street Design Guide'}

LADOT_GUIDANCE = {
    'lines': [('MPP 531 striping manual', '/ladot/mpp-531/'), ('Lane reconfiguration guidelines', '/bulletins/ladot-lane-reconfiguration-2023/'),
              ('Drafting standards', '/ladot/cad-standards/')],
    'arrows': [('MPP 531 S-456.0 arrow placement', '/details/ladot/mpp-531-s-456-0/')],
    'words': [('MPP 531 S-517.0 marking installations', '/details/ladot/mpp-531-s-517-0/')],
    'crosswalks': [('Marked crosswalk guidelines', '/ladot/marked-crosswalks/'), ('Leading pedestrian interval', '/bulletins/ladot-lpi-2021/'),
                   ('Exclusive pedestrian phase', '/bulletins/ladot-exclusive-ped-phase-2017/'),
                   ('Complete Streets Design Guide: intersections and crossings', '/ladot/complete-streets/07-6-intersections-and-crossings/')],
    'bike': [('Bikeway marking policy', '/bulletins/ladot-bikeway-marking-2022/'),
             ('Complete Streets Design Guide: roadways and bike lanes', '/ladot/complete-streets/06-5-roadways/'),
             ('2028 Games corridors design guide', '/ladot/games-corridors/'),
             ('Work zone standard plans with bike lanes', '/ladot/work-zone-standard-plans/')],
    'color': [('Supplemental Street Design Guide', '/ladot/supplemental-street-design-guide/')],
    'curb': [('Curb paint and red curb', '/ladot/curb-paint/')],
    'parking': [('Parking standards', '/ladot/parking/')],
    'calming': [('Supplemental Street Design Guide', '/ladot/supplemental-street-design-guide/')],
}


def category(d):
    """Library category of an LADOT drawing or figure, or None when it is not a marking."""
    if d.get('sg') != 'LADOT':
        return None
    title = d.get('title', '')
    extra = (d['src'], d['num']) in EXTRA
    if not extra:
        if d['src'] not in SOURCES or d['type'] not in ('Standard drawing', 'Figure page'):
            return None
        if d['type'] == 'Figure page' and not re.match(r'(Figure|Table) \d', title):
            return None
        if NOT_MARKING.search(title):
            return None
    for cat, rx in RULES:
        if rx.search(title):
            return cat
    return None


def card(d):
    q = esc((d['num'] + ' ' + d['title'] + ' ' + d['src'] + ' ladot los angeles').lower())
    date = (' &middot; ' + esc(d['date'])) if d.get('date') else ''
    label = d['num'] if d['type'] == 'Standard drawing' else ''
    img = f'<a class="mimg" href="{d["url"]}"><img loading="lazy" src="{d["img"]}" alt=""></a>' if d.get('img') else ''
    head = f'<b>{esc(label)}</b> ' if label else ''
    return (f'<div class="mcard" data-q="{q} local">{img}<div class="mbody">{head}<a href="{d["url"]}">{esc(d["title"])}</a>'
            f'<div class="msrc">LADOT {esc(d["src"])}{date}</div></div></div>')


def order(d):
    num = re.findall(r'\d+', d['num'])
    return (d['type'] != 'Standard drawing', d['src'] != 'MPP 531', [int(n) for n in num], d['title'])


def ladot_cards(det):
    """{category: [card html]} for every LADOT marking drawing, one card per drawing page."""
    seen, out = set(), {}
    for d in sorted(det, key=order):
        cat = category(d)
        key = d['num'] if d['type'] == 'Standard drawing' and d['num'].startswith('S-') else d['url']
        if not cat or key in seen or d['url'] in seen:      # one card per drawing; MPP 531 sorts first
            continue
        seen.update({key, d['url']})
        out.setdefault(cat, []).append(card(d))
    return out
