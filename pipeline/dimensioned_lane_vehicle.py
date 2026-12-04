"""Twenty orthographic measurement explanations for vehicle-lane guidance.

The examples distinguish dimensional datums, applicable criteria and calculated
width budgets. They are supplemental explanations, never replacement standards.
"""
from __future__ import annotations

import json
import re
from html import unescape
from pathlib import Path
import os

from dimensioned_common import Canvas, P, ROOT, write_manifest
from mutcd_arrows import straight_arrow

DATE = '2026-12-01'
MPP = '/ladot/mpp-531/01-policies-and-procedures/'
CMP = '/bulletins/lane-widths/'
D94 = '/bulletins/caltrans-dib-94/'
D79 = '/bulletins/caltrans-dib-79-04/'
D93 = '/bulletins/caltrans-dib-93/'
URL = {
    'mpp': 'https://ladot.lacity.gov/sites/default/files/2023-02/mpp_531_02212023.pdf',
    'boe': 'https://completestreetdesignmanual.engineering.lacity.gov/e-600-cross-section-elements/e-610-streets/e-612-width-standards-and-component-arrangements',
    'hdm': 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/chp0300-092923-a11y.pdf',
    '94': 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/dib-94-010224-a11y.pdf',
    '79': 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/signed-dib-79-04-posting-030123-a11y.pdf',
    '93': 'https://dot.ca.gov/-/media/dot-media/programs/design/documents/signed-dib-93-evacuation-route-a11y.pdf',
}
DOC = {'mpp':'LADOT MPP 531, February 2023', 'boe':'Los Angeles BOE Street Design Manual E 612',
       'hdm':'Caltrans HDM Chapter 300, September 29, 2023',
       '94':'Caltrans DIB 94, January 16, 2024', '79':'Caltrans DIB 79-04, October 2, 2019',
       '93':'Caltrans DIB 93, December 23, 2020'}
SCOPE = {
    'mpp':'City of Los Angeles striping practice in MPP 531, February 2023. Distinct application rows retain their minimum and desirable status.',
    'boe':'BOE E 612 design criteria and component arrangements for City of Los Angeles streets; the published manual distinguishes new-street standards from desirable existing-street sections.',
    'hdm':'Conventional State-highway cross sections under HDM Topic 301 and Index 301.1. DIBs and the expressly listed HDM exceptions can supersede the general lane rule.',
    '94':'An eligible State-highway segment that elects DIB 94: Urban, Suburban or Rural Main Street context, posted speed 45 mph or less, with the required complete-streets documentation. Interchange crossroad exceptions remain applicable.',
    '79':'DIB 79-04 two- and three-lane conventional-highway rehabilitation scope, with the two-lane Table 2 rules where stated. DIB 94 supersedes these design standards inside an eligible opted-in segment.',
    '93':'DIB 93 guidance for designated evacuation routes, principally limited-access rural communities using a State highway. Guidance supplements the HDM and requires project-specific emergency-operating evaluation.',
}


def place(page, match, anchor=None):
    d={'page':page,'match':match}
    if anchor:d['anchor']=anchor
    return d


def rule(label, status, source, calculation=None):
    d={'label':label,'status':status,'source':source}
    if calculation:d['calculation']=calculation
    return d


def metadata(name, title, description, keys, placements, clause, rules, assumptions, view='plan'):
    keys=[keys] if isinstance(keys,str) else keys
    return {
        'id':'dimension-lane-'+name, 'title':title, 'view':view,
        'category':'Dimensioned lane and roadway guidance',
        'description':description, 'alt':title+'. '+description,
        'topics':['striping-intersections','curb-parking-loading'] if 'parking' in name else ['striping-intersections'],
        'keywords':['lane width','roadway width','measurement','dimensioned',name.replace('-',' ')],
        'related':list(dict.fromkeys(p['page']+('#'+p['anchor'] if p.get('anchor') else '') for p in placements)),
        'source_urls':[URL[k] for k in keys], 'official_source_urls':[URL[k] for k in keys],
        'source_placements':placements, 'source_clause':clause,
        'source_document':'; '.join(DOC[k] for k in keys),
        'source_scope':' '.join(SCOPE[k] for k in keys),
        'dimension_rules':rules, 'illustrative_assumptions':assumptions,
        'source_verified':DATE,
        'source_verification':{'method':'Live primary publisher PDF text and/or official BOE webpage checked against the exact deployed guidance page.',
                               'date':DATE,'documents':[DOC[k] for k in keys]},
        'recipe':'orthographic-measurement-detail',
    }


def make(row, subtitle, source):
    view={'detail':'STATIC WIDTH DETAIL','plan / section':'PLAN / SECTION'}.get(row['view'],'PLAN / WIDTH DETAIL')
    return Canvas(row['title'],subtitle,view,source)


def finish(c,row,left,right=''):
    c.note(60,1020,left,810 if right else 1670)
    if right:c.note(940,1020,right,795)
    return c.save(row,'lane-vehicle')


def caption(c,x,y,text,width=740,size=28):
    return c.text(x,y,text,size,P['ink'],width=width)


def label(c,x,y,text,width=740):
    return c.text(x,y,text,27,P['muted'],width=width)


def leader(c,points,text,width=350):
    c.line(points,P['muted'],2)
    c.circle(*points[0],4,P['emerald'])
    return c.text(points[-1][0]+8,points[-1][1]+7,text,26,P['ink'],width=width)


def plan(c,x,y,widths,labels,scale=35,h=190,kinds=None,directions=None,curbs=False):
    """Orthographic pavement plan; widths correspond to the visible boundaries."""
    kinds=kinds or ['travel']*len(widths)
    coords=[x]
    for w in widths:coords.append(coords[-1]+w*scale)
    for i,(w,txt,kind) in enumerate(zip(widths,labels,kinds)):
        a,b=coords[i],coords[i+1]
        fill={'travel':P['gray'],'parking':P['cream'],'shoulder':P['pale'],'gutter':P['blue'],
              'walk':P['cream'],'extra':P['pale'],'median':P['jade']}.get(kind,P['gray'])
        c.rect((a,y,b,y+h),fill,P['muted'],2)
        lines=txt.split('\n') if txt else []
        label_top=y+(42 if h<180 else 50)
        if txt:
            for j,t in enumerate(lines):c.text((a+b)/2,label_top+j*32,t,26,P['white'] if kind=='median' else P['ink'],False,anchor='mt')
        if directions and directions[i]:
            mid=(a+b)/2
            bottom=y+h-16
            label_bottom=label_top+max(0,len(lines)-1)*32+28
            arrow_length=min(72,max(28,bottom-label_bottom-10))
            top=bottom-arrow_length
            if directions[i]>0:straight_arrow(c,(mid,bottom),(mid,top),color=P['emerald'])
            else:straight_arrow(c,(mid,top),(mid,bottom),color=P['emerald'])
    for i,xp in enumerate(coords):
        if i not in (0,len(coords)-1):c.line([(xp,y),(xp,y+h)],P['white'],5,dash=(22,17) if kinds[i-1]==kinds[i]=='travel' else None)
    if curbs:
        c.rect((coords[0]-8,y,coords[0],y+h),P['ink'])
        c.rect((coords[-1],y,coords[-1]+8,y+h),P['ink'])
    return coords


def dims(c,coords,y,values,ref):
    for a,b,txt in zip(coords,coords[1:],values):c.dim_h(a,b,y,txt,ref)


