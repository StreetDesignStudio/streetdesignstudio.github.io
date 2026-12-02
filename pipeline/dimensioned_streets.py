"""Source-specific measured plan and section details for street guidance.

Every plate answers a measurement question.  Diagram geometry is orthographic;
derived examples are identified separately from minimum/maximum requirements.
"""
from __future__ import annotations

import json
from pathlib import Path

from dimensioned_common import Canvas, P, ROOT, write_manifest
from mutcd_arrows import draw_arrow, straight_arrow

OLD = {r['id']: r for r in json.loads((ROOT/'data/illustrations/guidance-streets.json').read_text())}
ADA = '/ada/curb-ramps/01-pages-1-19/'
DIB = '/bulletins/caltrans-dib-89-02/'
HDM = '/bulletins/caltrans-hdm-ch1000/'
PROWAG = '/bulletins/prowag-2023/'
ADA_URL = 'https://www.access-board.gov/ada/guides/chapter-4-ramps-and-curb-ramps/'
DIB_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/dib-89-02-final-a11y.pdf'
HDM_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/chp1000-a11y.pdf'
PROWAG_URL = 'https://www.access-board.gov/prowag/technical.html'


def rule(label, status, source, calculation=None):
    r = {'label': label, 'status': status, 'source': source}
    if calculation:
        r['calculation'] = calculation
    return r


def metadata(name, title, description, page, match, url, clause, document,
             rules, *, anchor='', view='plan / section', topics=None, example=''):
    placement = {'page': page, 'match': match}
    if anchor:
        placement['anchor'] = anchor
    return {
        'id': 'dimension-' + name, 'title': title, 'view': view,
        'category': 'Dimensioned street guidance', 'description': description,
        'alt': title + '. ' + description,
        'topics': topics or ['accessibility'],
        'keywords': [name.replace('-', ' '), document, 'dimensioned', 'measurement'],
        'related': [page + ('#' + anchor if anchor else '')],
        'source_urls': [url], 'official_source_urls': [url],
        'source_placements': [placement], 'source_clause': clause,
        'source_document': document, 'dimension_rules': rules,
        'illustrative_assumptions': example,
        'source_verified': '2026-12-01',
        'source_verification': {
            'method': 'official source checked against local guidance text',
            'date': '2026-12-01',
        },
        'recipe': 'orthographic-measurement-detail',
    }


def ladot(name, title, description, old_id, rules, *, view='plan / section', topics=None, example=''):
    old = OLD['guidance-street-' + old_id]
    placement = old['source_placements'][0]
    r = metadata(name, title, description, placement['page'], placement['match'],
                 old['source_urls'][0], old['source_clause'], old['source_document'],
                 rules, anchor=placement.get('anchor', ''), view=view,
                 topics=topics, example=example)
    r['page_number'] = old['page_number']
    r['replaces'] = [old['id']]
    r['source_verification'] = {
        'method': 'exact page and source paragraph in the existing document corpus',
        'corpus': 'data/docs/ladot__complete-streets.json',
        'date': '2026-12-01',
        'note': 'Official PDF URL retained; live fetch timed out. No new numerical criteria inferred.',
    }
    return r


def finish(c, r, note1, note2=''):
    if note2:
        c.note(60, 1020, note1, width=810)
        c.note(940, 1020, note2, width=800)
    else:
        c.note(60, 1020, note1, width=1680)
    return c.save(r, family='streets')


def label(c, x, y, value, *, color=None, width=None, size=30):
    c.text(x, y, value, size, color or P['ink'], width=width)


def callout(c, points, value, width=320):
    """Put text below the leader so leftward leaders cannot strike labels."""
    c.line(points, P['muted'], 2)
    c.circle(*points[0], 5, P['emerald'])
    x, y = points[-1]
    return c.text(x+8, y+12, value, 30, P['ink'], width=width)


def lane_arrow(c, x, y, direction=1, length=100, color=None):
    straight_arrow(c, (x-length/2*direction, y), (x+length/2*direction, y), color or P['emerald'])


def bus(c, box, *, articulated=False):
    x1, y1, x2, y2 = box
    c.rect(box, P['white'], P['emerald'], 4, radius=14)
    c.rect((x1+25,y1+18,x2-25,y1+38),P['pale'])
    c.rect((x1+25,y2-38,x2-25,y2-18),P['pale'])
    c.rect((x2-47,y1+20,x2-25,y2-20),P['blue'])
    for x in (x1+60,x2-85):
        c.rect((x,y1-7,x+35,y1+5),P['ink'])
        c.rect((x,y2-5,x+35,y2+7),P['ink'])
    if articulated:
        mid = x1+(x2-x1)*.6
        for k in range(6):
            c.line([(mid+k*5,y1+6),(mid+k*5,y2-6)],P['muted'],2)


def ada_run():
    title = 'Ramp run: measure horizontally between grade breaks'
    c = Canvas(title, 'A 6-inch rise shows how the maximum slope and exterior design recommendation change the footprint.',
               view='LONGITUDINAL SECTIONS', source='U.S. Access Board ADA guide · §405.2 · Slope and Cross Slope')
    c.panel((60,220,1180,960), 'SAME ILLUSTRATIVE RISE / TWO HORIZONTAL RUNS')
    for y, run, caption, tone in ((440,720,'1:12 maximum slope',P['ink']), (775,800,'7.5% exterior recommendation',P['emerald'])):
        x=220; rise=60
        c.poly([(x,y),(x+run,y-rise),(x+run,y+50),(x,y+50)],P['cream'],P['muted'],2)
        c.line([(x-70,y),(x,y),(x+run,y-rise),(x+run+70,y-rise)],tone,5)
        label(c,x,y-160,caption,color=tone)
        c.dim_h(x,x+run,y+115,f'{run//10} in horizontal run',ref_y=y)
        c.dim_v(y-rise,y,x+run+90,'6 in rise',ref_x=x+run,label_side='left')
        c.line([(x,y),(x+run,y)],P['muted'],2,dash=(10,8))
    c.panel((1210,220,1740,960), 'DERIVED FOOTPRINT')
    label(c,1240,320,'6 in × 12 = 72 in',size=38)
    label(c,1240,385,'At the 1:12 limit.',width=450)
    label(c,1240,510,'6 in ÷ 0.075 = 80 in',size=34)
    label(c,1240,575,'At the exterior recommendation.',width=440)
    label(c,1240,725,'8 in more horizontal run',color=P['emerald'],width=440,size=36)
    label(c,1240,825,'Landing lengths are additional.',width=440)
    clause='Slope represents the proportion of vertical rise to horizontal length and is specified in the Standards as a ratio (e.g., 1:12).'
    r=metadata('ada-horizontal-ramp-run',title,'Two measured profiles translate a 6-inch illustrative rise into 72-inch and 80-inch horizontal runs; landing lengths are outside these runs.',ADA,clause,ADA_URL,clause,'U.S. Access Board ADA Guide, Chapter 4',[
        rule('1:12 running slope','maximum','ADA §405.2'),
        rule('7.5% exterior running slope','recommendation','ADA guide: Slope and Cross Slope'),
        rule('6-inch rise; 72-inch and 80-inch runs','worked example','Slope = rise / horizontal run','6 × 12 = 72; 6 / 0.075 = 80')],anchor='p2',view='section',example='6-inch rise selected to explain ratio-to-run conversion. Landing dimensions and ramp thickness are schematic.')
    return finish(c,r,'RULE: 1:12 is the maximum ADA ramp running slope. The Access Board recommends a 7.5% exterior design slope.','EXAMPLE: Both profiles rise 6 in. Dimensions refer to horizontal projection, between the two grade breaks.')


def ada_clear_width():
    title='Ramp width: the inside faces of handrails control'
    c=Canvas(title,'A measured clear passage can be narrower than the concrete slab that supports it.',view='PLAN + CROSS SECTION',source='U.S. Access Board ADA guide · §405.5 · Clear Width')
    c.panel((60,220,900,960),'PLAN / CLEAR PASSAGE')
    c.rect((200,335,770,860),P['cream'],P['muted'])
    c.rect((270,335,700,860),P['pale'])
    c.rect((245,335,270,860),P['emerald'])
    c.rect((700,335,725,860),P['emerald'])
    for y in (370,550,810):
        c.circle(257,y,13,P['ink']);c.circle(712,y,13,P['ink'])
    c.dim_h(270,700,600,'36 in min clear',ref_y=520)
    straight_arrow(c, (485,805), (485,700), P['blue'])
    straight_arrow(c, (485,460), (485,365), P['blue'])
    label(c,200,895,'Slab continues beyond the rails.',width=620)
    c.panel((930,220,1740,960),'SECTION / INSIDE-FACE MEASUREMENT')
    c.rect((1040,725,1650,790),P['cream'],P['muted'])
    c.line([(1110,725),(1110,490)],P['ink'],14)
    c.line([(1580,725),(1580,490)],P['ink'],14)
    c.circle(1110,475,22,P['emerald']);c.circle(1580,475,22,P['emerald'])
    c.rect((1132,505,1558,720),P['pale'])
    c.dim_h(1132,1558,400,'36 in min clear',ref_y=475)
    callout(c,[(1132,475),(1210,565),(1230,565)],'Measure to the leading inside edge.',width=340)
    label(c,1040,850,'Posts and rail projections must remain outside the required passage.',width=610)
    clause='Ramp runs must have a clear width of 36″ minimum (measured between handrails where provided).'
    r=metadata('ada-ramp-inside-face-clearance',title,'Plan and section identify the rail faces that establish the 36-inch clear ramp width, instead of using slab width or rail centerlines.',ADA,clause,ADA_URL,clause,'U.S. Access Board ADA Guide, Chapter 4',[
        rule('36 inches between handrails','minimum','ADA §405.5')],anchor='p2',example='Rail height, rail diameter, slab thickness and width beyond the rails are schematic; no handrail height or structural design is prescribed.')
    return finish(c,r,'RULE: Provide 36 in minimum between handrails where they are present. Applicable means-of-egress rules can require more width.','READ THE FACES: The green clear zone stops at each rail’s inside face; it does not extend to the slab edges.')


