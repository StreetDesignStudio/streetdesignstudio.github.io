"""Measurement-focused marking and work-zone figures, tied to active clauses."""
from __future__ import annotations
from functools import lru_cache
from pathlib import Path
import re
from lxml import html
from dimensioned_common import Canvas, P, ROOT, write_manifest
from mutcd_arrows import draw_arrow, straight_arrow
from illustration_sources import prepared_manual


@lru_cache(maxsize=None)
def clause(key, scope='ca-mutcd'):
    chapter=re.match(r'\d[a-z]',key)[0]
    doc=html.fromstring('<main>'+prepared_manual(ROOT,scope,chapter)+'</main>')
    if scope=='ca-mutcd':
        found=doc.xpath('//*[@id=$key]',key=key)
    else:
        # Federal source paragraphs have no IDs before reference preparation.
        section=re.match(r'(\d[a-z])(\d+)-p',key)
        marker=section[1].upper()+'.'+section[2]
        raw=prepared_manual(ROOT,scope,chapter)
        body=re.search(r'^## '+re.escape(marker)+r'\b[^\n]*\n(.*?)(?=^## |\Z)',raw,re.M|re.S)[1]
        fragment=html.fromstring('<main>'+body+'</main>')
        number=key.split('-p')[1]
        found=fragment.xpath('.//p[span[@class="pn" and text()=$number]]',number=number)
    if len(found)!=1:raise ValueError(('Source paragraph missing/ambiguous',key,scope))
    el=found[0]
    for node in el.xpath('.//del'):node.drop_tree()
    pn=el.xpath('.//*[@class="pn"]')[0]
    number=pn.text_content()
    url=pn.get('href') or 'https://mutcd.fhwa.dot.gov/pdfs/11th_Editionr1/part3r1.pdf'
    text=' '.join(el.text_content().split())[len(number):].strip()
    if not text:raise ValueError(('Deleted source clause',key))
    section=re.match(r'(\d[a-z])(\d+)-p',key)
    return dict(scope=scope,section=section[1].upper()+'.'+section[2],paragraph=number,text=text,
                url=url,page='/'+scope+'/'+chapter+'/',anchor=key if scope=='ca-mutcd' else key.split('-p')[0])


def start(slug,title,subtitle,keys,topic='temporary-traffic-control',scope='ca-mutcd',view='plan'):
    sources=[clause(k,scope) for k in keys]
    first=sources[0]
    edition='California MUTCD 2026' if scope=='ca-mutcd' else 'Federal MUTCD 11th Edition, Revision 1'
    citation=edition+' · '+', '.join(dict.fromkeys('§'+s['section'] for s in sources))
    c=Canvas(title,subtitle,view.upper(),citation)
    row=dict(id='dimensioned-operations-'+slug,title=title,description=subtitle,
             category='Pavement markings' if first['section'][0]=='3' else 'Temporary traffic control',
             view=view,topics=[topic],keywords=[s['section'] for s in sources]+[title],
             related=[s['page']+'#'+s['anchor'] for s in sources],source_urls=list(dict.fromkeys(s['url'] for s in sources)),
             source_clause={k:first[k] for k in ('scope','section','paragraph','text')},source_clauses=sources,
             source_placements=[dict(page=first['page'],anchor=first['anchor'],match=' '.join(first['text'].split()[:16]),
                                     supplement=True)],
             supplement_reason='Shows the physical measurement endpoints and dimensional relationships of the cited clauses; calculated examples are explicitly identified.',
             rule_scope=edition,rule_status='Retains shall, should, may, minimum and maximum as stated in the source; calculated examples are labeled.')
    return c,row


def finish(c,row,notes):
    for i,n in enumerate(notes[:2]):c.note(65+i*850,1028,re.sub(r'(?<=[A-Za-z])(?=[0-9])', ' ', n),800)
    return c.save(row,'operations')


def road(c,box):
    c.rect(box,P['cream'],P['muted'],2)