def twopanels(c,a,b):
    c.panel((60,235,870,965),a)
    c.panel((930,235,1740,965),b)


def stripe_centers():
    title='Lane width: stripe centers and clear pavement differ'
    row=metadata('stripe-center-datum',title,
        'A worked 10-foot interior lane with two 4-inch stripes has 9 feet 8 inches of unpainted pavement between their inside edges. MPP 531 measures nominal width between stripe centers.',
        'mpp',[place(MPP,'Lane widths are measured from the center of a striped line','p7')],
        'MPP 531 p. 7, Lane Widths: the nominal lane dimension runs between the centers of adjacent stripes.',
        [rule('Stripe center to stripe center','measurement convention','MPP 531 p. 7'),rule('9 ft 8 in clear pavement','worked arithmetic','Illustrative 10 ft lane with 4 in stripes','120 in - 2 in - 2 in = 116 in')],
        '10 ft nominal width and two 4 in stripes are example inputs; the diagram does not assign a marking width to every lane.')
    c=make(row,'Measure the specified datum first; do not substitute the gap between painted edges.','LADOT MPP 531 (02/2023), p. 7, Lane Widths. Example stripe widths are explicit inputs.')
    x1,x2,y1,y2=360,1440,390,805
    c.rect((300,y1,1500,y2),P['gray'])
    for x in (x1,x2):
        c.rect((x-18,y1,x+18,y2),P['white'],P['muted'],1)
        c.line([(x,y1-25),(x,y2+25)],P['emerald'],2,dash=(12,10))
    c.dim_h(x1,x2,310,'10 ft nominal lane width',y1)
    c.dim_h(x1+18,x2-18,875,'9 ft 8 in unpainted gap',y2)
    straight_arrow(c,(900,730),(900,495),color=P['emerald'])
    c.text(900,750,'Travel direction',26,P['ink'],anchor='mt')
    leader(c,[(360,465),(130,465)],'Stripe center',180)
    leader(c,[(1440,465),(1505,465)],'Stripe center',200)
    c.panel((440,510,760,710),'Example stripe')
    c.rect((495,660,655,680),P['white'],P['muted'],2)
    c.line([(575,635),(575,697)],P['emerald'],2,dash=(5,4))
    c.dim_h(495,655,620,'4 in',660)
    return finish(c,row,'The two 2 in half-stripes are inside the nominal 10 ft dimension.','Nominal width, clear pavement and a vehicle operating envelope are different quantities.')


def curb_datum():
    title='Curb lane width: locate the flowline before subtracting gutter'
    row=metadata('curb-flowline-gutter',title,
        'A plan and matching section explain the 11-foot stripe-center-to-flowline measurement. An assumed 18-inch gutter leaves 9 feet 6 inches between the joint and stripe center.',
        'mpp',[place(MPP,'from the center of a striped line to the curb (flow line)','p7')],
        'MPP 531 p. 7 measures a curb-side lane to the curb flowline; p. 8 gives a desirable 11–13 ft curb lane without parking.',
        [rule('Stripe center to curb flowline','measurement convention','MPP 531 p. 7'),rule('11 ft','selected value within desirable range','MPP 531 p. 8, curb lane without parking'),rule('9 ft 6 in asphalt portion','worked arithmetic','Assumed 18 in gutter','11 ft - 1.5 ft = 9.5 ft')],
        '18 in gutter width and curb profile are illustrative. No claim that the gutter is usable for every road user or that 9.5 ft is a lane criterion.',view='plan / section')
    c=make(row,'The gutter joint and curb flowline are different reference lines.','LADOT MPP 531 (02/2023), pp. 7–8. Gutter width shown only for the worked example.')
    a,g,b=250,1105,1240
    c.rect((a,350,g,610),P['gray']);c.rect((g,350,b,610),P['cream'],P['muted'],2)
    c.rect((b,350,b+70,610),P['gray'],P['ink'],3)
    c.line([(a,335),(a,630)],P['emerald'],3,dash=(15,10))
    c.line([(b,335),(b,630)],P['ink'],5)
    c.dim_h(a,b,290,'11 ft to flowline',350)
    c.dim_h(a,g,680,'9 ft 6 in to gutter joint',610)
    c.dim_h(g,b,750,'18 in gutter',610)
    c.text(640,430,'ASPHALT',30,P['muted'],True,anchor='mt')
    leader(c,[(b,410),(1350,410)],'Curb flowline',300)
    leader(c,[(g,570),(1350,570)],'Gutter joint',300)
    c.text(120,820,'MATCHING SECTION',23,P['emerald'],True)
    c.line([(a,900),(g,900),(b,915),(b,860),(b+70,860)],P['ink'],5)
    c.line([(a,870),(a,930)],P['emerald'],3,dash=(7,6))
    leader(c,[(b,915),(1350,880)],'Flowline at the curb',300)
    return finish(c,row,'11 ft includes the assumed 18 in gutter in this MPP measurement.','Subtracting the gutter is useful surface accounting; it does not change the nominal lane dimension.')


def edge_offset():
    title='Pavement edge: the edge-line offset consumes real width'
    row=metadata('edge-line-pavement-ledger',title,
        'A 1-foot offset from the pavement edge to the right edge-line center is accounted for separately from an 11-foot lane between stripe centers; the total example pavement interval is 12 feet.',
        'mpp',[place(MPP,'Right Edge Line w/o Curb','p7')],
        'MPP 531 p. 7 gives 1 ft from pavement edge for the right edge line without a curb, in both minimum and desirable columns.',
        [rule('1 ft from pavement edge','minimum and desirable edge-line location','MPP 531 p. 7'),rule('12 ft pavement interval','worked arithmetic','Illustrative 11 ft lane plus source offset','11 ft + 1 ft = 12 ft')],
        'The 11 ft lane is an example. A 1 ft strip outside an edge line is not represented as a universally adequate shoulder.')
    c=make(row,'Keep the lane dimension separate from the strip outside its edge line.','LADOT MPP 531 (02/2023), p. 7, Right Edge Line without Curb.')
    a,e,p=265,1145,1225
    c.rect((a,380,p,740),P['gray']);c.rect((e,380,p,740),P['pale'])
    c.line([(a,360),(a,760)],P['emerald'],3,dash=(12,8))
    c.line([(e,380),(e,740)],P['white'],12)
    c.line([(e,350),(e,765)],P['emerald'],2,dash=(12,8))
    c.line([(p,380),(p,740)],P['ink'],6)
    c.dim_h(a,e,310,'11 ft lane — example',380)
    c.dim_h(e,p,850,'1 ft',740)
    c.dim_h(a,p,935,'12 ft total pavement interval',740)
    c.text(690,515,'TRAVEL LANE',32,P['ink'],True,anchor='mt');straight_arrow(c,(690,680),(690,590),color=P['emerald'])
    leader(c,[(p,450),(1340,450)],'Physical pavement edge',350)
    leader(c,[(e,650),(1340,650)],'Center of the edge line',350)
    return finish(c,row,'The 1 ft offset is to the pavement edge, not the edge of the paint.','Shoulder adequacy, drainage and roadside clearance require their own checks.')