def ada_cross_slope():
    title='Cross slope: convert the ratio into an edge elevation difference'
    c=Canvas(title,'The same 36-inch illustrative width is used for both calculations; vertical change is exaggerated for visibility.',view='CROSS SECTIONS',source='U.S. Access Board ADA guide · §§405.2–405.3 · Slope and Cross Slope')
    for x,tag,drop,calc,col in ((60,'ADA MAXIMUM CROSS SLOPE','0.75 in','36 in ÷ 48 = 0.75 in',P['ink']),(930,'EXTERIOR DESIGN RECOMMENDATION','0.54 in','36 in × 0.015 = 0.54 in',P['emerald'])):
        c.panel((x,220,x+810,960),tag)
        left=x+130;right=x+650;top=480;fall=70 if x==60 else 50
        c.poly([(left,top),(right,top+fall),(right,top+fall+60),(left,top+60)],P['cream'],P['muted'])
        c.line([(left,top),(right,top+fall)],col,6)
        c.line([(left,top),(right,top)],P['muted'],2,dash=(10,7))
        c.dim_h(left,right,365,'36 in example width',ref_y=top)
        c.dim_v(top,top+fall,right+55,drop,ref_x=right,label_side='left')
        label(c,left,660,'1:48 maximum' if x==60 else '1.5% recommended',color=col,size=36)
        label(c,left,745,calc,size=34,width=600)
        label(c,left,830,'Across the ramp, perpendicular to travel.',width=580)
    clause='No other changes in level other than the running slope (1:12 maximum) and cross slope (1:48 maximum) are permitted.'
    r=metadata('ada-cross-slope-drop',title,'Two transverse ramp sections convert maximum and recommended cross slopes to measurable edge-to-edge drops for a 36-inch illustrative width.',ADA,'Slope represents the proportion of vertical rise to horizontal length',ADA_URL,clause,'U.S. Access Board ADA Guide, Chapter 4',[
        rule('1:48 cross slope','maximum','ADA §405.3'),
        rule('1.5% exterior cross slope','recommendation','ADA guide: Slope and Cross Slope'),
        rule('0.75-inch and 0.54-inch drops over 36 inches','worked example','Slope = elevation difference / horizontal width','36 / 48 = 0.75; 36 × 0.015 = 0.54')],anchor='p2',view='section',example='36-inch width chosen for calculation; profile vertical scale is exaggerated.')
    return finish(c,r,'RULE: Cross slope is measured across the ramp. It is separate from running slope along the direction of travel.','EXAMPLE: 36 in × 1:48 gives a 0.75 in edge difference. The 1.5% recommendation gives 0.54 in.')


def ada_rise_and_landings():
    title='Ramp footprint: a 30-inch rise needs run length plus landings'
    c=Canvas(title,'An ADA example at the steepest permitted slope. The landings do not contribute to the 30-foot horizontal run.',view='LONGITUDINAL SECTION',source='U.S. Access Board ADA Standards · §§405.2, 405.6, 405.7.3')
    c.panel((60,220,1740,960),'WORKED EXAMPLE / ONE RAMP RUN')
    x0,x1,x2,x3=170,360,1440,1630; y=690;rise=90
    c.poly([(x0,y),(x1,y),(x2,y-rise),(x3,y-rise),(x3,790),(x0,790)],P['cream'],P['muted'],2)
    c.line([(x0,y),(x1,y),(x2,y-rise),(x3,y-rise)],P['emerald'],7)
    c.line([(x1,y),(x2,y)],P['muted'],2,dash=(12,8))
    c.dim_h(x0,x1,420,'60 in min',ref_y=y)
    c.dim_h(x1,x2,500,'30 ft calculated horizontal run',ref_y=y)
    c.dim_h(x2,x3,420,'60 in min',ref_y=y-rise)
    c.dim_v(y-rise,y,1640,'30 in max rise',ref_x=x2,label_side='left')
    label(c,145,300,'BOTTOM LANDING',color=P['emerald'])
    label(c,1250,300,'TOP LANDING',color=P['emerald'])
    label(c,600,340,'30 in × 12 = 360 in = 30 ft',size=38)
    label(c,630,570,'1:12 maximum',size=34,color=P['emerald'])
    label(c,200,850,'At 60-inch landings, the example needs 40 ft overall.',size=36)
    r=metadata('ada-ramp-run-plus-landings',title,'A longitudinal dimension chain separates the 30-foot ramp run at a 30-inch rise from its two 60-inch minimum landings; the worked footprint totals 40 feet.',ADA,'The height of runs is limited (30″ maximum)',ADA_URL,'The height of runs is limited (30″ maximum). ADA §405.7.3: Landings shall have a clear length of 60 inches (1525 mm) long minimum.','U.S. Access Board ADA Guide, Chapter 4',[
        rule('30-inch rise per run','maximum','ADA §405.6'),rule('60-inch landing length','minimum','ADA §405.7.3'),
        rule('1:12 ramp slope','maximum','ADA §405.2'),
        rule('30-foot horizontal run and 40-foot total footprint','worked example','30-inch rise at maximum slope, plus minimum landing lengths','30 × 12 / 12 = 30 ft; 5 + 30 + 5 = 40 ft')],anchor='p3',view='section',example='The example combines the maximum run rise and slope with minimum straight landing lengths. Drawing not to a uniform horizontal/vertical scale.')
    return finish(c,r,'RULE: Rise is limited to 30 in per ramp run. A landing is required at the top and bottom of each run.','EXAMPLE: 30 ft of run + 5 ft at each end = 40 ft overall. A gentler slope or longer landing increases the footprint.')


def ada_turning_landing():
    title='Turning landing: preserve the entire clear turning rectangle'
    c=Canvas(title,'Plan detail shows the usable landing inside rail faces and the separate handrail-extension measurement.',view='PLAN DETAILS',source='U.S. Access Board ADA guide · §405.7 / §505.10.1 · Landings and handrail extensions')
    c.panel((60,220,1080,960),'DIRECTION CHANGE / LANDING')
    c.rect((190,325,810,900),P['cream'],P['muted'])
    c.rect((230,365,730,865),P['pale'],P['emerald'],3)
    c.rect((730,610,980,865),P['pale'])
    c.rect((230,865,500,940),P['pale'])
    c.line([(210,940),(210,345),(750,345),(750,590),(980,590)],P['ink'],8)
    c.line([(520,940),(520,885),(980,885)],P['ink'],8)
    c.dim_h(230,730,325,'60 in min clear',ref_y=365)
    c.dim_v(365,865,140,'60 in min clear',ref_x=230)
    draw_arrow(c, 475, 745, kind='right', length=225, heading=0, color=P['blue'])
    straight_arrow(c, (780,735), (940,735), P['blue'])
    label(c,300,435,'CLEAR LANDING',color=P['emerald'],size=34)
    label(c,300,485,'Keep posts, rails and edge protection outside.',width=380)
    c.panel((1110,220,1740,960),'EXTENSION / SAME DIRECTION AS RUN')
    c.rect((1160,520,1670,820),P['pale'])
    c.line([(1160,580),(1480,580),(1480,630)],P['ink'],12)
    c.line([(1340,485),(1340,840)],P['muted'],2,dash=(10,8))
    c.dim_h(1340,1480,420,'12 in min',ref_y=580)
    label(c,1160,325,'Ramp run ends here',width=430)
    c.line([(1340,365),(1340,485)],P['muted'],2)
    straight_arrow(c, (1190,715), (1510,715), P['blue'])
    label(c,1160,865,'To the start of the rail return.',width=520)
    clause='Intermediate landings between runs must be at least 60″ wide clear and 60″ long clear where ramps change direction (any change from linear).'
    r=metadata('ada-turning-landing-and-rail',title,'A 60-by-60-inch clear rectangle is kept free of rails and posts at a ramp direction change; an enlarged detail measures the 12-inch rail extension to the start of its return.',ADA,clause,ADA_URL,clause,'U.S. Access Board ADA Guide, Chapter 4',[
        rule('60 by 60 inches clear at direction changes','minimum','ADA §405.7.4'),
        rule('12-inch straight handrail extension to start of return radius','minimum','ADA §505.10.1; guide Handrail Continuity and Extensions')],anchor='p3',view='plan',example='Ramp widths and rail diameters schematic. Inside continuous rails at doglegs/switchbacks can turn or wrap as the guide states.')
    return finish(c,r,'RULE: The 60 × 60 in turning clearance cannot be occupied by handrails, edge protection or posts.','EXTENSIONS: Keep 12 in in the direction of the run; inside continuous rails at switchbacks can turn or wrap.')


