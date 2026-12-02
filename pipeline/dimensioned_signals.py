"""Source-linked orthographic dimensions for signals, signs, and rail crossings.

The drawings explain measuring points and interacting limits.  Every numerical
callout is tied to an active paragraph in the prepared California MUTCD reader;
deleted text in the marked-up California source is never used as a rule.
"""
from __future__ import annotations

import copy
import re
from functools import lru_cache
from pathlib import Path

from lxml import html

try:
    from .mutcd_sign_symbols import w16_7p
    from .mutcd_arrows import draw_arrow, straight_arrow
    from .dimensioned_common import Canvas, P, ROOT, write_manifest, wrap
    from .illustration_sources import prepared_manual
except ImportError:
    from mutcd_sign_symbols import w16_7p
    from mutcd_arrows import draw_arrow, straight_arrow
    from dimensioned_common import Canvas, P, ROOT, write_manifest, wrap
    from illustration_sources import prepared_manual


@lru_cache(maxsize=None)
def chapter_tree(chapter):
    return html.fromstring(prepared_manual(ROOT, 'ca-mutcd', chapter))


def source(anchor):
    chapter = re.match(r'\d+[a-z]+', anchor.split('-')[0]).group(0)
    # A section slug is, for example, 4d09; the chapter is 4d.
    chapter = re.match(r'\d+[a-z]+', chapter).group(0)
    hits = chapter_tree(chapter).xpath('//p[@id=$id]', id=anchor)
    if len(hits) != 1:
        raise ValueError(f'Expected one prepared source paragraph: {anchor}')
    original = hits[0]
    url = original.xpath('./a[@class="pn"]/@href')[0]
    prov = original.xpath('ancestor::div[contains(concat(" ", normalize-space(@class), " "), " prov ")][1]')
    status = prov[0].xpath('./div[contains(@class,"prov-label")]/text()')[0].strip() if prov else 'Support'
    el = copy.deepcopy(original)
    for removed in el.xpath('.//del|.//a[@class="pn"]'):
        removed.drop_tree()
    clause = ' '.join(el.text_content().split())
    if not clause or clause.startswith('Consult the official'):
        raise ValueError(f'Unresolved active clause: {anchor}')
    section_id, paragraph = anchor.split('-p')
    section = section_id[:-2].upper() + '.' + section_id[-2:]
    return dict(id=anchor, edition='California MUTCD 2026', jurisdiction='California',
                section=section, paragraph=paragraph, status=status, quote=clause,
                url=url, page=f'/ca-mutcd/{chapter}/', anchor=anchor)


class SignalCanvas(Canvas):
    """Keep leaders clear of the annotation text, including on dark road fill."""
    def callout(self,points,label,width=320):
        self.line(points,P['muted'],2)
        self.circle(*points[0],5,P['emerald'])
        x,y=points[-1]
        count=len(wrap(label,30,width))
        self.rect((x+3,y-20,x+width+15,y-15+count*37.5+5),P['white'])
        return self.text(x+8,y-15,label,30,P['ink'],width=width)


def mark(c, x, y):
    c.circle(x, y, 6, P['blue'], P['white'], 2)
    c.line([(x-13,y),(x+13,y)],P['blue'],2)
    c.line([(x,y-13),(x,y+13)],P['blue'],2)


def ground(c, x1, x2, y, label='Sidewalk'):
    c.rect((x1,y,x2,y+35),P['cream'])
    c.line([(x1,y),(x2,y)],P['ink'],4)
    c.text(x1+8,y+48,label,28,P['muted'])


def head(c,x,y,orient='v',scale=1,bike=False):
    w,h=(110,300) if orient=='v' else (300,110)
    w*=scale;h*=scale
    c.rect((x,y,x+w,y+h),P['ink'],radius=12*scale)
    centers=[]
    for i,color in enumerate((P['red'],P['yellow'],P['green'])):
        xx=x+w/2 if orient=='v' else x+(50+100*i)*scale
        yy=y+(50+100*i)*scale if orient=='v' else y+h/2
        c.circle(xx,yy,34*scale,color)
        if bike:
            # A compact bicycle symbol in elevation, without numeric geometry.
            r=10*scale
            for dx in (-13,13):c.circle(xx+dx*scale,yy+6*scale,r,None,P['ink'],2)
            c.line([(xx-13*scale,yy+6*scale),(xx-3*scale,yy-11*scale),(xx+5*scale,yy+6*scale),(xx-13*scale,yy+6*scale),(xx+8*scale,yy-9*scale),(xx+13*scale,yy+6*scale)],P['ink'],2)
        centers.append((xx,yy))
    return dict(box=(x,y,x+w,y+h),centers=centers)


def pole(c,x,y1,y2):
    c.rect((x-7,y1,x+7,y2),P['muted'])


def diamond(c,cx,cy,r=120):
    c.poly([(cx,cy-r),(cx+r,cy),(cx,cy+r),(cx-r,cy)],P['yellow'],P['ink'],4)


def rrfb(c,x,y,w=220,h=50):
    c.rect((x,y,x+w,y+h),P['ink'],radius=6)
    c.rect((x+10,y+9,x+w*.32,y+h-9),P['yellow'])
    c.rect((x+w*.68,y+9,x+w-10,y+h-9),P['yellow'])


def foot(c,text):
    c.note(60,1020,text,1680)


def face_spacing(c):
    c.panel((60,220,880,970),'Horizontal or clustered faces')
    c.panel((920,220,1740,970),'Vertically arranged faces')
    a=head(c,130,430,'h',.9); b=head(c,550,430,'h',.9)
    p=a['centers'][-1]; q=b['centers'][0]
    c.dim_h(p[0],q[0],660,'8 ft minimum',ref_y=p[1])
    mark(c,*p);mark(c,*q)
    c.text(100,770,'Nearest indication centers',31,P['emerald'],True)
    c.note(100,820,'Guidance specifies these measuring points for horizontal or clustered faces.',710)
    a=head(c,1080,380,scale=.8); b=head(c,1500,380,scale=.8)
    x1=a['centers'][1][0];x2=b['centers'][1][0]
    c.dim_h(x1,x2,720,'8 ft minimum',ref_y=500)
    mark(c,x1,500);mark(c,x2,500)
    c.text(960,800,'Face center to face center',31,P['emerald'],True)
    c.note(960,850,'Measure horizontally, perpendicular to the approach.',720)
    foot(c,'Standard: required through-traffic faces are at least 8 ft apart. Guidance identifies the nearest indication centers when the faces are horizontal or clustered. Schematic elevation; dimensions govern.')


