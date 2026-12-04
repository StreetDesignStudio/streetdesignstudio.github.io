"""Twelve source-specific transit and turning-lane measurement plates.

Orthographic drawings expose measurement datums and width/length accounting.
Geometry not prescribed by the cited document is identified as illustrative.
"""
from __future__ import annotations
import json
import math
import re
from pathlib import Path
from PIL import Image, ImageDraw
from dimensioned_common import Canvas, P, ROOT, write_manifest, font
from mutcd_arrows import draw_arrow, straight_arrow

MPP = '/ladot/mpp-531/01-policies-and-procedures/'
DRAW = '/ladot/mpp-531/04-drawings-s-405-to-s-414-4/'
DETAIL = '/details/ladot/mpp-531-s-414-4/'
GAMES = '/ladot/games-corridors/01-pages-1-33/'
STREET = '/ladot/complete-streets/06-5-roadways/'
SIDEWALK = '/ladot/complete-streets/05-4-sidewalk-area/'
MPP_URL = 'https://ladot.lacity.gov/sites/default/files/2023-02/mpp_531_02212023.pdf'
CS_URL = 'https://planning.lacity.gov/odocument/c9596f05-0f3a-4ada-93aa-e70bbde68b0b/Complete_Street_Design_Guide.pdf'
D94_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/dib-94-010224-a11y.pdf'
D92_URL = 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/f0005291-dib92-a11y.pdf'


def rule(label, status, source, calculation=None):
    r = dict(label=label, status=status, source=source)
    if calculation: r['calculation'] = calculation
    return r


def target(page, match, anchor=''):
    p = dict(page=page, match=match, supplement=True)
    if anchor: p['anchor'] = anchor
    return p


def meta(name, title, description, placements, urls, clause, document, rules, scope,
         *, example='', view='plan', topics=None, method='Primary publication text and native source-page image checked against the site corpus'):
    return dict(id='dimension-lane-transit-'+name, title=title, description=description,
                alt=title+'. '+description, view=view, category='Dimensioned transit and turning lanes',
                topics=topics or ['transit','striping-intersections'],
                keywords=[name.replace('-',' '),document,'dimensioned','lane width','measurement'],
                related=[p['page']+('#'+p['anchor'] if p.get('anchor') else '') for p in placements],
                source_placements=placements, source_urls=urls,
                official_source_urls=[u for u in urls if u.startswith('https:')],
                source_clause=clause, source_document=document, dimension_rules=rules,
                source_scope=scope, illustrative_assumptions=example,
                source_verified='2026-12-01',
                source_verification=dict(method=method,date='2026-12-01'),
                recipe='orthographic-measurement-detail')


def finish(c, row, left, right=''):
    if right:
        c.note(60,1020,left,width=810)
        c.note(940,1020,right,width=800)
    else: c.note(60,1020,left,width=1680)
    return c.save(row,'lane-transit')


def label(c,x,y,t,size=30,width=None,bold=False,color=None):
    return c.text(x,y,t,size,color or P['ink'],bold,width=width)


def leader(c,points,t,width=350,size=28):
    c.line(points,P['muted'],2); c.circle(*points[0],5,P['emerald'])
    x,y=points[-1]
    return c.text(x,y+12,t,size,P['ink'],width=width)


def turn_arrow(c,x,y,direction=1,up=True,color=None,length=140):
    """Place an unwarped CA MUTCD Type IV symbol in the traffic direction."""
    kind='left' if up==(direction>0) else 'right'
    draw_arrow(c,x,y,kind=kind,length=length,heading=90 if direction>0 else 270,
               color=color or P['white'])


def straight(c,x,y,direction=1,length=130,color=None):
    straight_arrow(c,(x-length*.5*direction,y),(x+length*.5*direction,y),
                   color=color or P['white'])


def dbl(c,pts,width=4,gap=9,color=None):
    tone=color or P['yellow']
    c.line([(x,y-gap*.5) for x,y in pts],tone,width)
    c.line([(x,y+gap*.5) for x,y in pts],tone,width)


def hatch(c,box,spacing=36,color=None):
    x1,y1,x2,y2=box
    for s in range(round(x1-(y2-y1)),round(x2),spacing):
        a=max(x1,s); b=min(x2,s+y2-y1)
        if b>a:c.line([(a,y1+(a-s)),(b,y1+(b-s))],color or P['muted'],2)


def bus_route_width():
    title='Bus-only and busy mixed lanes use different desirable widths'
    c=Canvas(title,'LADOT MPP 531: the bus-lane row and the high truck/bus-volume row describe different operations.',
             view='PLAN / LANE REFERENCE LINES',source='LADOT MPP 531 · Lane Widths · pp. 7–8 · City of Los Angeles striping practice')
    for x1,x2,heading in [(60,870,'MIXED TRAFFIC / HIGH TRUCK OR BUS VOLUME'),(910,1740,'BUS-ONLY LANE')]:
        c.panel((x1,220,x2,960),heading)
    for x,feet,caption in [(250,11,'11 ft desirable'),(1110,12,'12 ft desirable')]:
        s=31;right=x+feet*s;floor=x+10*s if feet==11 else right-10*s
        middle=(x+floor)/2 if feet==11 else (floor+right)/2
        c.rect((x,420,right,805),P['pale'],P['emerald'],2)
        c.rect((floor,420,right,805) if feet==11 else (x,420,floor,805),P['cream'])
        c.line([(x,420),(x,805)],P['ink'],7)
        c.line([(right,420),(right,805)],P['ink'],7)
        c.line([(floor,420),(floor,805)],P['orange'],3,dash=(12,8))
        c.dim_h(x,right,360,caption,ref_y=420)
        c.dim_h(x if feet==11 else floor,floor if feet==11 else right,875,'10 ft minimum',ref_y=805)
        straight_arrow(c,(middle,750),(middle,600),color=P['emerald'])
        c.text(middle,490,'MIXED' if feet==11 else 'BUS ONLY',34,P['emerald'],True,anchor='mt')
        label(c,x-95,925,'Orange dash shows the minimum-width alternative.',size=23,width=600)
        if feet==12:
            c.rect((right+4,420,right+24,805),P['cream'])
    c.circle(250,600,5,P['emerald'])
    c.line([(250,600),(180,600),(180,570)],P['muted'],2)
    label(c,95,445,'Stripe center to stripe center.',size=25,width=135)
    c.circle(1482,620,5,P['emerald'])
    c.line([(1482,620),(1600,620),(1600,590)],P['muted'],2)
    label(c,1530,465,'At a curb: stripe center to flow line.',size=25,width=170)
    clause='Lane widths are measured from the center of a striped line to the center of an adjacent striped line and from the center of a striped line to the curb (flow line). Interior Thru Lane - High truck/bus volume: 11 ft desirable, 10 ft minimum. Bus Lane: 12 ft desirable, 10 ft minimum.'
    r=meta('bus-only-versus-busy-route',title,'Two measured plan details distinguish the 11-foot desirable mixed-traffic lane from a 12-foot desirable bus-only lane while identifying the common 10-foot minimum and the stripe-center or flow-line datums.',
        [target(MPP,'Interior Thru Lane - High truck/bus volume','p8'),target('/bulletins/lane-widths/','12 ft desirable, 10 ft min')],
        [MPP_URL+'#page=8'],clause,'LADOT MPP 531, February 2023, Lane Widths',
        [rule('11 ft mixed lane','desirable','MPP 531 p.8, high truck/bus-volume row'),rule('12 ft bus lane','desirable','MPP 531 p.8, Bus Lane row'),rule('10 ft in both rows','minimum','MPP 531 p.8'),rule('Stripe center or curb flow line','measurement datum','MPP 531 p.7')],
        'City of Los Angeles striping practice; the 10-foot minimum is not a Caltrans DIB 94 transit-lane recommendation.',example='Plan length is schematic. Each orange line is an alternative lane boundary, not an extra pavement marking.')
    return finish(c,r,'LADOT: 11 ft desirable for high truck/bus-volume interior lanes; 12 ft desirable for bus lanes. Both rows list a 10 ft minimum.','DATUM: Width runs between stripe centers, or from stripe center to curb flow line. The dashed orange limit is explanatory.')