def curb_landing():
    title='Curb-ramp landing: depth is perpendicular to the curb'
    c=Canvas(title,'Los Angeles Complete Streets guidance: a landing depth and slope check shown in plan and section.',view='PLAN + SECTION',source='Los Angeles Complete Streets Design Guide · PDF p. 183 · Curb Ramps')
    c.panel((60,220,980,960),'PLAN / DEPTH MEASUREMENT')
    c.rect((150,330,875,840),P['cream'],P['muted'])
    c.rect((150,330,875,550),P['pale'])
    c.rect((460,550,720,840),P['white'],P['muted'])
    c.poly([(300,840),(460,550),(460,840)],P['gray'],P['muted'])
    c.poly([(720,550),(875,840),(720,840)],P['gray'],P['muted'])
    c.line([(150,840),(875,840)],P['ink'],6)
    c.dim_v(330,550,240,'4 ft min',ref_x=460)
    straight_arrow(c, (590,740), (590,585), P['blue'])
    label(c,500,385,'LEVEL LANDING',color=P['emerald'])
    label(c,500,440,'≤ 2% in any direction',width=340)
    label(c,450,870,'CURB / STREET',color=P['muted'])
    c.panel((1010,220,1740,960),'SECTION / LANDING ELEVATIONS')
    c.poly([(1120,535),(1600,575),(1600,640),(1120,600)],P['cream'],P['muted'])
    c.line([(1120,535),(1600,575)],P['emerald'],6)
    c.line([(1120,535),(1600,535)],P['muted'],2,dash=(10,8))
    c.dim_h(1120,1600,420,'4 ft example depth',ref_y=535)
    c.dim_v(535,575,1650,'0.96 in',ref_x=1600,label_side='left')
    label(c,1120,700,'48 in × 0.02 = 0.96 in',size=34)
    label(c,1120,775,'Maximum elevation difference across the illustrated 4 ft at 2%.',width=520)
    r=ladot('ladot-curb-landing-depth',title,'A plan locates the 4-foot minimum landing depth normal to the curb; a section translates the 2-percent limit to a 0.96-inch edge difference over 4 feet.','ramp-landing-space',[
        rule('4-foot landing dimension perpendicular to curb','minimum','LADOT Complete Streets, PDF p.183'),
        rule('2% landing slope in any direction','maximum','LADOT Complete Streets, PDF p.183'),
        rule('0.96-inch difference over 4 feet','worked example','4-foot landing at 2%','48 × .02 = .96 in')],example='Section vertical change exaggerated. Ramp length, width and flare slopes are schematic; use applicable accessibility criteria.')
    return finish(c,r,'SOURCE SCOPE: These are the Los Angeles guide’s stated landing criteria; the plate does not substitute other ADA or PROWAG limits.','EXAMPLE: At exactly 4 ft and 2%, the landing’s edge elevation difference is 0.96 in. Check slopes in both directions.')


def gate_setback():
    title='Driveway gate: reserve queue space behind the property line'
    c=Canvas(title,'The 20-foot dimension begins at the property line, beyond the sidewalk crossing.',view='PLAN',source='Los Angeles Complete Streets Design Guide · PDF p. 187 · Driveways')
    c.panel((60,220,1740,960),'DRIVEWAY ENTRY / PROPERTY-LINE DATUM')
    c.rect((130,300,1640,440),P['road'])
    c.rect((130,440,1640,620),P['cream'])
    c.line([(130,440),(1640,440)],P['ink'],5)
    c.rect((650,440,1050,890),P['gray'])
    c.rect((650,440,1050,620),P['pale'])
    c.line([(130,620),(1640,620)],P['emerald'],4,dash=(18,10))
    c.line([(650,885),(1050,885)],P['ink'],12)
    c.rect((765,655,935,855),P['white'],P['muted'],3,radius=16)
    c.rect((785,800,915,830),P['blue'])
    straight_arrow(c, (850,515), (850,590), P['emerald'])
    c.dim_v(620,885,1150,'20 ft min',ref_x=1050)
    label(c,170,350,'STREET',color=P['white'])
    label(c,170,490,'CONTINUOUS SIDEWALK',color=P['emerald'])
    label(c,170,645,'PROPERTY LINE',color=P['emerald'])
    callout(c,[(990,885),(1300,860),(1320,860)],'Entry gate',width=280)
    label(c,1360,660,'Queue behind this line so the vehicle leaves the pedestrian path clear.',width=260)
    r=ladot('ladot-gate-property-line-setback',title,'Plan identifies the property line as the start of the 20-foot gate setback, preserving the sidewalk crossing outside the vehicle waiting space.','driveway-gate-queue',[
        rule('20-foot gate setback from property line','minimum in stated guidance','LADOT Complete Streets, PDF p.187')],view='plan',topics=['accessibility','curb-parking-loading'],example='Vehicle footprint, sidewalk depth and driveway width schematic; the guide gives no vehicle storage capacity beyond the stated gate setback.')
    return finish(c,r,'GUIDANCE: Locate the entry gate at least 20 ft from the property line so waiting vehicles do not obstruct the pedestrian path.','DATUM: Curb face, sidewalk edge and property line are different lines. Confirm their surveyed locations before laying out the gate.')


def convenience_strip():
    title='Long planting strip: retain a walkable strip beside parked cars'
    c=Canvas(title,'An 18-inch convenience strip connects vehicle doors to the sidewalk where planting extends more than 10 feet.',view='PLAN + CROSS SECTION',source='Los Angeles Complete Streets Design Guide · PDF p. 83 · Parkway Strip')
    c.panel((60,220,1120,960),'PLAN / CONTINUOUS WALKABLE EDGE')
    c.rect((140,335,1040,450),P['cream'])
    c.rect((140,450,1040,690),P['pale'],P['emerald'],2)
    c.rect((140,690,1040,790),P['white'],P['emerald'],3)
    c.rect((140,790,1040,900),P['road'])
    c.line([(140,790),(1040,790)],P['ink'],5)
    c.dim_h(140,1040,325,'Planting length > 10 ft',ref_y=450)
    c.dim_v(690,790,1010,'18 in',ref_x=890,label_side='left')
    label(c,200,365,'SIDEWALK',color=P['muted'])
    label(c,200,515,'PLANTING AREA',color=P['emerald'],size=36)
    label(c,185,720,'WALKABLE CONVENIENCE STRIP',color=P['emerald'])
    draw_arrow(c, 800, 805, kind='left', length=140, heading=0, color=P['blue'])
    c.panel((1150,220,1740,960),'SECTION / STRIP AT BACK OF CURB')
    c.rect((1210,580,1390,750),P['pale'])
    c.rect((1390,580,1600,660),P['cream'],P['muted'])
    c.rect((1600,580,1640,740),P['gray'],P['muted'])
    c.rect((1640,740,1690,800),P['road'])
    c.dim_h(1390,1600,450,'18 in walkable',ref_y=580)
    callout(c,[(1600,580),(1570,820),(1270,820)],'Back of curb',width=360)
    label(c,1210,315,'Planting',color=P['emerald'])
    label(c,1210,885,'Separate planting from access at the curb.',width=460)
    r=ladot('ladot-parkway-convenience-strip',title,'Plan and section distinguish the 18-inch walkable convenience strip from planting and curb width, with the guide’s more-than-10-foot planting-length trigger.','parkway-convenience-strip',[
        rule('18-inch walkable strip where planting extends more than 10 feet along curb','guidance','LADOT Complete Streets, PDF p.83')],topics=['curb-parking-loading','accessibility'],example='Planting width, sidewalk width, curb dimensions and street elevation schematic.')
    return finish(c,r,'GUIDANCE: Provide an 18 in walkable convenience strip when planting areas extend more than 10 ft along the curb.','MEASUREMENT: The strip is behind the curb. The curb top is not part of the illustrated 18 in walking surface.')