def overhead_signal(c):
    c.panel((60,220,1120,970),'Bottom of housing and attachments')
    c.panel((1160,220,1740,970),'Top of housing')
    ground(c,100,1080,870,'Pavement below signal')
    a=head(c,535,310,scale=.8)
    c.rect((520,550,640,575),P['muted'])
    c.line([(575,310),(575,280),(1040,280)],P['muted'],10)
    c.dim_v(575,870,270,'15 ft min',ref_x=520)
    c.dim_v(575,870,760,'17 ft min',ref_x=640)
    c.text(110,340,'Standard',30,P['ink'],True)
    c.text(770,340,'CA guidance',30,P['emerald'],True)
    mark(c,520,575)
    c.callout([(520,575),(365,525),(115,525)],'Lowest attachment controls',300)
    ground(c,1200,1700,870,'Pavement')
    head(c,1280,355,scale=.75)
    c.dim_v(355,870,1490,'25.6 ft max',ref_x=1362)
    c.text(1210,300,'Guidance',30,P['emerald'],True)
    foot(c,'The 15 ft minimum is a Standard; California adds 17 ft minimum as Guidance. The 25.6 ft maximum is Guidance and uses the top of the housing. Requirements apply where motor vehicles can pass beneath.')


def side_signal(c):
    c.panel((60,220,880,970),'Side mounted, off the roadway')
    c.panel((920,220,1740,970),'Near side, center median island')
    ground(c,100,830,860,'Sidewalk elevation')
    head(c,460,350,scale=.7);pole(c,430,325,860)
    c.rect((420,560,550,585),P['muted'])
    c.dim_v(585,860,235,'8 ft minimum',ref_x=420)
    mark(c,420,585)
    c.note(110,330,'If no sidewalk: use pavement grade at the center of the roadway.',300)
    c.rect((960,860,1700,910),P['road'])
    c.rect((1090,800,1500,860),P['cream'],P['ink'],3)
    head(c,1260,430,scale=.65);pole(c,1230,410,800)
    c.rect((1215,625,1340,648),P['muted'])
    c.dim_v(648,800,1500,'4.5 ft min',ref_x=1340)
    mark(c,1340,648)
    c.text(1100,875,'Median island grade',28,P['muted'])
    foot(c,'Standard: measure from the bottom of housing, including brackets. The 4.5 ft minimum applies specifically to a signal on the near side of the intersection in a center median island; the ordinary off-roadway minimum is 8 ft.')


def signal_offset(c):
    c.panel((60,220,880,970),'Vertical curb')
    c.panel((920,220,1740,970),'No curb: shoulder edge')
    for off,curb in [(0,True),(860,False)]:
        c.rect((100+off,330,390+off,870),P['road'])
        if curb:c.rect((390+off,330,420+off,870),P['cream'])
        else:
            c.rect((390+off,330,490+off,870),P['gray'])
            c.line([(390+off,330),(390+off,870)],P['white'],5)
        edge=(390 if curb else 490)+off
        hx=(600 if curb else 650)+off
        c.line([(edge,330),(edge,870)],P['ink'],4)
        c.circle(hx+90,510,32,P['muted'])
        c.rect((hx,470,hx+160,550),P['ink'],radius=6)
        c.dim_h(edge,hx,680,'2 ft minimum',ref_y=510)
        mark(c,hx,510)
        c.text(100+off,900,'Curb face' if curb else 'Shoulder edge',28,P['muted'])
        c.callout([(hx,510),(hx,390),(hx-70,390)],'Nearest housing edge',220)
    foot(c,'Guidance: this 2 ft lateral offset applies to side-mounted faces with the bottom of the housing and related attachments less than 15 ft high. Measure to the housing, not the pole center. Plan detail.')


def overhead_sign(c):
    c.panel((60,220,880,970),'General overhead sign clearance')
    c.panel((920,220,1740,970),'California State highways')
    for off,label in [(0,'17 ft minimum'),(860,'18 ft 6 in min')]:
        ground(c,100+off,830+off,870,'Pavement and shoulders')
        c.line([(180+off,300),(780+off,300)],P['muted'],12)
        c.rect((340+off,340,690+off,535),P['emerald'],P['ink'],3)
        c.text(515+off,410,'GUIDE SIGN',30,P['white'],True,anchor='mt')
        c.line([(390+off,535),(390+off,575),(680+off,575)],P['muted'],10)
        c.dim_v(580,870,190+off,label,ref_x=390+off)
        mark(c,390+off,580)
        c.callout([(680+off,575),(725+off,640),(600+off,700)],'Lowest attachment',210)
    foot(c,'Standards: the general minimum is 17 ft over the pavement and shoulders, subject to the source’s nearby-structure exceptions. On State highways, California requires 18 ft 6 in to the lowest element, including attachments and known possible future additions.')


def bicycle_distance(c):
    for y,title,label,required,x2 in [(220,'Recommended supplemental near-side face','80 ft < distance ≤ 120 ft',False,1220),(610,'Required supplemental near-side face','Distance > 120 ft',True,1500)]:
        c.panel((60,y,1740,y+350),title)
        c.rect((115,y+145,1660,y+220),P['pale'])
        c.line([(240,y+122),(240,y+245)],P['white'],16)
        c.line([(240,y+122),(240,y+245)],P['ink'],3)
        near=head(c,275,y+95,scale=.32,bike=True)
        primary=head(c,x2,y+80,scale=.42,bike=True)
        c.text(115,y+78,'Stop line',28,P['muted'])
        c.text(360,y+106,'Supplemental',29,P['emerald'],True)
        c.text(x2-20,y+230,'Primary',29,P['emerald'],True)
        c.dim_h(240,primary['centers'][0][0],y+290,label,ref_y=y+190)
        straight_arrow(c, (590,y+180), (900,y+180), P['emerald'])
    foot(c,'Guidance applies when the primary face is more than 80 ft and up to 120 ft beyond the stop line. A Standard requires the supplemental near-side face when the distance exceeds 120 ft. These are different thresholds, not two mandatory minima.')


def bicycle_spacing(c):
    c.panel((60,220,1000,970),'Horizontal or clustered faces')
    c.panel((1040,220,1740,970),'Vertical separation')
    a=head(c,150,430,'h',.9); b=head(c,620,430,'h',.9,True)
    p=a['centers'][-1];q=b['centers'][0]
    c.dim_h(p[0],q[0],660,'3 ft minimum',ref_y=p[1])
    mark(c,*p);mark(c,*q)
    c.text(145,340,'Vehicle face',30,P['ink'],True)
    c.text(615,340,'Bicycle face',30,P['emerald'],True)
    c.note(100,770,'Use the nearest indication centers for these arrangements.',840)
    a=head(c,1210,320,scale=.6);b=head(c,1210,690,scale=.6,bike=True)
    p=a['centers'][-1];q=b['centers'][0]
    c.dim_v(p[1],q[1],1430,'3 ft minimum',ref_x=p[0])
    mark(c,*p);mark(c,*q)
    foot(c,'Guidance: separate a bicycle face from the nearest vehicular face for the same approach by at least 3 ft. The vertical measurement is between the lowest indication in the upper face and the highest indication in the lower face.')