def speed_budget():
    title='Interior lane budget: the minimum changes with the speed row'
    row=metadata('interior-speed-budget',title,
        'Two interior lanes at the 9-foot low-speed minimum occupy 18 feet; the 40-mph-and-above minimum is 10 feet each, requiring 20 feet. The comparison makes the 2-foot budget change explicit.',
        'mpp',[place(MPP,'Interior Thru Lane- 35mph & Below','p7'),place(CMP,'Through lane, low speed')],
        'MPP 531 p. 7: interior through lanes at 35 mph and below have 10 ft desirable/9 ft minimum; at 40 mph and above, 10–11 ft desirable/10 ft minimum.',
        [rule('9 ft each at 35 mph and below','minimum, interior through-lane row','MPP 531 p. 7'),rule('10 ft each at 40 mph and above','minimum, interior through-lane row','MPP 531 p. 7'),rule('2 ft additional budget for two lanes','worked arithmetic','Two interior lanes selected for comparison','2 × (10 - 9) = 2 ft')],
        'Two same-direction interior lanes are compared; omitted curb lanes, shoulders and other street components are outside these partial sections.')
    c=make(row,'Compare the same two interior lanes; the omitted street components do not disappear.','LADOT MPP 531 (02/2023), p. 7, Interior Through Lane rows.')
    twopanels(c,'35 mph and below','40 mph and above')
    label(c,90,315,'Minimum-width pair; 10 ft each is desirable.',730)
    label(c,960,315,'Minimum-width pair; 10–11 ft each is desirable.',730)
    for x,ws in [(150,[9,9]),(1020,[10,10])]:
        q=plan(c,x,435,ws,['Interior\nlane','Interior\nlane'],30,235,directions=[1,1])
        dims(c,q,395,[f'{w} ft min' for w in ws],435)
        c.dim_h(q[0],q[-1],740,f'{sum(ws)} ft pair',670)
    caption(c,100,820,'2 × 9 ft = 18 ft',700,34)
    caption(c,970,820,'2 × 10 ft = 20 ft',700,34)
    label(c,970,875,'The higher-speed row needs 2 ft more.',700)
    return finish(c,row,'Minimum values are not interchangeable with desirable widths.','Separate MPP rows apply beside a bike lane, for high truck/bus use and at the curb.')


def parking_composite():
    title='Parking curb lanes: read the total and its qualifying condition'
    row=metadata('parking-composite-width',title,
        'The general parking curb-lane row is a combined 18–20-foot desirable envelope, with 18-foot minimum. A separate continuous-edge-line row permits 17 feet as 7 feet parking plus 10 feet travel; the residential low-speed 17-foot row has its own condition.',
        'mpp',[place(MPP,'Curb Lane w/Parking','p8'),place(CMP,'Curb lane with parking')],
        'MPP 531 p. 8 distinguishes general curb lane with parking (18–20 ft desirable, 18 ft minimum), residential local/collector streets at 25 mph or less (18 ft desirable, 17 ft minimum), and continuous-edge-line curb lanes (18–20 ft desirable, 17 ft minimum as 7 + 10).',
        [rule('18–20 ft desirable; 18 ft minimum','general combined parking/curb-lane envelope','MPP 531 p. 8'),rule('17 ft = 7 ft + 10 ft','minimum for continuous-edge-line row','MPP 531 p. 8'),rule('17 ft','separate residential local/collector minimum at 25 mph or less','MPP 531 p. 8')],
        'The general 18 ft example is drawn with an illustrative unstriped 8 + 10 ft partition. Only the continuous-edge-line row expressly supplies the 7 + 10 split.')
    c=make(row,'The parking width is part of the curb-lane envelope, not an added lane.','LADOT MPP 531 (02/2023), p. 8, three distinct Curb Lane with Parking rows.')
    twopanels(c,'General curb lane with parking','Continuous edge line')
    label(c,90,315,'18–20 ft desirable / 18 ft minimum',730)
    label(c,960,315,'18–20 ft desirable / 17 ft minimum',730)
    q=plan(c,145,450,[8,10],['Parking','Moving\ntraffic'],32,220,['parking','travel'],[0,1])
    # The general row does not prescribe an internal dividing stripe.
    c.line([(q[1],450),(q[1],670)],P['muted'],2,dash=(9,9))
    c.rect((q[0]-8,450,q[0],670),P['ink'])
    c.dim_h(q[0],q[-1],400,'18 ft combined minimum',450)
    c.text(145,725,'8 + 10 ft division shown only as an example.',26,P['muted'],width=680)
    r=plan(c,1010,450,[7,10],['Parking','Moving\ntraffic'],32,220,['parking','travel'],[0,1])
    c.rect((r[0]-8,450,r[0],670),P['ink'])
    dims(c,r,400,['7 ft','10 ft'],450)
    c.dim_h(r[0],r[-1],735,'17 ft combined minimum',670)
    caption(c,90,835,'Separate residential condition',730,28)
    label(c,90,877,'Local/collector street, 25 mph or less:\n18 ft desirable; 17 ft minimum.',730)
    label(c,960,835,'The continuous-edge-line row explicitly gives\nthe 7 ft parking + 10 ft travel split.',730)
    return finish(c,row,'Do not add another parking width to the 18 ft or 17 ft total.','The two 17 ft rows are separate conditions; they do not require both conditions together.')


def boe_budget():
    title='BOE width criteria: a minimum section is a different budget'
    row=metadata('boe-parking-travel-budget',title,
        'An illustrative two-lane street with parking on both sides occupies 34 feet using BOE absolute minima (8 + 9 + 9 + 8), versus 42 feet using 10-foot desirable parking and 11-foot standard travel lanes. Eight feet separates these distinct criteria sets.',
        'boe',[place(CMP,'Curb lane with parking')],
        'BOE E 612.21 lists parking 8 ft absolute minimum/10 ft desirable minimum, and travel 9 ft absolute minimum/10 ft desirable minimum/11 ft standard/12 ft maximum.',
        [rule('8 ft parking; 9 ft travel','absolute minima','BOE E 612.21'),rule('10 ft parking; 11 ft travel','desirable minimum parking and standard travel','BOE E 612.21'),rule('34 ft versus 42 ft','worked street budget','Two lanes and two parking bands','8+9+9+8=34;10+11+11+10=42')],
        'Four-component width budgets are examples, not adopted street classifications. Sidewalks, curbs, drainage and ROW are outside the totals.')
    c=make(row,'Keep “absolute minimum, ” “desirable minimum” and “standard” visible in the calculation.','Los Angeles BOE Street Design Manual, E 612.21 Lane Widths.')
    c.text(90,245,'ABSOLUTE-MINIMUM COMPONENTS',26,P['emerald'],True)
    q=plan(c,150,355,[8,9,9,8],['Parking','Travel','Travel','Parking'],35,150,['parking','travel','travel','parking'],[0,-1,1,0],True)
    dims(c,q,320,['8 ft','9 ft','9 ft','8 ft'],355)
    c.dim_h(q[0],q[-1],565,'34 ft component sum',505)
    c.text(90,620,'DESIRABLE PARKING + STANDARD TRAVEL',26,P['emerald'],True)
    r=plan(c,150,730,[10,11,11,10],['Parking','Travel','Travel','Parking'],35,145,['parking','travel','travel','parking'],[0,-1,1,0],True)
    dims(c,r,695,['10 ft','11 ft','11 ft','10 ft'],730)
    c.dim_h(r[0],r[-1],940,'42 ft component sum',875)
    c.text(1440,320,'8 ft\ndifference',34,P['emerald'],True,width=260)
    c.text(1440,430,'4 ft parking\n + \n4 ft travel',27,P['muted'],width=260)
    return finish(c,row,'These are BOE component criteria; MPP 531 has separate striping application rows.','The total street ROW also includes components outside these illustrated pavement bands.')