def parking_meter():
    title='Parking meter: combine curb offset with the front of the stall'
    c=Canvas(title,'The two placement directions must be resolved together; the meter belongs in the amenity zone.',view='PLAN + OFFSET DETAIL',source='Los Angeles Complete Streets Design Guide · PDF p. 101 · Parking Meters')
    c.panel((60,220,1120,960),'PLAN / FRONT OF STALL')
    c.rect((150,340,1050,590),P['cream'])
    c.rect((150,590,1050,925),P['road'])
    c.line([(150,590),(1050,590)],P['ink'],6)
    c.line([(240,590),(240,850),(910,850),(910,590)],P['white'],4)
    c.rect((320,645,825,785),P['white'],P['muted'],2,radius=12)
    c.rect((750,660,795,770),P['blue'])
    c.circle(910,495,23,P['emerald'])
    c.line([(910,495),(910,590)],P['muted'],2,dash=(10,7))
    c.dim_v(495,590,1010,'18–24 in',ref_x=910,label_side='left')
    straight_arrow(c, (830,885), (990,885), P['white'])
    label(c,360,875,'VEHICLE DIRECTION',color=P['white'])
    label(c,160,390,'AMENITY ZONE',color=P['emerald'])
    callout(c,[(910,495),(880,300),(620,300)],'Front end of the stall',width=380)
    c.panel((1150,220,1740,960),'ENLARGED OFFSET')
    c.rect((1220,330,1650,650),P['cream'])
    c.rect((1220,650,1650,760),P['road'])
    c.line([(1220,650),(1650,650)],P['ink'],6)
    c.circle(1450,445,28,P['emerald'])
    c.dim_v(445,650,1330,'18–24 in',ref_x=1450)
    label(c,1220,800,'Measured from curbline to the meter placement.',width=440)
    r=ladot('ladot-meter-front-and-offset',title,'A plan combines the front-of-stall location with the 18-to-24-inch curbline offset, enlarged to make the reference curb line legible.','meter-stall-orientation',[
        rule('18–24 inches from curbline, at front of each stall','guidance range','LADOT Complete Streets, PDF p.101')],view='plan',topics=['curb-parking-loading'],example='Meter dot indicates placement; meter body dimensions, vehicle size and stall length are schematic. Source does not define meter-body face versus post centerline.')
    return finish(c,r,'GUIDANCE: Place single-space meters in the amenity zone, 18–24 in from the curbline and at the front end of each stall.','DETAIL: The placement point is schematic. Confirm the agency’s hardware detail for the exact post/body reference.')


def pay_station():
    title='Pay stations and directions have different spacing limits'
    c=Canvas(title,'An illustrative 200-foot station spacing needs intermediate wayfinding to maintain signs no more than 100 feet apart.',view='PLAN + CURB DETAIL',source='Los Angeles Complete Streets Design Guide · PDF p. 102 · Multi-Space Parking Meters')
    c.panel((60,220,1740,670),'ALONG THE CURB / WORKED SPACING EXAMPLE')
    c.rect((160,390,1620,550),P['cream'])
    c.line([(160,550),(1620,550)],P['ink'],5)
    for x in (220,1520):
        c.rect((x-22,445,x+22,515),P['emerald'],radius=4)
    for x in (220,870,1520):
        c.circle(x,570,12,P['blue'])
    c.dim_h(220,1520,330,'Approx. 150–200 ft between stations',ref_y=445)
    c.dim_h(220,870,615,'100 ft max: signs',ref_y=570)
    c.dim_h(870,1520,615,'100 ft max: signs',ref_y=570)
    label(c,625,430,'PAY STATION',color=P['emerald'])
    straight_arrow(c, (640,485), (260,485), P['emerald'])
    straight_arrow(c, (1090,485), (1480,485), P['emerald'])
    c.panel((60,700,870,960),'ACROSS THE CURB')
    c.rect((130,775,800,880),P['cream'])
    c.line([(130,880),(800,880)],P['ink'],5)
    c.rect((210,780,250,825),P['emerald'])
    c.dim_v(825,880,380,'18 in min',ref_x=250)
    label(c,515,805,'Amenity zone',color=P['emerald'])
    c.panel((900,700,1740,960),'RELATIONSHIP TO PARKING SUPPLY')
    label(c,930,775,'One station for 8–10 spaces',size=36)
    label(c,930,845,'Check both walking distance and stall count.',width=730)
    r=ladot('ladot-pay-station-spacing',title,'A dimension chain distinguishes approximate station spacing from the maximum spacing of directional signs; an inset shows the minimum curbline offset.','pay-station-directions',[
        rule('150–200 feet station spacing','approximate guidance','LADOT Complete Streets, PDF p.102'),
        rule('One station every 8–10 spaces','guidance','LADOT Complete Streets, PDF p.102'),
        rule('100 feet between directional signs','maximum','LADOT Complete Streets, PDF p.102'),
        rule('18 inches from curbline','minimum in guidance','LADOT Complete Streets, PDF p.102'),
        rule('200-foot span with a sign at midpoint','worked example','100-foot maximum sign spacing','200 / 2 = 100 ft')],view='plan',topics=['curb-parking-loading'],example='The upper diagram uses the 200-foot end of the approximate station-spacing range. Station and sign bodies are schematic.')
    return finish(c,r,'GUIDANCE: Stations every 8–10 spaces, approximately 150–200 ft apart; direction signs no more than 100 ft apart.','OFFSET: Locate pay stations at least 18 in from curbline. A curb-extension location can preserve a narrow sidewalk’s clear route.')


def parklet_edges():
    title='Parklet ends: measure the protective offset from the platform'
    c=Canvas(title,'Four feet of separation at each end is outside the platform; the pedestrian entry and drainage have separate functions.',
             view='PLAN + SECTION',source='Los Angeles Complete Streets Design Guide · PDF p. 114 · Parklets')
    c.panel((60,220,1740,670),'PLAN / PROTECTED PLATFORM ENDS')
    c.rect((130,305,1660,405),P['cream'])
    c.line([(130,405),(1660,405)],P['ink'],5)
    c.rect((130,405,1660,610),P['road'])
    c.rect((440,405,1360,595),P['pale'],P['emerald'],3)
    c.rect((420,520,1380,560),P['emerald'])
    c.rect((275,420,300,570),P['white'],P['ink'],2)
    c.rect((1500,420,1525,570),P['white'],P['ink'],2)
    c.dim_h(300,440,465,'4 ft',ref_y=595)
    c.dim_h(1360,1500,465,'4 ft',ref_y=595)
    label(c,690,445,'PARKLET PLATFORM',color=P['emerald'],size=34)
    callout(c,[(280,555),(210,610),(165,610)],'Wheel stop',width=300)
    callout(c,[(1180,540),(1180,610),(1230,610)],'Traffic-facing protection',width=440)
    c.panel((60,700,950,960),'SECTION / FLUSH PEDESTRIAN ENTRY')
    c.rect((130,805,440,890),P['cream'])
    c.rect((440,805,850,835),P['pale'],P['emerald'],3)
    c.line([(130,805),(850,805)],P['emerald'],5)
    c.rect((440,885,850,925),P['road'])
    c.arrow((590,870),(780,870),P['blue'],4,purpose='drainage')
    label(c,130,745,'Sidewalk',color=P['muted'])
    label(c,530,745,'Platform',color=P['emerald'])
    c.panel((980,700,1740,960),'TWO DETAILS THAT MUST WORK TOGETHER')
    label(c,1010,775,'Entry flush with curb and sidewalk.',width=680,size=32)
    label(c,1010,855,'Preserve drainage beneath the platform.',width=680,size=32)
    r=ladot('ladot-parklet-end-protection',title,'A dimension chain locates each wheel stop four feet beyond the parklet platform end, while a cross section distinguishes a flush pedestrian entry from drainage underneath.','parklet-protective-edges',[
        rule('Wheel stops 4 feet from both platform ends','guidance','LADOT Complete Streets, PDF p.114'),
        rule('Parklet entry flush with curb and sidewalk','guidance','LADOT Complete Streets, PDF p.114'),
        rule('Drainage not inhibited beneath platform','guidance','LADOT Complete Streets, PDF p.114')],topics=['curb-parking-loading','accessibility'],example='Platform length, protection width, drainage opening and construction depth schematic. Wheel-stop face is shown as measurement datum; confirm agency detail.')
    r['source_clause'] += ' To enhance accessibility, the entry of the parklet should be flush with the curb and sidewalk. Drainage must not be inhibited.'
    return finish(c,r,'GUIDANCE: Wheel stops are 4 ft from each end of the platform. This space does not enlarge the usable platform.','CONNECTION: The entry is flush with the sidewalk; the platform structure must also allow roadway drainage to continue.')