def turn_shadow():
    title='Left-turn shadow: measure the receiving side separately'
    c=Canvas(title,'S-414.4 Note 22 locates the 9-foot shadow at the receptive centerline, across the intersection.',
             view='PLAN / INTERSECTION SHADOW',source='LADOT MPP 531 · S-414.4, Case 21 and Note 22 · Lane Widths, p.8')
    c.rect((140,335,1640,790),P['road'])
    c.rect((825,235,1110,950),P['road'])
    c.rect((140,510,825,636),P['pale'])
    c.rect((1110,510,1640,636),P['cream'])
    hatch(c,(1110,510,1640,636),38,P['muted'])
    dbl(c,[(140,510),(825,510)])
    c.line([(140,636),(825,636)],P['white'],5)
    dbl(c,[(1110,510),(1640,510)])
    dbl(c,[(1110,636),(1640,636)])
    for y in [405,720]:
        c.line([(140,y),(800,y)],P['white'],4,dash=(32,22))
        c.line([(1140,y),(1640,y)],P['white'],4,dash=(32,22))
    c.line([(825,510),(1110,510)],P['blue'],3,dash=(14,10))
    c.line([(825,636),(1110,636)],P['blue'],3,dash=(14,10))
    c.line([(1110,330),(1110,790)],P['orange'],3,dash=(12,10))
    turn_arrow(c,650,576,1,True,P['emerald'])
    straight(c,1450,450,-1)
    straight(c,420,675,1)
    c.dim_v(510,636,300,'9 ft min lane',ref_x=450,label_side='right')
    c.dim_v(510,636,1210,'9 ft min shadow',ref_x=1110,label_side='right')
    label(c,200,255,'Approaching left-turn pocket',32,bold=True)
    label(c,1150,255,'Receiving-side median',32,bold=True)
    leader(c,[(1110,720),(1220,870),(1220,870)],'Receptive centerline: the measurement station specified by Note 22.',width=440)
    label(c,170,855,'The opposing side can supply a left-turn lane, painted median or raised median.',29,width=650)
    clause='All left turn lanes are to be shadowed from opposing traffic with a left-turn lane or (painted or raised) median on the opposite leg. The minimum width of shadow at the receptive center line is 9 feet, unless a protected left turn phase is provided.'
    r=meta('left-turn-receiving-shadow',title,'Plan identifies the approach pocket and the distinct 9-foot receiving-side shadow. A station line marks the receptive centerline; the protected-left-turn-phase exception remains explicit.',
      [target(DETAIL,'The minimum width of shadow at the receptive center line is 9 feet','sheet-7'),target(MPP,'All left-turn lanes at intersections should be "shadowed"','p6')],
      [MPP_URL+'#page=62'],clause,'LADOT MPP 531, S-414.4 Note 22 and p.8',
      [rule('9 ft receiving-side shadow','minimum with protected-phase exception','S-414.4 Note 22'),rule('9 ft illustrated approach turn lane','minimum','MPP 531 p.8, Left Turn Lane row')],
      'S-414.4 left-turn channelization: the 9-foot shadow minimum has an explicit exception when a protected left-turn phase is provided.',
      example='Intersection and through-lane dimensions are schematic. The approach turn lane is shown at the separate MPP 531 9-foot minimum; 10 feet is desirable.')
    return finish(c,r,'RULE: Provide a 9 ft minimum shadow at the receptive centerline unless a protected left-turn phase is provided.','SCOPE: A shadow occupies the opposing side of the intersection. The approach pocket width is a separate measurement.')