def boe_arrangement():
    title='Unequal lane widths: the wider lane changes position with context'
    row=metadata('boe-widest-lane-location',title,
        'The same 31-foot three-lane allocation is arranged 11 + 10 + 10 at an undivided faster street and 10 + 10 + 11 beside a median/slow-traffic context. The decision is where to put scarce width, not simply how much pavement exists.',
        'boe',[place(CMP,'Both agencies favor the wider lane on the outside','notes-for-city-projects-that-touch-a-state-highway')],
        'BOE E 612.22 generally places the widest lane nearest the centerline on undivided high-speed or sinuous streets, and nearest the curb on streets with medians or slow traffic.',
        [rule('Widest lane near centerline','general arrangement guidance for specified undivided context','BOE E 612.22'),rule('Widest lane near curb','general arrangement guidance with medians or slow traffic','BOE E 612.22'),rule('31 ft same-direction budget','worked example','One 11 ft lane and two 10 ft lanes','11 + 10 + 10 = 10 + 10 + 11 = 31 ft')],
        'Three same-direction lanes and 31 ft available width are an illustrative constrained allocation. This does not override context-specific LADOT or State-highway requirements.')
    c=make(row,'A width decision includes the lane arrangement and the adjacent exposure.','Los Angeles BOE Street Design Manual, E 612.21 and E 612.22.')
    twopanels(c,'Undivided, faster / sinuous street','Median or slow-moving traffic')
    for x,ws,names in [(125,[11,10,10],['Wider\ninside','Middle','Outside']),(995,[10,10,11],['Inside','Middle','Wider\noutside'])]:
        q=plan(c,x,450,ws,names,22,230,directions=[1,1,1])
        dims(c,q,395,[f'{w} ft' for w in ws],450)
        c.dim_h(q[0],q[-1],750,'31 ft available — example',680)
        c.line([(q[-1]+6,450),(q[-1]+6,680)],P['ink'],7)
    c.line([(110,450),(110,680)],P['emerald'],4);c.line([(116,450),(116,680)],P['emerald'],4)
    c.rect((962,450,982,680),P['jade'])
    label(c,90,830,'Left edge: opposing traffic at centerline.\nRight edge: curb.',730)
    label(c,960,830,'Left edge: median.\nRight edge: curb and outside-lane activity.',730)
    return finish(c,row,'The source calls these general arrangements when other considerations do not govern.','All dimensions are an allocation example, not a new 31 ft standard section.')


def traveled_way():
    title='State-highway width: traveled way excludes the shoulders'
    row=metadata('hdm-traveled-way-roadbed',title,
        'A 24-foot traveled way made of two 12-foot lanes sits inside a 32-foot example roadbed with two 4-foot shoulders. The dimension chains explain which components the HDM lane-width total includes.',
        'hdm',[place(CMP,'Standard (new construction and most projects)','state-highway-cases-outside-dib-94')],
        'HDM Topic 301 defines traveled way as the lane widths, excluding shoulders, sidewalks, curbs, dikes, gutters and gutter pans; Index 301.1 gives a general 12 ft lane minimum with listed exceptions.',
        [rule('12 ft lane','general HDM minimum subject to its exceptions','HDM 301.1'),rule('24 ft traveled way','worked arithmetic','Two general-rule 12 ft lanes','12 + 12 = 24 ft'),rule('32 ft roadbed width','worked arithmetic','Two illustrative 4 ft shoulders','4 + 12 + 12 + 4 = 32 ft')],
        '4 ft shoulders are selected only to illustrate the width ledger; apply the governing shoulder table and project scope separately.')
    c=make(row,'One set of dimensions sums the lanes; the other also includes the shoulders.','Caltrans HDM (09/29/2023), Topic 301 and Index 301.1. Shoulder widths are example inputs.')
    q=plan(c,180,425,[4,12,12,4],['Shldr.','Travel lane','Travel lane','Shldr.'],45,270,['shoulder','travel','travel','shoulder'],[0,-1,1,0])
    dims(c,q,370,['4 ft','12 ft','12 ft','4 ft'],425)
    c.dim_h(q[1],q[3],790,'24 ft traveled way',695)
    c.dim_h(q[0],q[-1],920,'32 ft roadbed — example',695)
    c.text(900,265,'LANE SUM AND PAVEMENT SUM HAVE DIFFERENT ENDPOINTS',25,P['emerald'],True,anchor='mt')
    return finish(c,row,'The general 12 ft lane rule has explicit HDM exceptions and can be superseded by applicable DIBs.','Do not describe 32 ft of paved roadbed as 32 ft of traveled way in this example.')


def vehicle_envelope():
    title='DIB 94 lane floor: body width and mirror envelope are separate'
    row=metadata('vehicle-body-mirror-envelope',title,
        'The bulletin explains its 10.5-foot lane floor using 102 inches of vehicle/load width plus 10-inch projections on each side. The 122-inch envelope fits within 126 inches with 4 inches total residual width; that arithmetic is not an operating-clearance standard.',
        '94',[place(D94,'The 10.5 ft floor comes from the Vehicle Code','lane-width-section-53')],
        'DIB 94 §5.3 uses CVC 35100(a), 102 in vehicle/load width, plus CVC 35109 projections up to 10 in each side to explain the 122 in envelope and 10.5 ft lane floor.',
        [rule('102 in body/load + 10 in each side','vehicle-width explanation in bulletin','DIB 94 §5.3'),rule('10.5 ft = 126 in','lane floor with documented noncompliance process','DIB 94 §5.3'),rule('4 in total residual','arithmetic, not operational clearance','Illustrative centered static envelope','126 - (102 + 10 + 10) = 4 in')],
        'A centered rectangular static body and horizontal mirror extents are shown. Vehicle length, tracking, dynamic movement and swept path are not modeled.',view='detail')
    c=make(row,'The static-width arithmetic explains the floor; it does not establish comfortable operating clearance.','Caltrans DIB 94 §5.3, pp. 41–43; CVC vehicle-width provisions as cited in the bulletin.')
    a,b,scale=325,1333,8
    c.rect((a,365,b,940),P['gray'])
    c.line([(a,340),(a,950)],P['emerald'],4,dash=(15,10));c.line([(b,340),(b,950)],P['emerald'],4,dash=(15,10))
    c.dim_h(a,b,300,'10.5 ft lane = 126 in',365)
    ma,ba,bb,mb=a+16,a+96,b-96,b-16
    c.rect((ba,655,bb,915),P['cream'],P['ink'],4,radius=20)
    c.rect((ba+35,690,bb-35,735),P['pale'],P['emerald'],3,radius=10)
    c.line([(ma,755),(ba,755)],P['ink'],10);c.line([(bb,755),(mb,755)],P['ink'],10)
    c.rect((ma,735,ma+15,775),P['emerald']);c.rect((mb-15,735,mb,775),P['emerald'])
    c.dim_h(ma,mb,425,'122 in body + projections',755)
    c.dim_h(ba,bb,570,'102 in vehicle / load',655)
    c.dim_h(ma,ba,640,'10 in',755);c.dim_h(bb,mb,640,'10 in',755)
    c.text((a+b)/2,825,'STATIC WIDTH ENVELOPE',28,P['ink'],True,anchor='mt')
    caption(c,1415,440,'126 − 122\n = 4 in total',300,36)
    label(c,1415,555,'If exactly centered:\n2 in each side.',290)
    label(c,1415,705,'Not a swept path.\nNot a lateral-clearance\nrecommendation.',290)
    return finish(c,row,'Routes carrying legal-width vehicles are a specific reason to avoid lanes below 10.5 ft.','A width below 10.5 ft requires the documented noncompliance process described by DIB 94.')