def marker(c,x,y,reflective=True):
    c.poly([(x,y-11),(x+11,y),(x,y+11),(x-11,y)],P['yellow'] if reflective else P['white'],P['ink'],2)


def build():
    rows=[]
    c,r=start('painted-double-centerline','Painted centerline: three separate widths',
              'State highways · measure each stripe and the black separation independently.', ['3a03-p02b'], 'striping-intersections')
    road(c,(250,285,1540,875))
    for a,b,color in [(440,600,P['yellow']),(600,720,P['ink']),(720,880,P['yellow'])]:c.rect((a,340,b,810),color)
    c.dim_h(440,600,280,'4 in',340);c.dim_h(600,720,280,'3 in',340);c.dim_h(720,880,280,'4 in',340)
    c.dim_h(440,880,925,'11 in total — calculated',810)
    c.callout([(660,530),(1030,530)],'Black line between the yellow lines',390)
    c.callout([(800,720),(1030,720)],'Painted yellow centerline',390)
    rows.append(finish(c,r,['SHALL: 3-inch black line between two 4-inch yellow lines when the centerline material is paint.','The 11-inch total is arithmetic from this particular State-highway detail, not a general centerline width.']))

    c,r=start('longitudinal-line-cycles','Stripe length, clear gap and repeating cycle',
              'Federal guidance · three distinct patterns drawn with their actual measurement endpoints.',
              ['3a04-p06','3a04-p07'],'striping-intersections','mutcd')
    for y,title,seg,gap,scale in [(335,'Broken line',10,30,24),(555,'Dotted lane line',3,9,65),(785,'Dotted extension · 4-ft gap example',2,4,100)]:
        c.text(90,y-90,title,29,P['emerald'],True)
        x=190;length=(seg+gap)*scale
        c.rect((x,y,x+seg*scale,y+26),P['emerald']);c.rect((x+length,y,x+length+seg*scale,y+26),P['emerald'])
        c.dim_h(x,x+seg*scale,y+100,f'{seg} ft stripe',y+26)
        c.dim_h(x+seg*scale,x+length,y+100,f'{gap} ft clear gap',y+26)
        c.text(1390,y+3,f'{seg+gap} ft cycle',27,P['ink'],True)
    rows.append(finish(c,r,['SHOULD: broken 10/30 ft; dotted lane 3/9 ft; dotted extensions 2-ft stripes with 2–6-ft gaps.','Cycle = one stripe plus the following clear gap. The 4-ft extension gap shown is one permitted example.']))

    c,r=start('temporary-marker-groups','Temporary broken-line marker groups',
              'Compare the three-marker requirement with the separate two-endpoint option.', ['6j03-p03','6j03-p05'])
    c.panel((70,240,1730,565),'Required three-marker group · 40-foot repetition')
    for x in (200,350,500,1400,1550,1700):marker(c,x,400)
    c.dim_h(200,350,340,'≤5 ft',400);c.dim_h(350,500,490,'≤5 ft',400)
    c.dim_h(200,1400,535,'40 ft — group start to group start',400)
    c.text(770,350,'At least 3 retroreflective markers per group',28,width=580)
    c.panel((70,610,1730,955),'Optional endpoint substitution · preserve the permanent cycle')
    for x in (220,520,1330,1630):marker(c,x,785)
    c.dim_h(220,520,720,'2–5 ft segment',785)
    c.dim_h(220,1330,900,'Same cycle length as permanent markings',785)
    c.text(700,760,'At least 2 retroreflective markers at the segment ends',28,width=550)
    rows.append(finish(c,r,['SHALL, upper detail: groups of at least 3, equally spaced no more than 5 ft, repeated every 40 ft.','MAY, lower detail: mark both ends of a 2–5-ft segment using the same permanent cycle. These are separate provisions.']))

    c,r=start('temporary-solid-marker-spacing','Marker spacing and reflector spacing are separate',
              'Temporary solid-line substitution · a maximum-spacing example shown in plan.', ['6j03-p04'])
    road(c,(120,400,1680,700))
    for i,x in enumerate(range(230,1580,210)):marker(c,x,550,i%2==0)
    c.dim_h(230,440,340,'10 ft max',550);c.dim_h(440,650,790,'10 ft max',550)
    c.dim_h(230,650,885,'20 ft max between reflective units',550)
    marker(c,1080,305,True);c.text(1110,289,'Retroreflective unit',29)
    marker(c,1080,365,False);c.text(1110,349,'Intermediate marker',29)
    rows.append(finish(c,r,['SHALL: markers equally spaced at no more than 10 ft; reflective or internally illuminated units no more than 20 ft apart.','The example uses both maximum intervals. The reflective-unit interval spans two marker intervals.']))

    c,r=start('stop-line-setbacks','Stop-line setback: choose the correct reference',
              'Controlled intersections · the nearest crosswalk line and intersecting traveled way are different datums.',
              ['3b19-p13','3b19-p05'],'crosswalks')
    for x,title in [(90,'Marked crosswalk'),(955,'No marked crosswalk')]:
        c.panel((x-20,235,x+755,950),title);road(c,(x+80,370,x+500,875))
        straight_arrow(c, (x+290,820), (x+290,680), P['emerald'])
        c.rect((x+80,640,x+500,670),P['ink'])
        c.text(x+100,890,'Approaching traffic',27)
    for y in (410,485):c.rect((170,y,590,y+18),P['emerald'])
    c.dim_v(503,640,660,'4 ft min',590)
    c.text(175,330,'Nearest crosswalk edge',26)
    c.line([(1035,440),(1455,440)],P['emerald'],5)
    c.text(1060,375,'Intersecting traveled-way edge',24)
    c.dim_v(440,640,1525,'4–30 ft',1455)
    rows.append(finish(c,r,['SHOULD: at least 4 ft in advance of a marked crosswalk at controlled intersections; source exceptions apply.','Without a marked crosswalk, measure 4–30 ft from the nearest edge of the intersecting traveled way. Stop-line width: 12–24 in.']))

    c,r=start('yield-triangle-proportions','Yield triangles: base, height and clear spacing',
              'The triangle height is 1.5 times its base; spacing is measured edge to edge.', ['3b19-p12'],'striping-intersections')
    road(c,(180,295,1440,850))
    for x in (300,650,1000):c.poly([(x,750),(x+240,750),(x+120,390)],P['white'],P['ink'],3)
    c.dim_h(300,540,900,'Base B = 12–24 in',750)
    c.dim_v(390,750,1510,'Height = 1.5B',1120)
    c.dim_h(540,650,305,'3–12 in clear',750)
    c.text(245,230,'SHOULD',26,P['emerald'],True)
    c.text(320,950,'Base 12 in: height 18 in     Base 18 in: height 27 in     Base 24 in: height 36 in',27)
    rows.append(finish(c,r,['Dimension arrows end on actual triangle edges. Height is perpendicular from the base to the tip.','Calculated heights are examples of the recommended proportion; the permitted base range is 12–24 in and clear gap 3–12 in.']))

    c,r=start('advance-yield-line','Advance yield line: measure to the near crosswalk edge',
              'Uncontrolled multilane approach · 20–50-foot advance placement guidance.', ['3b19-p15'],'crosswalks')
    road(c,(200,265,1390,920))
    c.line([(795,275),(795,900)],P['white'],5,dash=(35,35))
    for x in range(235,1350,140):c.rect((x,300,x+65,435),P['white'])
    for x in range(260,1330,120):c.poly([(x,695),(x+60,695),(x+30,775)],P['white'])
    c.dim_v(435,695,1470,'20–50 ft',1390)
    straight_arrow(c, (490,900), (490,805), P['emerald']);straight_arrow(c, (1080,900), (1080,805), P['emerald'])
    c.callout([(1390,435),(1510,330)],'Near edge of crosswalk',180)
    c.text(290,545,'Yield line across the approach lanes',29,P['ink'],True)
    rows.append(finish(c,r,['SHOULD: when yield lines are used at a crosswalk across an uncontrolled multilane approach, place them 20–50 ft in advance.','Measure from the yield-line boundary facing the crossing to the nearest crosswalk edge. This is not the controlled-intersection 4-ft rule.']))

    c,r=start('crosswalk-bar-spacing','Crosswalk bar spacing: two limits apply at once',
              'Longitudinal-bar design · the clear gap cannot exceed 60 in or 2.5 times the bar width.',
              ['3c06-p03','3c06-p02'],'crosswalks')
    for i,(b,g,y) in enumerate([(12,30,350),(18,45,575),(24,60,800)]):
        scale=7;x=460
        c.text(95,y-35,f'{b}-in bar',30,P['emerald'],True)
        c.rect((x,y,x+b*scale,y+105),P['emerald']);c.rect((x+(b+g)*scale,y,x+(2*b+g)*scale,y+105),P['emerald'])
        c.dim_h(x,x+b*scale,y-20,f'{b} in',y)
        c.dim_h(x+b*scale,x+(b+g)*scale,y+170,f'{g} in maximum clear gap',y+105)
        c.text(1300,y+20,f'2.5 × {b} = {g} in',28)
    rows.append(finish(c,r,['SHALL: bar width 12–24 in; lateral clear spacing 12–60 in, and no more than 2.5 times the bar width.','These are maximum-gap examples. A 12-in bar cannot use a 60-in gap: its ratio limit is 30 in.']))

    c,r=start('lane-reduction-taper-calculation','Lane reduction: convert speed and offset to taper length',
              'California guidance · W is lateral offset; L is the longitudinal distance along the roadway.',
              ['3b12-p08','3b12-p09','3b12-p11'],'striping-intersections')
    for y,speed,length,formula in [(350,35,245,'L = WS² / 60'),(690,55,660,'L = WS')]:
        x1=210;x2=1350
        c.line([(x1,y+190),(x2,y+190)],P['muted'],3,dash=(12,10))
        c.line([(x1,y+190),(x2,y)],P['emerald'],9)
        c.dim_h(x1,x2,y+270,f'L = {length} ft',y+190)
        c.dim_v(y,y+190,1430,'W = 12 ft',x2)
        c.text(x1,y-50,f'Posted limit = S = {speed} mph · {formula}',31,P['ink'],True)
    rows.append(finish(c,r,['SHOULD: choose WS²/60 when the posted limit is below45 mph; use WS at45 mph or above. S is the greater of the limit and85th-percentile speed.','The examples exceed the100-ft urban/200-ft rural guidance minimums. A shorter taper may be used where operating speed is below25 mph.']))

    c,r=start('obstruction-approach-clearance','Obstruction taper: the line ends beside the object',
              'Measure the 1–2-foot offset from the approach end of the obstruction, not from the lane center.',
              ['3b13-p01','3b13-p02','3b13-p03'],'striping-intersections')
    road(c,(120,285,1670,865))
    c.rect((1260,385,1570,570),P['gray'],P['ink'],4,radius=20)
    c.text(1290,445,'Fixed obstruction',27,width=230)
    c.line([(210,390),(1260,695),(1640,695)],P['yellow'],10)
    c.line([(210,390),(1260,390)],P['muted'],2,dash=(10,8))
    c.dim_v(570,695,1570,'1–2 ft',1260,label_side='left')
    c.dim_v(390,695,210,'W',1260,label_side='left')
    c.dim_h(210,1260,940,'L — taper length along the roadway',695)
    c.callout([(1260,570),(1020,780)],'Approach-end object edge',420)
    rows.append(finish(c,r,['SHALL: approach markings taper to a point1–2 ft to the right-hand side, or to both sides, of the obstruction approach end.','Calculate L from W and speed under§3B.13. The1–2-ft object clearance is only part of the full lateral offset W.']))

    c,r=start('temporary-passing-spaces','Temporary pedestrian path: preserve the passing space',
              'A clear 60×60-inch space must connect to the usable path without device bases intruding.', ['6c02-p11'],'accessibility')
    c.rect((120,520,1670,730),P['pale'],P['emerald'],3)
    for x in (270,1270):c.rect((x,450,x+280,730),P['pale'],P['emerald'],4)
    for x in (150,700,1040,1600):
        c.rect((x-25,790,x+25,840),P['gray'],P['ink'],2);c.circle(x,810,10,P['orange'])
    c.dim_h(270,550,350,'60 in min',450);c.dim_v(450,730,620,'60 in min',550)
    c.dim_h(270,1270,940,'Passing spaces at least every 200 ft',730)
    straight_arrow(c, (720,600), (1100,600), P['emerald'])
    c.callout([(1050,815),(1030,865)],'Bases remain outside the usable route',590)
    rows.append(finish(c,r,['SHOULD: maintain the existing width if practical. When60 in cannot be maintained continuously, provide60×60-in passing spaces at least every 200 ft.','The narrow connecting path is schematic; this plate does not establish a separate minimum route width or supersede applicable accessibility rules.']))

    c,r=start('temporary-pedestrian-edge','Pedestrian edging and overhead projections',
              'Temporary route · separate the near-ground cane-detection dimensions from upper-level obstructions.',
              ['6m04-p02','6c02-p11'],'accessibility',view='elevation')
    c.panel((65,245,840,945),'Continuous lower edging · side elevation')
    c.rect((200,645,650,795),P['emerald'])
    c.line([(130,825),(755,825)],P['ink'],4)
    c.dim_v(645,825,130,'8 in min above surface',200)
    c.dim_v(795,825,705,'2 in max',650,label_side='left')
    c.callout([(640,680),(420,440)],'Top of edging',310)
    c.panel((900,245,1735,945),'Projection limit · front elevation')
    c.line([(1045,845),(1660,845)],P['ink'],4)
    c.rect((1090,335,1120,845),P['gray'],P['ink'],2)
    c.rect((1120,405,1250,495),P['emerald'])
    c.line([(1120,335),(1120,845)],P['muted'],2,dash=(9,8))
    c.dim_h(1120,1250,590,'4 in max projection',495)
    c.dim_v(335,845,1580,'Below 7 ft',1250,label_side='left')
    straight_arrow(c, (1320,790), (1490,790), P['emerald'])
    rows.append(finish(c,r,['SHOULD: lower edging extends at least8 in above the walking surface with its bottom no more than2 in above it.','SHOULD: signs/devices mounted below7 ft above the temporary path project no more than4 in into the accessible facility.']))

    c,r=start('temporary-island-passage','Temporary island: section and clear pedestrian opening',
              'The island profile and the opening through it control different dimensions.', ['6m03-p04','6m03-p06'])
    c.panel((70,245,840,945),'Section through the raised island')
    c.line([(145,720),(760,720)],P['ink'],4)
    c.poly([(245,720),(280,565),(650,565),(685,720)],P['gray'],P['ink'],4)
    c.dim_h(245,685,835,'12 in minimum width',720)
    c.dim_v(565,720,165,'4 in high',245)
    c.callout([(280,565),(350,440)],'Rounded or chamfered corners',380)
    c.panel((900,245,1730,945),'Plan at a pedestrian crossing')
    c.rect((1010,390,1170,790),P['gray'],P['ink'],3,radius=18)
    c.rect((1460,390,1620,790),P['gray'],P['ink'],3,radius=18)
    c.rect((1170,390,1460,790),P['pale'])
    c.dim_h(1170,1460,875,'60 in min clear passage',790)
    straight_arrow(c, (1315,740), (1315,440), P['emerald'])
    c.text(1185,325,'Crossing route',28,P['emerald'],True)
    rows.append(finish(c,r,['SHOULD: island profile4 in high and at least12 in wide, with rounded or chamfered corners.','SHALL: at pedestrian crossings, shorten or open the island to provide at least60 in of clear passage.']))

    c,r=start('night-cone-bands','Nighttime cone: measure each reflective band',
              '28–36-inch cone detail · the white bands have different widths and are separated by orange material.',
              ['6k03-p01','6k03-p02'],view='elevation')
    top=300;bottom=860;scale=18.75
    c.poly([(690,top),(730,top),(925,bottom),(495,bottom)],P['orange'],P['ink'],3)
    for a,b in [(3.5,9.5),(11.5,15.5)]:
        ya=top+a*scale;yb=top+b*scale
        def bounds(y):
            d=(y-top)/(bottom-top)*195;return 690-d,730+d
        la,ra=bounds(ya);lb,rb=bounds(yb);c.poly([(la,ya),(ra,ya),(rb,yb),(lb,yb)],P['white'])
    c.rect((455,860,965,900),P['ink'])
    c.dim_v(top,900,350,'28–36 in cone',495)
    for y1,y2,label,x in [(top,top+3.5*scale,'3–4 in',1060),(top+3.5*scale,top+9.5*scale,'6 in white band',1270),
                            (top+9.5*scale,top+11.5*scale,'Approx 2 in',1060),(top+11.5*scale,top+15.5*scale,'4 in white band',1270)]:
        c.dim_v(y1,y2,x,label,900)
    c.note(1060,760,'32-in schematic example; band relationships shown at a common scale.',570)
    rows.append(finish(c,r,['SHALL: cones at least28 in high for freeways/high-speed highways, nighttime use on all highways, or greater conspicuity.','For28–36-in cones at night: upper white band6 in; lower white band4 in; band positions as dimensioned. Taller cones use a different striping rule.']))

    c,r=start('tubular-marker-bands','Tubular marker: facing width, height and band placement',
              'Nighttime detail for a tubular marker shorter than 42 inches.', ['6k04-p01','6k04-p02','6k04-p03'],view='elevation')
    x=620;top=300;base=900;scale=625/30
    c.rect((x,top,x+80,base),P['orange'],P['ink'],3)
    for a,b in [(2,5),(11,14)]:c.rect((x,top+a*scale,x+80,top+b*scale),P['white'],P['ink'],1)
    c.rect((x-65,base,x+145,base+25),P['ink'])
    c.dim_h(x,x+80,250,'2 in min facing traffic',top)
    c.dim_v(top,925,330,'28 in min',620)
    for a,b,label,xx in [(0,2,'2 in max',890),(2,5,'3 in white band',1150),(5,11,'6 in max gap',890),(11,14,'3 in white band',1150)]:
        c.dim_v(top+a*scale,top+b*scale,xx,label,700)
    c.note(970,770,'Height illustrated: 30 in. For markers 42 in or taller, use the separate four-stripe rule.',650)
    rows.append(finish(c,r,['SHALL: face at least2 in wide toward road users; at least28 in high for nighttime/high-speed use. General minimum height is18 in.','The two3-in white bands apply below42 in overall height. The upper band begins no more than2 in from the top; clear gap no more than6 in.']))

    c,r=start('portable-rumble-strip','Portable rumble strip: profile includes the adhesive',
              'California dimensions · horizontal footprint and installed height are different measurements.', ['6m06-p04b'],view='section')
    c.panel((65,245,1735,665),'Installed transverse section · vertical scale enlarged')
    c.line([(170,565),(1620,565)],P['ink'],4)
    c.rect((440,535,1320,565),P['blue'])
    c.poly([(440,535),(505,400),(1255,400),(1320,535)],P['gray'],P['ink'],3)
    c.dim_h(440,1320,330,'12–13 in width',535)
    c.dim_v(400,565,1480,'5/8–3/4 in total',1255,label_side='left')
    c.callout([(740,549),(820,615)],'Adhesive thickness counts toward installed height',750)
    c.panel((65,705,1735,955),'Plan · long axis lies across the vehicle travel direction')
    c.rect((320,785,1460,835),P['gray'],P['ink'],3)
    c.dim_h(320,1460,915,'10 ft minimum strip length',835)
    rows.append(finish(c,r,['SHALL: total height5/8–3/4 in including adhesive; width12–13 in; strip length at least10 ft.','The source also requires at least105 lb per portable strip. The enlarged section clarifies the height datum; it is not a fabrication profile.']))

    c,r=start('rumble-strip-bicycle-clear-path','Rumble strips: preserve clear paths at both roadway edges',
              'Plan view · clear bicycle space is measured from the strip end to the usable roadway edge.', ['6m06-p10'])
    road(c,(170,260,1630,915))
    for y in (410,540,670):c.rect((490,y,1310,y+40),P['gray'],P['ink'],3)
    for x in (170,1630):c.line([(x,260),(x,915)],P['ink'],5)
    c.rect((170,260,490,915),P['pale']);c.rect((1310,260,1630,915),P['pale'])
    c.dim_h(170,490,340,'4 ft min clear',410);c.dim_h(1310,1630,340,'4 ft min clear',410)
    straight_arrow(c, (320,800), (320,470), P['emerald']);straight_arrow(c, (1460,800), (1460,470), P['emerald'])
    straight_arrow(c, (890,840), (890,735), P['muted'])
    c.text(730,865,'Vehicle travel',27,P['ink'],True)
    rows.append(finish(c,r,['SHOULD NOT: use transverse rumble strips on roadways used by bicyclists unless a minimum4-ft clear path exists at each roadway edge or paved shoulder.','Both clear paths are outside the strip ends. The strip-array spacing shown is schematic and is not a separate spacing prescription.']))

    c,r=start('rumble-strip-skew','Rumble-strip skew: measure end-to-end displacement',
              'A displacement greater than6 inches triggers realignment; measure along the direction of travel.', ['6m06-p14'])
    c.line([(260,450),(1460,450)],P['muted'],4,dash=(16,12))
    c.poly([(260,450),(1460,590),(1460,630),(260,490)],P['gray'],P['ink'],4)
    c.dim_h(260,1460,780,'Across the full strip length',630)
    c.dim_v(450,590,1530,'More than 6 in',1460,label_side='left')
    c.callout([(700,450),(560,310)],'Original alignment',400)
    c.callout([(1460,610),(1200,875)],'Displaced end of strip',500)
    straight_arrow(c, (300,770), (300,570), P['emerald']);c.text(140,850,'Direction of travel',27)
    rows.append(finish(c,r,['SHALL: when a strip skews more than6 in from one end to the other, readjust it to the original placement.','The6-in value is end-to-end longitudinal displacement. It is not the lateral shift of the whole strip or the spacing between strips.']))

    c,r=start('work-beyond-traveled-way','Work offset: curb face and traveled-way edge differ',
              'Conditional advance-warning option · the activity must not interfere with normal traffic flow.', ['6b04-p09'])
    for x,title in [(90,'Behind a curb'),(960,'Without a curb reference')]:
        c.panel((x-20,240,x+750,945),title);road(c,(x+80,375,x+270,850))
        c.rect((x+480,430,x+670,820),P['orange'],P['ink'],2)
        c.text(x+495,500,'Work\nactivity',29,P['white'],True)
        straight_arrow(c, (x+175,800), (x+175,465), P['emerald'])
    c.rect((360,375,385,850),P['gray'],P['ink'],2)
    c.dim_h(360,570,340,'More than 2 ft',430)
    c.dim_h(1230,1440,340,'15 ft or more',430)
    c.text(205,880,'Curb face',25);c.text(1080,880,'Traveled-way edge',25)
    rows.append(finish(c,r,['MAY: eliminate advance warning for sufficiently removed activity behind a barrier, more than2 ft behind the curb, or15 ft or more from the traveled way.','This option depends on no interference with normal flow. These offsets do not establish worker protection, barrier placement, or clear-zone design.']))

    write_manifest(rows,'operations')
    return rows


if __name__=='__main__':build()