def short_twltl():
    title='Constrained TWLTL: the 30-foot length contains 6 + 18 + 6'
    c=Canvas(title,'The short two-way left-turn segment must fit the stripe-gap-stripe pattern as well as the lateral lane width.',
             view='PLAN / CONSTRAINED TWO-WAY TURN LANE',source='LADOT MPP 531 · S-414.4 Cases 10 and 14, Note 10 · Lane Widths, p.8')
    x0,x1,x2,x3=250,466,1114,1330; top,bottom=430,754
    c.rect((150,365,1510,865),P['road'])
    c.rect((x0,top,x3,bottom),P['pale'])
    c.line([(x0,top),(x3,top)],P['yellow'],5)
    c.line([(x0,bottom),(x3,bottom)],P['yellow'],5)
    for y in [top+20,bottom-20]:
        c.line([(x0,y),(x1,y)],P['yellow'],5)
        c.line([(x2,y),(x3,y)],P['yellow'],5)
    for x in [x0,x1,x2,x3]:c.line([(x,300),(x,810)],P['muted'],1,dash=(9,9))
    c.dim_h(x0,x1,345,'6 ft stripe',ref_y=450)
    c.dim_h(x1,x2,345,'18 ft gap',ref_y=450)
    c.dim_h(x2,x3,345,'6 ft stripe',ref_y=450)
    c.dim_h(x0,x3,270,'30 ft absolute minimum',ref_y=430)
    c.dim_v(top,bottom,1410,'9 ft min',ref_x=x3,label_side='right')
    turn_arrow(c,740,540,-1,False,P['emerald'],length=160)
    turn_arrow(c,910,645,1,True,P['emerald'],length=160)
    label(c,470,805,'Stripe lengths run along the interior broken lines.',29,width=750,color=P['white'])
    label(c,190,925,'Width: 10 ft desirable / 9 ft minimum under MPP 531.',30,bold=True)
    clause='The absolute minimum length of a 2WLTL under constrained conditions is 30 feet (6 feet of interior stripe, 18 feet of gap and 6 feet of interior stripe).'
    r=meta('twltl-constrained-stripe-gap',title,'A measured short TWLTL resolves the 30-foot minimum into two 6-foot interior stripes and an 18-foot gap; the separate 9-foot minimum width is also dimensioned.',
      [target(DETAIL,clause,'sheet-7'),target('/bulletins/lane-widths/','Two-way left-turn lane')],
      [MPP_URL+'#page=58',MPP_URL+'#page=62'],clause+' MPP 531 p.8: 2-Way Turn Lane 10 ft desirable, 9 ft minimum.',
      'LADOT MPP 531, S-414.4 Note 10 and p.8',
      [rule('6 ft + 18 ft + 6 ft = 30 ft','absolute minimum under constrained conditions','S-414.4 Note 10','6 + 18 + 6 = 30'),rule('9 ft lateral width','minimum','MPP 531 p.8'),rule('10 ft lateral width','desirable','MPP 531 p.8')],
      'Constrained TWLTL condition in S-414.4 Cases 10 and 14; this short length is not a queue-storage recommendation for every location.',
      example='Yellow stripe widths are diagrammatic; the dimensioned longitudinal pattern and 9-foot lane width carry the source values.')
    return finish(c,r,'RULE: 30 ft is the absolute minimum under constrained conditions. Its interior pattern is 6 ft stripe + 18 ft gap + 6 ft stripe.','WIDTH: MPP 531 separately lists 10 ft desirable and 9 ft minimum for a TWLTL. Assess access and storage needs independently.')


def back_to_back():
    title='Back-to-back left turns: reserve 40 feet for the reversal'
    c=Canvas(title,'Only the two end segments are storage in the constrained 70-foot arrangement.',
             view='PLAN / OPPOSING TURN POCKETS',source='LADOT MPP 531 · S-414.4 Case 13 and Note 13')
    a,b,d,e=190,490,1290,1590
    top,bottom=505,685
    c.rect((120,380,1660,840),P['road'])
    c.rect((a,top,b,bottom),P['pale']);c.rect((b,top,d,bottom),P['cream']);c.rect((d,top,e,bottom),P['pale'])
    pts=[(a,bottom),(b,bottom)]
    for i in range(41):
        t=i/40;pts.append((b+(d-b)*t,bottom-(bottom-top)*(3*t*t-2*t*t*t)))
    pts.append((e,top));dbl(c,pts)
    c.line([(a,top),(b,top)],P['white'],4);c.line([(d,bottom),(e,bottom)],P['white'],4)
    c.line([(120,435),(1660,435)],P['white'],3,dash=(32,22));c.line([(120,770),(1660,770)],P['white'],3,dash=(32,22))
    c.dim_h(a,b,355,'15 ft storage',ref_y=505)
    c.dim_h(b,d,355,'40 ft reversal minimum',ref_y=505)
    c.dim_h(d,e,355,'15 ft storage',ref_y=505)
    c.dim_h(a,e,270,'70 ft minimum overall',ref_y=505)
    turn_arrow(c,350,590,-1,False,P['emerald'],length=180)
    turn_arrow(c,1430,590,1,True,P['emerald'],length=180)
    for x in [b,d]:c.line([(x,400),(x,835)],P['muted'],2,dash=(9,9))
    label(c,610,860,'40 ft is the direction-changing segment.',32,bold=True)
    label(c,190,925,'15 + 40 + 15 = 70 ft',34,bold=True,color=P['emerald'])
    clause='The absolute minimum length for a left-turn lane reversal is 40 feet. Thus, the minimum length for back-to-back left-turn lanes is 70 feet (15 feet of storage, 40 feet of reversal and 15 feet of storage).'
    r=meta('back-to-back-turn-reversal',title,'The plan separates two 15-foot storage segments from a 40-foot reversal and dimensions their 70-foot total, preventing the reversal from being treated as full-width storage.',
      [target(DETAIL,clause,'sheet-7')],
      [MPP_URL+'#page=58',MPP_URL+'#page=62'],clause,'LADOT MPP 531, S-414.4 Case 13 and Note 13',
      [rule('40 ft reversal','absolute minimum','S-414.4 Note 13'),rule('15 ft storage at each end','minimum arrangement component','S-414.4 Note 13'),rule('70 ft overall','minimum','S-414.4 Note 13','15 + 40 + 15 = 70')],
      'Constrained back-to-back arrangement in Case 13. These geometric minima do not substitute for intersection queue-storage analysis.',
      example='Roadway width and the precise reverse-curve shape are schematic; only the longitudinal components are prescribed here.')
    return finish(c,r,'RULE: Case 13 uses 15 ft storage + 40 ft reversal + 15 ft storage = 70 ft minimum overall.','CAPACITY: The 40 ft reversal is a geometric transition. Determine needed storage from the location’s operations and queues.')


