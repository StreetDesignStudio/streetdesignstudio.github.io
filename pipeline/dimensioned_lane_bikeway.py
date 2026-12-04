"""Eighteen source-specific bikeway width and clearance explanations.

Each orthographic plate resolves a different design/measurement decision.  The
numbers tagged EXAMPLE are inputs or arithmetic, never additional standards.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from dimensioned_common import Canvas, P, ROOT, write_manifest
from mutcd_arrows import straight_arrow

FAMILY = 'lane-bikeway'
MPP = '/ladot/mpp-531/01-policies-and-procedures/'
LANE = '/bulletins/lane-widths/'
DIB = '/bulletins/caltrans-dib-94/'
HDM = '/bulletins/caltrans-hdm-ch1000/'
NACTO = '/guides/nacto-urban-bikeway/'
MPP_URL = 'https://ladot.lacity.gov/sites/default/files/2023-02/mpp_531_02212023.pdf'
DIB_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/dib-94-010224-a11y.pdf'
HDM_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/chp1000-a11y.pdf'
NACTO_BASE = 'https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/'
N_CONTROL = NACTO_BASE + 'design-controls-for-bicycle-facilities/'
N_DESIGN = NACTO_BASE + 'protected-bike-lanes/designing-protected-bike-lanes/'
N_SEPARATE = NACTO_BASE + 'protected-bike-lanes/separating-protected-bike-lanes/'
SCOPE = {
    'LADOT': 'Los Angeles local practice in MPP 531, February 2023; dimensions are nominal lane widths using the MPP measurement datum. Check applicable State standards separately.',
    'DIB94': 'DIB 94 applies to eligible project segments that elect its contextual standards on the State Highway System. Minimum-range values are for constrained short distances; the diagram does not establish facility suitability.',
    'HDM': 'Caltrans HDM Chapter 1000, Index 1003.1, Class I paths. The drawing uses the HDM provisions rather than DIB 94 replacement criteria for an opted-in State Highway segment.',
    'NACTO': 'NACTO Urban Bikeway Design Guide, third-edition online guidance. National guidance supplements, and does not replace, applicable California and local criteria.',
}


def rule(label, status, source, calculation=None):
    r = {'label': label, 'status': status, 'source': source}
    if calculation:
        r['calculation'] = calculation
    return r


def meta(slug, title, description, agency, clause, url, match, *,
         page=None, anchor='', rules=None, example='', extra=None, view='plan / section'):
    page = page or {'LADOT': MPP, 'DIB94': DIB, 'HDM': HDM, 'NACTO': NACTO}[agency]
    if not anchor:
        anchor = {'LADOT': 'p8', 'DIB94': 'bikeway-widths-section-51',
                  'HDM': 'class-i-bike-path-geometric-criteria-index-10031',
                  'NACTO': 'key-design-values--governing-california-crosswalk'}[agency]
    placement = {'page': page, 'match': match, 'supplement': True}
    if anchor:
        placement['anchor'] = anchor
    placements = [placement]
    if extra:
        placements += extra
    doc = {'LADOT': 'LADOT MPP 531, February 2023, pages 7–8',
           'DIB94': 'Caltrans DIB 94, January 16, 2024, Section 5.1.3',
           'HDM': 'Caltrans Highway Design Manual, Chapter 1000, effective January 2025',
           'NACTO': 'NACTO Urban Bikeway Design Guide, Third Edition, current publisher web guidance'}[agency]
    return {
        'id': 'dimension-lane-bike-' + slug, 'title': title, 'description': description,
        'alt': title + '. ' + description, 'category': 'Dimensioned bikeway widths',
        'view': view, 'topics': ['bikeways', 'striping-intersections'],
        'keywords': [slug.replace('-', ' '), 'lane width', 'dimensioned', agency],
        'source_document': doc, 'source_clause': clause,
        'source_urls': [url], 'official_source_urls': [url],
        'source_placements': placements,
        'related': [p['page'] + ('#' + p['anchor'] if p.get('anchor') else '') for p in placements],
        'dimension_rules': rules or [], 'scope': SCOPE[agency], 'source_scope': SCOPE[agency],
        'illustrative_assumptions': example,
        'source_verified': '2026-12-01',
        'source_verification': {'date': '2026-12-01',
            'method': 'Primary publisher document text checked; exact deployed source placement checked against release baseline.',
            'edition_scope': SCOPE[agency]},
        'recipe': 'orthographic-measurement-detail',
        'supplement_reason': description,
    }


def canvas(title, subtitle, source, view='PLAN / SECTION'):
    return Canvas(title, subtitle, view, source)


def finish(c, r, note1, note2=''):
    if note2:
        c.note(60, 1020, note1, width=790)
        c.note(950, 1020, note2, width=790)
    else:
        c.note(60, 1020, note1, width=1680)
    return c.save(r, FAMILY)


def arrow_up(c, x, y, color=None):
    straight_arrow(c, (x, y + 60), (x, y - 60), color=color or P['emerald'])


def band(c, x1, x2, y1, y2, color, label='', size=28):
    c.rect((x1, y1, x2, y2), color, P['muted'], 2)
    if label:
        c.text((x1+x2)/2, (y1+y2)/2-18, label, size, P['ink'], True, anchor='mt')


def dashed(c, x, y1, y2, color=None, width=3):
    c.line([(x, y1), (x, y2)], color or P['muted'], width, (12, 10))


def abstract_device(c, box, title):
    c.rect(box, P['white'], P['emerald'], 4, radius=9)
    c.text((box[0]+box[2])/2, (box[1]+box[3])/2-36, title, 26, P['emerald'], True,
           width=box[2]-box[0]-12, anchor='mt')


def ladot_gutter():
    title = 'LADOT curb bike lanes: the gutter changes the stated width'
    c = canvas(title, 'Local nominal-width convention. Gutter dimensions below are example inputs.',
               'SOURCE: LADOT MPP 531, pp. 7–8 (02/2023)  |  Los Angeles local practice', 'PLAN DETAIL')
    c.panel((60, 220, 865, 945), 'CURB WITH GUTTER')
    c.panel((935, 220, 1740, 945), 'CURB WITHOUT GUTTER')
    # Identical scales make the different nominal widths legible.
    for left, gutter, lane in [(170, 1.5, 6), (1060, 0, 5)]:
        scale = 90; right = left + lane*scale; joint = left + gutter*scale
        c.rect((left-24, 450, left, 740), P['ink'])
        band(c, left, right, 450, 740, P['pale'])
        if gutter:
            band(c, left, joint, 450, 740, P['gray'])
            c.text((left+joint)/2, 565, 'GUTTER', 22, P['muted'], True, anchor='mt')
            c.dim_h(left, joint, 395, '1.5 ft', ref_y=450)
            c.dim_h(joint, right, 395, '4.5 ft asphalt', ref_y=450)
        else:
            c.dim_h(left, right, 395, '5 ft asphalt', ref_y=450)
        c.line([(right,450),(right,740)], P['white'], 12)
        dashed(c,right,440,755,P['blue'])
        arrow_up(c, (joint+right)/2, 600)
        c.dim_h(left,right,825,f'{lane} ft nominal',ref_y=740)
    c.text(105, 875, 'Desirable: 6–7 ft  |  Minimum: 5 ft', 29, P['emerald'], True)
    c.text(980, 875, 'Desirable: 5–6 ft  |  Minimum: 4 ft', 29, P['emerald'], True)
    r=meta('ladot-curb-gutter-datum',title,
        'Parallel plans distinguish the local curb-to-stripe dimension from asphalt outside an assumed gutter, so a stated six-foot lane is not mistaken for six feet outside the gutter.',
        'LADOT','MPP 531 p.7 defines the stripe-center/curb-flowline datum; p.8 lists different curb-bike widths with and without gutter.',MPP_URL,'Curb Bike Lane',
        rules=[rule('6–7 ft desirable / 5 ft minimum with gutter','local guidance','MPP 531 p.8'),rule('5–6 ft desirable / 4 ft minimum without gutter','local guidance','MPP 531 p.8'),rule('1.5 ft gutter and 4.5 ft asphalt','worked example','Illustration inputs','6 - 1.5 = 4.5 ft')],
        example='The gutter is assumed 1.5 ft wide. Six- and five-foot nominal lanes are selected within the respective desirable ranges.',
        extra=[{'page':LANE,'match':'Bike lane at curb','supplement':True}])
    return finish(c,r,'Measure the local nominal width to the stripe center and curb flowline. Asphalt outside the gutter is a separate quantity.',
                  'State DIB 94 excludes the gutter from its bicycle widths. Keep the issuing agency and width datum attached to the number.')


def ladot_parking():
    title = 'LADOT parking plus bike lane: unpack the combined width'
    c=canvas(title,'The MPP table’s 14–15 ft desirable / 12 ft minimum value is a combined curbside envelope.',
             'SOURCE: LADOT MPP 531, pp. 7–8 (02/2023)  |  Allocation shown is an example', 'PLAN DETAIL')
    x=170; s=90; y1=445;y2=735
    band(c,x,x+7*s,y1,y2,P['cream'],'PARKING ALLOCATION')
    band(c,x+7*s,x+14*s,y1,y2,P['pale'],'BIKE ALLOCATION')
    c.rect((x-20,y1,x,y2),P['ink'])
    for xx in (x+7*s,x+14*s):
        c.line([(xx,y1),(xx,y2)],P['white'],12)
        dashed(c,xx,y1-15,y2+12,P['blue'])
    c.dim_h(x,x+14*s,300,'14 ft combined — desirable-range example',ref_y=y1)
    c.dim_h(x,x+7*s,395,'7 ft assumed parking',ref_y=y1)
    c.dim_h(x+7*s,x+14*s,395,'7 ft remainder',ref_y=y1)
    c.dim_h(x,x+12*s,850,'12 ft combined table minimum',ref_y=y2)
    c.dim_h(x+7*s,x+12*s,935,'5 ft remains if parking stays 7 ft',ref_y=y2)
    dashed(c,x+12*s,600,920,P['orange'])
    c.text(x+12*s+20,760,'12-ft total\nlimit',26,P['orange'],True)
    r=meta('ladot-parking-combined-envelope',title,
        'A dimension chain separates the combined bike-and-parking entry into a chosen parking allocation and its remaining bicycle space; the minimum total does not become a twelve-foot bike lane.',
        'LADOT','MPP 531 p.8 gives 14–15 ft desirable and 12 ft minimum for a bike lane with parking and a continuous edge line.',MPP_URL,'Bike Lane w/Parking',
        rules=[rule('14–15 ft desirable / 12 ft minimum combined','local guidance','MPP 531 p.8'),rule('7 ft parking allocation','worked example','Selected illustration input'),rule('7 ft or 5 ft remaining','calculated example','Combined-width arithmetic','14 - 7 = 7; 12 - 7 = 5 ft')],
        example='Seven feet is an assumed parking allocation, not a new MPP criterion. Door exposure and gutter usability still require separate checks.')
    return finish(c,r,'EXAMPLE: 14 = 7 + 7 ft. At the 12-ft table minimum, the same parking allocation leaves 5 ft for the bicycle portion.',
                  'This arithmetic does not establish a door buffer or protected-lane width. Those spaces must be explicitly provided when applicable.')


def hdm_curve():
    title='Constrained path curve: widening is a separate width decision'
    c=canvas(title,'Where opposing stopping-sight clearance cannot be achieved, HDM identifies widening and warning treatments.',
             'SOURCE: Caltrans HDM 1003.1(11), (13), Fig. 1003.1D  |  Plan geometry is illustrative','PLAN')
    cx,cy=1040,765; ri,ro=260,400
    def arc(r):
        return [(cx+r*math.cos(math.radians(a)),cy+r*math.sin(math.radians(a))) for a in range(180,271,2)]
    c.poly(arc(ro)+list(reversed(arc(ri))),P['pale'],P['emerald'],3)
    c.poly([(640,765),(780,765),(760,870),(760,960),(660,960),(660,870)],P['pale'],P['emerald'],3)
    c.rect((1040,365,1650,505),P['pale'],P['emerald'],3)
    c.line(arc(330),P['yellow'],5,(18,14))
    c.line([(1040,435),(1650,435)],P['yellow'],5,(18,14))
    c.line([(710,765),(710,960)],P['yellow'],5,(18,14))
    c.dim_h(640,780,705,'14 ft through curve',ref_y=765)
    c.dim_h(660,760,930,'10 ft approach example',ref_y=870)
    c.dim_v(365,505,1590,'14 ft',ref_x=1540)
    c.rect((900,565,1000,655),P['gray'],P['muted'],2,radius=7)
    c.callout([(955,610),(1070,650)],'Sight obstruction inside curve; evaluate opposing stopping distances.',width=560)
    c.rect((1130,730,1640,925),P['cream'],P['gray'],2,radius=12)
    c.text(1160,755,'EXAMPLE WIDTH CHANGE',24,P['emerald'],True)
    c.text(1160,800,'14 − 10 = 4 ft added',34,P['ink'],True)
    c.text(1160,855,'Distribution and transition length are project-specific.',25,P['muted'],width=450)
    r=meta('hdm-curve-widening',title,
        'A plan follows a curve and dimensions its widened paved cross-section independently of the approach. It distinguishes the sight-distance assessment from the width response.',
        'HDM','Index 1003.1(13) bases horizontal-curve sight clearance on the sum of opposing stopping distances. If infeasible, a 14-ft paved width and/or centerline, curve-warning and advisory-speed treatments should be considered as described in the clause.',HDM_URL,'Horizontal curve radius',
        rules=[rule('14 ft paved curve width','conditional guidance','HDM 1003.1(13)'),rule('10 ft approach and 4 ft widening','worked example','Illustration inputs','14 - 10 = 4 ft')],
        example='Approach width, radii, transitions and obstruction footprint are illustrative. No taper rate or sight-distance compliance is implied.')
    return finish(c,r,'Conditional guidance: first calculate the combined opposing stopping-sight requirement. Widening does not itself prove adequate visibility.',
                  'The source also identifies a yellow centerline, curve-warning sign and advisory-speed signs; apply its treatment options to the site.')


def nacto_devices():
    title='Device width controls the space left for passing'
    c=canvas(title,'Abstract device envelopes expose the width budget; the unused remainder is shared by all lateral clearances.',
             'SOURCE: NACTO Design Controls, Third Edition online  |  National guidance + worked examples','PLAN ENVELOPES')
    # Both examples use the same scale. These boxes are device widths, not people.
    panels=[(70,290,810,940,'CARGO BIKES',8.5,3),(875,290,1730,940,'EXTRA-LARGE DEVICES',12,4.5)]
    for left,top,right,bottom,label,width,device in panels:
        c.panel((left,top,right,bottom),label)
        s=58; x=(left+right-width*s)/2; y=510
        band(c,x,x+width*s,y,y+250,P['pale'])
        margin=(width-2*device)/3
        a=x+margin*s;b=a+device*s+margin*s
        abstract_device(c,(a,y+38,a+device*s,y+212),f'{device:g} ft\ndevice')
        abstract_device(c,(b,y+38,b+device*s,y+212),f'{device:g} ft\ndevice')
        c.dim_h(x,x+width*s,460,f'{width:g} ft rideable example',ref_y=y)
        c.dim_h(a,a+device*s,815,f'{device:g} ft',ref_y=y+212)
        c.dim_h(b,b+device*s,815,f'{device:g} ft',ref_y=y+212)
        c.text((left+right)/2,865,f'{width-2*device:g} ft total clearance remainder',27,P['emerald'],True,anchor='mt')
    r=meta('nacto-device-passing-budget',title,
        'Two plan envelopes calculate the clearance remaining after two cargo or extra-large devices occupy a preferred-width one-way bikeway. Device control changes the width decision.',
        'NACTO','NACTO Design Controls lists cargo devices up to 3 ft wide and extra-large devices up to 4.5 ft; preferred one-way rideable widths are 8–9 ft and 11.5–12.5 ft respectively. Minimum widths do not accommodate passing.',N_CONTROL,'One-way protected bike lane width',
        rules=[rule('3 ft cargo / 4.5 ft extra-large devices','design control','NACTO Design Controls'),rule('8–9 ft cargo / 11.5–12.5 ft extra-large preferred one-way','recommended range','NACTO Design Controls'),rule('2.5 ft and 3 ft clearance remainders','worked examples','Illustration arithmetic','8.5 - 2(3) = 2.5; 12 - 2(4.5) = 3 ft')],
        example='Selected widths are 8.5 ft and 12 ft. Boxes represent maximum device envelopes. The illustrated distribution of remaining space is not a prescribed passing gap.')
    return finish(c,r,'The remainder must serve the space between devices and the outside clearances. It is not a dedicated passing gap.',
                  'NACTO states that platooning, side-by-side riding and passing are not accommodated by its minimum rideable-width values.')


def dib_pavement_choice():
    title='Seven feet available: separate the lane from its buffer'
    c=canvas(title,'DIB 94 asks designers to consider reallocating a wide Class II lane once at least 7 ft of pavement is available.',
             'SOURCE: DIB 94 Table 5.1.2, footnote *** (p. 27)  |  Eligible opted-in State Highway segments','PLAN DETAIL')
    for panelx,buffer,title2 in [(60,0,'ONE UNDIVIDED WIDTH'),(935,2,'BUFFER ALLOCATION TO CONSIDER')]:
        c.panel((panelx,245,panelx+805,935),title2)
        x=panelx+105;s=82;y1=455;y2=740
        c.rect((x-25,y1,x,y2),P['gray'])
        band(c,x,x+7*s,y1,y2,P['pale'])
        if buffer:
            band(c,x+5*s,x+7*s,y1,y2,P['cream'])
            c.line([(x+5*s,y1),(x+5*s,y2)],P['white'],10)
            c.dim_h(x,x+5*s,395,'5 ft lane',ref_y=y1)
            c.dim_h(x+5*s,x+7*s,395,'2 ft buffer',ref_y=y1)
            arrow_up(c,x+2.5*s,600)
        else:
            c.dim_h(x,x+7*s,395,'7 ft lane',ref_y=y1)
            arrow_up(c,x+3.5*s,600)
        c.dim_h(x,x+7*s,825,'7 ft available, excluding gutter',ref_y=y2)
    r=meta('dib94-wide-lane-buffer-choice',title,
        'Equal-width plans show how the same seven-foot pavement allocation can be divided into a five-foot lane and two-foot buffer, making the source footnote an explicit space-allocation decision.',
        'DIB94','Table 5.1.2 footnote *** says to consider a 5-ft minimum lane plus 2-ft minimum buffer when at least 7 ft of pavement is available; the table excludes gutter width.',DIB_URL,'Bike lane widths exclude the gutter',
        rules=[rule('At least 7 ft available: consider 5 ft lane + 2 ft buffer','conditional guidance','DIB 94 Table 5.1.2 footnote ***'),rule('7 = 5 + 2 ft','calculated allocation','Source footnote')],
        example='The equal-width comparison represents the footnote’s allocation, not a blanket recommendation for a particular speed or traffic condition.',
        extra=[{'page':LANE,'match':'Bike lane at curb','supplement':True}])
    return finish(c,r,'The buffer is a separate width. A five-foot lane plus a two-foot buffer occupies seven feet before adding any gutter.',
                  'Check the posted-speed qualification separately: above 40 mph, the Class II lane should be at least 6 ft wide.')


def dib_speed():
    title='At 45 mph, the fallback width is not a five-foot bike lane'
    c=canvas(title,'Conditional DIB 94 case: use a separated facility where feasible. This plate dimensions the fallback described in §5.1.3.',
             'SOURCE: DIB 94 §5.1.3, Table 5.1.2 notes and p. 28 considerations  |  Opted-in State Highway scope','PLAN DETAIL')
    x=170;s=105;y1=470;y2=770
    band(c,x,x+1.5*s,y1,y2,P['gray'],'GUTTER',21)
    band(c,x+1.5*s,x+7.5*s,y1,y2,P['pale'],'CLASS II LANE')
    band(c,x+7.5*s,x+11.5*s,y1,y2,P['cream'],'BUFFER')
    c.rect((x-22,y1,x,y2),P['ink'])
    c.line([(x+7.5*s,y1),(x+7.5*s,y2)],P['white'],12)
    c.line([(x+11.5*s,y1),(x+11.5*s,y2)],P['white'],12)
    c.dim_h(x+1.5*s,x+7.5*s,400,'6 ft lane, above 40 mph',ref_y=y1)
    c.dim_h(x+7.5*s,x+11.5*s,400,'4 ft buffer',ref_y=y1)
    c.dim_h(x+1.5*s,x+11.5*s,305,'10 ft lane + buffer, excluding gutter',ref_y=y1)
    c.dim_h(x,x+11.5*s,865,'11.5 ft with assumed 1.5-ft gutter',ref_y=y2)
    c.text(170,920,'45 mph example  •  Class II fallback only when a separated facility is not feasible',28,P['emerald'],True)
    r=meta('dib94-45mph-fallback-budget',title,
        'The section combines the above-40-mph six-foot bicycle-lane guidance with the four-foot buffer fallback for a corridor where separation is infeasible; the gutter is added outside both.',
        'DIB94','Table 5.1.2 note ** calls for at least 6 ft of bike lane above 40 mph. Section 5.1.3 discourages Class II at 40–45 mph and identifies a minimum 4-ft buffer fallback only where a separated facility is infeasible.',DIB_URL,'At 40 to 45 mph',
        rules=[rule('6 ft lane above 40 mph','conditional guidance','DIB 94 Table 5.1.2 note **'),rule('4 ft buffer at 40–45 mph when separation infeasible','conditional guidance','DIB 94 §5.1.3 p.28'),rule('10 ft excluding gutter; 11.5 ft with example gutter','calculated example','Width addition','6 + 4 = 10; 10 + 1.5 = 11.5 ft')],
        example='Posted speed is assumed 45 mph; gutter width is assumed 1.5 ft. Feasibility, volumes and project eligibility are not established by this example.')
    return finish(c,r,'The 6-ft lane and 4-ft buffer address different source conditions and must both fit. Neither includes the gutter.',
                  'This is a constrained fallback, not the preferred treatment for a 45-mph corridor. DIB 94 favors a separated facility where feasible.')


def nacto_rideable():
    title='Painted lane width and rideable width can have different edges'
    c=canvas(title,'Same-level pavement within a buffer can contribute, after subtracting the shy space at each physical edge.',
             'SOURCE: NACTO Design Controls / Designing Protected Bike Lanes  |  National guidance','PLAN DETAIL')
    x=190;s=150;y1=480;y2=760
    band(c,x,x+8*s,y1,y2,P['pale'])
    band(c,x,x+.5*s,y1,y2,P['cream'])
    band(c,x+7.5*s,x+8*s,y1,y2,P['cream'])
    c.rect((x-35,y1,x,y2),P['gray'],P['muted'])
    c.rect((x+8*s,y1,x+8*s+35,y2),P['gray'],P['muted'])
    c.line([(x+5*s,y1),(x+5*s,y2)],P['white'],14)
    dashed(c,x+5*s,y1-20,y2+20,P['blue'])
    c.dim_h(x,x+8*s,305,'8 ft between beveled curb faces — example',ref_y=y1)
    c.dim_h(x,x+5*s,400,'5 ft marked lane',ref_y=y1)
    c.dim_h(x+5*s,x+8*s,400,'3 ft surface to separator',ref_y=y1)
    c.dim_h(x+.5*s,x+7.5*s,850,'7 ft rideable = 8 ft − 6 in − 6 in',ref_y=y2)
    c.callout([(x+.25*s,625),(105,910)],'6 in shy space',width=300)
    c.callout([(x+7.75*s,625),(1350,910)],'6 in shy space',width=330)
    c.text(x+5.9*s,560,'Same level\nbuffer pavement',28,P['emerald'],True,width=275)
    r=meta('nacto-marked-versus-rideable',title,
        'An eight-foot physical opening demonstrates seven feet of rideable pavement even though the painted lane is five feet, because usable same-level buffer pavement lies outside the stripe.',
        'NACTO','NACTO permits same-level buffer pavement to contribute to rideable width after unrideable areas and shy distances are excluded. Design Controls assigns 6 in of shy space at a beveled curb.',N_CONTROL,'One-way protected bike lane width',
        rules=[rule('6 in shy space at beveled curbs','design guidance','NACTO Design Controls'),rule('7 ft rideable within 8 ft opening','worked example','Geometric subtraction','8 - 0.5 - 0.5 = 7 ft')],
        example='Eight feet between beveled curb faces and a stripe five feet from the left face are assumed. The surface is level with the bike lane; separator construction outside its near face is not included.')
    return finish(c,r,'The stripe is a marking datum. Physical edges and their shy distances determine the rideable envelope.',
                  'Count only usable pavement at the same level. A raised median, gutter pan, door zone or object shy space cannot be borrowed.')


def nacto_height():
    title='The same pavement edge needs different shy space as height changes'
    c=canvas(title,'Dimension the obstacle height and lateral exclusion separately; the exclusion is not the object footprint.',
             'SOURCE: NACTO Design Controls, Rideable Width  |  National guidance; sections enlarged','SECTION DETAILS')
    c.panel((60,235,865,945),'VERTICAL CURB AT 6 IN HIGH')
    c.panel((935,235,1740,945),'BARRIER HIGHER THAN 2 FT')
    base=800
    # 14 pixels per inch, same scale in both panels.
    for left,h,shy in [(260,6,10),(1135,25,20)]:
        c.rect((left-115,base-h*14,left,base),P['gray'],P['ink'],3)
        c.rect((left,base-18,left+shy*14,base+28),P['cream'])
        c.line([(left,base),(left+470,base)],P['emerald'],5)
        c.dim_h(left,left+shy*14,890,f'{shy} in shy space',ref_y=base)
        c.dim_v(base-h*14,base,left-150,f'{h} in',ref_x=left-115,label_side='left')
        dashed(c,left+shy*14,base-100,base+30,P['orange'])
        c.text(left+shy*14+22,base-90,'Rideable\nedge',27,P['emerald'],True)
    c.text(120,335,'6-in vertical curb:\n10-in lateral exclusion',31,P['emerald'],True)
    c.text(1000,335,'25-in height is an example\nof the >2-ft category.',28,P['muted'],width=650)
    r=meta('nacto-height-shy-distance',title,
        'Paired sections show that a six-inch vertical curb and a barrier taller than two feet require different lateral exclusions; the dimension endpoints begin at each object face.',
        'NACTO','Design Controls identifies 10 in of shy distance for a 6-in vertical curb and 20 in for barriers taller than 2 ft.',N_CONTROL,'Horizontal separation / buffer',
        rules=[rule('6 in vertical curb → 10 in shy space','design guidance','NACTO Design Controls'),rule('Barrier >2 ft tall → 20 in shy space','design guidance','NACTO Design Controls'),rule('25 in barrier height','worked example','Selected height exceeding the source threshold')],
        example='The right barrier is assumed 25 in high; its width is schematic. These are NACTO shy-distance controls, not Caltrans DIB 89 object-placement setbacks.')
    return finish(c,r,'Subtract shy distance after locating the object face. Do not substitute the distance to its centerline.',
                  'NACTO’s shy-space guidance serves a different purpose from California fixed-object placement criteria; retain both applicable checks.')


def nacto_door():
    title='A parking door buffer cannot be counted as rideable pavement'
    c=canvas(title,'Worked allocation for a 6.5-ft rideable lane beside parking, with the publisher’s curb and door exclusions.',
             'SOURCE: NACTO Separating / Designing Protected Bike Lanes  |  National guidance','PLAN DETAIL')
    x=180;s=125;y1=465;y2=760
    band(c,x,x+.5*s,y1,y2,P['cream'])
    band(c,x+.5*s,x+7*s,y1,y2,P['pale'],'RIDEABLE PAVEMENT')
    band(c,x+7*s,x+10*s,y1,y2,P['cream'],'DOOR BUFFER')
    c.rect((x-25,y1,x,y2),P['ink'])
    c.rect((x+10*s,y1,x+10*s+180,y2),P['gray'])
    c.text(x+10*s+90,y1+100,'PARKING\nSIDE',26,P['muted'],True,anchor='mt')
    c.line([(x+7*s,y1),(x+7*s,y2)],P['white'],12)
    c.line([(x+10*s,y1),(x+10*s,y2)],P['white'],12)
    c.dim_h(x,x+10*s,300,'10 ft curb face to parking edge — example',ref_y=y1)
    c.dim_h(x+.5*s,x+7*s,395,'6.5 ft rideable',ref_y=y1)
    c.dim_h(x+7*s,x+10*s,395,'3 ft door buffer',ref_y=y1)
    c.dim_h(x,x+.5*s,850,'6 in',ref_y=y2)
    c.callout([(x+8.5*s,700),(x+8.5*s,880)],'Open-door area: excluded even when empty.',width=470)
    c.text(230,900,'10 − 0.5 − 3 = 6.5 ft rideable',36,P['emerald'],True)
    r=meta('nacto-door-buffer-exclusion',title,
        'The dimension chain reserves three feet for opening doors and six inches beside the sidewalk curb before calculating the remaining rideable width.',
        'NACTO','Separating Protected Bike Lanes excludes a 3-ft door buffer and the 6 in beside a sidewalk curb from rideable width. Designing Protected Bike Lanes lists 6.5–7 ft minimum rideable width.',N_SEPARATE,'Horizontal separation / buffer',
        rules=[rule('3 ft door area excluded from rideable width','design guidance','NACTO Separating Protected Bike Lanes'),rule('6 in adjacent to sidewalk curb excluded','design guidance','NACTO Separating Protected Bike Lanes'),rule('10 ft curb-to-parking allocation','worked example','Width addition','0.5 + 6.5 + 3 = 10 ft')],
        example='Example selects 6.5 ft from NACTO’s minimum range, assumes no gutter and uses the publisher’s parking-protected curb exclusion. It does not claim preferred width or accommodation of every device.')
    r['source_urls'].append(N_DESIGN);r['official_source_urls'].append(N_DESIGN)
    return finish(c,r,'Parking-protected pavement is not all rideable. The empty door buffer must remain available for an opening door.',
                  'A gutter, different curb profile or additional vertical elements may consume more width. Check the actual edge condition.')


def nacto_twoway():
    title='Two-way width: distinguish the full bikeway from each half'
    c=canvas(title,'A centerline divides direction; it does not turn each half into a preferred-width one-way passing lane.',
             'SOURCE: NACTO Designing Protected Bike Lanes / Design Controls  |  National guidance','PLAN ENVELOPES')
    x=190;s=105;y1=425;y2=760
    band(c,x,x+13*s,y1,y2,P['pale'])
    middle=x+6.5*s
    c.line([(middle,y1),(middle,y2)],P['yellow'],6,(20,18))
    straight_arrow(c, (x+3.25*s,670), (x+3.25*s,510), color=P['emerald'])
    straight_arrow(c, (x+9.75*s,510), (x+9.75*s,670), color=P['emerald'])
    c.dim_h(x,x+13*s,290,'13 ft overall recommendation',ref_y=y1)
    c.dim_h(x,middle,370,'6.5 ft geometric half',ref_y=y1)
    c.dim_h(middle,x+13*s,370,'6.5 ft geometric half',ref_y=y1)
    c.rect((190,815,1555,950),P['cream'],P['gray'],2,radius=10)
    c.text(220,835,'8-ft absolute minimum: only short street segments; avoid as the default.',30,P['ink'],True,width=1310)
    c.text(220,887,'Preferred one-way cargo passing width is 8–9 ft. Do not assign that function to a 6.5-ft half.',27,P['muted'],width=1310)
    r=meta('nacto-two-way-directional-halves',title,
        'The plan dimensions the full two-way facility and each equal directional half, explaining why the overall recommendation cannot be reinterpreted as independent preferred passing widths in both directions.',
        'NACTO','Designing Protected Bike Lanes recommends at least 13 ft for two-way use and restricts the 8-ft absolute minimum to short street segments. Design Controls gives 8–9 ft preferred one-way rideable width for cargo devices.',N_DESIGN,'Two-way protected bike lane width',
        rules=[rule('At least 13 ft two-way','recommendation','NACTO Designing Protected Bike Lanes'),rule('8 ft absolute minimum, short segments only','constrained guidance','NACTO Designing Protected Bike Lanes'),rule('6.5 ft equal halves','worked example','Centerline split','13 / 2 = 6.5 ft')],
        example='The centerline is assumed centered. Thirteen feet refers to usable bikeway width; gutters and edge exclusions are outside the illustrated opening.')
    r['source_urls'].append(N_CONTROL);r['official_source_urls'].append(N_CONTROL)
    return finish(c,r,'Evaluate opposing traffic and passing operations across the full bikeway. The 6.5-ft halves are arithmetic, not separate design criteria.',
                  'Gutters, shy distances and door zones must be removed before claiming the full rideable width shown here.')


def nacto_maintenance():
    title='Maintenance access: check the vehicle against the narrowest opening'
    c=canvas(title,'A nominal lane width does not establish that the selected maintenance equipment can pass its fixed elements.',
             'SOURCE: NACTO Design Controls, maintenance-width discussion  |  Equipment envelope is an example','PLAN ENVELOPE')
    x=290;s=125; y1=420;y2=805
    band(c,x,x+8*s,y1,y2,P['pale'])
    c.rect((x-70,y1,x,y2),P['gray'],P['ink'],3)
    c.rect((x+8*s,y1,x+8*s+70,y2),P['gray'],P['ink'],3)
    abstract_device(c,(x+.5*s,y1+70,x+7.5*s,y2-70),'7-ft selected equipment envelope\n(including protrusions)')
    c.dim_h(x,x+8*s,300,'8 ft clear between nearest fixed faces',ref_y=y1)
    c.dim_h(x+.5*s,x+7.5*s,380,'7 ft equipment — assumed',ref_y=y1+70)
    c.dim_h(x,x+.5*s,890,'6 in',ref_y=y2)
    c.dim_h(x+7.5*s,x+8*s,890,'6 in',ref_y=y2)
    c.text(465,865,'1 ft total residual clearance',30,P['emerald'],True)
    r=meta('nacto-maintenance-opening',title,
        'A fixed-face opening is checked against an explicit equipment envelope, with the remaining clearance dimensioned on both sides instead of relying on the painted bike-lane width.',
        'NACTO','NACTO notes that cities using maintenance vehicles commonly provide 7–8 ft of clear distance; the actual equipment width must be checked.',N_CONTROL,'One-way protected bike lane width',
        rules=[rule('7–8 ft clear distance commonly used for maintenance','practice discussion','NACTO Design Controls'),rule('8 ft opening and 7 ft equipment','worked example','Selected illustration inputs'),rule('6 in per side when centered','calculated example','Opening minus equipment','(8 - 7) / 2 = 0.5 ft')],
        example='The equipment envelope is assumed 7 ft wide including protrusions. Six-inch side gaps are arithmetic, not a prescribed operating clearance or swept-path certification.')
    return finish(c,r,'EXAMPLE: an 8-ft opening around 7-ft equipment leaves only 6 in per side when perfectly centered.',
                  'Confirm the actual equipment envelope, operating allowance, curves and access points. The drawing is a straight-opening check.')


def hdm_shoulder_clearance():
    title='Path shoulder and object clearance can occupy the same space'
    c=canvas(title,'Measure both from the paved edge. A qualifying clear shoulder can satisfy both functions.',
             'SOURCE: Caltrans HDM 1003.1(1)(b), (3)  |  Off-structure Class I path','PLAN DETAIL')
    x=180;s=98;y1=465;y2=765
    band(c,x,x+2*s,y1,y2,P['cream'],'SHOULDER',24)
    band(c,x+2*s,x+12*s,y1,y2,P['pale'],'10-ft PAVED PATH EXAMPLE')
    band(c,x+12*s,x+14*s,y1,y2,P['cream'],'SHOULDER',24)
    c.rect((x-25,520,x,710),P['gray'],P['ink'])
    c.rect((x+14*s,520,x+14*s+25,710),P['gray'],P['ink'])
    c.dim_h(x,x+2*s,395,'2 ft',ref_y=y1)
    c.dim_h(x+2*s,x+12*s,395,'10 ft paved',ref_y=y1)
    c.dim_h(x+12*s,x+14*s,395,'2 ft',ref_y=y1)
    c.dim_h(x,x+14*s,300,'14 ft clear corridor in this example',ref_y=y1)
    c.dim_h(x,x+2*s,860,'2 ft to object',ref_y=y2)
    c.dim_h(x+12*s,x+14*s,860,'2 ft to object',ref_y=y2)
    c.text(585,875,'Same ground; two checks.',36,P['emerald'],True)
    r=meta('hdm-shoulder-clearance-overlap',title,
        'A width chain demonstrates that the minimum shoulder and the minimum paved-edge-to-object clearance may overlap, preventing an automatic double addition of two feet on each side.',
        'HDM','Index 1003.1(1)(b) requires a 2-ft shoulder off structures, with 3 ft where feasible; (3) requires at least 2 ft from paved edge to obstructions and recommends 3 ft.',HDM_URL,'Horizontal clearance to obstructions',
        rules=[rule('2 ft off-structure shoulder minimum','requirement','HDM 1003.1(1)(b)'),rule('2 ft paved-edge object clearance minimum','requirement','HDM 1003.1(3)'),rule('3 ft shoulder / object clearance preferred','guidance','HDM 1003.1(1)(b), (3)'),rule('14 ft corridor','worked example','Width chain','2 + 10 + 2 = 14 ft')],
        example='The path is assumed 10 ft wide and each 2-ft shoulder is unobstructed and suitable all-weather material.')
    return finish(c,r,'Do not add two independent two-foot strips when the same clear shoulder satisfies both criteria.',
                  'Use 3 ft where feasible/recommended by the source. Wider clearances, slope conditions or other requirements can control the project.')


def hdm_wall():
    title='Pavement to a wall: mark the two-foot exclusion inside the pavement'
    c=canvas(title,'When pavement runs to a continuous fixed object, the recommended edge line distinguishes the traveled way.',
             'SOURCE: Caltrans HDM 1003.1(3)  |  Class I path fixed-object detail','PLAN DETAIL')
    x=250;s=105;y1=440;y2=770
    c.rect((x-105,y1,x,y2),P['gray'],P['ink'],3)
    band(c,x,x+2*s,y1,y2,P['cream'])
    band(c,x+2*s,x+12*s,y1,y2,P['pale'],'TRAVELED WAY')
    c.line([(x+2*s,y1),(x+2*s,y2)],P['white'],35)
    dashed(c,x+2*s,y1-15,y2+10,P['blue'])
    c.text(90,565,'WALL\nFACE',26,P['ink'],True)
    c.dim_h(x,x+12*s,285,'12 ft paved surface — example',ref_y=y1)
    c.dim_h(x,x+2*s,385,'2 ft offset',ref_y=y1)
    c.dim_h(x+2*s,x+12*s,385,'10 ft to far paved edge',ref_y=y1)
    c.callout([(x+2*s,650),(780,870)],'Recommended 4-in white edge line, located 2 ft from the continuous object.',width=800)
    r=meta('hdm-contiguous-wall-edge-line',title,
        'The plan shows that paving continuously to a wall does not make all pavement the path traveled way; the recommended offset line reserves two feet beside the fixed object.',
        'HDM','Index 1003.1(3) recommends a 4-in white edge line 2 ft from a continuous fixed object where path pavement is contiguous with it.',HDM_URL,'Horizontal clearance to obstructions',
        rules=[rule('4 in white line 2 ft from fixed object','recommendation','HDM 1003.1(3)'),rule('12 ft pavement / 10 ft beyond offset','worked example','Illustration arithmetic','12 - 2 = 10 ft')],
        example='Total contiguous pavement is assumed 12 ft. The wall and transverse depth are schematic. The opposite path-edge clearance must be checked separately.')
    return finish(c,r,'The wall face controls the two-foot offset. Paving that strip does not erase the fixed-object clearance issue.',
                  'The source recommends the line to reduce collision risk. This detail does not replace the required minimum clearance check elsewhere.')


def hdm_paved_shoulder():
    title='Wider path paving can replace unpaved shoulder, but not object clearance'
    c=canvas(title,'The shoulder substitution and fixed-object rule use different tests. Keep both visible in the width budget.',
             'SOURCE: Caltrans HDM 1003.1(1)(b), (3)  |  Illustrative symmetric substitution','PLAN WIDTH BUDGETS')
    x=260;s=95
    for y,path,shoulder,label in [(405,8,2,'BASE: 8-FT PAVED PATH'),(735,10,1,'EXAMPLE: 10-FT PAVED PATH')]:
        c.text(80,y-95,label,28,P['emerald'],True)
        band(c,x,x+shoulder*s,y,y+95,P['cream'])
        band(c,x+shoulder*s,x+(shoulder+path)*s,y,y+95,P['pale'])
        band(c,x+(shoulder+path)*s,x+12*s,y,y+95,P['cream'])
        c.dim_h(x,x+shoulder*s,y-22,f'{shoulder} ft',ref_y=y)
        c.dim_h(x+shoulder*s,x+(shoulder+path)*s,y-22,f'{path} ft paved',ref_y=y)
        c.dim_h(x+(shoulder+path)*s,x+12*s,y-22,f'{shoulder} ft',ref_y=y)
    # Object clearance after substitution extends beyond the all-weather footprint.
    l=x-1*s;r=x+13*s
    c.rect((l-20,730,l,835),P['gray'],P['ink'])
    c.rect((r,730,r+20,835),P['gray'],P['ink'])
    c.dim_h(l,x+1*s,915,'2 ft to object',ref_y=830)
    c.dim_h(x+11*s,r,915,'2 ft to object',ref_y=830)
    c.text(565,880,'12-ft surface footprint;\n14-ft object-clear corridor',31,P['emerald'],True,anchor='mt')
    r=meta('hdm-paving-shoulder-substitution',title,
        'Two plans keep the same twelve-foot surface footprint while shifting one foot per side into path pavement. Object clearance is then measured again from the new paved edges.',
        'HDM','Index 1003.1(1)(b) allows proportional reduction of unpaved shoulder where path paving exceeds the required minimum; paved shoulder material must be delineated where used as shoulder. Index (3) retains the paved-edge object-clearance requirement.',HDM_URL,'Shoulders (each side, off-structure)',
        rules=[rule('Proportional unpaved shoulder reduction with wider paving','conditional provision','HDM 1003.1(1)(b)'),rule('2 ft clearance from actual paved edge','requirement','HDM 1003.1(3)'),rule('12 ft footprint / 14 ft object-clear corridor','worked example','Width accounting','2+8+2 = 1+10+1 = 12; 2+10+2 = 14 ft')],
        example='Symmetric example transfers 1 ft from each unpaved shoulder into the path. It does not reduce the separate two-foot fixed-object clearance.')
    return finish(c,r,'The paved edge moves outward. An object formerly two feet from the old edge may now be only one foot from the new edge.',
                  'Paving a shoulder with the same material as the path requires an edge line to distinguish it when it remains shoulder.')


def hdm_structure():
    title='Path bridge width: measure between rail faces, then add the rails'
    c=canvas(title,'Clear width and structural deck width are different quantities. Railing thickness cannot occupy the clear path.',
             'SOURCE: Caltrans HDM 1003.1(3)  |  Class I structure section; rail thickness assumed','SECTION')
    x=210;s=88;y=765
    c.rect((x,y,x+15*s,y+70),P['gray'],P['ink'],3)
    # Railing assembly footprints are shown as abstract structural envelopes.
    c.rect((x,455,x+.5*s,y),P['gray'],P['ink'],3)
    c.rect((x+14.5*s,455,x+15*s,y),P['gray'],P['ink'],3)
    c.rect((x+.5*s,y-20,x+14.5*s,y),P['pale'])
    c.dim_h(x+.5*s,x+14.5*s,330,'14 ft clear — desirable',ref_y=455)
    c.dim_h(x,x+15*s,900,'15 ft deck envelope — example',ref_y=y+70)
    c.dim_h(x,x+.5*s,410,'6 in',ref_y=455)
    c.dim_h(x+14.5*s,x+15*s,410,'6 in',ref_y=455)
    c.text(555,540,'Minimum clear width: 10 ft',38,P['emerald'],True)
    c.text(555,610,'Dimension to the nearest railing faces,\nnot to their centerlines or deck edges.',31,P['muted'],width=900)
    r=meta('hdm-structure-rail-face-width',title,
        'A transverse bridge section dimensions the unobstructed width separately from assumed railing footprints and the resulting deck envelope.',
        'HDM','Index 1003.1(3) requires at least 10 ft clear between structure railings and identifies 14 ft as desirable.',HDM_URL,'Clear width on structures',
        rules=[rule('10 ft minimum clear between railings','requirement','HDM 1003.1(3)'),rule('14 ft clear desirable','guidance','HDM 1003.1(3)'),rule('6 in assumed rail footprint; 15 ft deck envelope','worked example','Width addition','0.5 + 14 + 0.5 = 15 ft')],
        example='Each railing assembly footprint is assumed six inches. Its vertical depiction is schematic; the plate does not specify railing height or structural design.')
    return finish(c,r,'EXAMPLE: 14 ft clear plus two assumed 6-in railing footprints requires a 15-ft deck envelope.',
                  'Check the governing structure criteria and actual rail projections. The dimension is controlled by the nearest fixed faces.')


def hdm_parallel():
    title='Parallel path separation: the minimum and barrier test use different datums'
    c=canvas(title,'Add the roadway’s standard shoulder to the five-foot separation; then test the gap from the shoulder edge.',
             'SOURCE: Caltrans HDM 1003.1(7)  |  Parallel path/highway relationship','PLAN DETAIL')
    x=100;s=55;y1=475;y2=770
    path=x+10*s; shoulder=path+5*s; road=shoulder+8*s
    band(c,x,path,y1,y2,P['pale'],'PATH')
    band(c,path,shoulder,y1,y2,P['cream'])
    band(c,shoulder,road,y1,y2,P['gray'],'ROAD SHOULDER')
    band(c,road,1710,y1,y2,P['road'])
    c.text(road+25,580,'ROAD\nTRAVELED\nWAY',25,P['white'],True)
    c.line([(road,y1),(road,y2)],P['white'],8)
    c.rect((path+2.7*s,y1,path+3.0*s,y2),P['emerald'])
    c.dim_h(path,shoulder,400,'5 ft minimum gap',ref_y=y1)
    c.dim_h(shoulder,road,400,'8 ft shoulder example',ref_y=y1)
    c.dim_h(path,road,300,'13 ft edge-to-edge separation = 5 + 8',ref_y=y1)
    c.dim_h(path,shoulder,860,'5 ft < 10 ft: continuous-barrier provision applies',ref_y=y2)
    c.text(160,665,'Continuous\nbarrier',28,P['emerald'],True)
    c.arrow((345,715),(path+2.7*s,715),P['emerald'],3,purpose='leader')
    r=meta('hdm-parallel-road-datums',title,
        'The plan shows the path-to-roadway minimum as five feet plus the road shoulder, while the continuous-barrier trigger is measured from the road shoulder edge, not the vehicle traveled way.',
        'HDM','Index 1003.1(7) requires 5 ft plus the standard road shoulder between traveled ways. The unpaved separation excludes curbs and sidewalks. A separation under 10 ft from the shoulder edge calls for a continuous barrier; freeway clear-zone requirements also apply.',HDM_URL,'Separation from parallel street/highway',
        rules=[rule('5 ft + standard road shoulder between traveled ways','requirement','HDM 1003.1(7)'),rule('Under 10 ft from shoulder edge: continuous barrier','source provision','HDM 1003.1(7)'),rule('8 ft shoulder and 13 ft total separation','worked example','Selected shoulder width','5 + 8 = 13 ft')],
        example='Road shoulder is assumed 8 ft; the applicable standard determines its actual value. Barrier footprint and placement are schematic and require additional clearance/design checks.')
    return finish(c,r,'Do not compare the 13-ft traveled-way separation to the 10-ft shoulder-edge trigger. They start at different lines.',
                  'The source requires unpaved separation and additional freeway clear-zone protection. Intermittent low objects do not provide the cited continuous barrier.')


def hdm_direction():
    title='A one-way path minimum does not fit ordinary two-way use'
    c=canvas(title,'The total corridor includes shoulders, while the paved path width depends on the actual direction of operation.',
             'SOURCE: Caltrans HDM 1003.1(1)(a), (b)  |  HDM base criteria, not DIB 94 replacement values','PLAN WIDTH BUDGETS')
    for left,total,path,title2 in [(60,9,5,'ONE WAY: RARE, PURPOSEFUL CASE'),(935,12,8,'TWO WAY: ASSUMED NORMAL OPERATION')]:
        c.panel((left,250,left+805,945),title2)
        s=52;x=left+(805-total*s)/2;y1=475;y2=745
        band(c,x,x+2*s,y1,y2,P['cream'])
        band(c,x+2*s,x+(2+path)*s,y1,y2,P['pale'])
        band(c,x+(2+path)*s,x+total*s,y1,y2,P['cream'])
        c.dim_h(x,x+total*s,340,f'{total} ft minimum surface footprint',ref_y=y1)
        c.dim_h(x,x+2*s,420,'2 ft',ref_y=y1)
        c.dim_h(x+2*s,x+(2+path)*s,420,f'{path} ft paved',ref_y=y1)
        c.dim_h(x+(2+path)*s,x+total*s,420,'2 ft',ref_y=y1)
        if path==5:arrow_up(c,x+4.5*s,610)
        else:
            arrow_up(c,x+4*s,610)
            straight_arrow(c, (x+8*s,550), (x+8*s,670), color=P['emerald'])
        c.text(left+50,805,'Shoulders are not traveled way.',28,P['muted'],width=705)
    r=meta('hdm-direction-corridor-width',title,
        'Two plans distinguish the rare one-way five-foot path floor from the normal two-way eight-foot floor, then add the off-structure shoulders to expose the required surface footprint.',
        'HDM','Index 1003.1(1)(a) requires at least 8 ft paved for two-way paths, prefers 10 ft and allows 5-ft one-way paths only in rare one-direction situations. Paragraph (b) requires 2-ft shoulders off structures.',HDM_URL,'Two-way paved traveled way',
        rules=[rule('5 ft one-way / 8 ft two-way paved minimum','requirement with operational qualification','HDM 1003.1(1)(a)'),rule('2 ft shoulders off structures','requirement','HDM 1003.1(1)(b)'),rule('9 ft / 12 ft surface footprint','calculated examples','Addition','2+5+2 = 9; 2+8+2 = 12 ft')],
        example='Both cases use minimum two-foot shoulders and exclude additional slope, drainage, object-clearance and right-of-way requirements.')
    return finish(c,r,'HDM says to assume two-way travel. A five-foot path is not a general constrained two-way alternative.',
                  'For two-way paths, 10 ft is preferred and 12 ft or more is preferred with heavy bicycle or significant pedestrian traffic.')


def hdm_crossslope():
    title='Cross slope: convert the path and shoulder widths into elevation drops'
    c=canvas(title,'A wide path can look almost flat while losing inches across its width. Shoulder slopes are a separate range.',
             'SOURCE: Caltrans HDM 1003.1(16)  |  Example: 2% path, 5% shoulders; vertical scale exaggerated 10×','SECTION / GRADE DETAIL')
    c.text(70,250,'VERTICAL EXAGGERATION 10×',24,P['emerald'],True)
    # Horizontal scale 80 px/ft; vertical scale 800 px/ft.
    x0=140;x1=300;x2=1100;x3=1260;y1=520;y2=680;yl=600;yr=760
    c.poly([(x0,yl),(x1,y1),(x2,y2),(x3,yr),(x3,850),(x0,850)],P['gray'])
    c.line([(x0,yl),(x1,y1)],P['emerald'],6)
    c.line([(x1,y1),(x2,y2)],P['jade'],7)
    c.line([(x2,y2),(x3,yr)],P['emerald'],6)
    c.dim_h(x1,x2,340,'10 ft path — example',ref_y=y1)
    c.dim_h(x0,x1,430,'2 ft',ref_y=yl)
    c.dim_h(x2,x3,430,'2 ft',ref_y=y2)
    c.line([(x1,y1),(x2+180,y1)],P['muted'],2,(10,10))
    c.dim_v(y1,y2,1380,'2.4 in path drop',ref_x=x2)
    c.dim_v(y2,yr,1510,'1.2 in',ref_x=x3)
    c.text(560,480,'2% path cross slope',32,P['emerald'],True)
    c.text(315,735,'Path: 1%–2% source range',29,P['ink'],True)
    c.text(315,790,'Shoulders: 2%–5%, sloping away',29,P['ink'],True)
    c.arrow((245,570),(170,607),P['blue'],5,purpose='drainage')
    c.arrow((1130,715),(1230,765),P['blue'],5,purpose='drainage')
    c.text(315,890,'10 ft × 0.02 = 0.20 ft = 2.4 in     |     2 ft × 0.05 = 0.10 ft = 1.2 in',32,P['emerald'],True)
    r=meta('hdm-crossslope-elevation-budget',title,
        'An exaggerated section translates the path and shoulder percentages into inches of cross-section drop, while showing the shoulder on each side draining away from the traveled way.',
        'HDM','Index 1003.1(16) identifies a 1% minimum to 2% maximum path cross slope and requires shoulders to slope away at 2%–5%.',HDM_URL,'Grades & cross slope',
        rules=[rule('1%–2% path cross slope','source drainage/accessibility range','HDM 1003.1(16)'),rule('2%–5% shoulders away from traveled way','requirement','HDM 1003.1(16)'),rule('2.4 in path drop / 1.2 in shoulder drop','worked example','Slope × horizontal run','10 × .02 × 12 = 2.4 in; 2 × .05 × 12 = 1.2 in')],
        example='Path width is assumed ten feet and shoulders two feet. The illustrated 2% and 5% are range endpoints. Vertical scale is exaggerated ten times.')
    return finish(c,r,'Slope is rise divided by horizontal run. Calculate the path drop using path width and each shoulder drop using its own width.',
                  'Left and right shoulders both fall away from the path. The uphill shoulder therefore does not continue the path’s cross slope.')


BUILDERS=[ladot_gutter,ladot_parking,hdm_curve,nacto_devices,dib_pavement_choice,dib_speed,
          nacto_rideable,nacto_height,nacto_door,nacto_twoway,nacto_maintenance,
          hdm_shoulder_clearance,hdm_wall,hdm_paved_shoulder,hdm_structure,hdm_parallel,
          hdm_direction,hdm_crossslope]


def main():
    rows=[fn() for fn in BUILDERS]
    assert len(rows)==18 and len({r['id'] for r in rows})==18
    for row in rows:
        assert row['scope'] and row['source_clause'] and row['dimension_rules']
    write_manifest(rows,FAMILY)
    return rows


if __name__=='__main__':
    main()