def bus_bulb_length():
    title='Bus bulb length: exclude both tapers from the usable platform'
    c=Canvas(title,'The 60-foot dimension follows the full-width portion. A separate detail identifies the 45-degree return.',
             view='PLAN + TAPER DETAIL',source='Los Angeles Complete Streets Design Guide · PDF p. 118 · Bus Bulbs')
    c.panel((60,220,1740,680),'PLAN / FULL-WIDTH PLATFORM')
    c.rect((130,310,1650,410),P['cream'])
    c.rect((130,410,1650,610),P['road'])
    c.poly([(220,410),(360,550),(1420,550),(1560,410)],P['pale'],P['emerald'],4)
    c.dim_h(360,1420,325,'60 ft min — tapers excluded',ref_y=550)
    c.line([(360,410),(360,565)],P['muted'],2,dash=(10,7))
    c.line([(1420,410),(1420,565)],P['muted'],2,dash=(10,7))
    label(c,675,440,'FULL-WIDTH PLATFORM',color=P['emerald'],size=34)
    label(c,215,575,'Taper',color=P['white'])
    label(c,1430,575,'Taper',color=P['white'])
    c.panel((60,710,900,960),'RETURN ANGLE')
    c.line([(150,810),(300,810),(400,910),(710,910)],P['emerald'],6)
    c.line([(300,810),(600,810)],P['muted'],2,dash=(10,7))
    label(c,390,825,'45° return',size=34)
    c.panel((930,710,1740,960),'PLATFORM WIDTH / GUIDANCE')
    label(c,960,775,'8–10 ft preferred; 6 ft minimum',size=34,width=720)
    label(c,960,845,'Check shelter, boarding and accessible-route requirements together.',width=710)
    r=ladot('ladot-bus-bulb-usable-length',title,'Plan separates the 60-foot full-width bus platform from its two tapers and identifies the 45-degree return; width guidance is kept separate from the boarding-area requirements.','simultaneous-bus-arrivals',[
        rule('60-foot length excluding curb-extension tapers','minimum in guidance','LADOT Complete Streets, PDF p.118'),
        rule('45-degree return angle','guidance','LADOT Complete Streets, PDF p.118'),
        rule('8–10-foot preferred width, 6-foot minimum','guidance','LADOT Complete Streets, PDF p.118')],view='plan',topics=['transit','curb-parking-loading'],example='Platform width and return length are diagrammatic; this does not claim that a 6-foot bulb alone supplies the full accessible boarding area.')
    r['source_clause'] += ' Bus stop bulbs should preferably be 8’ to 10’ wide (or minimum 6’) to comfortably accommodate a bus shelter. Bus bulb tapers should have a return angle of 45 degrees.'
    return finish(c,r,'GUIDANCE: Count at least 60 ft along the full-width platform. Do not include taper lengths in that dimension.','SCOPE: These are LADOT bulb dimensions. Provide the applicable clear boarding area and pedestrian route in addition to checking bulb geometry.')


def bus_multiple():
    title='Multiple buses: distinguish platform length, bus gap and tail clearance'
    c=Canvas(title,'Los Angeles guidance uses different dimensions for each function; vehicle silhouettes are schematic.',
             view='PLANS',source='Los Angeles Complete Streets Design Guide · PDF p. 118 · Bus Bulbs')
    c.panel((60,220,1740,610),'MULTIPLE ARRIVALS / STANDARD BUSES')
    c.rect((210,330,1640,440),P['pale'],P['emerald'],3)
    c.rect((210,440,1640,550),P['road'])
    c.dim_h(210,1640,290,'120 ft platform guidance',ref_y=330)
    bus(c,(460,455,930,535));bus(c,(1040,455,1510,535))
    c.dim_h(930,1040,580,'5 ft min gap',ref_y=535)
    c.line([(330,440),(330,550)],P['muted'],3,dash=(10,7))
    c.dim_h(330,460,490,'10 ft',ref_y=535)
    callout(c,[(330,550),(300,555),(115,555)],'Intersection edge',width=280)
    c.panel((60,640,1740,960),'ARTICULATED BUS ARRIVALS')
    c.rect((210,740,1640,830),P['pale'],P['emerald'],3)
    c.rect((210,830,1640,930),P['road'])
    c.dim_h(210,1640,700,'140 ft platform guidance',ref_y=740)
    bus(c,(340,845,900,915),articulated=True);bus(c,(1000,845,1560,915),articulated=True)
    label(c,230,760,'Use the actual fleet and stopping positions to confirm the usable length.',size=30)
    r=ladot('ladot-multiple-bus-clearances',title,'Two plans retain the guide’s 120-foot and 140-foot multiple-arrival platform lengths, while separately measuring the 5-foot inter-bus clearance and 10-foot clearance behind the rear bus.','simultaneous-bus-arrivals',[
        rule('120-foot platform; 140 feet for articulated buses','guidance for simultaneous arrivals','LADOT Complete Streets, PDF p.118'),
        rule('5-foot clearance between buses','minimum in guidance','LADOT Complete Streets, PDF p.118'),
        rule('10-foot clearance behind back of bus','guidance','LADOT Complete Streets, PDF p.118')],view='plan',topics=['transit'],example='Bus lengths and stopping positions schematic. This plate does not infer an exact fleet capacity solely from platform length.')
    r['source_clause'] += ' Longer bus bulbs should accommodate at least a 5’ clearance between multiple buses. A 10’ clearance behind the back of the bus should be provided to prevent the back end of buses from protruding into the intersection.'
    return finish(c,r,'GUIDANCE: For simultaneous arrivals, use 120 ft of platform, or 140 ft for articulated buses, excluding tapers.','CLEARANCES: Provide at least 5 ft between buses and 10 ft behind the last bus at the intersection. Confirm actual fleet positioning.')


def boarding_area():
    title='Transit boarding area: 8 feet perpendicular, 5 feet parallel'
    c=Canvas(title,'PROWAG R309: measure from the curb face and keep the two slope directions separate.',view='PLAN + SECTION',source='U.S. Access Board PROWAG · R309.1.1.1–R309.1.1.2 · Boarding and alighting areas')
    c.panel((60,220,1040,960),'PLAN / CLEAR BOARDING AND ALIGHTING AREA')
    c.rect((140,325,940,780),P['cream'])
    c.rect((440,340,715,780),P['pale'],P['emerald'],4)
    c.line([(140,780),(940,780)],P['ink'],6)
    c.rect((140,780,940,910),P['road'])
    bus(c,(230,805,890,890))
    c.rect((620,780,715,815),P['blue'])
    c.dim_h(440,715,320,'60 in min (5 ft)',ref_y=340)
    c.dim_v(340,780,390,'96 in min (8 ft)',ref_x=440,label_side='left')
    label(c,455,425,'CLEAR AREA',color=P['emerald'],size=34)
    straight_arrow(c, (680,735), (680,555), P['blue'])
    label(c,455,595,'Perpendicular to curb',width=220)
    c.panel((1070,220,1740,960),'SECTION / PERPENDICULAR SLOPE')
    c.poly([(1180,500),(1640,540),(1640,605),(1180,565)],P['cream'],P['muted'])
    c.line([(1180,500),(1640,540)],P['emerald'],6)
    c.dim_h(1180,1640,385,'96 in example',ref_y=500)
    c.line([(1180,500),(1640,500)],P['muted'],2,dash=(10,7))
    c.dim_v(500,540,1680,'2 in',ref_x=1640,label_side='left')
    label(c,1180,670,'1:48 (2.1%) maximum',size=32,width=500)
    label(c,1180,735,'96 in ÷ 48 = 2 in maximum edge difference.',width=490)
    label(c,1180,850,'Parallel slope follows the street grade.',width=490)
    clause='Boarding and alighting areas shall have a clear length of 96 inches (2440 mm) minimum, measured perpendicular to the face of the curb or street edge, and a clear width of 60 inches (1525 mm) minimum, measured parallel to the street.'
    r=metadata('prowag-boarding-area-directions',title,'Plan and section identify the 96-inch perpendicular and 60-inch parallel dimensions, and translate the perpendicular 1:48 limit into a 2-inch drop across the minimum 96-inch length.',PROWAG,'U.S. DOT adopted them, without changes, as its ADA standard for new construction and alterations of transit stops in the public right-of-way.',PROWAG_URL+'#r309-transit-stops-and-transit-shelters',clause,'U.S. Access Board PROWAG, R309',[
        rule('96-inch perpendicular clear length; 60-inch parallel clear width','minimum','PROWAG R309.1.1.1'),
        rule('1:48 perpendicular slope; parallel slope same as street grade','maximum / alignment requirement','PROWAG R309.1.1.2'),
        rule('2-inch perpendicular edge difference across 96 inches','worked example','PROWAG R309.1.1.2 slope limit','96 / 48 = 2 in')],topics=['transit','accessibility'],example='Vertical section exaggerated; bus size and door location schematic. Locate an area at each accessible vehicle entry and exit.')
    return finish(c,r,'RULE: The clear area serves each accessible vehicle entry and exit. Keep furniture and shelter elements out of it.','DIRECTIONS: 96 in is perpendicular to curb; 60 in is parallel. Parallel slope matches the street, while perpendicular slope is limited to 1:48.')