def paired_lanes():
    title='DIB 94 paired lanes: allocate width where the exposure occurs'
    row=metadata('inside-outside-pair-budget',title,
        'A worked 22-foot same-direction pair allocates 10.5 feet inside and 11.5 feet outside, reserving more room for the outer lane without enlarging the pair. This makes the bulletin’s joint-sizing guidance measurable.',
        '94',[place(D94,'With two or more lanes per direction, size them together','lane-width-section-53')],
        'DIB 94 §5.3 directs joint evaluation of same-direction lanes; its example uses 10.5 ft inside and 11–12 ft outside, where trucks and adjacent curb-side users increase width demands.',
        [rule('10.5 ft inside; 11–12 ft outside','contextual example range in guidance','DIB 94 §5.3'),rule('22 ft pair','worked allocation','Selected 11.5 ft outside width','10.5 + 11.5 = 22 ft')],
        '22 ft available for the pair and 11.5 ft outside width are example selections. Median and curb-side facilities are schematic and excluded from the 22 ft total.')
    c=make(row,'Evaluate both lanes together; the outside lane has a different set of adjacent users.','Caltrans DIB 94 §5.3, p. 43, same-direction lane-width considerations.')
    q=plan(c,320,420,[10.5,11.5],['Inside lane','Outside lane'],51,290,directions=[1,1])
    c.rect((260,420,300,710),P['jade'])
    dims(c,q,365,['10.5 ft','11.5 ft — example'],420)
    c.dim_h(q[0],q[-1],805,'22 ft same-direction pair',710)
    leader(c,[(280,565),(95,565)],'Median',180)
    leader(c,[(q[-1],565),(1505,565)],'Curb-side\nactivity',190)
    c.rect((320,885,1442,950),P['pale'])
    c.text(881,900,'10.5 + 11.5 = 22 ft  •  outside lane receives the extra 1 ft',29,P['ink'],True,anchor='mt')
    return finish(c,row,'The bulletin’s 11–12 ft outside-lane example depends on context and expected vehicles.','Do not apply this pair to an interchange crossroad without checking the separate State ROW rules.')


def jurisdiction():
    title='City-to-State transition: reconcile the lane-width budgets'
    row=metadata('city-state-width-reconciliation',title,
        'Two example interior lanes occupy 18 feet at the MPP low-speed minimum and 21 feet at the DIB 94 floor. The 3-foot difference must be found in the State segment or addressed through its documented exception process.',
        ['mpp','94'],[place(CMP,'MPP 531 allows 9 ft interior lanes','notes-for-city-projects-that-touch-a-state-highway')],
        'MPP 531 p. 7 allows 9 ft minimum interior through lanes at 35 mph or less. DIB 94 §5.3 requires documentation for lane widths below 10.5 ft on an opted-in State segment.',
        [rule('9 ft','City interior-lane minimum at 35 mph or less','MPP 531 p. 7'),rule('10.5 ft','DIB 94 lane floor before documented noncompliance','DIB 94 §5.3'),rule('3 ft extra for two lanes','worked arithmetic','Two-lane partial section','2 × 10.5 - 2 × 9 = 3 ft')],
        'Two same-direction interior lanes are shown. The State example is an eligible urban segment at 20–35 mph, without the separate large-design-vehicle condition and outside an interchange crossroad. Alignment transitions and their lengths are not designed.')
    c=make(row,'Jurisdiction is a design input; a City striping minimum does not automatically carry across the line.','LADOT MPP 531 p. 7; Caltrans DIB 94 §5.3. Partial-section budget comparison.')
    twopanels(c,'City segment: MPP 531','State segment: DIB 94 elected')
    for x,ws in [(170,[9,9]),(1020,[10.5,10.5])]:
        q=plan(c,x,475,ws,['Interior\nthrough','Interior\nthrough'],29,240,directions=[1,1])
        dims(c,q,425,[f'{v:g} ft' for v in ws],475)
        c.dim_h(q[0],q[-1],790,f'{sum(ws):g} ft pair',715)
    label(c,90,310,'35 mph or below; minimum shown.',730)
    label(c,960,310,'Eligible urban segment, 20–35 mph.\nSeparate 11 ft large-vehicle case excluded.',730)
    caption(c,100,850,'18 ft lane budget',700,34)
    caption(c,970,850,'21 ft lane budget',700,34)
    label(c,970,900,'Find 3 ft or document State noncompliance.',700)
    return finish(c,row,'Each lane needs 1.5 ft more, so this two-lane pair needs 3 ft more.','This is a width reconciliation. It does not supply a taper length or authorize a design exception.')


def drainage_budget():
    title='Shoulder width: preserve the usable strip beside drainage space'
    row=metadata('shoulder-drainage-budget',title,
        'The 4-foot continuous usable shoulder is dimensioned separately from an assumed 2-foot drainage allowance. Their 6-foot sum is an example of why a shoulder may exceed 4 feet, rather than a new universal drainage requirement.',
        '94',[place(D94,'Expect more than 4 ft where there is a Class II bike lane','shoulder-width-section-54')],
        'DIB 94 §5.4 sets a 4 ft minimum continuous usable paved right shoulder, subject to stated alternatives, and identifies gutters, inlets and water spread as reasons for additional shoulder width.',
        [rule('4 ft continuous usable shoulder','DIB 94 shoulder criterion subject to stated alternatives','DIB 94 §5.4'),rule('2 ft drainage allowance','illustrative input, not a standard','Project-specific drainage allocation'),rule('6 ft total example shoulder','worked arithmetic','Usable strip plus selected drainage allowance','4 + 2 = 6 ft')],
        '2 ft drainage allowance is an illustrative geometric reservation, not a hydraulic spread limit. Hydraulic analysis sets the actual need.')
    c=make(row,'Usable shoulder and drainage allowance should have separate endpoints.','Caltrans DIB 94 §5.4, p. 44; drainage design is referenced to HDM Chapter 830.')
    q=plan(c,200,425,[10.5,4,2],['Through lane','Usable\nshoulder','Drainage'],75,290,['travel','shoulder','gutter'],[1,0,0])
    c.line([(q[-1]+8,425),(q[-1]+8,715)],P['ink'],8)
    dims(c,q,360,['10.5 ft — example','4 ft usable','2 ft input'],425)
    c.dim_h(q[1],q[-1],810,'6 ft total shoulder — example',715)
    c.dim_h(q[0],q[-1],930,'16.5 ft pavement interval',715)
    c.rect((q[2]+25,575,q[3]-25,660),None,P['white'],4)
    for yy in range(590,655,15):c.line([(q[2]+28,yy),(q[3]-28,yy)],P['white'],3)
    return finish(c,row,'Additional width may be needed for a gutter, drainage inlet or water spread.','The 2 ft allowance is a worked input; this drawing does not establish a hydraulic design criterion.')