def bicycle_height(c):
    c.panel((60,220,590,970),'Ordinary off-roadway face')
    c.panel((625,220,1155,970),'Supplemental 4-inch face')
    c.panel((1190,220,1740,970),'Pedestrian-path projection')
    ground(c,95,555,860,'Sidewalk or ground')
    head(c,365,375,scale=.6,bike=True);pole(c,340,350,860)
    c.rect((330,555,435,578),P['muted'])
    c.dim_v(578,860,150,'7 ft minimum',ref_x=330)
    ground(c,660,1120,860,'Sidewalk or ground')
    head(c,920,420,scale=.48,bike=True);pole(c,900,395,860)
    c.rect((890,564,980,585),P['muted'])
    c.dim_v(585,860,690,'4–8 ft',ref_x=890)
    c.note(665,320,'Post mounted, near side',420)
    c.rect((1370,350,1680,865),P['pale'])
    c.line([(1370,350),(1370,865)],P['emerald'],4)
    c.circle(1320,550,27,P['muted'])
    c.rect((1310,500,1440,600),P['ink'],radius=6)
    c.dim_h(1370,1440,740,'4 in max',ref_y=600)
    c.text(1410,375,'Path',30,P['emerald'],True)
    c.text(1230,880,'Plan detail',28,P['muted'])
    foot(c,'Standards: ordinary off-roadway and off-shoulder bicycle faces have a 7 ft minimum. A supplemental post-mounted near-side face with 4-inch indications uses the 4–8 ft range and may project no more than 4 in into a pedestrian sidewalk or pathway.')


def pedestrian_height(c):
    c.panel((60,220,1070,970),'Measure to the lowest housing or bracket')
    c.panel((1110,220,1740,970),'Enlarged bottom-bracket detail')
    ground(c,110,1015,875,'Sidewalk')
    pole(c,760,310,875)
    c.rect((450,350,710,610),P['ink'],radius=14)
    c.circle(580,407,17,P['green'])
    c.line([(578,436),(568,490)],P['green'],14)
    c.line([(575,449),(538,478)],P['green'],13)
    c.line([(575,449),(610,472)],P['green'],13)
    c.line([(568,490),(535,545)],P['green'],13)
    c.line([(568,490),(615,537)],P['green'],13)
    c.line([(710,590),(760,590),(760,640),(680,640)],P['muted'],15)
    c.dim_v(648,875,240,'7–10 ft',ref_x=680)
    mark(c,680,648)
    c.callout([(680,648),(840,740),(800,740)],'Bracket is lower than housing',240)
    c.rect((1180,360,1560,620),P['ink'],radius=12)
    c.line([(1560,590),(1630,590),(1630,680),(1490,680)],P['muted'],20)
    c.line([(1170,691),(1680,691)],P['blue'],3,dash=(12,7))
    mark(c,1490,691)
    c.text(1160,750,'Use this bottom elevation',31,P['emerald'],True,width=520)
    foot(c,'Standard: the bottom of the pedestrian signal housing, including brackets, is 7–10 ft above the sidewalk. The enlarged detail identifies the measuring point when a mounting bracket extends below the housing.')


def pushbutton_plan(c):
    c.rect((100,245,1050,950),P['cream'])
    c.rect((1050,245,1700,950),P['road'])
    c.line([(1050,245),(1050,950)],P['ink'],5)
    for x in range(1080,1660,100):c.rect((x,335,x+55,475),P['white'])
    c.line([(600,475),(1700,475)],P['blue'],3,dash=(12,7))
    c.poly([(770,335),(1050,335),(1050,475),(770,475)],P['pale'],P['jade'],3)
    c.poly([(770,475),(1050,475),(770,550)],P['gray'],P['muted'],2)
    c.text(785,370,'Curb ramp',28,P['emerald'],True)
    c.circle(630,650,28,P['emerald']);c.text(675,635,'Pushbutton',30,P['emerald'],True)
    mark(c,630,650)
    c.dim_h(630,1050,820,'1.5–6 ft',ref_y=650)
    c.dim_v(475,650,320,'5 ft maximum',ref_x=630)
    c.line([(1050,790),(1700,790)],P['white'],16)
    c.line([(1050,790),(1700,790)],P['ink'],2)
    c.line([(525,790),(1050,790)],P['muted'],2,dash=(10,7))
    c.text(1190,835,'Stop line',30,P['white'],True)
    c.callout([(880,475),(790,280),(500,280)],'Outside edge of crosswalk',420)
    c.text(1110,280,'Intersection toward top',28,P['white'])
    c.note(110,890,'Button is no farther from the crosswalk than the stop line.',870)
    foot(c,'Guidance: locate the button 1.5–6 ft from the curb face and no more than 5 ft from the crosswalk’s outside edge, farthest from the intersection center. All other location criteria in 4I.05 ¶04 still apply; the constrained-site exception is in ¶06.')


def pushbutton_height(c):
    c.panel((60,220,880,970),'Accessible button elevation')
    c.panel((920,220,1740,970),'Continuous pedestrian route — plan')
    ground(c,100,835,860,'Sidewalk')
    pole(c,550,340,860)
    c.rect((510,460,590,570),P['cream'],P['ink'],3,radius=8)
    c.circle(550,510,22,P['emerald']);mark(c,550,510)
    c.dim_v(510,860,220,'≈3.5 ft; ≤4 ft',ref_x=550)
    c.text(110,350,'Guidance',31,P['emerald'],True)
    c.rect((1170,330,1660,900),P['pale'])
    c.line([(1170,330),(1170,900)],P['emerald'],3)
    c.line([(1660,330),(1660,900)],P['emerald'],3)
    c.circle(1110,530,32,P['muted'])
    c.rect((1080,492,1150,570),P['cream'],P['ink'],3)
    c.dim_h(1170,1660,680,'4 ft minimum clear',ref_y=570)
    straight_arrow(c, (1410,560), (1410,395), P['emerald'])
    c.text(1230,780,'Continuous PAR',30,P['emerald'],True)
    foot(c,'California Guidance: button height is approximately 3.5 ft and no more than 4 ft above the sidewalk; maintain at least 4 ft of continuous clear pedestrian access route (PAR). Locate the button outside the flared side of the curb ramp.')