def dib_gutter():
    title='Two-way bikeway: locate the centerline by the usable riding surface'
    c=Canvas(title,'DIB 89-02 requires at least 3 feet of paved width in the lane beside the gutter; the gutter can shift the usable midpoint.',
             view='PLAN + CROSS SECTION',source='Caltrans DIB 89-02 · §3.4(2) · Printed p. 23 (PDF p. 27)')
    c.panel((60,220,1140,960),'PLAN / LANE NEXT TO GUTTER')
    c.rect((150,345,1050,800),P['pale'],P['emerald'],3)
    c.rect((150,345,1050,465),P['gray'],P['muted'])
    c.line([(150,345),(1050,345)],P['ink'],8)
    c.line([(150,635),(1050,635)],P['yellow'],5,dash=(34,20))
    c.dim_v(465,635,1000,'3 ft min paved',ref_x=900,label_side='left')
    lane_arrow(c,390,550,1,230);lane_arrow(c,700,725,-1,230)
    label(c,210,375,'GUTTER PAN',color=P['muted'])
    callout(c,[(600,635),(600,820),(350,820)],'Centerline can shift toward the center of the asphalt riding surface.',width=680)
    c.panel((1170,220,1740,960),'SECTION / START AT THE GUTTER JOINT')
    c.rect((1220,500,1270,650),P['cream'],P['muted'])
    c.poly([(1270,560),(1380,585),(1380,650),(1270,650)],P['gray'],P['muted'])
    c.rect((1380,585,1680,650),P['pale'],P['emerald'],2)
    c.dim_h(1380,1680,430,'3 ft min',ref_y=585)
    callout(c,[(1380,585),(1380,740),(1220,740)],'Gutter / asphalt joint',width=440)
    label(c,1220,850,'Dimension is for the lane beside the gutter.',width=470)
    clause='Where the two-way bikeway is at street-level adjacent to a gutter pan, a minimum paved width of 3 feet must be provided in the lane next to the gutter.'
    r=metadata('dib89-gutter-and-usable-lane',title,'A plan and section measure the 3-foot paved lane outside the gutter and explain why a two-way bikeway centerline can be offset from the curb-to-buffer midpoint.',DIB,'Two-way: same as a Class I bike path',DIB_URL+'#page=27',clause,'Caltrans DIB 89-02, Section 3.4(2)',[
        rule('3-foot paved width in lane adjacent to gutter','minimum','DIB 89-02 §3.4(2)')],topics=['bikeways'],example='Gutter width and other lane width schematic. The plate does not set the full two-way facility width; DIB89 refers that criterion to HDM1003.1.')
    return finish(c,r,'RULE: For this street-level two-way condition, provide at least 3 ft of paved width in the lane next to the gutter.','DATUM: Measure from the gutter/asphalt joint to the centerline. Set the full bikeway width using the applicable Class I criteria.')


def dib_parking_clearances():
    title='Parking buffer: the cross-street width and access opening are different'
    c=Canvas(title,'DIB 89-02 shows a wider buffer at accessible parking and a separate 5-foot opening through continuous separation.',
             view='PLAN',source='Caltrans DIB 89-02 · §§3.1(4), 3.2, 3.3(4) · Printed pp. 19–21')
    c.panel((60,220,1740,960),'PLAN / TWO PERPENDICULAR MEASUREMENTS')
    c.rect((160,330,1620,480),P['cream'])
    c.rect((160,480,1620,630),P['pale'],P['emerald'],3)
    c.poly([(160,630),(1620,630),(1620,830),(1060,830),(1060,750),(160,750)],P['white'],P['muted'],2)
    c.poly([(160,750),(1060,750),(1060,830),(1620,830),(1620,910),(160,910)],P['road'])
    c.rect((160,660,710,710),P['emerald']);c.rect((910,660,1060,710),P['emerald'])
    c.rect((1060,685,1620,735),P['emerald'])
    c.rect((710,630,910,750),P['pale'])
    straight_arrow(c, (810,595), (810,415), P['blue'])
    c.dim_h(710,910,700,'5 ft min opening',ref_y=660)
    c.dim_v(630,750,450,'3 ft min',ref_x=580)
    c.dim_v(630,830,1490,'5 ft min',ref_x=1410,label_side='left')
    label(c,220,375,'SIDEWALK',color=P['muted'])
    label(c,220,525,'SEPARATED BIKEWAY',color=P['emerald'],size=34)
    label(c,230,830,'PARKING',color=P['white'])
    label(c,1130,860,'ACCESSIBLE PARKING',color=P['white'])
    callout(c,[(1060,685),(1060,290),(1090,290)],'Continuous barrier or raised island',width=620)
    clause='Keep 5 ft clear for pedestrians where an inflexible barrier meets parking, and next to accessible parking. Leave a 5 ft opening where continuous barriers, islands or curbs are used at parking.'
    r=metadata('dib89-parking-buffer-versus-opening',title,'A plan separates the buffer width across the street from the pedestrian opening measured along it, retaining the 3-foot ordinary and 5-foot accessible-parking buffer conditions.',DIB,clause,DIB_URL+'#page=24',clause,'Caltrans DIB 89-02, Sections 3.1–3.3',[
        rule('3-foot parking buffer; 5 feet with accessible parking','minimum in guidance','DIB 89-02 §3.3(4) / Figure4 note6'),
        rule('5-foot clear opening through continuous barrier, island or curb','minimum in guidance','DIB 89-02 §3.1(4) and §3.2')],view='plan',topics=['bikeways','curb-parking-loading','accessibility'],example='Ordinary and accessible buffer conditions compared in a stepped band. Accessible stall, access route crossing and transition design are not fully specified.')
    return finish(c,r,'GUIDANCE: A parking buffer is 3 ft minimum; accessible parking needs 5 ft. The 5 ft pedestrian opening is measured along the curb.','FUNCTION: The opening crosses the separator. It does not reduce the buffer width or resolve the pedestrian crossing of the bikeway.')


def dib_objects():
    title='Tall objects beside bikeways: the offset datum changes with the curb'
    c=Canvas(title,'The preferred offsets apply to objects at least 30 inches tall. Compare curb face with bikeway edge.',
             view='CROSS SECTIONS',source='Caltrans DIB 89-02 · Clearance to Objects Adjacent to Bikeways · Printed p. 23')
    for x,curbed in ((60,True),(930,False)):
        c.panel((x,220,x+810,960),'CURB SEPARATION' if curbed else 'NO CURB')
        a=x+105;edge=x+380;obj=x+540
        c.rect((a,710,edge,780),P['pale'],P['emerald'],2)
        c.rect((edge,710,x+740,780),P['cream'],P['muted'])
        if curbed:
            c.rect((edge,630,edge+70,780),P['gray'],P['ink'],3)
        c.rect((obj,390,obj+80,710),P['muted'],P['ink'],3)
        c.dim_h(edge,obj,330,'6 in preferred min' if curbed else '12 in preferred min',ref_y=630 if curbed else 710)
        c.dim_v(390,710,x+720,'≥ 30 in tall',ref_x=obj+80,label_side='left')
        label(c,a,835,'BIKEWAY',color=P['emerald'])
        callout(c,[(edge,630 if curbed else 710),(edge,890),(a,890)],'Curb face' if curbed else 'Bikeway edge',width=470)
    clause='Objects 30 in or taller: 6 in from curb face preferred (12 in without curb). Vertical clearance 8 ft minimum.'
    r=metadata('dib89-object-offset-datum',title,'Paired cross sections dimension the preferred 6-inch offset from curb face and 12-inch offset from bikeway edge to objects at least 30 inches tall.',DIB,'Objects 30 in or taller:',DIB_URL+'#page=27','Where a curb separates the bikeway from the adjacent buffer zones, it is preferred there be a minimum 6-inch offset between the face of curb and the edge of the vertical object greater than or equal to 30 inches in height. Where there is no curb, it is preferred there be a minimum 12-inch offset provided between the edge of the bikeway and the vertical object.','Caltrans DIB 89-02, Clearance to Objects Adjacent to Bikeways',[
        rule('Object height 30 inches or taller','applicability threshold','DIB 89-02, Clearance to Objects'),
        rule('6-inch face-of-curb offset; 12-inch no-curb offset','preferred minimum','DIB 89-02, Clearance to Objects')],view='section',topics=['bikeways'],example='Objects, curbs and surface levels schematic; each offset extends to the nearest object face, not its centerline.')
    return finish(c,r,'GUIDANCE: For objects ≥ 30 in tall, DIB 89-02 prefers at least 6 in from curb face, or 12 in from bikeway edge without a curb.','DATUM: Both dimensions end at the nearest object face. The curb condition starts at the traffic-side face of the curb.')