def opposed_pockets():
    title='Opposed pockets at a jog need two separate 9-foot lanes'
    c=Canvas(title,'S-414.4 Case 17 places opposing left-turn pockets side by side between offset streets.',
             view='PLAN / JOGGED INTERSECTION',source='LADOT MPP 531 · S-414.4 Case 17 and Note 16')
    a,b=590,920;top,mid,bottom=425,623,821
    c.rect((150,310,1550,925),P['road'])
    c.rect((340,821,590,970),P['road']);c.rect((920,240,1170,425),P['road'])
    c.rect((a,top,b,mid),P['pale']);c.rect((a,mid,b,bottom),P['cream'])
    for y in [top,mid,bottom]:dbl(c,[(a,y),(b,y)],gap=6,width=3)
    for y in [top,bottom]:
        c.line([(150,y),(340,y)],P['white'],3,dash=(24,20));c.line([(1170,y),(1550,y)],P['white'],3,dash=(24,20))
    turn_arrow(c,755,520,-1,False,P['emerald'],length=170)
    turn_arrow(c,755,720,1,True,P['emerald'],length=170)
    straight(c,1335,350,-1);straight(c,1320,880,1)
    c.dim_h(a,b,345,'15 ft min length',ref_y=425)
    c.dim_v(top,mid,1040,'9 ft min',ref_x=b,label_side='right')
    c.dim_v(mid,bottom,1040,'9 ft min',ref_x=b,label_side='right')
    c.dim_v(top,bottom,1490,'18 ft combined',ref_x=b,label_side='left')
    label(c,175,495,'Two opposing turns',32,bold=True,width=310,color=P['white'])
    label(c,175,595,'Each pocket receives its own 9 ft width and 15 ft minimum length.',29,width=310,color=P['white'])
    label(c,1210,700,'Width sum:\n9 + 9 = 18 ft',31,bold=True,width=270,color=P['white'])
    clause='The minimum width for each side-by-side left-turn lane is 9 feet and the minimum length is 15 feet.'
    r=meta('opposed-turn-pockets-at-jog',title,'A jogged-intersection plan measures each 9-foot opposing pocket separately and totals the center allocation to 18 feet, with the common 15-foot minimum longitudinal pocket length.',
      [target(DETAIL,clause,'sheet-7')],
      [MPP_URL+'#page=59',MPP_URL+'#page=62'],clause,'LADOT MPP 531, S-414.4 Case 17 and Note 16',
      [rule('9 ft per pocket','minimum','S-414.4 Note 16'),rule('15 ft pocket length','minimum','S-414.4 Note 16'),rule('18 ft center allocation','derived sum','S-414.4 Note 16','9 + 9 = 18')],
      'Case 17 opposing side-by-side pockets at offset intersections; not a same-direction dual-left-turn capacity diagram.',
      example='Cross-street widths, approach shapes and neighboring through lanes are schematic. Pocket dimensions and their combined width are to one scale.')
    return finish(c,r,'RULE: Each side-by-side left-turn pocket is at least 9 ft wide and 15 ft long under S-414.4 Note 16.','ALLOCATION: The two pocket widths consume 18 ft together. These are opposing turns between jogged streets.')


def taper_tangent():
    title='Opposite tapers: leave a 50-foot straight tangent between them'
    c=Canvas(title,'Measure from the end of the first taper to the start of the second, along the roadway direction.',
             view='PLAN / SUCCESSIVE LATERAL SHIFTS',source='LADOT MPP 531 · S-414.4 Case 21 and Note 21')
    a,b=590,1190
    c.rect((140,350,1660,855),P['gray'])
    c.rect((a,350,b,855),P['pale'])
    for shift in [0,140]:
        pts=[(160,660+shift),(a,490+shift),(b,490+shift),(1640,660+shift)]
        c.line(pts,P['ink'],5)
    c.line([(160,405),(1640,405)],P['muted'],3,dash=(35,22))
    c.line([(160,825),(1640,825)],P['muted'],3,dash=(35,22))
    c.line([(a,315),(a,885)],P['orange'],3,dash=(12,9))
    c.line([(b,315),(b,885)],P['orange'],3,dash=(12,9))
    c.dim_h(a,b,290,'50 ft minimum tangent',ref_y=490)
    straight_arrow(c,(765,560),(985,560),color=P['emerald'])
    label(c,695,690,'Parallel to roadway edge',31,bold=True,width=430)
    label(c,200,890,'First taper ends',30,bold=True)
    label(c,1210,890,'Second taper begins',30,bold=True)
    c.line([(410,875),(a,790)],P['muted'],2);c.line([(1380,875),(b,790)],P['muted'],2)
    label(c,215,455,'Lateral shift',28,width=250)
    label(c,1320,455,'Opposite shift',28,width=250)
    clause='Tapers in different directions shall be separated by a 50 feet minimum tangent parallel to the edge of roadway. Adjacent tapers in the same direction should be avoided and replaced by a longer single taper, curve or curve-tangent-curve.'
    r=meta('opposite-tapers-straight-tangent',title,'A longitudinal plan identifies the two exact tangent endpoints and preserves 50 feet of straight alignment between shifts in opposite directions; taper lengths remain independent.',
      [target(DETAIL,clause,'sheet-7')],
      [MPP_URL+'#page=60',MPP_URL+'#page=62'],clause,'LADOT MPP 531, S-414.4 Case 21 and Note 21',
      [rule('50 ft tangent','minimum','S-414.4 Note 21'),rule('Tangent parallel to roadway edge','geometric condition','S-414.4 Note 21')],
      'Successive tapers in different directions. Adjacent tapers in the same direction have different guidance: replace them with one longer taper, curve or curve–tangent–curve.',
      example='Lateral shifts, lane widths and individual taper lengths are schematic. The 50-foot tangent does not establish the lengths of the adjoining tapers.')
    return finish(c,r,'RULE: Different-direction tapers require a 50 ft minimum tangent parallel to the roadway edge.','MEASUREMENT: Start at the first taper’s end and stop at the next taper’s beginning. Calculate each taper separately.')