def aps_spacing(c):
    c.rect((90,260,1500,680),P['cream'])
    c.rect((90,680,1710,950),P['road'])
    c.rect((1500,260,1710,950),P['road'])
    c.line([(90,680),(1500,680),(1500,260)],P['ink'],5)
    for y in range(710,930,70):c.rect((550,y,750,y+38),P['white'])
    for x in range(1530,1690,65):c.rect((x,500,x+35,660),P['white'])
    for x in (650,1400):c.circle(x,600,30,P['emerald']);mark(c,x,600)
    straight_arrow(c, (650,610), (650,660), P['emerald'])
    straight_arrow(c, (1410,600), (1480,600), P['emerald'])
    c.dim_h(650,1400,400,'10 ft minimum recommended',ref_y=600)
    c.text(170,305,'Two buttons on the same corner',32,P['emerald'],True)
    c.text(540,535,'Crossing A',30,P['emerald'],True)
    c.text(1200,535,'Crossing B',30,P['emerald'],True)
    c.rect((870,745,1680,935),P['white'],radius=8)
    c.text(900,770,'If the buttons are closer than 10 ft:',31,P['emerald'],True,width=740)
    c.text(900,825,'Speech WALK messages are required for different phases.',30,P['ink'],width=740)
    foot(c,'Guidance: separate same-corner buttons by at least 10 ft; physical constraints permit closer spacing. Standards add APS speech requirements below 10 ft. The simultaneous-WALK exception and the required APS feature set are stated in 4K.02–4K.03.')


def phb_sight_zone(c):
    c.rect((100,360,1700,485),P['pale'])
    c.rect((100,485,1700,835),P['road'])
    c.line([(100,485),(1700,485)],P['ink'],5)
    for y in range(510,820,80):c.rect((1120,y,1220,y+45),P['white'])
    c.line([(1120,350),(1120,850)],P['blue'],3,dash=(10,6))
    c.line([(1220,350),(1220,850)],P['blue'],3,dash=(10,6))
    c.dim_h(240,1120,300,'100 ft minimum in advance',ref_y=485)
    c.dim_h(1220,1600,300,'20 ft min beyond',ref_y=485)
    c.text(310,395,'Keep parking and sight obstructions clear',31,P['emerald'],True)
    straight_arrow(c, (300,685), (900,685), P['white'])
    c.text(410,740,'Approach direction',31,P['white'],True)
    c.callout([(1120,585),(1030,900),(850,900)],'Near crosswalk edge',350)
    c.callout([(1220,585),(1360,900),(1350,900)],'Far edge',250)
    foot(c,'Guidance for a justified pedestrian hybrid beacon: prohibit parking and sight obstructions for at least 100 ft before and 20 ft after the marked crosswalk, or provide site accommodations such as curb extensions that supply adequate sight distance.')


def rrfb_dimensions(c):
    diamond(c,900,435,215)
    c.text(900,390,'CROSSING',32,P['ink'],True,anchor='mt')
    c.text(900,435,'WARNING SIGN',28,P['ink'],True,anchor='mt')
    # Sign extrema are the containment references, not the sign's lower corner.
    for x in (685,1115):c.line([(x,435),(x,920)],P['muted'],2,dash=(9,6))
    c.rect((685,695,1115,810),P['ink'],radius=10)
    c.rect((705,725,805,765),P['yellow'])
    c.rect((945,725,1045,765),P['yellow'])
    c.dim_h(805,945,650,'7 in min clear',ref_y=725)
    c.dim_h(705,805,890,'5 in minimum',ref_y=765)
    c.dim_v(725,765,1220,'2 in minimum',ref_x=1045)
    mark(c,805,725);mark(c,945,725)
    c.callout([(685,695),(480,590),(165,590)],'Housing stays within warning-sign side edges',420)
    c.callout([(1045,765),(1280,875),(1280,875)],'Measure illuminated indication, not housing',390)
    foot(c,'Standards: each rectangular indication is at least 5 in wide × 2 in high; the clear gap between the two indications is at least 7 in. Indications, including their housing, must not extend beyond the warning sign’s side edges. Enlarged, schematic elevation.')


def rrfb_mounting(c):
    for box,title in [((60,220,590,970),'Typical flashing beacon'),((625,220,1155,970),'RRFB above warning sign'),((1190,220,1740,970),'RRFB between sign / plaque')]:c.panel(box,title)
    # General guidance versus the express RRFB exception.
    c.circle(350,365,48,P['ink']);c.circle(350,365,32,P['yellow'])
    diamond(c,350,660,130)
    c.dim_v(413,530,150,'12 in min',ref_x=350)
    c.text(125,850,'Guidance',30,P['emerald'],True)
    rrfb(c,810,350,180,50);diamond(c,900,650,130)
    c.dim_v(400,520,680,'Within 12 in',ref_x=900)
    c.text(685,850,'Option',30,P['emerald'],True)
    diamond(c,1470,460,130);rrfb(c,1360,590,220,50)
    w16_7p(c,1360,640,width=220,direction='left')
    c.text(1245,880,'Option',30,P['emerald'],True)
    foot(c,'General Guidance places a beacon housing at least 12 in outside the nearest sign or plaque edge. The RRFB Option allows the unit between the crossing sign and diagonal-arrow plaque, or within 12 in above the warning sign. These are explicit exceptions, not a 12 in minimum for RRFBs.')


def backplate_strip(c):
    c.panel((60,220,930,970),'Front elevation')
    c.panel((970,220,1740,970),'Enlarged corner — strip width')
    c.rect((240,305,760,915),P['yellow'],P['ink'],3,radius=20)
    c.rect((267,332,733,888),P['ink'],radius=14)
    head(c,430,390,scale=1.25)
    c.rect((1100,350,1660,880),P['yellow'],P['ink'],3)
    c.rect((1240,490,1660,880),P['ink'])
    c.dim_h(1100,1240,750,'1–3 in',ref_y=850)
    c.dim_v(350,490,1480,'1–3 in',ref_x=1610)
    c.text(1060,920,'Measure normal to the edge',29,P['emerald'],True)
    foot(c,'Option: a yellow retroreflective strip 1–3 in wide may be placed along the perimeter of the backplate face. The corner detail shows the strip width perpendicular to each edge; it is not a clearance between the housing and backplate.')