def dib_separation_width():
    title='Raised bikeway separation: know what is included in the buffer'
    c=Canvas(title,'The sidewalk-level curb and roadbed vertical taper are included within their respective separation dimensions.',
             view='CROSS SECTIONS',source='Caltrans DIB 89-02 · §§3.3(1), 3.6(2) · Printed pp. 21, 25')
    c.panel((60,220,1740,570),'AT SIDEWALK LEVEL / NO PARKING')
    c.rect((170,410,860,480),P['pale'],P['emerald'],2)
    c.rect((860,410,1120,480),P['cream'],P['muted'])
    c.rect((1120,410,1200,525),P['gray'],P['ink'],3)
    c.rect((1200,525,1620,555),P['road'])
    c.dim_h(860,1200,320,'1.5 ft min including curb',ref_y=410)
    label(c,240,445,'BIKEWAY',color=P['emerald'])
    label(c,1260,445,'ROADWAY',color=P['muted'])
    c.panel((60,600,1740,960),'RAISED IN ROADBED / NO PARKING')
    c.rect((170,790,850,875),P['pale'],P['emerald'],2)
    c.poly([(850,790),(1040,790),(1220,835),(1220,875),(850,875)],P['cream'],P['muted'],2)
    c.rect((1220,835,1620,875),P['road'])
    c.rect((930,730,945,790),P['emerald'])
    c.dim_h(850,1220,705,'2 ft min / 3 ft preferred',ref_y=790)
    callout(c,[(1120,810),(1370,755),(1390,755)],'Vertical taper: 4H:1V or flatter.',width=290)
    label(c,235,835,'BIKEWAY',color=P['emerald'])
    label(c,170,905,'Include a separation element in the buffer.',width=690)
    match='Grade separated, at sidewalk level'
    clause='For a separated bikeway on the same grade as a sidewalk, the separated bikeway separation width should be 1.5 feet minimum, including the curb width. If the separated bikeway is in the roadbed and is raised, the vertical taper is included in the buffer width of 3 feet preferred, with 2 feet being the minimum where there is no parking. Section 3.6(2): A vertical tapered edge should be 4:1 or flatter occurring in the marked buffer.'
    r=metadata('dib89-raised-separator-inclusions',title,'Two cross sections identify the curb and the vertical taper as included components of separation width, for two no-parking conditions with different minimum widths.',DIB,match,DIB_URL+'#page=25',clause,'Caltrans DIB 89-02, Section 3.3(1)',[
        rule('1.5-foot separation including curb at sidewalk level','minimum in guidance, no parking','DIB 89-02 §3.3(1)(a)'),
        rule('2-foot minimum, 3-foot preferred roadbed buffer including vertical taper','guidance, no parking','DIB 89-02 §3.3(1)(b)'),
        rule('Vertical tapered edge 4H:1V or flatter inside buffer','guidance','DIB 89-02 §3.6(2)')],view='section',topics=['bikeways'],example='No parking in either condition. Curb height, taper height and barrier geometry schematic; taper slope drawn 4H:1V. Parking changes the separation criteria.')
    r['source_urls'].append(DIB_URL+'#page=29')
    r['official_source_urls'].append(DIB_URL+'#page=29')
    return finish(c,r,'SCOPE: Both sections show no parking. With parking, the DIB specifies different separation widths, including 5 ft at accessible parking.','INCLUSIONS: Count the curb in the sidewalk-level separator; count the vertical taper in the raised-roadbed buffer.')


def dib_narrowing():
    title='Local bikeway narrowing: use the special condition and a designed taper'
    c=Canvas(title,'DIB 89-02 limits the reduced-width condition to accessible parking or a raised bus stop island.',
             view='PLAN + TAPER CALCULATION',source='Caltrans DIB 89-02 · §§3.4(3), 3.5(1) · Printed pp. 23–24')
    c.panel((60,220,1740,690),'ONE-WAY EXAMPLE / 2-FOOT LATERAL SHIFT')
    c.rect((140,350,1640,650),P['cream'])
    c.poly([(140,350),(500,350),(1000,450),(1640,450),(1640,650),(140,650)],P['pale'],P['emerald'],3)
    c.rect((1000,300,1640,450),P['gray'],P['muted'])
    label(c,1110,325,'BUS STOP ISLAND',size=34)
    c.dim_h(500,1000,325,'10–20 ft preferred: example',ref_y=350)
    c.dim_v(350,450,570,'2 ft shift',ref_x=1000)
    c.dim_v(450,650,1490,'4 ft min',ref_x=1420,label_side='left')
    lane_arrow(c,400,550,1,180);lane_arrow(c,1230,520,1,180)
    c.panel((60,720,900,960),'SPECIAL LOCAL WIDTHS')
    label(c,95,800,'One-way: 4 ft minimum',size=36)
    label(c,95,875,'Two-way: 8 ft minimum',size=36)
    c.panel((930,720,1740,960),'APPROACH TAPER / LONGITUDINAL : LATERAL')
    label(c,965,800,'5:1–10:1 preferred = 10–20 ft',size=34)
    label(c,965,875,'3:1 constrained minimum = 6 ft',size=32)
    clause='Temporary narrowing at accessible parking or a raised bus stop island: 4 ft one-way, 8 ft two-way.'
    r=metadata('dib89-local-narrowing-and-taper',title,'A one-way plan relates a 2-foot illustrative lateral shift to preferred 5:1–10:1 taper lengths and the 3:1 constrained minimum, while stating the special 4-foot and 8-foot local widths.',DIB,clause,DIB_URL+'#page=27',clause+' Section 3.5(1): A separated bikeway approach taper transition between 10:1 to 5:1 is preferred, with 3:1 being the minimum for constrained locations.','Caltrans DIB 89-02, Sections 3.4(3) and 3.5(1)',[
        rule('4-foot one-way and 8-foot two-way reduced clear width','minimum in special guidance','DIB 89-02 §3.4(3)'),
        rule('5:1–10:1 approach taper; 3:1 at constrained locations','preferred / minimum','DIB 89-02 §3.5(1)'),
        rule('2-foot shift gives 10–20-foot preferred taper; 6-foot constrained minimum','worked example','Taper length = lateral shift × ratio','2 × (5 to10) = 10 to20 ft; 2 ×3 =6 ft')],view='plan',topics=['bikeways','transit','accessibility'],example='Two-foot lateral shift is illustrative. Bus island length and ordinary bikeway width are not prescribed; taper plan not drawn to the same scale in both directions.')
    return finish(c,r,'GUIDANCE: The 4 ft / 8 ft local reductions are should criteria at accessible parking or raised bus islands. They are not general facility-width criteria.','EXAMPLE: A 2 ft shift needs 10–20 ft at preferred taper ratios, or 6 ft at the constrained 3:1 minimum.')


def hdm_vertical_envelope():
    title='Path clearance: the required overhead envelope changes at the edge'
    c=Canvas(title,'HDM 1003.1(3): maintain 8 feet above the path and 7 feet above its shoulders; 10 feet is desirable where practical.',
             view='CROSS SECTION',source='Caltrans Highway Design Manual · Index 1003.1(3) · Printed p. 1000-6')
    c.panel((60,220,1740,960),'CLEARANCE ENVELOPE / PATH AND SHOULDERS')
    c.rect((430,460,540,810),P['pale'])
    c.rect((540,410,1260,810),P['pale'])
    c.rect((1260,460,1370,810),P['pale'])
    c.line([(430,810),(430,460),(540,460),(540,410),(1260,410),(1260,460),(1370,460),(1370,810)],P['emerald'],4)
    c.line([(350,310),(1510,310)],P['blue'],3,dash=(15,10))
    c.rect((430,810,540,870),P['cream'],P['muted'])
    c.rect((540,810,1260,870),P['gray'],P['muted'])
    c.rect((1260,810,1370,870),P['cream'],P['muted'])
    c.dim_v(310,810,240,'10 ft desirable',ref_x=430)
    c.dim_v(410,810,850,'8 ft min',ref_x=1260)
    c.dim_v(460,810,1490,'7 ft min',ref_x=1370)
    label(c,615,895,'PAVED PATH',size=34)
    label(c,1210,895,'SHOULDER',size=30)
    callout(c,[(540,810),(540,735),(480,735)],'Paved edge',width=280)
    r=metadata('hdm-path-overhead-envelope',title,'A transverse section differentiates the eight-foot path envelope from the seven-foot shoulder envelope, with a separate ten-foot desirable envelope.',HDM,'Vertical clearance',HDM_URL+'#page=6','The vertical clearance to obstructions across the width of a bike path shall be a minimum of 8 feet and 7 feet over shoulder. Where practical, a vertical clearance of 10 feet is desirable.','Caltrans Highway Design Manual, Index 1003.1(3)',[
        rule('8 feet over path and 7 feet over shoulder','minimum','HDM1003.1(3)'),
        rule('10-foot overhead clearance where practical','desirable','HDM1003.1(3)')],view='section',topics=['bikeways'],example='Path and shoulder widths schematic; overhead dimension is measured vertically from each surface. This is the HDM criterion, not the separate LADOT 12-foot guidance.')
    return finish(c,r,'RULE: Keep obstructions above the illustrated minimum envelope: 8 ft over the path and 7 ft over the shoulder.','SOURCE SCOPE: These are Caltrans HDM dimensions. The Los Angeles guide has separate, more generous clearance guidance.')