def large_vehicle_lanes():
    title='DIB 94: keep the 11-foot check on both transit and turn lanes'
    c=Canvas(title,'A large-vehicle route can control the left-turn width as well as the outside or transit-only width.',
             view='PLAN / CONDITIONAL WIDTH BUDGET',source='Caltrans DIB 94 · §5.3, Table 5.3 consideration 3 · HDM Index 404.4 referenced')
    x=[170,522,858,1210];top,bottom=420,825
    for j,(a,b) in enumerate(zip(x,x[1:])):
        c.rect((a,top,b,bottom),P['pale'] if j!=1 else P['gray'])
        c.line([(a,top),(a,bottom)],P['ink'],5)
    c.line([(x[-1],top),(x[-1],bottom)],P['ink'],5)
    c.dim_h(x[0],x[1],355,'11 ft min',ref_y=420)
    c.dim_h(x[1],x[2],355,'10.5 ft shown',ref_y=420)
    c.dim_h(x[2],x[3],355,'11 ft min',ref_y=420)
    label(c,213,475,'LEFT TURN',30,bold=True)
    label(c,565,475,'THROUGH',30,bold=True)
    label(c,900,475,'BUS ONLY',30,bold=True)
    draw_arrow(c,340,675,kind='left',length=170,heading=0,color=P['emerald'])
    straight_arrow(c,(690,750),(690,600),color=P['muted'])
    straight_arrow(c,(1034,750),(1034,600),color=P['emerald'])
    c.dim_h(x[0],x[-1],925,'32.5 ft shown = 11 + 10.5 + 11',ref_y=825)
    c.panel((1290,270,1740,960),'APPLY THE CONDITION')
    label(c,1320,350,'Transit-only lanes or high volumes of larger design vehicles.',31,width=380,bold=True)
    label(c,1320,505,'The 11 ft minimum guidance covers:',29,width=360)
    label(c,1320,595,'• right-hand lanes\n• transit-only lanes\n• left-turn lanes',29,width=380)
    label(c,1320,770,'The 10.5 ft interior lane is a selected urban-table example.',28,width=380)
    clause='On roadways with transit-only lanes or with high volumes of larger design vehicles (e.g., STAA, CA Legal, or 45-Foot Bus and Motorhome), minimum right-hand, transit-only, or left turn lane widths should be 11 feet. See HDM Index 404.4.'
    r=meta('dib94-large-vehicle-turn-and-transit',title,'The plan applies the conditional 11-foot guidance to a left-turn lane and a transit-only lane, with a selected 10.5-foot urban through lane between them and a transparent 32.5-foot width sum.',
      [target('/bulletins/caltrans-dib-94/','On roads with transit-only lanes or many large design vehicles','lane-width-section-53'),target('/bulletins/lane-widths/','11 ft min on large-vehicle routes')],
      [D94_URL+'#page=45'],clause,'Caltrans DIB 94, §5.3 and Table 5.3',
      [rule('11 ft right-hand, transit-only and left-turn lanes','conditional minimum guidance','DIB 94 Table 5.3 consideration 3'),rule('10.5 ft urban through lane at 20–35 mph','selected table value','DIB 94 Table 5.3'),rule('32.5 ft shown allocation','worked example','Dimensioned sum','11 + 10.5 + 11 = 32.5')],
      'DIB 94 opt-in State-highway complete-streets projects, subject to the bulletin’s applicability. The figure shows guidance for the specified transit/large-vehicle condition, not a universal City minimum.',
      example='Urban 20–35 mph context and three-lane arrangement are selected to explain the width budget. The sum covers only the three shown lanes.',
      method='Official DIB 94 Table 5.3 and consideration 3 verified through primary-source retrieval; local bulletin passage matched')
    return finish(c,r,'SCOPE: DIB 94 applies only where the project uses its contextual design guidance. The large-vehicle/transit condition is explicit.','EXAMPLE: 32.5 ft is the sum of the three illustrated lanes. The 10.5 ft through-lane value is an urban 20–35 mph table example.')


def spi_width():
    title='SPI left-turn width: measure across the curved lane'
    c=Canvas(title,'The 14-foot through-intersection guidance is a lane width normal to the turning path.',
             view='PLAN / SINGLE POINT INTERCHANGE TURN',source='Caltrans DIB 92 · §3.4, Lane Widths · HDM Table 504.3 referenced for offtracking')
    cx,cy=440,790;radii=[190,358,526]
    def arc(r):return [(cx+r*math.cos(math.radians(a)),cy+r*math.sin(math.radians(a))) for a in range(-90,1)]
    c.poly(arc(radii[2])+list(reversed(arc(radii[0]))),P['pale'])
    for r in radii:c.line(arc(r),P['emerald'] if r!=radii[1] else P['muted'],5,dash=(15,10) if r==radii[1] else None)
    # Width is radial (normal to the centerline) at both ends of this illustrative arc.
    c.dim_v(cy-radii[2],cy-radii[1],300,'14 ft',ref_x=cx,label_side='left')
    c.dim_v(cy-radii[1],cy-radii[0],300,'14 ft',ref_x=cx,label_side='left')
    c.dim_h(cx+radii[0],cx+radii[1],875,'14 ft',ref_y=cy)
    c.dim_h(cx+radii[1],cx+radii[2],875,'14 ft',ref_y=cy)
    c.dim_h(cx+radii[0],cx+radii[2],960,'28 ft across two lanes',ref_y=cy)
    for r in [274,442]:
        draw_arrow(c,cx+r/math.sqrt(2),cy-r/math.sqrt(2),kind='left',
                   length=170,heading=0,color=P['emerald'])
    c.panel((1120,260,1740,960),'THROUGH THE INTERSECTION')
    label(c,1150,350,'14 ft per left-turn lane',37,bold=True,width=540)
    label(c,1150,475,'Take the width perpendicular to the lane’s local direction.',31,width=520)
    label(c,1150,615,'Two shown lanes:\n14 + 14 = 28 ft',34,bold=True,width=520)
    label(c,1150,775,'Truck offtracking may require additional width.',31,width=520)
    label(c,1150,885,'Lane-use symbols indicate movement. Placement is illustrative.',25,width=520)
    clause='The lane widths for left-turn lanes should be 14 feet through the intersection. Additional width may be required for truck off-tracking, see HDM Table 504.3.'
    r=meta('spi-curved-turn-width',title,'Two concentric schematic turn lanes have 14-foot width measured normal to their paths at both ends, and a derived 28-foot combined width. The drawing does not prescribe a turning radius.',
      [target('/bulletins/caltrans-dib-92/','Left-turn lanes through the intersection: 14 ft.','lane-width-section-34'),target('/bulletins/lane-widths/','14 ft left-turn lanes through the intersection','state-highway-cases-outside-dib-94')],
      [D92_URL+'#page=14'],clause,'Caltrans DIB 92, §3.4',
      [rule('14 ft left-turn lane through intersection','guidance','DIB 92 §3.4'),rule('Additional offtracking width','conditional design need','DIB 92 §3.4 / HDM Table 504.3'),rule('28 ft for two shown lanes','derived sum','Two lanes at 14 ft','14 + 14 = 28')],
      'Single point interchanges: the 14-foot guidance applies to left-turn lanes through the intersection. Other lanes and shoulders follow their applicable HDM criteria.',
      example='The turn radii and sweep are illustrative. No vehicle swept-path analysis or minimum turning radius is represented.',
      method='Official DIB 92 PDF §3.4 retrieved and checked; local source placement verified')
    return finish(c,r,'GUIDANCE: DIB 92 calls for 14 ft left-turn lanes through the SPI intersection. Additional width may be needed for truck offtracking.','GEOMETRY: Dimension arrows cross the lane normal to its direction. The illustrative curve radii are not design criteria.')


