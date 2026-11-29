"""Place documented field conditions and source illustrations next to the relevant guidance."""
from dataclasses import dataclass
from html import escape
import json
from pathlib import Path

BASE = '/SoCal-Super-Standards'
LADOT_REPORT = 'https://ladot.lacity.gov/sites/default/files/documents/annual-report-year-2023.pdf'
DIB = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/dib-89-02-final-a11y.pdf'
TRANSIT = {r[0]:r[4] for r in json.loads(Path('data/reference/transit-guides.json').read_text())}


@dataclass(frozen=True)
class Photo:
    file: str
    treatment: str
    place: str
    description: str
    credit: str
    source: str


PHOTOS = {
    'venice': Photo('venice','Post-separated bikeway','Venice Boulevard, Los Angeles',
        'A rider travels next to the curb. Flexible posts stand inside the striped buffer between the bikeway and the adjoining lane.',
        'LADOT 2023 Annual Report · p. 6',LADOT_REPORT+'#page=8'),
    'harvard': Photo('harvard','Mini-roundabout','South Harvard Boulevard, Los Angeles',
        'Yield markings sit on the approach to a raised, planted central island.',
        'Los Angeles Supplemental Street Design Guide · Figure 7-1',
        'https://ladot.lacity.gov/sites/default/files/documents/supplemental-design-guide-073020-final.pdf#page=89'),
    'redondo': Photo('redondo-two-way','Two-way separated bikeway','Redondo Beach',
        'The bicycle crossing continues across the side street. The painted buffer and posts resume beyond the crossing.',
        'Caltrans DIB 89-02 · Photo 2',DIB+'#page=10'),
    'driveway': Photo('la-green-driveway','Bikeway at a driveway','Los Angeles',
        'Green pavement carries the curbside bikeway across the driveway opening. The flexible posts stop before the crossing.',
        'Caltrans DIB 89-02 · Photo 5',DIB+'#page=14'),
    'griffith': Photo('griffith-park-buffer','Buffered bicycle lane','Griffith Park Boulevard, Los Angeles',
        'Hatching separates the bicycle lane from moving traffic. The parking lane is on the rider’s right.',
        'LADOT 2023 Annual Report · p. 8',LADOT_REPORT+'#page=10'),
    'bus-lane': Photo('la-bus-lane','Bus-only lane marking','Los Angeles',
        'A Metro bus travels in a lane marked BUS ONLY. The white lane line separates it from adjacent traffic.',
        'LADOT 2023 Annual Report · p. 7',LADOT_REPORT+'#page=9'),
    'sbx-center': Photo('sbx-center-platform','Center-running sbX station','San Bernardino Valley',
        'The shelter and waiting area sit on a raised median platform between the bus lanes.',
        'Omnitrans Transit Design Guidelines · Figure 4-4',TRANSIT['omnitrans']+'#page=14'),
    'sbx-curb': Photo('sbx-curb-platform','Side-running sbX station','San Bernardino Valley',
        'The platform and shelter run alongside the sidewalk, with a marked boarding edge at the curb.',
        'Omnitrans Transit Design Guidelines · Figure 4-5',TRANSIT['omnitrans']+'#page=14'),
    'mts-platform': Photo('mts-rapid-platform','Rapid bus boarding area','San Diego MTS',
        'The bus doors face a sheltered platform. The stop information is set back from the boarding edge.',
        'MTS Designing for Transit · Figure 2-5',TRANSIT['mts']+'#page=22'),
    'mts-refuge': Photo('mts-crossing-refuge','Pedestrian median refuge','San Diego MTS',
        'The marked crossing passes through a raised median. Detectable warning surfaces mark the edges of the waiting area.',
        'MTS Designing for Transit · Figure 3-1',TRANSIT['mts']+'#page=34'),
    'anaheim': Photo('anaheim-transit-center','Transit center boarding bays','ARTIC, Anaheim',
        'The passenger plaza connects the station entrance to signed bus bays along its outer edge.',
        'OCTA Transit Supportive Design Guidelines · p. 138',TRANSIT['octa']+'#page=148'),
    'gctd-bus-bulb': Photo('gctd-bus-bulb','Bus bulb','Gold Coast Transit District',
        'The shelter stands on a planted curb extension, so riders wait and board at the edge of the travel lane.',
        'GCTD Bus Stop Guidelines · 4.3 Curb extension',TRANSIT['gold-coast']+'#page=17'),
    'mts-rapid-downtown': Photo('mts-rapid-downtown','Rapid bus at a curbside stop','Downtown San Diego',
        'An articulated Rapid bus stops at the curb in front of a downtown block, with riders on the sidewalk beside it.',
        'MTS Designing for Transit · p. 5',TRANSIT['mts']+'#page=13'),
    'mts-rapid-station': Photo('mts-rapid-station','Rapid station platform','San Diego MTS',
        'Riders cross a wide platform with planters and seating as an articulated Rapid bus pulls alongside.',
        'MTS Designing for Transit · p. 38',TRANSIT['mts']+'#page=46'),
    'octa-speed-survival': Photo('octa-speed-survival','Pedestrian survival and vehicle speed','',
        'Nine of ten pedestrians survive a crash at 20 mph, five of ten at 30 mph and one of ten at 40 mph.',
        'OCTA Transit Supportive Design Guidelines · Figure 8',TRANSIT['octa']+'#page=37'),
    'octa-boarding-island': Photo('octa-boarding-island','Boarding island bus stop','',
        'A bus stops beside a boarding island with a shelter. The bike lane and its crossing markings run through the stop.',
        'OCTA Transit Supportive Design Guidelines · p. 115',TRANSIT['octa']+'#page=125'),
    'octa-queue-jump': Photo('octa-queue-jump','Bus queue jump','',
        'A right turn ONLY EXCEPT BUSES sign hangs between the signal heads, with the peak-hour turn restriction beside it.',
        'OCTA Transit Supportive Design Guidelines · p. 126',TRANSIT['octa']+'#page=136'),
    'octa-bus-lane-markings': Photo('octa-bus-lane-markings','Red bus lane with shared bicycle marking','',
        'The red curb lane carries ONLY BUS legends and a shared-lane bicycle marking. A RIGHT LANE BUSES ONLY sign stands at the corner.',
        'OCTA Transit Supportive Design Guidelines · 5.15.2',TRANSIT['octa']+'#page=161'),
    'omnitrans-boarding': Photo('omnitrans-boarding','Curbside boarding','San Bernardino Valley',
        'Riders walk from the shelter to the front door of a bus stopped at the curb.',
        'Omnitrans Transit Design Guidelines · cover',TRANSIT['omnitrans']+'#page=1'),
    'omnitrans-turnout': Photo('omnitrans-turnout','Bus turnout with a bus pad','San Bernardino Valley',
        'The shelter and BUS STOP sign stand beside a turnout where the pavement widens for the bus.',
        'Omnitrans Transit Design Guidelines · Figure 5-1',TRANSIT['omnitrans']+'#page=17'),
}