def shoulder_conditions():
    title='DIB 94 shoulder relief: a barrier restores the 4-foot condition'
    row=metadata('sidewalk-barrier-shoulder',title,
        'With a sidewalk provided, DIB 94 permits 0–4 feet of shoulder, but a barrier or railing requires a 4-foot minimum. Equal 11-foot example lanes make the additional 4-foot roadside allocation visible.',
        '94',[place(D94,'Where a sidewalk, Class I path or Class IV bikeway is provided','shoulder-width-section-54')],
        'DIB 94 §5.4 permits 0–4 ft shoulder with a sidewalk, Class I orClass IV facility, except the minimum should be 4 ft beside a barrier/railing or at an interchange crossroad.',
        [rule('0–4 ft with sidewalk','conditional allowable range','DIB 94 §5.4'),rule('4 ft beside barrier or railing','minimum exception to that allowance','DIB 94 §5.4')],
        'A 0 ft shoulder case and 11 ft lane are illustrative selections. Sidewalk width is deliberately not dimensioned; curb/drainage and barrier details require separate design.')
    c=make(row,'The presence of a sidewalk does not erase the separate barrier/railing condition.','Caltrans DIB 94 §5.4, p. 44, right-shoulder alternatives and exceptions.')
    twopanels(c,'Sidewalk provided; no barrier','Sidewalk plus barrier / railing')
    q=plan(c,150,440,[11,4],['Travel lane','Sidewalk'],34,250,['travel','walk'],[1,0])
    c.line([(q[1],440),(q[1],690)],P['ink'],8)
    c.dim_h(q[0],q[1],380,'11 ft lane — example',440)
    leader(c,[(q[1],655),(470,760)],'0 ft shoulder selected\nfrom the 0–4 ft allowance',350)
    r=plan(c,1005,440,[11,4,4],['Travel lane','Shoulder','Walk'],34,250,['travel','shoulder','walk'],[1,0,0])
    c.rect((r[2],440,r[2]+18,690),P['ink'])
    c.dim_h(r[0],r[1],380,'11 ft example',440)
    c.dim_h(r[1],r[2],785,'4 ft min',690)
    leader(c,[(r[2],610),(1505,840)],'Barrier / railing',190)
    label(c,90,885,'Drainage and curb geometry still require design.',730)
    return finish(c,row,'The barrier dimension is from the traveled-way edge to its traffic-side face.','DIB 94 also retains a 4 ft minimum at interchange crossroads; this is not an interchange design plate.')


def parking_shoulder():
    title='DIB 94 width accounting: on-street parking is part of the shoulder'
    row=metadata('parking-within-shoulder',title,
        'An 8-foot parking band is counted within the shoulder beside a 10.5-foot lane, yielding an 18.5-foot pavement interval. Adding a second 4-foot shoulder merely because the parking was omitted from the ledger would double-count that function.',
        '94',[place(D94,'Expect more than 4 ft where there is a Class II bike lane','shoulder-width-section-54')],
        'DIB 94 §5.4 treats on-street parking as shoulder width and identifies it as a case that can exceed the 4 ft shoulder criterion.',
        [rule('Parking counted within shoulder','component accounting convention','DIB 94 §5.4'),rule('18.5 ft total interval','worked arithmetic','10.5 ft lane + selected 8 ft parking band','10.5 + 8 = 18.5 ft')],
        '8 ft parking is a worked input, not a DIB 94 parking requirement. Parking envelopes, drainage, door activity and curb geometry require their own evaluation.')
    c=make(row,'Assign every physical band once when adding the roadway width.','Caltrans DIB 94 §5.4, p. 44, on-street parking as shoulder width.')
    q=plan(c,240,410,[10.5,8],['Travel lane','Parking band'],65,300,['travel','parking'],[1,0])
    c.line([(q[-1]+8,410),(q[-1]+8,710)],P['ink'],8)
    dims(c,q,345,['10.5 ft lane — example','8 ft parking — input'],410)
    c.dim_h(q[1],q[-1],795,'8 ft counted as shoulder',710)
    c.dim_h(q[0],q[-1],925,'18.5 ft total interval',710)
    c.text((q[1]+q[-1])/2,585,'SAME PHYSICAL BAND',25,P['emerald'],True,anchor='mt')
    label(c,1480,465,'Parking\nAND\nshoulder\naccounting',245)
    return finish(c,row,'The drawing does not prescribe an 8 ft parking width.','A separate additional shoulder may be warranted by project needs; it is not created by counting the same band twice.')


def rehab_threshold():
    title='Rehabilitation shoulders: trigger width and target width differ'
    row=metadata('rehab-shoulder-trigger-target',title,
        'For the 3001–6000 ADT row, the existing-shoulder floor is 4 feet and the 3R target is 8 feet. A 3-foot existing shoulder triggers widening to 8, while a 5-foot shoulder may remain under the stated rehabilitation conditions.',
        '79',[place(D79,'Shoulders narrower than the minimum existing width','shoulder-width-table-2-two-lane-conventional-highways')],
        'DIB 79-04 §3.3.3.6.1.2.1 and Table 2 distinguish the minimum existing in-place shoulder from the 3R width. At 3001–6000 ADT these are 4 ft and 8 ft respectively.',
        [rule('4 ft existing floor; 8 ft 3R target','Table 2,3001–6000 ADT','DIB 79-04 Table 2'),rule('3 ft existing to 8 ft target','worked trigger example','3 ft < 4 ft floor'),rule('5 ft may remain','conditional rehabilitation example','5 ft ≥ 4 ft floor; no triggering widening/realignment or Safety Screening recommendation')],
        'Existing 3 ft and 5 ft shoulders and ADT 4000 are examples. The permissive remain-in-place case does not override pavement widening, realignment or Safety Screening.')
    c=make(row,'Example ADT 4000: being below the existing floor triggers the full 3R target.','Caltrans DIB 79-04 §3.3.3.6.1.2.1 and Table 2, pp. 24–25.')
    twopanels(c,'Existing 3 ft: below the 4 ft floor','Existing 5 ft: above the 4 ft floor')
    label(c,90,310,'Widen to the 8 ft 3R shoulder target.',730)
    label(c,960,310,'May remain under the source conditions.',730)
    for x,w in [(150,3),(1020,5)]:
        c.rect((x,440,x+100,715),P['gray'])
        c.rect((x+100,440,x+100+8*60,715),P['pale'],P['muted'],2)
        c.rect((x+100,440,x+100+w*60,715),P['cream'],P['ink'],3)
        c.line([(x+100+4*60,420),(x+100+4*60,735)],P['emerald'],3,dash=(12,8))
        c.dim_h(x+100,x+100+w*60,390,f'{w} ft existing',440)
        c.dim_h(x+100,x+100+8*60,790,'8 ft 3R target',715)
        c.text(x+100+4*60,860,'4 ft existing floor',27,P['emerald'],True,anchor='mt')
    return finish(c,row,'The 3R target is not the same column as the minimum existing width.','Pavement widening/realignment or a Safety Screening widening recommendation can trigger the 3R width even above the floor.')