def platform_curbs():
    title='Boarding platform: two 6-inch curbs turn 8 feet clear into 9 feet'
    c=Canvas(title,'The Games guide distinguishes accessible platform width from the outside concrete footprint.',
             view='TRANSVERSE SECTIONS / PLATFORM WIDTH',source='LADOT 2028 Games Active Transportation Projects Design Guide · p.30 · §5.1.2.1, footnote 2')
    c.panel((60,220,1210,960),'MINIMUM WIDTH CONDITION IN THE PROJECT GUIDE')
    c.panel((1240,220,1740,960),'WIDTH ACCOUNTING')
    # Quick-build surface, 8 ft at 80 px/ft.
    c.rect((300,420,940,480),P['pale'],P['emerald'],3)
    c.dim_h(300,940,390,'8 ft accessible width',ref_y=420)
    label(c,200,300,'Quick-build platform condition',30,bold=True)
    label(c,200,540,'Concrete platform with curbs',30,bold=True)
    # Concrete section: 6-in curbs are outside the 8-ft accessible width.
    c.rect((260,720,980,780),P['cream'],P['muted'],2)
    c.rect((260,680,300,780),P['emerald'])
    c.rect((940,680,980,780),P['emerald'])
    c.line([(300,720),(940,720)],P['jade'],5)
    c.dim_h(300,940,630,'8 ft accessible width',ref_y=680)
    c.dim_h(260,300,835,'6 in',ref_y=780)
    c.dim_h(940,980,835,'6 in',ref_y=780)
    c.dim_h(260,980,925,'9 ft outside concrete width',ref_y=780)
    label(c,1270,320,'6 in + 8 ft + 6 in',34,bold=True,width=420)
    label(c,1270,395,'= 9 ft total',42,bold=True,color=P['emerald'])
    label(c,1270,500,'Curbs do not count toward accessible width in this concrete-platform condition.',30,width=420)
    label(c,1270,690,'The 8 ft quick-build minimum assumes the materials and conditions described in the guide.',28,width=420)
    clause='Note that 8’ bus boarding platforms assume a quick-build condition with materials such as the Zicla Vectorial. If a bus platform is built with concrete, including 6” curbs on each side, the 6” curbs would not count towards the accessible width, so it would need to be 9’ wide.'
    r=meta('platform-clear-versus-concrete-width',title,'Two transverse sections distinguish an 8-foot accessible quick-build platform from a 9-foot concrete footprint where 6-inch curbs on both sides are excluded from the 8-foot accessible width.',
      [target(GAMES,'If a bus platform is built with concrete','p30')],
      ['https://streetdesignstudio.github.io'+GAMES+'#p30'],clause,'LADOT 2028 Games Active Transportation Projects Design Guide, 2026-06 print, §5.1.2.1',
      [rule('8 ft quick-build platform','project minimum with stated material assumptions','Games Guide p.30, footnote 2'),rule('6 in curbs on both sides','stated concrete example','Games Guide p.30, footnote 2'),rule('9 ft concrete footprint','derived project dimension','Games Guide p.30, footnote 2','0.5 + 8 + 0.5 = 9')],
      'Project-specific LADOT 2028 Games guide. Its footnote also permits a reduced minimum if qualifying accessible adjacent sidewalk counts toward the total; this figure shows the freestanding-width condition.',
      example='Concrete curb height and platform thickness are schematic. Width calculations use the guide’s stated two 6-inch curb condition.',view='section',topics=['transit','accessibility'],
      method='User-provided primary project guide text in data/docs/ladot__games-corridors.json, page 30; no claim of a publicly available official PDF')
    r['source_label']='Source guide'
    r['official_source_urls']=[]
    r['source_verification']['corpus']='data/docs/ladot__games-corridors.json#page=30'
    return finish(c,r,'PROJECT GUIDE: 8 ft assumes the stated quick-build condition. With concrete and two 6 in curbs, the guide calls for 9 ft overall.','SCOPE: Curbs are excluded from the accessible width in this example. Adjacent-sidewalk and near-side-stop qualifications remain applicable.')