def led_dimensions(c):
    c.panel((60,220,1040,970),'LED pitch within a legend stroke')
    c.panel((1080,220,1740,970),'Maximum individual LED diameter')
    c.rect((160,410,950,790),P['emerald'])
    for x in (300,540,780):
        for y in (500,700):c.circle(x,y,38,P['white'])
    c.dim_h(300,540,350,'20 mm max pitch',ref_y=500)
    mark(c,300,500);mark(c,540,500)
    c.callout([(780,700),(820,860),(560,860)],'LEDs remain inside the legend or border',410)
    c.circle(1400,570,110,P['white'],P['emerald'],6)
    c.dim_h(1290,1510,790,'¼ in maximum',ref_y=570)
    mark(c,1290,570);mark(c,1510,570)
    c.text(1220,880,'Edge to edge',30,P['emerald'],True)
    foot(c,'Standards: LEDs used to display a sign legend or symbol use a maximum pitch of 20 mm; individual LEDs have a maximum diameter of ¼ in and may not protrude beyond the applicable legend or border. Pitch is the spacing of adjacent unit centers.')


def object_marker(c):
    c.rect((100,700,650,790),P['road'])
    c.line([(100,700),(650,700)],P['ink'],5)
    c.poly([(650,700),(1450,870),(1700,870),(1700,960),(650,960)],P['cream'])
    c.line([(650,700),(1450,870),(1700,870)],P['muted'],4)
    pole(c,1050,380,785)
    c.rect((945,350,1155,550),P['red'],P['ink'],4)
    c.line([(650,700),(1510,700)],P['blue'],3,dash=(12,7))
    c.dim_v(550,700,1340,'4 ft minimum',ref_x=1155)
    mark(c,1155,550);mark(c,650,700)
    c.callout([(650,700),(500,530),(160,530)],'Near edge of traveled way',430)
    c.callout([(1050,785),(1120,910),(1100,910)],'Ground at the post',390)
    c.text(120,815,'Roadway elevation is the height datum',32,P['emerald'],True,width=760)
    foot(c,'Standard: the bottom of a Type 4 end-of-roadway object marker is at least 4 ft above the elevation of the near edge of the traveled way. A slope between roadway and post does not change that measuring datum.')


def rail_offsets(c):
    configs=[(60,600,'With vertical curb','curb'),(630,1170,'Shoulder, no curb','shoulder'),(1200,1740,'No curb or shoulder','none')]
    for x1,x2,title,kind in configs:
        c.panel((x1,220,x2,970),title)
        edge=x1+155
        c.rect((x1+30,330,edge,880),P['road'])
        c.line([(edge,330),(edge,880)],P['ink'],4)
        if kind=='curb':c.rect((edge,330,edge+25,880),P['cream'])
        if kind=='shoulder':
            c.rect((edge,330,edge+120,880),P['gray'])
            c.line([(edge+120,330),(edge+120,880)],P['ink'],3)
        nearest=x1+390
        c.circle(nearest+45,510,28,P['muted'])
        c.rect((nearest,460,nearest+90,555),P['ink'],radius=7)
        mark(c,nearest,510)
        if kind=='shoulder':
            c.dim_h(edge+120,nearest,650,'2 ft min',ref_y=510)
            c.dim_h(edge,nearest,785,'6 ft minimum',ref_y=510)
        else:c.dim_h(edge,nearest,700,'2 ft minimum' if kind=='curb' else '6 ft minimum',ref_y=510)
        c.text(x1+35,900,'Traveled-way edge',26,P['muted'])
    foot(c,'Standards: measure to the nearest part of the railroad signal or upright gate arm. A curb requires 2 ft from its face. With a shoulder and no curb, meet both 2 ft from the paved shoulder and 6 ft from the traveled-way edge. Without either, use 6 ft from the traveled way.')


def rail_light_height(c):
    c.panel((60,220,1120,970),'Flashing-light centers and highway crown')
    c.panel((1160,220,1740,970),'Foundation elevation detail')
    c.line([(100,875),(1040,875)],P['blue'],3,dash=(12,7))
    c.poly([(100,875),(400,915),(1040,930),(1040,960),(100,960)],P['cream'])
    c.text(115,905,'Highway crown elevation',28,P['muted'])
    pole(c,680,335,875)
    c.line([(500,420),(860,420)],P['muted'],15)
    for x in (530,830):c.circle(x,420,62,P['ink']);c.circle(x,420,42,P['red']);mark(c,x,420)
    c.dim_h(530,830,310,'Approximately 30 in',ref_y=420)
    c.dim_v(420,875,260,'8–9 ft',ref_x=530)
    c.rect((630,875,730,960),P['gray'],P['ink'],3)
    c.line([(1200,720),(1700,720)],P['blue'],3,dash=(12,7))
    c.rect((1380,720,1500,920),P['gray'],P['ink'],3)
    pole(c,1440,385,720)
    c.poly([(1195,770),(1380,770),(1380,920),(1195,920)],P['cream'])
    c.poly([(1500,770),(1700,770),(1700,920),(1500,920)],P['cream'])
    c.line([(1195,770),(1380,770)],P['muted'],3)
    c.line([(1500,770),(1700,770)],P['muted'],3)
    c.dim_v(720,770,1560,'4 in max',ref_x=1500)
    c.callout([(1380,720),(1280,650),(1200,600)],'Top at crown elevation',220)
    c.text(1210,840,'Local ground',28,P['muted'])
    foot(c,'Guidance: red-light centers are approximately 30 in apart and 8–9 ft above the highway crown. The foundation top should be no more than 4 in above the surrounding ground and should be at the same elevation as the highway crown.')


def gate_sheeting(c):
    c.panel((60,220,1740,590),'Down gate arm — sheeting length measured from mast center')
    pole(c,200,300,560)
    c.rect((190,400,1660,460),P['white'],P['ink'],3)
    # A 32 ft length contains 24 successive 16 in intervals.  Vertical size is enlarged.
    first_end=1280
    interval=(first_end-200)/24
    for i in range(0,34,2):
        x=200+i*interval
        if x>=1660:break
        c.rect((x,400,min(x+interval,1660),460),P['red'])
    c.line([(first_end,360),(first_end,510)],P['blue'],3,dash=(10,6))
    c.dim_h(200,first_end,330,'First 32 ft from mast center',ref_y=400)
    c.text(1310,500,'Beyond 32 ft',30,P['emerald'],True)
    c.panel((60,630,590,970),'First 32 ft: minimum sheeting height')
    c.panel((625,630,1155,970),'Beyond 32 ft: minimum height')
    c.panel((1190,630,1740,970),'Stripe interval: horizontal measure')
    c.rect((110,745,470,865),P['white'],P['ink'],3)
    c.rect((160,745,300,865),P['red'])
    c.dim_v(745,865,490,'4 in min',ref_x=470,label_side='left')
    c.rect((675,770,1065,845),P['white'],P['ink'],3)
    c.rect((725,770,900,845),P['red'])
    c.dim_v(770,845,1095,'2 in min',ref_x=1065,label_side='left')
    c.rect((1240,755,1690,865),P['white'],P['ink'],3)
    c.rect((1300,755,1450,865),P['red'])
    c.rect((1600,755,1690,865),P['red'])
    c.dim_h(1450,1600,920,'16 in',ref_y=755)
    foot(c,'Standards: alternating red and white stripes have 16 in intervals measured horizontally. With the arm down, retroreflective sheeting is at least 4 in high for the first 32 ft from the mast center, then at least 2 in high to the tip. Vertical detail is enlarged.')