# Topic and publication placements name the facility visible in the photograph.
PAGES = {
    'topics/bikeways.md': ('venice','redondo','griffith','octa-boarding-island'),
    'topics/transit.md': ('bus-lane','octa-bus-lane-markings','mts-rapid-downtown','sbx-center','sbx-curb','omnitrans-turnout'),
    'topics/speed-and-calming.md': ('harvard','octa-speed-survival'),
    'topics/striping-intersections.md': ('driveway','griffith'),
    'topics/crosswalks.md': ('mts-refuge','octa-speed-survival'),
    'topics/signals.md': ('octa-queue-jump',),
    'topics/curb-parking-loading.md': ('gctd-bus-bulb','omnitrans-turnout'),
    'topics/school-zones.md': ('octa-speed-survival',),
    'regions/octa/index.md': ('octa-boarding-island','octa-bus-lane-markings','octa-queue-jump','anaheim'),
    'regions/mts/index.md': ('mts-rapid-downtown','mts-rapid-station','mts-platform'),
    'regions/omnitrans/index.md': ('omnitrans-boarding','omnitrans-turnout','sbx-center'),
    'regions/gold-coast/index.md': ('gctd-bus-bulb',),
    'regions/ladot/index.md': ('venice','griffith','bus-lane'),
    'topics/accessibility.md': ('mts-refuge','mts-platform'),
    'transit/octa/index.md': ('anaheim',),
    'transit/mts/index.md': ('mts-platform','mts-refuge'),
    'transit/omnitrans/index.md': ('sbx-center','sbx-curb'),
    'bulletins/ladot-bikeway-marking-2022.md': ('driveway',),
    'bulletins/bikeway-design-comparison.md': ('redondo','griffith'),
    'bulletins/ladot-lane-reconfiguration-2023.md': ('venice',),
}