def bus_turn_crossing():
    title='Right-turn pocket across a bus lane: 120 feet to cross, then 100'
    c=Canvas(title,'The Games guide aligns the two dashed openings so traffic can cross the bus lane before the solid approach.',
             view='PLAN / PROJECT-SPECIFIC BUS-LANE CROSSING',source='LADOT 2028 Games Design Guide · p.15 · Right Turns with Dedicated Pocket · F&P Recommended Practice')
    a,b,end=180,960,1610
    c.rect((120,400,1660,810),P['road'])
    c.rect((120,530,1660,686),P['pale'])
    for y in [530,686]:
        c.line([(120,y),(a,y)],P['white'],5)
        c.line([(a,y),(b,y)],P['ink'],4,dash=(25,18))
        c.line([(b,y),(end,y)],P['ink'],5)
    c.line([(end,686),(end,810)],P['white'],10)
    c.line([(a,375),(a,845)],P['muted'],2,dash=(10,9));c.line([(b,375),(b,845)],P['muted'],2,dash=(10,9))
    c.dim_h(a,b,345,'120 ft dashed crossing zone',ref_y=530)
    c.dim_h(b,end,345,'100 ft solid to stop bar',ref_y=686)
    c.dim_h(a,end,270,'220 ft combined approach treatment',ref_y=530)
    c.dim_v(530,686,1690,'12 ft shown',ref_x=1610,label_side='left')
    # A plain trajectory explains the crossing; lane-use symbols remain the
    # verified CA MUTCD silhouettes, separate from this illustrative path.
    pts=[(230,465),(380,465)]
    for i in range(1,61):
        t=i/60;u=1-t
        pts.append((u**3*380+3*u*u*t*560+3*u*t*t*620+t**3*840,
                    u**3*465+3*u*u*t*465+3*u*t*t*740+t**3*740))
    pts.append((980,740))
    c.line(pts,P['orange'],6)
    draw_arrow(c,1450,747,kind='right',length=135,heading=90,color=P['white'])
    straight_arrow(c,(1170,630),(1410,630),color=P['emerald'])
    label(c,190,420,'Illustrative crossing path',24,color=P['white'])
    label(c,1085,440,'General-purpose lane',28,color=P['white'])
    label(c,1070,565,'Bus lane',29,bold=True,color=P['emerald'])
    label(c,1070,735,'Right-turn pocket',27,color=P['white'])
    leader(c,[(1610,775),(1570,865),(1310,865)],'Right-turn lane stop bar is the 100 ft datum.',width=370)
    label(c,180,890,'Both boundaries open over the same 120 ft.',30,bold=True,width=870)
    label(c,180,940,'Transverse scale enlarged for clarity; dimensions govern.',24,width=1000)
    clause='For locations with a right turn pocket, solid white striping should be included between the right turn pocket and bus lane measured 100’ from the right turn lane stop bar. Dashed white striping should then be included (along the same line) for another 120’. 120’ of dashed white striping should be used between the bus lane and general-purpose lane parallel to the dashed white striping between the right turn pocket and bus lane.'
    r=meta('bus-lane-right-turn-crossing-window',title,'The plan measures a 100-foot solid approach from the right-turn stop bar and an additional 120-foot aligned dashed crossing zone across both bus-lane boundaries, totaling 220 feet. The 12-foot bus width is explicitly an illustrative selection.',
      [target(GAMES,'For locations with a right turn pocket, solid white striping','p15')],
      ['https://streetdesignstudio.github.io'+GAMES+'#p15',MPP_URL+'#page=8'],clause,'LADOT 2028 Games Active Transportation Projects Design Guide, 2026-06 print, p.15',
      [rule('100 ft solid approach from right-turn stop bar','project recommended practice','Games Guide p.15'),rule('120 ft aligned dashed zone','project recommended practice','Games Guide p.15'),rule('220 ft combined','derived sum','Games Guide p.15','100 + 120 = 220'),rule('12 ft bus lane shown','illustrative selected desirable width','MPP 531 p.8, Bus Lane row')],
      'The 100/120-foot arrangement is labeled F&P Recommended Practice in the project guide, not a general MUTCD requirement or universal bus-lane rule.',
      example='Bus lane shown at MPP 531’s 12-foot desirable width. Transverse scale is twice the longitudinal scale for clarity. Other lane widths and the orange vehicle path are schematic; no swept-path envelope is represented.',
      method='User-provided primary Games project guide page 15 and MPP 531 p.8, with exact local source text matched')
    r['source_label']='Source guide'
    r['official_source_urls']=[MPP_URL+'#page=8']
    r['source_verification']['corpus']='data/docs/ladot__games-corridors.json#page=15'
    return finish(c,r,'PROJECT PRACTICE: 100 ft solid approach + 120 ft additional dashed opening = 220 ft. Both dashed boundaries align.','ASSUMPTION: The 12 ft bus lane is a selected MPP 531 desirable width. The Games passage prescribes the longitudinal treatment.')


def offset_bulb():
    title='Offset bus lane: keep the bulb outside the operating width'
    c=Canvas(title,'An 8-foot curbside allocation can become a bus bulb while the 10-foot offset lane keeps its alignment.',
             view='PLAN / WIDTH AT AN IN-LANE STOP',source='Los Angeles Complete Streets Design Guide · §5.8 Offset Bus Lane, p.138 · §4.17 Bus Bulb, p.110')
    top,bus_edge,curb=430,630,790
    c.rect((140,300,1660,790),P['road'])
    c.rect((140,top,1660,bus_edge),P['pale'])
    c.rect((140,curb,1660,950),P['cream'])
    c.line([(140,top),(1660,top)],P['ink'],5)
    c.line([(140,bus_edge),(1660,bus_edge)],P['ink'],4,dash=(20,15))
    c.line([(140,curb),(700,curb),(860,bus_edge),(1200,bus_edge),(1360,curb),(1660,curb)],P['emerald'],6)
    c.poly([(700,curb),(860,bus_edge),(1200,bus_edge),(1360,curb)],P['cream'],P['emerald'],3)
    c.rect((225,665,610,755),P['gray'],P['muted'],2)
    label(c,275,690,'Parking allocation',27)
    label(c,895,690,'Bus bulb',31,bold=True)
    straight_arrow(c,(830,530),(1070,530),color=P['emerald'])
    label(c,210,475,'Offset bus lane',31,bold=True,color=P['emerald'])
    c.dim_v(top,bus_edge,1485,'10 ft minimum',ref_x=1200,label_side='left')
    c.dim_v(bus_edge,curb,1485,'8 ft selected',ref_x=1200,label_side='left')
    c.dim_v(top,curb,1690,'18 ft shown',ref_x=1660,label_side='left')
    label(c,190,840,'Existing curb / sidewalk edge',30,width=480)
    label(c,790,840,'10 + 8 = 18 ft\nfrom lane line to original curb',30,bold=True,width=680)
    clause='The minimum width of a dedicated bus lane in an offset position is 10’. Bus bulbs should be implemented in conjunction with offset lanes. Bus stop bulbs should preferably be 8’ to 10’ wide (or minimum 6’) to comfortably accommodate a bus shelter.'
    r=meta('offset-bus-bulb-width-budget',title,'A measured plan preserves a 10-foot offset bus lane while an illustrative 8-foot parking allocation becomes a bulb. The 18-foot sum is measured to the original curb, and the bulb’s 8-foot selection is within the cited preferred range.',
      [target(STREET,'Bus bulbs should be implemented in conjunction with offset lanes','p146')],
      [CS_URL+'#page=146',CS_URL+'#page=118'],clause,'Los Angeles Complete Streets Design Guide, §§5.8 and 4.17',
      [rule('10 ft offset bus lane','minimum in cited guide','Complete Streets DG §5.8'),rule('8–10 ft bulb width','preferred range','Complete Streets DG §4.17'),rule('6 ft bulb width','minimum in cited guide','Complete Streets DG §4.17'),rule('8 ft curbside band; 18 ft total','worked example','Selected bulb width and illustrative parking allocation','10 + 8 = 18')],
      'Los Angeles Complete Streets Design Guide minimum and preferred width guidance. This width diagram does not establish boarding-area accessibility, stop length or operator clearances.',
      example='An 8-foot parking allocation is assumed so it can be replaced by an 8-foot bulb within the guide’s preferred range. Longitudinal bulb and parking lengths are schematic.')
    return finish(c,r,'SOURCE VALUES: Offset bus lane 10 ft minimum; bulb 8–10 ft preferred (6 ft minimum in this guide).','EXAMPLE: Select an 8 ft curbside band. Its conversion to a bulb leaves the 10 ft operating lane intact: 18 ft to the original curb.')