def track_clearance(c):
    c.rect((500,240,1200,950),P['road'])
    c.line([(500,240),(500,950)],P['white'],5)
    c.line([(1200,240),(1200,950)],P['white'],5)
    c.line([(850,240),(850,950)],P['white'],3,dash=(18,13))
    c.line([(300,400),(1500,600)],P['ink'],8)
    c.line([(300,470),(1500,670)],P['ink'],8)
    # Offset of the farthest rail; the 6 ft dimension is normal to the rail.
    c.line([(316,302),(1516,502)],P['blue'],4,dash=(13,8))
    c.line([(500,800),(1200,800)],P['white'],16)
    c.line([(500,808),(1200,808)],P['blue'],3)
    c.dim_v(333,808,220,'Track clearance',ref_x=500)
    mark(c,500,333);mark(c,500,808)
    a=(1100,533.333);b=(1116.44,434.69)
    c.arrow(a,b,P['ink'],3,True,purpose='dimension')
    c.dimensions.append({'axis':'normal-to-rail','points':[list(a),list(b)],'label':'6 ft perpendicular to farthest rail'})
    mark(c,*a);mark(c,*b)
    c.callout([b,(1300,340),(1310,340)],'6 ft measured perpendicular to farthest rail',380)
    c.callout([(500,333),(410,275),(80,275)],'Longer road distance at this edge',360)
    c.callout([(1200,808),(1320,820),(1320,820)],'Upstream edge of stop line',360)
    straight_arrow(c, (1030,940), (1030,830), P['green'])
    c.text(1260,670,'Direction of travel',28,P['emerald'],True,width=390)
    foot(c,'Support defines the distance: use the farther upstream edge of the stop line when no gate exists, and 6 ft perpendicular beyond the farthest rail. Choose the centerline or edge-line measurement that yields the longer highway distance. Downstream-intersection and exit-gate exceptions are in ¶02.')


def adjacent_rail(c):
    c.rect((110,390,1690,660),P['road'])
    for x in (420,455,1120,1155):c.line([(x,295),(x,750)],P['ink'],8)
    for x in (455,1120):mark(c,x,390)
    c.dim_h(455,1120,300,'d: between the inside rails',ref_y=390)
    c.arrow((600,530),(970,530),P['white'],6,purpose='measurement')
    c.text(580,600,'Measure along the highway',31,P['white'],True)
    c.text(210,700,'Crossing A',30,P['emerald'],True)
    c.text(1180,700,'Crossing B',30,P['emerald'],True)
    blocks=[(60,585,'d ≤ 100 ft','Treat the tracks as one grade crossing.'),(625,1150,'100 ft < d < 200 ft','Additional devices; provide added clearance time where active devices are between crossings.'),(1190,1740,'d > 200 ft','Treat as individual crossings; devices between them.')]
    for x1,x2,title,body in blocks:
        c.panel((x1,785,x2,975),title)
        c.note(x1+22,845,body,x2-x1-44)
    foot(c,'Guidance uses the shortest highway distance between the inside rails, not track centerlines. The 100–200 ft interval has additional conditions. These cited paragraphs do not assign an exact-200-ft case to either adjoining interval; consult the Diagnostic Team and full chapter.')


def sign_projection(c):
    c.panel((60,220,880,970),'Sign over a sidewalk')
    c.panel((920,220,1740,970),'Secondary sign below 7 ft')
    ground(c,100,830,875,'Sidewalk')
    pole(c,625,300,875)
    c.rect((350,340,650,550),P['white'],P['ink'],4)
    c.text(500,420,'SIGN',38,P['ink'],True,anchor='mt')
    c.dim_v(550,875,180,'7 ft minimum',ref_x=350)
    mark(c,350,550)
    c.rect((1380,875,1700,915),P['pale'])
    c.line([(1380,350),(1380,915)],P['emerald'],3,dash=(10,7))
    pole(c,1300,300,875)
    c.rect((1200,320,1510,470),P['white'],P['ink'],4)
    c.rect((1230,570,1470,680),P['white'],P['ink'],4)
    c.text(1350,605,'PLAQUE',28,P['ink'],True,anchor='mt')
    c.line([(1060,470),(1700,470)],P['muted'],2,dash=(10,7))
    c.text(970,350,'7 ft above sidewalk',28,P['muted'],width=200)
    c.dim_h(1380,1470,780,'4 in maximum',ref_y=680)
    c.text(1410,920,'Sidewalk',28,P['emerald'],True)
    c.callout([(1380,875),(1220,860),(970,860)],'Pedestrian-facility edge',350)
    foot(c,'Standards: a sign above a sidewalk has a 7 ft minimum height. A secondary sign mounted below another sign and lower than 7 ft above the pedestrian facility may project no more than 4 in into that facility. The projection is measured from the facility edge, not from the post.')