def climbing_lane():
    title='Added climbing lane: retain the shoulder outside the new lane'
    row=metadata('climbing-lane-shoulder-footprint',title,
        'A one-direction 12-foot lane plus 4-foot shoulder occupies 16 feet. Adding a 12-foot climbing lane while retaining the 4-foot adjacent shoulder requires 28 feet, making the 12-foot widening visible.',
        '79',[place(D79,'Added passing, climbing or right-turn lanes','shoulder-width-table-2-two-lane-conventional-highways')],
        'DIB 79-04 §3.3.3.6.1.1 establishes 12 ft lanes; §3.3.3.6.1.2.1 requires at least 4 ft adjacent shoulder when adding passing or climbing lanes.',
        [rule('12 ft lanes','general DIB 79 lane standard','DIB 79-04 §3.3.3.6.1.1'),rule('4 ft adjacent shoulder','minimum with added climbing lane','DIB 79-04 §3.3.3.6.1.2.1'),rule('12 ft extra pavement','worked arithmetic','One-direction partial section','(12 + 12 + 4)-(12 + 4) = 12 ft')],
        'One-direction tangent partial section only. Opposing lanes, grading and lane transitions are omitted. A larger shoulder may govern under other applicable criteria.')
    c=make(row,'The existing shoulder cannot become the entire new lane while its shoulder function vanishes.','Caltrans DIB 79-04 §3.3.3.6.1.1 and §3.3.3.6.1.2.1, p. 24.')
    c.text(100,245,'EXISTING PARTIAL SECTION',26,P['emerald'],True)
    q=plan(c,190,350,[12,4],['Through lane','Shoulder'],45,165,['travel','shoulder'],[1,0])
    dims(c,q,315,['12 ft','4 ft'],350)
    c.dim_h(q[0],q[-1],580,'16 ft before — example',515)
    c.text(100,640,'WITH A CLIMBING LANE',26,P['emerald'],True)
    r=plan(c,190,745,[12,12,4],['Through lane','Climbing lane','Shoulder'],45,155,['travel','travel','shoulder'],[1,1,0])
    dims(c,r,710,['12 ft','12 ft','4 ft min'],745)
    c.dim_h(r[0],r[-1],955,'28 ft after — example',900)
    c.line([(q[-1],330),(q[-1],920)],P['emerald'],2,dash=(13,9))
    caption(c,1060,400,'12 ft extra pavement',630,35)
    label(c,1060,470,'28 ft − 16 ft = 12 ft\nShoulder moves to the new outside edge.',630)
    return finish(c,row,'The 4 ft shoulder requirement remains beside the added lane.','This plate does not apply the right-turn-pocket gutter provision to every climbing lane.')


def rehab_bridge():
    title='Bridge rehabilitation: shoulder targets can exceed the approach'
    row=metadata('rehab-bridge-shoulder-target',title,
        'At example ADT 1500, Table 2 provides 4-foot 3R roadway shoulders and 8-foot 3R bridge shoulders. Two 12-foot lanes yield 32 feet on the approach and 40 feet on a bridge whose rail replacement triggers the bridge target.',
        '79',[place(D79,'Bridge clear width must at least match the approach roadbed','shoulder-width-table-2-two-lane-conventional-highways')],
        'DIB 79-04 Table 2 at 1001–3000 ADT gives 4 ft 3R roadway shoulder and 8 ft 3R bridge shoulder; §3.3.3.6.1.2.2 requires 3R bridge shoulder width when replacing bridge rail and clear width at least the approach roadbed.',
        [rule('4 ft roadway; 8 ft bridge shoulder','3R targets for 1001–3000 ADT','DIB 79-04 Table 2'),rule('32 ft approach; 40 ft bridge','worked arithmetic for rail-replacement case','12 ft lanes','4 + 12 + 12 + 4 = 32; 8 + 12 + 12 + 8 = 40 ft')],
        'ADT 1500 and 12 ft travel lanes are example inputs. The bridge 3R target is shown for rail replacement, not asserted for every existing bridge.')
    c=make(row,'Example ADT 1500 with bridge rail replacement: use the bridge column, not the roadway column.','Caltrans DIB 79-04 Table 2 and §3.3.3.6.1.2.2, p. 25.')
    c.text(95,245,'APPROACH: 3R ROADWAY WIDTHS',26,P['emerald'],True)
    q=plan(c,320,350,[4,12,12,4],['Shldr.','Travel','Travel','Shldr.'],35,150,['shoulder','travel','travel','shoulder'],[0,-1,1,0])
    dims(c,q,315,['4 ft','12 ft','12 ft','4 ft'],350)
    c.dim_h(q[0],q[-1],565,'32 ft roadbed',500)
    c.text(95,625,'BRIDGE: 3R SHOULDERS FOR RAIL REPLACEMENT',26,P['emerald'],True)
    r=plan(c,180,730,[8,12,12,8],['Shoulder','Travel','Travel','Shoulder'],35,150,['shoulder','travel','travel','shoulder'],[0,-1,1,0])
    c.rect((r[0]-18,730,r[0],880),P['ink']);c.rect((r[-1],730,r[-1]+18,880),P['ink'])
    dims(c,r,695,['8 ft','12 ft','12 ft','8 ft'],730)
    c.dim_h(r[0],r[-1],950,'40 ft clear between controlling faces',880)
    label(c,1500,370,'Bridge target:\n4 ft more\non each side.',235)
    return finish(c,row,'Clear width is between curbs or rails, whichever controls.','Table 2 also has separate minimum-existing bridge columns; a rehabilitation case without rail replacement can differ.')


def evacuation_shoulder():
    title='Evacuation shoulder: a wide paved band can change its function'
    row=metadata('evacuation-shoulder-operating-envelope',title,
        'The same 34-foot pavement interval contains two 12-foot lanes and a 10-foot shoulder. Under an evaluated emergency operation, the shoulder may support an additional access or evacuation lane without being counted as a normal travel lane beforehand.',
        '93',[place(D93,'Shoulders of 10 ft or more can serve','lane-and-shoulder-width')],
        'DIB 93 §3.3 gives 10 ft or greater as an example wide shoulder that can serve an additional evacuation or emergency-access lane; pavement structure and anticipated loading must be evaluated.',
        [rule('10 ft or greater','example wide-shoulder guidance, not universal automatic lane approval','DIB 93 §3.3'),rule('34 ft pavement interval','worked arithmetic','Two 12 ft lanes and 10 ft shoulder','12 + 12 + 10 = 34 ft')],
        'Travel-lane widths and normal/emergency operating patterns are illustrative. This is not an evacuation traffic-control or contraflow plan.')
    c=make(row,'Pavement geometry stays the same; operating role and pavement-loading checks change.','Caltrans DIB 93 §3.2–3.3, pp. 2–4, evacuation travel lanes and shoulders.')
    c.text(100,245,'NORMAL OPERATION',26,P['emerald'],True)
    q=plan(c,190,350,[12,12,10],['Travel','Travel','Wide shoulder'],40,155,['travel','travel','shoulder'],[-1,1,0])
    dims(c,q,315,['12 ft','12 ft','10 ft example'],350)
    c.text(100,570,'EVALUATED EMERGENCY USE',26,P['emerald'],True)
    r=plan(c,190,675,[12,12,10],['Travel','Travel','Emergency\naccess'],40,190,['travel','travel','shoulder'],[-1,1,-1])
    dims(c,r,640,['12 ft','12 ft','10 ft same band'],675)
    c.dim_h(r[0],r[-1],945,'34 ft same pavement interval',865)
    return finish(c,row,'A wide shoulder can serve evacuation flow or access in the needed direction; the operation must be planned.','Verify structural capacity for anticipated loading, along with continuity and connections to the rest of the route.')