def bus_pad():
    title='Bus pad footprint: 12 feet of concrete need not equal lane width'
    c=Canvas(title,'The pavement pad and the marked operating lane are separate geometric extents.',
             view='PLAN + TRANSVERSE WIDTH DETAIL',source='Los Angeles Complete Streets Design Guide · §5.10 Bus Pad, p.141 · BOE S-433 referenced')
    a,b=240,1320;curb=590;pad=446;stripe=470
    c.rect((140,320,1480,590),P['road'])
    c.rect((140,590,1480,660),P['cream'])
    c.rect((a,pad,b,curb),P['cream'],P['emerald'],4)
    c.line([(140,stripe),(1480,stripe)],P['ink'],5,dash=(24,16))
    c.line([(140,curb),(1480,curb)],P['emerald'],6)
    c.dim_h(a,b,700,'90 ft minimum concrete length',ref_y=curb)
    c.dim_v(pad,curb,1530,'12 ft min pad',ref_x=b,label_side='right')
    label(c,380,505,'Concrete bus pad',32,bold=True)
    label(c,240,265,'PLAN / LENGTH AND WIDTH OF PAVEMENT PAD',28,bold=True,color=P['emerald'])
    label(c,70,770,'TRANSVERSE\nWIDTH DETAIL',26,bold=True,width=250)
    # Enlarged width detail. All dimensions start at the original curb flow line.
    left,line,end=430,830,910
    c.rect((left,805,end,845),P['cream'],P['emerald'],2)
    c.rect((left-24,775,left,845),P['emerald'])
    c.line([(line,775),(line,845)],P['ink'],5)
    c.dim_h(left,line,905,'10 ft lane shown',ref_y=805)
    c.dim_h(line,end,905,'2 ft',ref_y=805)
    c.dim_h(left,end,975,'12 ft pad',ref_y=845)
    label(c,1060,780,'12 − 10 = 2 ft',34,bold=True,width=600)
    label(c,1060,850,'In this example, concrete continues 2 ft beyond the stripe center.',29,width=650)
    clause='Bus pads should be designed with a minimum width of 12’ per pad and a minimum length of 90’. See City of Los Angeles Bureau of Engineering standard plan S-433 for further detail. Bus pads may warrant a longer length to accommodate multiple bus lines and/or articulated buses.'
    r=meta('bus-pad-versus-lane-width',title,'The plan dimensions a 12-by-90-foot minimum concrete bus pad. An enlarged width detail uses a clearly assumed 10-foot marked lane, leaving 2 feet of pad beyond the lane-line center; pad and lane widths are not conflated.',
      [target(STREET,'Bus pads should be designed with a minimum width of 12','p149')],
      [CS_URL+'#page=149'],clause,'Los Angeles Complete Streets Design Guide, §5.10',
      [rule('12 ft concrete pad width','minimum in cited guide','Complete Streets DG §5.10'),rule('90 ft concrete pad length','minimum in cited guide','Complete Streets DG §5.10'),rule('10 ft marked lane','illustrative assumption','Selected to distinguish marked lane and pad footprint'),rule('2 ft beyond stripe center','worked example','Pad width minus assumed lane width','12 − 10 = 2')],
      'Bus-pad dimensions in the Complete Streets Design Guide; use BOE S-433 for the actual pavement detail. Multiple lines or articulated buses may warrant more length.',
      example='The pad and 10-foot lane share an illustrative curb datum. The 10-foot lane is not a requirement from the bus-pad section. Structural thickness, joints and reinforcing are outside this width explanation.',view='plan / section')
    return finish(c,r,'PAD GUIDANCE: 12 ft minimum width × 90 ft minimum length. The cited guide refers to BOE S-433 for the pavement detail.','ASSUMED LANE: 10 ft from curb to stripe center. The 2 ft difference is a worked example, not a universal pad offset.')


FIGURES=[bus_route_width,turn_shadow,short_twltl,back_to_back,opposed_pockets,taper_tangent,
         large_vehicle_lanes,spi_width,platform_curbs,bus_turn_crossing,offset_bulb,bus_pad]


def qa(rows):
    qa_dir=ROOT/'artifacts/illustrations';qa_dir.mkdir(parents=True,exist_ok=True)
    # Readable contact sheet, with original full-resolution images retained for review.
    cols=2;cellw,cellh=900,625
    out=Image.new('RGB',(cols*cellw,math.ceil(len(rows)/cols)*cellh),'white')
    d=ImageDraw.Draw(out)
    for n,row in enumerate(rows):
        im=Image.open(ROOT/'public'/row['src'].lstrip('/')).resize((900,600),Image.Resampling.LANCZOS)
        x=n%cols*cellw;y=n//cols*cellh
        out.paste(im,(x,y));d.text((x+12,y+600),f'{n+1:02d}  {row["id"]}',font=font(15),fill=P['ink'])
    out.save(qa_dir/'lane-transit-contact-sheet.jpg',quality=92)
    report=dict(figures=len(rows),measurements=sum(len(r['dimensions']['measurements']) for r in rows),
                source_placements=sum(len(r['source_placements']) for r in rows),
                source_scopes={r['id']:r['source_scope'] for r in rows},
                assumptions={r['id']:r['illustrative_assumptions'] for r in rows})
    (qa_dir/'lane-transit-source-audit.json').write_text(json.dumps(report,indent=2)+'\n')


if __name__=='__main__':
    rows=[fn() for fn in FIGURES]
    assert len(rows)==12 and len({r['id'] for r in rows})==12
    write_manifest(rows,'lane-transit');qa(rows)