SPECS = [
    ('signal-face-spacing','Signal-face spacing: the right measuring centers','Nearest-lens and face-center measurements keep the 8 ft spacing rule from being measured between housing edges.',face_spacing,['4d07-p03','4d07-p05'],'Signal placement','elevation',['signals'],['8 ft minimum horizontal separation; Standard','Nearest indication centers for horizontal or clustered faces; Guidance']),
    ('overhead-signal-clearance','Overhead signal clearance: bottom versus top','Separate the 15 ft required minimum, California’s 17 ft recommended minimum, and the recommended 25.6 ft top-of-housing maximum.',overhead_signal,['4d09-p01','4d09-p01a','4d09-p03'],'Signal mounting','elevation',['signals'],['15 ft minimum to lowest attachment; Standard','17 ft minimum to lowest attachment; California Guidance','25.6 ft maximum to housing top; Guidance']),
    ('side-signal-height','Side-mounted signal height: sidewalk and median datums','A paired elevation identifies the 8 ft ordinary minimum and the specific 4.5 ft near-side center-median exception.',side_signal,['4d09-p02'],'Signal mounting','elevation',['signals'],['8 ft minimum off-roadway housing/bracket height; Standard','4.5 ft minimum near-side center-median housing/bracket height; Standard']),
    ('low-signal-lateral-offset','Low signal faces: measure offset to the housing','The 2 ft recommended horizontal offset uses the curb face or shoulder edge and the closest housing point.',signal_offset,['4d10-p01'],'Signal mounting','plan',['signals'],['Less-than-15-ft condition; Guidance','2 ft minimum from curb face or shoulder edge; Guidance']),
    ('overhead-sign-clearance','Overhead signs: general and State-highway clearance','Two elevations show the lowest attachment datum and distinguish the 17 ft general standard from California’s 18 ft 6 in State-highway standard.',overhead_sign,['2a15-p16','2a15-p16a','2a15-p17','2a15-p18'],'Sign placement','elevation',['signs'],['17 ft general minimum with stated exceptions; Standard','18 ft 6 in State-highway minimum; California Standard']),
    ('bicycle-nearside-distance','Bicycle signals: when the near-side face is needed','Distances from the stop line identify the recommended >80–120 ft interval and the mandatory >120 ft threshold.',bicycle_distance,['4h08-p02','4h08-p01'],'Bicycle signals','plan',['signals','bikeways'],['More than 80 ft through 120 ft: supplemental near-side face recommended; Guidance','More than 120 ft: supplemental near-side face required; Standard']),
    ('bicycle-vehicle-face-spacing','Bicycle and vehicle faces: measure the 3 ft separation','Horizontal and vertical arrangements show which indication centers control the recommended separation.',bicycle_spacing,['4h08-p03'],'Bicycle signals','elevation',['signals','bikeways'],['3 ft horizontal or vertical separation with specified center datums; Guidance']),
    ('bicycle-mounting-envelope','Bicycle signal height and path projection','Ordinary and 4-inch supplemental faces have different mounting envelopes, and the latter has a separate pedestrian-path projection limit.',bicycle_height,['4h09-p01'],'Bicycle signals','section',['signals','bikeways','accessibility'],['7 ft off-roadway/off-shoulder minimum; Standard','4–8 ft supplemental 4-inch near-side range; Standard','4 in maximum pedestrian-facility projection; Standard']),
    ('pedestrian-head-height','Pedestrian head: include the lowest bracket','An elevation and enlarged detail locate the actual bottom reference for the 7–10 ft mounting range.',pedestrian_height,['4i03-p01'],'Pedestrian signals','elevation',['signals','accessibility'],['7–10 ft from sidewalk to housing including brackets; Standard']),
    ('pushbutton-location-envelope','Pushbutton location: curb and crosswalk reference lines','A plan ties the 1.5–6 ft curb setback and 5 ft crosswalk-edge limit to the correct corner geometry and stop line.',pushbutton_plan,['4i05-p04','4i05-p06'],'Pedestrian signals','plan',['signals','accessibility'],['1.5–6 ft curb-face/shoulder/pavement setback; Guidance','5 ft maximum from outside crosswalk edge; Guidance','No farther from crosswalk than stop line; Guidance']),
    ('pushbutton-height-clear-route','Pushbutton height and the continuous clear route','An elevation and plan distinguish button reach height from the minimum uninterrupted pedestrian access route.',pushbutton_height,['4i05-p04'],'Pedestrian signals','section',['signals','accessibility'],['Approximately 3.5 ft and no more than 4 ft above sidewalk; Guidance','4 ft minimum continuous clear PAR; California Guidance']),
    ('aps-button-separation','APS spacing: the 10 ft threshold and audible message','A corner plan measures the recommended button separation and identifies the speech-message consequence for closer devices serving different phases.',aps_spacing,['4i05-p07','4i05-p08','4k02-p03','4k03-p07'],'Accessible pedestrian signals','plan',['signals','accessibility'],['10 ft minimum same-corner button separation; Guidance','Closer spacing under physical constraints; Option','Speech WALK for different phases below 10 ft; Standard with stated exceptions']),
    ('phb-clear-sight-zone','Pedestrian hybrid beacon: the clear sight zone','Measure the recommended 100 ft advance and 20 ft downstream clearance from the corresponding marked-crosswalk edges.',phb_sight_zone,['4j02-p04'],'Pedestrian hybrid beacons','plan',['signals','crossings'],['100 ft in advance and 20 ft beyond marked crosswalk; Guidance with site-accommodation alternative']),
    ('rrfb-indication-dimensions','RRFB dimensions: illuminated area, gap, and housing','An enlarged elevation separates each 5 × 2 in minimum illuminated rectangle from the 7 in clear gap and warning-sign containment boundary.',rrfb_dimensions,['4l02-p01','4l02-p02'],'Rectangular rapid-flashing beacons','detail',['signals','crossings'],['Each indication at least 5 in wide and 2 in high; Standard','7 in minimum clear edge-to-edge gap; Standard','Housing within warning-sign side edges; Standard']),
    ('rrfb-mounting-exceptions','RRFB placement: the exception to normal beacon spacing','Three elevations distinguish normal 12 in beacon spacing from the two expressly permitted RRFB positions.',rrfb_mounting,['4l02-p04','4s01-p06'],'Rectangular rapid-flashing beacons','elevation',['signals','crossings'],['Normal beacon housing at least 12 in outside assembly; Guidance','RRFB within 12 in above warning sign or between sign and plaque; Option']),
    ('signal-backplate-strip','Backplate strip: measure width normal to the perimeter','A front elevation and enlarged corner explain the optional 1–3 in retroreflective strip.',backplate_strip,['4d06-p21'],'Signal visibility','detail',['signals'],['1–3 in yellow retroreflective perimeter strip; Option']),
    ('sign-led-pitch-diameter','Sign LEDs: pitch and diameter are different measurements','Center-to-center pitch and individual edge-to-edge diameter are dimensioned independently within a sign-legend detail.',led_dimensions,['2a12-p08','2a12-p09'],'Sign design','detail',['signs'],['20 mm maximum legend/symbol LED pitch; Standard','¼ in maximum LED diameter; Standard','No LED protrusion beyond applicable legend/border; Standard']),
    ('end-road-marker-datum','End-of-roadway marker: use the traveled-way elevation','An elevation on sloping ground shows why the 4 ft marker minimum is referenced to the near traveled-way edge.',object_marker,['2c73-p05'],'Object markers','elevation',['signs'],['4 ft minimum from near traveled-way-edge elevation to marker bottom; Standard']),
    ('rail-device-lateral-offsets','Rail warning devices: curb, shoulder, and traveled-way offsets','Three plans distinguish the controlling edge and show that the shoulder case must satisfy both lateral clearances.',rail_offsets,['8d01-p07','8d01-p08','8d01-p09'],'Rail crossings','plan',['rail','signals'],['2 ft minimum from vertical curb face; Standard','2 ft from paved shoulder and 6 ft from traveled way without curb; Standard','6 ft from traveled way without curb or shoulder; Standard']),
    ('rail-light-foundation-datums','Rail flashing lights: center heights and foundation datum','One elevation and a foundation detail tie the light centers and concrete top to the highway crown and local ground.',rail_light_height,['8d02-p13','8d02-p14','8d02-p15'],'Rail crossings','elevation',['rail','signals'],['Approximately 30 in between red-light centers; Guidance','8–9 ft light-center height above highway crown; Guidance','Foundation top at crown and at most 4 in above local ground; Guidance']),
    ('rail-gate-sheeting','Gate-arm sheeting: stripe interval and the 32 ft break','The arm is measured from the mast center; enlarged details distinguish 16 in horizontal stripe intervals from the 4 in and 2 in sheeting heights.',gate_sheeting,['8d03-p05'],'Rail crossings','detail',['rail','signals'],['16 in stripe interval measured horizontally; Standard','At least 4 in sheeting height for first 32 ft from mast center; Standard','At least 2 in beyond 32 ft; Standard']),
    ('skew-track-clearance','Skewed tracks: the 6 ft offset is perpendicular to the rail','A skewed plan shows the rail-normal offset and the longer highway measurement used for minimum track clearance, with the no-gate stop-line case.',track_clearance,['8a07-p01','8a07-p02'],'Rail crossings','plan',['rail'],['6 ft downstream offset normal to farthest rail; Support definition','Upstream is the far edge of the stop line when no automatic gate; Support definition','Use centerline or edge line to obtain longer distance; Support definition']),
    ('adjacent-crossing-distances','Adjacent tracks: measure between the inside rails','The plan anchors the distance at the inside rails and maps the 100 ft and 200 ft guidance intervals without substituting track-center spacing.',adjacent_rail,['8a08-p03','8a08-p04','8a08-p05','8a08-p06'],'Rail crossings','plan',['rail'],['100 ft or less: treat as one crossing; Guidance','More than 100 ft and less than 200 ft: additional controls/time; Guidance','More than 200 ft: individual crossings; Guidance']),
    ('secondary-sign-projection','Secondary signs: the 4 in sidewalk projection limit','A primary-sign elevation and low-plaque detail distinguish the 7 ft height rule from the 4 in pedestrian-facility encroachment limit.',sign_projection,['2a15-p07','2a15-p08'],'Sign placement','section',['signs','accessibility'],['7 ft minimum above sidewalk; Standard','Secondary sign below 7 ft: 4 in maximum projection into facility; Standard']),
]