def evacuation_town():
    title='Evacuation lane widths: the 11-foot town case is conditional'
    row=metadata('evacuation-rural-town-condition',title,
        'Two 12-foot standard lanes total 24 feet, while two 11-foot lanes total 22 feet in the qualified rural-town case. The 2-foot difference is shown with the low-speed and low-truck conditions retained.',
        ['93','hdm'],[place(D93,'11 ft lanes are acceptable in rural town centers','lane-and-shoulder-width')],
        'DIB 93 §3.2 favors standard 12 ft lanes on evacuation routes but recognizes 11 ft in rural town centers with low speeds and truck volumes. Current HDM 301.1 specifies ≤ 40 mph and AADTT < 250 per lane for its urban/rural-town 11 ft exception.',
        [rule('12 ft','standard evacuation-route lane guidance','DIB 93 §3.2'),rule('11 ft in qualifying rural town','conditional HDM exception','DIB 93 §3.2 and HDM 301.1'),rule('2 ft difference','worked arithmetic','Two-lane comparison','2 × 12 - 2 × 11 = 2 ft')],
        'Two opposing lanes are example sections. All shoulders and roadside facilities are outside the totals. Interchange-specific 12 ft rules remain applicable.')
    c=make(row,'Lower-speed town context and low truck volume travel with the 11 ft value.','Caltrans DIB 93 §3.2, p. 2; HDM 301.1 (09/29/2023), p. 300-1.')
    twopanels(c,'Standard evacuation-route lanes','Qualified rural-town lanes')
    for x,ws in [(120,[12,12]),(1010,[11,11])]:
        q=plan(c,x,445,ws,['Travel','Travel'],28,230,directions=[-1,1])
        dims(c,q,390,[f'{v} ft' for v in ws],445)
        c.dim_h(q[0],q[-1],745,f'{sum(ws)} ft traveled way',675)
    label(c,90,820,'Standard lane widths accommodate the range\nof vehicles expected during an evacuation.',730)
    caption(c,960,810,'Current HDM condition',730,28)
    label(c,960,858,'Posted speed ≤ 40 mph and\nAADTT < 250 per lane in the stated place types.',730)
    return finish(c,row,'The 11 ft exception is not a general evacuation-route minimum for every setting.','Roadway width alone does not establish evacuation capacity; route continuity and expected vehicles also matter.')


def evacuation_structure():
    title='Evacuation bottleneck: carry the approach width through the structure'
    row=metadata('evacuation-structure-width-continuity',title,
        'A 32-foot approach roadway is compared with a 28-foot structural pinch point and a 32-foot continuous alternative. Two 4-foot approach shoulders would become 2 feet at the narrowed structure, making the 4-foot width loss explicit.',
        '93',[place(D93,'Bridges and tunnels should match or exceed','lane-and-shoulder-width')],
        'DIB 93 §3.11 recommends bridge and tunnel widths at least equal to their approach roadway, because narrower structures can impede emergency movement.',
        [rule('Structure width at least approach roadway width','guidance','DIB 93 §3.11'),rule('4 ft lost at illustrated pinch point','worked arithmetic','32 ft approach versus 28 ft structure','32-28 = 4 ft; 2 ft lost each side')],
        'Two 12 ft lanes and 4 ft approach shoulders are illustrative. The 28 ft pinch point is a diagnostic example, not an approved design; rail, curb and tunnel details are schematic.')
    c=make(row,'Lane widths may stay unchanged while the useful roadway envelope contracts.','Caltrans DIB 93 §3.11, p. 7, Bridges, Tunnels and Structures.')
    twopanels(c,'Find the pinch point','Carry the width through')
    for x,narrow in [(150,True),(1020,False)]:
        s=18;a=x;b=x+32*s;mid=(a+b)/2
        c.rect((a,390,b,875),P['pale'],P['muted'],2)
        c.rect((a+4*s,390,b-4*s,875),P['gray'])
        for xp in (a+4*s,b-4*s):c.line([(xp,390),(xp,875)],P['white'],5)
        c.line([(mid,390),(mid,875)],P['white'],4,dash=(24,18))
        delta=2*s if narrow else 0
        c.rect((a-17,555,a+delta,755),P['ink']);c.rect((b-delta,555,b+17,755),P['ink'])
        c.dim_h(a,b,340,'32 ft approach',390)
        c.dim_h(a+delta,b-delta,650,'28 ft clear' if narrow else '32 ft clear',555)
        c.dim_h(a+4*s,b-4*s,940,'24 ft travel lanes unchanged',875)
        c.text(mid,800,'BRIDGE / TUNNEL',25,P['emerald'],True,anchor='mt')
    return finish(c,row,'In this example, each 4 ft approach shoulder narrows to 2 ft at the 28 ft structure.','DIB 93 recommends matching or exceeding the approach roadway width, including the usable space beside travel lanes.')


BUILDERS=[stripe_centers,curb_datum,edge_offset,speed_budget,parking_composite,
          boe_budget,boe_arrangement,traveled_way,vehicle_envelope,paired_lanes,
          jurisdiction,drainage_budget,shoulder_conditions,parking_shoulder,
          rehab_threshold,climbing_lane,rehab_bridge,evacuation_shoulder,
          evacuation_town,evacuation_structure]


def normalized(s):
    return ' '.join(unescape(re.sub('<[^>]*>',' ',s)).split()).casefold()


def verify_placements(rows):
    base=ROOT/'artifacts/lane-expansion/baseline/site'
    results=[]
    for row in rows:
        for p in row['source_placements']:
            f=base/p['page'].strip('/')/'index.html'
            text=f.read_text()
            hit=normalized(p['match']) in normalized(text)
            anchor_ok=not p.get('anchor') or f'id="{p["anchor"]}"' in text
            results.append({'id':row['id'],**p,'match_found':hit,'anchor_found':anchor_ok})
    output={'figures':len(rows),'measurements':sum(len(r['dimensions']['measurements']) for r in rows),
            'placements':results,'placement_pass':all(r['match_found'] and r['anchor_found'] for r in results),
            'primary_sources_checked':{k:{'url':v,'document':DOC[k],'checked':DATE} for k,v in URL.items()}}
    qa=ROOT/'artifacts/illustrations/lane-vehicle-source-placement-qa.json'
    qa.parent.mkdir(parents=True,exist_ok=True);qa.write_text(json.dumps(output,indent=2)+'\n')
    if not output['placement_pass']:raise ValueError([r for r in results if not(r['match_found'] and r['anchor_found'])])
    return output


def main():
    assert len(BUILDERS)==20
    rows=[b() for b in BUILDERS]
    assert len({r['id'] for r in rows})==20
    write_manifest(rows,'lane-vehicle')
    # Standalone figure QA runs without the preserved published-site baseline.
    # Do not call this a placement PASS: the regular site build retains the
    # strict original baseline/source anchor gate.
    if os.environ.get('SDS_ILLUSTRATION_STANDALONE') == '1':
        print(json.dumps({'source_placements':len([p for r in rows for p in r['source_placements']]),
                          'placement_pass':None,'reason':'Published baseline unavailable in standalone redraw; full site build must verify'},indent=2))
    else:
        q=verify_placements(rows)
        print(json.dumps({'source_placements':len(q['placements']),'placement_pass':q['placement_pass']},indent=2))


if __name__=='__main__':main()