def field_card(key, home=False):
    photo = PHOTOS[key]
    image = BASE+'/figs/projects/'+photo.file+'.webp'
    if home:
        image = BASE+'/thumbs/figs/projects/'+photo.file+'.webp'
        return (f'<figure class="home-photo"><img decoding="async" src="{image}" alt="{escape(photo.description)}" />'
                f'<figcaption><strong>{escape(photo.treatment)}</strong>{("<span>"+escape(photo.place)+"</span>") if photo.place else ""}'
                f'<a href="{escape(photo.source)}">{escape(photo.credit)}</a></figcaption></figure>')
    return (f'<figure><a href="{image}"><img loading="lazy" decoding="async" src="{image}" alt="{escape(photo.description)}" /></a>'
            f'<figcaption><strong>{escape(photo.treatment)}</strong>{(" · "+escape(photo.place)) if photo.place else ""}<br/>{escape(photo.description)}'
            f'<a href="{escape(photo.source)}">{escape(photo.credit)}</a></figcaption></figure>')


def insert_gallery(path, section):
    source = path.read_text()
    pos = source.find('\n## ')
    path.write_text(source[:pos]+section+source[pos:] if pos>=0 else source+section)


def place(root):
    for filename, keys in PAGES.items():
        path = root/filename
        cards = ''.join(field_card(key) for key in keys)
        section = '\n\n## Local project examples\n\n<div class="project-gallery">'+cards+'</div>\n\n'
        if filename.startswith('regions/'):           # on a profile the agency's publications come first
            source = path.read_text()
            pos = source.find('\n## Project coordination')
            path.write_text(source[:pos]+section+source[pos:] if pos >= 0 else source+section)
            continue
        insert_gallery(path, section)

    street = 'urban-street-design-guide/'
    bikeway = 'urban-bikeway-design-guide/designing-safe-intersections/design-strategies-for-signalized-intersections/'
    nacto = {
        'bus-bulb': ('Bus bulb','The sidewalk extends to the travel lane at the shelter. Trace the boarding path from the shelter to the front and rear doors.',street+'street-design-elements/curb-extensions/bus-bulbs/'),
        'four-lane-refuge': ('Four-lane crossing with a refuge','The four-lane plan places a waiting area at the center of the marked crossing. Follow each direction of traffic up to the island.',street+'intersection-design-elements/crosswalks-and-crossings/pedestrian-safety-islands/'),
        'protected-corner': ('Protected intersection corner','The corner island separates the bikeway from turning vehicles. Follow the green bicycle crossing beside the pedestrian crosswalk.',bikeway),
        'protected-plan': ('Protected intersection plan','The overhead view shows how corner islands, set-back bicycle crossings and pedestrian crossings connect across the four approaches.',bikeway),
    }
    for page, keys in {
        'guides/nacto-urban-street': ('four-lane-refuge','bus-bulb'),
        'guides/nacto-urban-bikeway': ('protected-corner','protected-plan'),
        'topics/transit': ('bus-bulb',), 'topics/crosswalks': ('four-lane-refuge',),
        'topics/bikeways': ('protected-corner',), 'topics/signals': ('protected-plan',),
        'topics/accessibility': ('four-lane-refuge',),
    }.items():
        cards = []
        for key in keys:
            title, guidance, slug = nacto[key]
            image = BASE+'/figs/nacto/'+key+'.webp'
            url = 'https://nacto.org/publication/'+slug
            cards.append(f'<figure><a href="{image}"><img src="{image}" loading="lazy" decoding="async" alt="{escape(title)}" /></a>'
                         f'<figcaption><strong>{title}</strong> · {guidance}<a href="{url}">NACTO · original illustration and guidance</a></figcaption></figure>')
        insert_gallery(root/(page+'.md'), '\n\n## NACTO design guidance\n\n<div class="project-gallery nacto-gallery">'+''.join(cards)+'</div>\n\n')