def hdm_unpaved_crossing():
    title='Unpaved crossing: pave the approach road, along its direction of travel'
    c=Canvas(title,'The 15-foot treatment extends away from the path edge on the crossing roadway or driveway.',view='PLAN',source='Caltrans Highway Design Manual · Index 1003.1(6) · Printed p. 1000-9')
    c.panel((60,220,1740,960),'PLAN / KEEP LOOSE MATERIAL OFF THE PATH')
    c.rect((160,280,1640,910),P['cream'])
    c.rect((715,280,1045,910),P['gray'],P['muted'])
    c.rect((715,330,1045,860),P['road'],P['ink'],3)
    c.rect((160,515,1640,675),P['pale'],P['emerald'],4)
    c.rect((715,515,1045,675),P['gray'],P['muted'],2)
    c.line([(715,515),(1045,515)],P['emerald'],4,dash=(15,10))
    c.line([(715,675),(1045,675)],P['emerald'],4,dash=(15,10))
    c.dim_v(330,515,1190,'15 ft min paved',ref_x=1045)
    c.dim_v(675,860,1190,'15 ft min paved',ref_x=1045)
    lane_arrow(c,415,595,1,260);lane_arrow(c,1390,595,-1,260)
    label(c,210,555,'PATH',color=P['emerald'],size=36)
    straight_arrow(c, (880,360), (880,475), P['white'])
    straight_arrow(c, (880,820), (880,705), P['white'])
    label(c,250,345,'UNPAVED ROAD / DRIVEWAY',color=P['muted'],width=390)
    callout(c,[(1045,330),(1360,310),(1390,310)],'Start of paving',width=280)
    callout(c,[(1045,515),(1370,460),(1400,460)],'Path edge',width=240)
    label(c,220,790,'Paving follows the crossing road, not the path centerline.',width=420,size=32)
    r=metadata('hdm-unpaved-crossing-paved-approaches',title,'A plan identifies the 15-foot paved approach on the unpaved crossing roadway, with arrows showing the travel direction and dimension endpoints at the path edges.',HDM,'Paving at unpaved crossings',HDM_URL+'#page=9','At unpaved roadway or driveway crossings, including bike paths or pedestrian walkways, the crossing roadway or driveway shall be paved a minimum of 15 feet to minimize or eliminate gravel intrusion on the path.','Caltrans Highway Design Manual, Index 1003.1(6)',[
        rule('15-foot paving on crossing roadway or driveway','minimum','HDM1003.1(6)')],view='plan',topics=['bikeways'],example='Pavement structure and roadway/path widths schematic. Both sides shown because the illustrated road is unpaved on both approaches.')
    return finish(c,r,'RULE: Extend paving at least 15 ft along the unpaved crossing roadway or driveway to reduce gravel intrusion onto the path.','DETAIL: This is an approach-treatment length. Pavement structure at the crossing must support the expected vehicle loading.')


def hdm_entry_obstacles():
    title='Path entry obstacles: clear faces and intersection setback'
    c=Canvas(title,'Use only after the HDM entry-control assessment establishes a need; preserve separate paths for opposite directions.',
             view='PLAN DETAILS',source='Caltrans Highway Design Manual · Index 1003.1(17) · Printed pp. 1000-15–1000-16')
    c.panel((60,220,1070,960),'CLEAR OPENINGS / FACE TO FACE')
    c.rect((140,350,990,860),P['pale'],P['emerald'],3)
    c.rect((140,540,240,610),P['muted'])
    c.rect((900,540,990,610),P['muted'])
    for x in (240,570,900):
        c.circle(x,575,25,P['orange'],P['ink'],3)
    c.dim_h(265,545,445,'5 ft min clear',ref_y=575)
    c.dim_h(595,875,445,'5 ft min clear',ref_y=575)
    straight_arrow(c, (400,800), (400,650), P['blue'])
    straight_arrow(c, (735,670), (735,815), P['blue'])
    label(c,280,305,'Two clear travel openings',size=34)
    label(c,210,890,'Measure object faces, not post centers.',width=740)
    c.panel((1100,220,1740,960),'ENTRY / INTERSECTION SETBACK')
    c.rect((1170,330,1680,460),P['road'])
    c.rect((1240,460,1510,900),P['pale'],P['emerald'],3)
    c.line([(1170,460),(1680,460)],P['ink'],5)
    c.circle(1375,765,25,P['orange'],P['ink'],3)
    c.dim_v(460,740,1590,'10–30 ft',ref_x=1400,label_side='left')
    straight_arrow(c, (1375,535), (1375,675), P['blue'])
    label(c,1210,370,'CROSSING ROAD',color=P['white'])
    label(c,1180,835,'Straight approach to the obstacle.',width=480)
    r=metadata('hdm-path-entry-clear-openings',title,'Two plan details show five-foot clear face-to-face openings and the ten-to-thirty-foot setback from an intersection, with two directional travel openings through the obstacle line.',HDM,'Entry control bollards / posts',HDM_URL+'#page=16','Obstacles should be spaced to leave a minimum of 5 feet of clearance of paved area between obstacles (measured from face of obstacle to face of adjacent obstacle), positioned so an even number of bicycle travel lanes are created, and placed 10 to 30 feet back from an intersection.','Caltrans Highway Design Manual, Index 1003.1(17)',[
        rule('5-foot paved clear face-to-face opening','minimum in guidance after entry-control assessment','HDM1003.1(17)'),
        rule('Even number of travel openings, minimum two','guidance','HDM1003.1(17)'),
        rule('10–30-foot intersection setback','guidance','HDM1003.1(17)')],view='plan',topics=['bikeways'],example='Post sizes, side-barrier geometry and exact intersection reference are schematic. Other HDM requirements such as yielding, visibility, edge offsets and clear-zone placement still apply.')
    return finish(c,r,'SCOPE: Obstacles follow a three-step assessment; they are not a default speed-control treatment. Fold-down posts are prohibited in the path.','MEASUREMENT: Keep at least 5 ft of paved clear opening between faces. Set the obstacle line back 10–30 ft from the intersection.')


def drainage_slot():
    title='Edge-island chicane: reserve the drainage gap along the original curb'
    c=Canvas(title,'A 1-to-2-foot opening separates the island from the curb, allowing the gutter to remain continuous.',
             view='PLAN + CROSS SECTION',source='Los Angeles Complete Streets Design Guide · PDF p. 157 · Chicanes')
    c.panel((60,220,1140,960),'PLAN / CONTINUOUS GUTTER PATH')
    c.rect((150,330,1050,480),P['cream'])
    c.rect((150,480,1050,880),P['road'])
    c.line([(150,480),(1050,480)],P['ink'],6)
    c.poly([(310,590),(850,590),(960,785),(200,785)],P['pale'],P['emerald'],4)
    c.arrow((210,535),(920,535),P['blue'],7,purpose='drainage')
    c.dim_v(480,590,650,'1–2 ft gap',ref_x=850)
    label(c,340,685,'EDGE ISLAND',color=P['emerald'],size=38)
    label(c,180,365,'SIDEWALK',color=P['muted'])
    label(c,230,835,'Roadway',color=P['white'])
    c.panel((1170,220,1740,960),'SECTION / CURB TO ISLAND')
    c.rect((1220,550,1320,710),P['cream'],P['muted'])
    c.rect((1320,710,1530,780),P['road'])
    c.rect((1530,550,1680,780),P['pale'],P['emerald'],3)
    c.dim_h(1320,1530,420,'1–2 ft clear',ref_y=550)
    c.circle(1430,680,16,P['blue'])
    callout(c,[(1430,710),(1430,840),(1220,840)],'Drainage path at roadway level',width=450)
    r=ladot('ladot-chicane-drainage-slot',title,'Plan and section identify the clear one-to-two-foot gap between the original curb face and the edge island, preserving a longitudinal drainage path.','chicane-drainage-slot',[
        rule('1–2-foot gap from curb for an edge-island chicane','optional design range','LADOT Complete Streets, PDF p.157')],topics=['speed-and-calming','curb-parking-loading'],example='Island length, width, taper, curb height and hydraulic capacity schematic. Gap dimension alone does not establish drainage adequacy.')
    return finish(c,r,'OPTION: The guide allows curb extensions as edge islands with a 1–2 ft gap from the curb to address drainage concerns.','DETAIL: Measure the clear gap between curb face and island edge. Check grade, debris access and hydraulic capacity separately.')


def build():
    return [f() for f in (
        ada_run, ada_clear_width, ada_cross_slope, ada_rise_and_landings,
        ada_turning_landing, curb_landing, gate_setback, convenience_strip,
        parking_meter, pay_station, parklet_edges, bus_bulb_length,
        bus_multiple, boarding_area, dib_gutter, dib_parking_clearances,
        dib_objects, dib_separation_width, dib_narrowing,
        hdm_vertical_envelope, hdm_unpaved_crossing, hdm_entry_obstacles,
        drainage_slot,
    )]


if __name__ == '__main__':
    write_manifest(build(), 'streets')