# In drawing order, each measurement resolves to its exact active paragraph.
# A datum definition can need more than one paragraph; it retains Support status.
MEASUREMENT_SOURCES = {
    'signal-face-spacing': ['4d07-p05','4d07-p03'],
    'overhead-signal-clearance': ['4d09-p01','4d09-p01a','4d09-p03'],
    'side-signal-height': ['4d09-p02']*2,
    'low-signal-lateral-offset': ['4d10-p01']*2,
    'overhead-sign-clearance': ['2a15-p16','2a15-p16a'],
    'bicycle-nearside-distance': ['4h08-p02','4h08-p01'],
    'bicycle-vehicle-face-spacing': ['4h08-p03']*2,
    'bicycle-mounting-envelope': ['4h09-p01']*3,
    'pedestrian-head-height': ['4i03-p01'],
    'pushbutton-location-envelope': ['4i05-p04']*2,
    'pushbutton-height-clear-route': ['4i05-p04']*2,
    'aps-button-separation': ['4i05-p07'],
    'phb-clear-sight-zone': ['4j02-p04']*2,
    'rrfb-indication-dimensions': ['4l02-p02','4l02-p01','4l02-p01'],
    'rrfb-mounting-exceptions': ['4s01-p06','4l02-p04'],
    'signal-backplate-strip': ['4d06-p21']*2,
    'sign-led-pitch-diameter': ['2a12-p08','2a12-p09'],
    'end-road-marker-datum': ['2c73-p05'],
    'rail-device-lateral-offsets': ['8d01-p07','8d01-p08','8d01-p08','8d01-p09'],
    'rail-light-foundation-datums': ['8d02-p13','8d02-p14','8d02-p15'],
    'rail-gate-sheeting': ['8d03-p05']*4,
    'skew-track-clearance': [['8a07-p01','8a07-p02'],'8a07-p02'],
    'adjacent-crossing-distances': [['8a08-p03','8a08-p04','8a08-p05','8a08-p06']],
    'secondary-sign-projection': ['2a15-p07','2a15-p08'],
}


def build():
    rows=[]
    for slug,title,description,draw,anchors,category,view,topics,rules in SPECS:
        topics=[{'signs':'street-name-and-guide-signs','crossings':'crosswalks','rail':'rail-crossings'}.get(t,t) for t in topics]
        clauses=[source(a) for a in anchors]
        main=clauses[0]
        sections=list(dict.fromkeys(s['section'] for s in clauses))
        citation='California MUTCD 2026 · '+', '.join(sections)+' · Exact paragraphs and official pages linked in the figure record.'
        c=SignalCanvas(title,'Dimensions retain their Standard, Guidance, Option, or Support status.',view.upper(),citation)
        draw(c)
        refs=MEASUREMENT_SOURCES[slug]
        if len(refs)!=len(c.dimensions):
            raise ValueError(f'Measurement evidence mismatch: {slug}')
        by_id={s['id']:s for s in clauses}
        for measurement, ids in zip(c.dimensions,refs):
            ids=ids if isinstance(ids,list) else [ids]
            measurement['source_ids']=ids
            measurement['statuses']=list(dict.fromkeys(by_id[i]['status'] for i in ids))
            measurement['source_urls']=[by_id[i]['url'] for i in ids]
        row=dict(id='dimensioned-'+slug,title=title,description=description,
                 alt=description,category=category,view=view,topics=topics,
                 keywords=[*sections,*topics,'dimensioned','orthographic'],
                 jurisdiction='California',edition='California MUTCD 2026',
                 source_placements=[dict(page=main['page'],anchor=main['anchor'],match=main['quote'][:110])],
                 source_urls=list(dict.fromkeys(s['url'] for s in clauses)),
                 official_source_urls=list(dict.fromkeys(s['url'] for s in clauses)),
                 related=list(dict.fromkeys(s['page']+'#'+s['anchor'] for s in clauses)),
                 sources=clauses,
                 source_clause='\n'.join(f"{s['section']} ¶{s['paragraph']} ({s['status']}): {s['quote']}" for s in clauses),
                 source_rules=rules,
                 drawing_basis='Orthographic explanatory drawing; schematic geometry, source dimensions govern. No axonometric or perspective imagery.',
                 source_scope='California MUTCD 2026 active text; deleted portions of the marked-up source are excluded.')
        rows.append(c.save(row,'signals'))
    return rows


if __name__=='__main__':
    write_manifest(build(),'signals')
