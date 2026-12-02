"""Six clean editable Burbank traffic-calming standard detail sheets.

Original sheets: BT-414 (2016), BT-417 revision 1 (2025), BT-418 (2025).
Drawing geometry lives in one named block per sheet. All descriptive lettering,
dimensions, sign legends and tables are independent native MTEXT annotations.
The source sheets are schematic/NTS, so printed dimensions control.
"""
from __future__ import annotations

import math
from pathlib import Path

from .common import Sheet, SYMBOLS, render


MARK = 'C-DETAIL-MARKING'
HIDDEN = 'C-DETAIL-HIDDEN'
ORD_2016 = [0, .90, .92, 1.31, 1.67, 1.98, 2.25, 2.48, 2.67, 2.81, 2.92, 2.98, 3]
ORD_2025 = [0, .50, .92, 1.31, 1.67, 1.98, 2.25, 2.48, 2.67, 2.81, 2.92, 2.98, 3]


def _rotate(points, cx, cy, angle):
    a = math.radians(angle)
    co, si = math.cos(a), math.sin(a)
    return [(cx + x * co - y * si, cy + x * si + y * co) for x, y in points]


def chevron(s, cx, cy, size=6, angle=0):
    """Dimension-controlled 6 x 6 ft chevron, 12 in legs, 16 in triangle.

    Three convex fills avoid self-intersecting boundary loops. Center is the
    center of the 6 x 6 bounding square, with the point facing +Y by default.
    """
    q = size / 6.0
    d = math.sqrt(5) / 2  # one foot normal offset of the 2:1 outer leg
    apex = 6 - math.sqrt(5)
    polys = [
        [(0, 0), (3, 6), (3, apex), (d, 0)],
        [(3, 6), (6, 0), (6 - d, 0), (3, apex)],
        [(3 - 2/3, 0), (3 + 2/3, 0), (3, 4/3)],
    ]
    for points in polys:
        pts = _rotate([((x-3)*q, (y-3)*q) for x, y in points], cx, cy, angle)
        s.poly(pts, closed=True, layer=MARK)
        s.fill(pts, layer=MARK)


def bump(s, cx, cy, height=8, angle=0):
    """The road legend is a sourced marking symbol, never typeset signage art."""
    for name in ('BUMP', 'BURBANK-BUMP', 'PM-BUMP'):
        if (SYMBOLS / (name+'.dxf.gz')).exists():
            # Preserve the original Burbank 6 ft 4 in x 8 ft overall dimensions.
            # The canonical contour glyphs are scaled to that dimensioned box.
            from ezdxf import bbox
            from ezdxf.math import Matrix44
            start = len(s.geom)
            s.symbol(name, 0, 0, height=height)
            ents = list(s.geom)[start:]
            box = bbox.extents(ents)
            target_width = height * (6 + 4/12) / 8
            matrix = Matrix44.chain(
                Matrix44.scale(target_width / box.size.x, 1, 1),
                Matrix44.z_rotate(math.radians(angle)),
                Matrix44.translate(cx, cy, 0),
            )
            for e in ents:
                e.transform(matrix)
            return
    raise FileNotFoundError('A verified BUMP marking contour is required before generating calming sheets')


def road_edges(s, x=5, y=98, w=90, h=22):
    for yy in (y-1.2, y, y+h, y+h+1.2):
        s.line((x, yy), (x+w, yy))
    s.dash((x, y+h/2), (x+w, y+h/2), dash=4, gap=1.2, layer=HIDDEN)
    # Standard drawing break marks; these are not pavement traffic arrows.
    for xx in (15, 58):
        for yy in (y-1.2, y, y+h, y+h+1.2):
            s.poly([(xx-.8, yy-.45), (xx, yy+.45), (xx+.8, yy-.45)], layer=HIDDEN)


def double_yellow(s, x1, x2, y, width=.28):
    # Monochrome plan representation, governed by Caltrans A20A Detail 21.
    s.poly([(x1, y-.42), (x2, y-.42)], width=width, layer=MARK)
    s.poly([(x1, y+.42), (x2, y+.42)], width=width, layer=MARK)


def sign_location(s, cx, cy, facing=1):
    """Small post-and-panel plan symbol as shown on the Burbank originals."""
    s.circle(cx,cy,.38)
    s.fill([(cx+.38*math.cos(i*math.pi/6),cy+.38*math.sin(i*math.pi/6)) for i in range(12)])
    panel_x=cx-.6*facing
    s.line((panel_x,cy-.75),(panel_x,cy+.75))
    s.line((panel_x,cy),(cx,cy))


def sign_assembly(s, cx, cy, old=False, diamond=11, label_y=None):
    """Exact simple panel outlines; every sign legend remains editable MTEXT."""
    r = diamond/2
    s.poly([(cx, cy+r), (cx+r, cy), (cx, cy-r), (cx-r, cy)], closed=True)
    s.poly([(cx, cy+r-.35), (cx+r-.35, cy), (cx, cy-r+.35), (cx-r+.35, cy)], closed=True)
    plaque = 4.8
    py = cy-r-plaque-.5
    s.rect(cx-plaque/2, py, plaque, plaque)
    s.rect(cx-plaque/2+.25, py+.25, plaque-.5, plaque-.5)
    s.line((cx-.18, py), (cx-.18, py-6))
    s.line((cx+.18, py), (cx+.18, py-6))
    if old:
        s.text('BUMPS', cx, cy, h=1.24, width=8, align='middle')
    else:
        s.text('SPEED\nBUMPS\nAHEAD', cx, cy, h=.92, width=7.1, align='middle')
    s.text('15', cx, py+3.3, h=1.65, width=4, align='middle')
    s.text('MPH', cx, py+1.3, h=.8, width=4, align='middle')
    if label_y is not None:
        if old:
            s.text('W8-1 MODIFIED COPY\n30" x 30"', cx, label_y, h=.96, width=28, align='center')
        else:
            s.text('W84(CA) 30" x 30"\nW13-1(15) 18" x 18"', cx, label_y, h=.96, width=28, align='center')
    return py


def curb_section(s, x, y, w=36, h=9, dimensions=True):
    """NTS curb/gutter and transverse one-foot asphalt taper section."""
    k = w/36
    pts = [(0,0),(0,7),(5,7),(6,4),(15,4.4),(26,6.8),(36,7.2),(36,0)]
    s.poly([(x+a*k, y+b*h/9) for a,b in pts], closed=True)
    s.poly([(x+15*k,y+4.4*h/9),(x+26*k,y+6.8*h/9),(x+36*k,y+7.2*h/9)], width=.18)
    s.dash((x+15*k,y+3*h/9),(x+36*k,y+3.7*h/9),dash=.65,gap=.4,layer=HIDDEN)
    s.line((x+15*k,y),(x+15*k,y+4.4*h/9))
    # Small concrete aggregate marks are construction geometry, not raster.
    for xx,yy in [(2,2),(4,4),(8,2),(11,3),(2,5),(13,1)]:
        s.poly([(x+xx*k,y+yy*h/9),(x+(xx+.35)*k,y+(yy+.35)*h/9),(x+(xx+.7)*k,y+yy*h/9)],closed=True,layer=HIDDEN)
    if dimensions:
        s.dim_h(x,x+5*k,y+7*h/9,y+h+1.7,'6"',h=.85)
        s.dim_h(x+5*k,x+15*k,y+7*h/9,y+h+1.7,'18" TYP.',h=.85)
        s.dim_h(x+15*k,x+26*k,y+7*h/9,y+h+1.7,'12" TAPER',h=.85)


def profile(s, x, y, width=84, height=7, table=False, ordinates=None, labels=True):
    ordinates = ordinates or ORD_2025
    length = 22 if table else 12
    scale = width/length
    left = [(x+i*.5*scale,y+v/3*height) for i,v in enumerate(ordinates)]
    right = [(x+(length-i*.5)*scale,y+v/3*height) for i,v in reversed(list(enumerate(ordinates)))]
    shape = left + right
    s.poly(shape)
    s.line((x,y),(x+width,y))
    if table:
        s.line(left[-1],right[0])
    for i, v in enumerate(ordinates):
        xx = x+i*.5*scale
        s.line((xx,y),(xx,y+v/3*height),layer=HIDDEN)
    mid = x+width/2
    s.dash((mid,y-1),(mid,y+height+2.5),dash=.8,gap=.5,anno=True)
    if labels:
        s.text('3.00"', x+6*scale, y+height+2.5, h=1.05, width=12, align='center')
        s.text('SYMMETRICAL PROFILE',mid,y+height+5,h=.92,width=44,align='center')
    return mid


def ordinate_table(s, y, ordinates, width=92):
    headers = ['x (ft)']+[f'{i/2:g}' for i in range(13)]
    values = ['h (in)']+[f'{v:.2f}' for v in ordinates]
    s.table(headers,[values],4,y,[width/14]*14,rowh=3.6,h=.88)


def marking_detail(s, x, y, size=10, with_dims=True):
    chevron(s,x,y,size)
    if with_dims:
        s.dim_h(x-size/2,x+size/2,y-size/2,y-size/2-2,'6\'',h=.9)
        s.dim_v(y-size/2,y+size/2,x-size/2,x-size/2-2.1,'6\'',h=.9)
        s.leader([(x+size*.27,y),(x+size*.65,y+size*.23)],'12" SOLID WHITE',
                 x=x-size*.15,y=y+size*.75,width=24,h=.87)
        s.text('16" INNER TRIANGLE',x,y-size/2-6,h=.82,width=25,align='center')


def bump_detail(s,x,y,height=13):
    bump(s,x,y,height)
    ww=height*(6+4/12)/8
    s.dim_h(x-ww/2,x+ww/2,y+height/2,y+height/2+1.8,'6\'-4"',h=.9)
    s.dim_v(y-height/2,y+height/2,x+ww/2,x+ww/2+2,'8\'',h=.9)
    s.text('4" x 8" SOURCE GRID',x,y-height/2-2.5,h=.82,width=25,align='center')


def build_414_1():
    s=Sheet('BT-414','Standard 3-inch Speed Hump',18,'12/21/2016',1,2)
    road_edges(s,y=98,h=20)
    for xx in (20,49,78):
        s.rect(xx,98,10,20)
        chevron(s,xx+7.5,113,size=5,angle=90)
        chevron(s,xx+2.5,103,size=5,angle=-90)
        bump(s,xx-6,103,height=4.2,angle=-90)
        bump(s,xx+15,113,height=4.2,angle=90)
    s.dim_h(20,30,118,123,"12'",h=.95)
    # The source's 50 ft is clear distance to the near end of the 8 ft legend.
    s.dim_h(30,35-4.2/2,118,123,"50'",h=.95)
    s.dim_h(49,78,118,123,"250'-300' +/-",h=.95)
    s.dim_v(98,118,5,3,'VARIES',h=.9)
    s.text('BUMP LEGEND: 8\' TYPICAL',39,95,h=.95,width=30)
    s.text('FIRST HUMP: 200\'-250\' +/- FROM INTERSECTION',5,91.5,h=.96,width=88)
    sign_location(s,6,95.7)
    sign_location(s,94,120.7,facing=-1)
    s.leader([(81,107),(89,89.5),(95,89.5)],'ASPHALT SPEED HUMP',x=61,y=87,width=34,h=.95)
    s.text('MARKINGS: THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT',5,84,h=.95,width=90)
    s.line((84,97),(84,105),anno=True)
    s.text('A',82,96.5,h=.9,width=3)
    s.text('A',82,106.5,h=.9,width=3)

    s.heading('Advance signs',5,79,width=40,h=1.2)
    py=sign_assembly(s,19,67.5,old=True,diamond=12)
    s.text('SIGN LOCATIONS AS DIRECTED BY ENGINEER',5,76,h=.92,width=39)
    s.dim_h(7,13,67.5,70.5,"12' MIN.",h=.82)
    s.dim_v(py-6,py,16.6,9,"6.5' MIN.",h=.87)
    s.text('30" x 30" W8-1 MODIFIED COPY\n18" x 18" W13-1 (15)',28,66,h=.87,width=20)
    s.paragraph('SIGNS: 3M HIGH INTENSITY PRISMATIC SHEETING (SERIES #3930) WITH 3M PREMIUM PROTECTIVE OVERLAY FILM (SERIES #1160).',5,45,width=42,h=.88)

    s.heading('Section A-A',54,79,width=40,h=1.2)
    curb_section(s,54,61,w=39,h=9)
    s.text('CURB FACE',54,59,h=.88,width=18)
    s.text('TACK COAT / EXISTING AC',72,59,h=.88,width=24)
    s.paragraph('A.C. STANDARD 3/8" MIX D2-AR-4000. 5.6% ASPHALT BINDER. PERFORMANCE GRADING PER CALTRANS STANDARDS.',54,54,width=41,h=.92)
    s.text('NOT TO SCALE',54,44,h=.9,width=40)

    s.heading('Installation details',5,35,width=90,h=1.2)
    s.notes([
        '1. SPEED HUMPS SHOULD NOT BE PLACED OVER MANHOLES, WATER VALVES, ETC.',
        '2. EDGE OF SPEED HUMP SHALL BE 5 FEET MINIMUM FROM EDGE OF DRIVEWAY.',
        '3. WHENEVER POSSIBLE SPEED HUMPS SHALL BE PLACED ADJACENT TO STREET LIGHTS.',
        '4. FINISH GRADE OF ASPHALT MAY VARY BY 1/4" (HIGHER OR LOWER).',
    ],5,31.5,width=90,h=1.1,gap=1.05)
    s.issues.append('Source advance-sign lateral dimension appears as 12 feet minimum; reproduced as printed and not interpreted as 12 inches. Confirm this original-sheet annotation before construction use.')
    return s.save()


def build_414_2():
    s=Sheet('BT-414','Standard 3-inch Speed Hump',19,'12/21/2016',2,2)
    s.heading('Speed hump marking',5,124,width=90,h=1.25)
    # Curb to curb schematic, with the original 10 ft lane + 8 ft parking dimensions.
    x0,x1,y0,y1=14,88,87,111
    s.rect(x0,y0,x1-x0,y1-y0)
    for xx in (17,19,81,85):s.line((xx,y0),(xx,y1))
    s.dash((50,y0-2),(50,y1+2),dash=2,gap=.7,layer=HIDDEN)
    s.dash((x0,99),(x1,99),dash=2,gap=.7,layer=HIDDEN)
    s.dash((67,87),(67,111),dash=1,gap=.65,layer=HIDDEN)
    s.dash((58.5,99),(58.5,111),dash=1,gap=.65,layer=HIDDEN)
    chevron(s,41.5,105,size=12,angle=180)
    chevron(s,58.5,93,size=12,angle=0)
    s.dim_h(50,67,111,115,"10' TYPICAL",h=.85)
    s.dim_h(67,85,111,115,"8' PARKING LANE",h=.85)
    s.dim_h(85,88,111,119,"1.5' TYP.",h=.82)
    s.dim_h(50,58.5,111,119,"5'",h=.85)
    s.dim_v(87,111,14,7,"12' TYPICAL",h=.9)
    s.dim_v(87,99,14,11,"6'",h=.85)
    s.dim_v(99,111,14,11,"6'",h=.85)
    s.dim_h(35.5,47.5,111,115,"6'",h=.85)
    s.text('CL ROADWAY',50,122,h=.85,width=25,align='center')
    s.leader([(17.8,90),(18,82),(7,82)],'1\' TRANSVERSE TAPER',x=5,y=80,width=31,h=.85)
    s.leader([(61.2,92),(73,80),(94,80)],'12" WHITE MARKINGS',x=63,y=77.5,width=32,h=.95)
    s.text('THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT',51,74.5,h=.9,width=44)
    s.leader([(58.5,105),(68,105)],'CENTER OF\nTRAVEL LANE',x=69,y=106,width=18,h=.8)
    s.text('EDGE OF GUTTER / FLOW LINE',61,71.8,h=.82,width=34)
    s.line((25,85),(25,113),anno=True)
    s.text('B',25,115,h=1.15,width=4,align='center')
    s.text('B',25,84,h=1.15,width=4,align='center')

    s.heading('Section B-B',5,67,width=90,h=1.2)
    profile(s,8,46,width=84,height=8,ordinates=ORD_2016)
    s.dim_h(8,92,46,41,"12'",h=1)
    s.dim_h(8,50,46,37,"6' TO CREST",h=.95)
    s.text('PROFILE ORDINATES AT 6" TYPICAL STATIONS',5,32,h=.98,width=90)
    ordinate_table(s,29,ORD_2016)
    s.text('x = DISTANCE FROM END; h = HEIGHT ABOVE EXISTING PAVEMENT.',5,18,h=.9,width=90)
    s.text('SEE SHEET 1 FOR INSTALLATION DETAILS.',5,14.5,h=.95,width=90)
    s.issues.append('Original Section B-B labels its first nonzero ordinate 0.90 inch, followed by 0.92 inch. These printed values are preserved. The newer BT-417 and BT-418 sheets use 0.50 inch at the first station; do not silently substitute.')
    return s.save()


def _calming_layout(s,table=False):
    road_edges(s,y=99,h=20)
    length=16 if table else 10
    xx_values=(22,70) if not table else (20,68)
    for xx in xx_values:
        if table:
            s.rect(xx,99,length,20)
            for xo in (3,length-3):
                chevron(s,xx+xo,114,size=4.2,angle=90)
                chevron(s,xx+xo,104,size=4.2,angle=-90)
        else:
            s.rect(xx,99,length,7.8)
            s.rect(xx,108,length,2)
            s.rect(xx,111.2,length,7.8)
            chevron(s,xx+2.5,103.2,size=5,angle=-90)
            chevron(s,xx+7.5,114.8,size=5,angle=90)
        double_yellow(s,xx-5,xx+length+5,109)
        bump(s,xx-9,103.3,height=4,angle=-90)
        bump(s,xx+length+9,114.3,height=4,angle=90)
    s.dim_h(xx_values[0],xx_values[0]+length,119,123,"22'" if table else "12'",h=.95)
    # 4 drawing units is the legend's longitudinal length after rotation.
    # Anchor the clear distance at the near edge, not at the legend center.
    s.dim_h(xx_values[0]+length,xx_values[0]+length+9-4/2,119,123,"50'",h=.95)
    s.dim_h(xx_values[0],xx_values[1],99,94,"250'-300' +/-",h=.95)
    sign_location(s,6,96.3)
    sign_location(s,94,121.5,facing=-1)
    s.dim_h(6,xx_values[0],96.3,89.5,"100'-125' +/-",h=.85)
    s.line((xx_values[0],96.3),(xx_values[0],99),anno=True)
    s.dim_h(xx_values[1]+length,94,121.5,123,"100'-125' +/-",h=.72)
    s.line((xx_values[1]+length,119),(xx_values[1]+length,121.5),anno=True)
    s.text('W84(CA) + W13-1',5,87,h=.85,width=31)
    s.text('A20A DETAIL 21: 20\' EXTENSION EACH END',41,88.5,h=.88,width=54)
    s.text('VARIES',96,110,h=.85,width=14,align='middle',rot=90)


def build_417_1():
    s=Sheet('BT-417','Standard 3.0-inch Speed Cushion',22,'REVISION 1 | 07/23/2025',1,2)
    _calming_layout(s)
    s.heading('Advance signs',5,82,width=28,h=1.08)
    sign_assembly(s,17,67,diamond=12,label_y=48)
    s.heading('Marking detail 1',35,82,width=29,h=1.08)
    marking_detail(s,47,63,size=10)
    s.heading('Marking detail 2',67,82,width=29,h=1.08)
    bump_detail(s,80,64,height=13)
    s.text('ADVANCE SIGN AHEAD OF FIRST CUSHION FROM EACH DIRECTION.',5,43,h=.88,width=90)
    s.heading('Construction and general notes',5,39,width=90,h=1.15)
    s.notes([
        'CONSTRUCTION: INSTALL CUSHION MARKING PER DETAIL 1 AND SHEET 2; INSTALL "BUMP" PER DETAIL 2.',
        '1. SPEED CUSHIONS SHALL NOT BE PLACED OVER UTILITY MANHOLES, WATER VALVES, OR OTHER SUBSURFACE UTILITIES ACCESS FEATURES.',
        '2. EDGE OF SPEED CUSHION SHALL BE MINIMUM 5 FEET FROM DRIVEWAY APRON.',
        '3. WHENEVER POSSIBLE, SPEED CUSHIONS SHALL BE INSTALLED NEAR STREET LIGHTS.',
        '4. FINISH GRADE OF ASPHALT MAY VARY BY 1/4" (HIGHER OR LOWER).',
        '5. ALL MARKINGS SHALL BE THERMOPLASTIC.',
        '6. ALL SIGNS SHALL BE INSTALLED PER BURBANK STANDARD PLAN BT-412-1.',
    ],5,35.5,width=90,h=1.1,gap=.53)
    return s.save()


def build_417_2():
    s=Sheet('BT-417','Standard 3.0-inch Speed Cushion',23,'REVISION 1 | 07/23/2025',2,2)
    s.dim_h(8,92,120,124,'WIDTH OF ROADWAY',h=.9)
    for x0,x1 in ((12,41),(44,56),(59,88)):
        s.rect(x0,96,x1-x0,24)
    for x in (8,12,14,86,88,92):s.line((x,96),(x,120))
    s.line((8,96),(12,96));s.line((8,120),(12,120))
    s.line((88,96),(92,96));s.line((88,120),(92,120))
    s.dash((14,96),(14,120),dash=1,gap=.6,layer=HIDDEN)
    s.dash((86,96),(86,120),dash=1,gap=.6,layer=HIDDEN)
    chevron(s,27,114,size=12,angle=180)
    chevron(s,73,102,size=12)
    for x in (49.4,50.6):s.poly([(x,92),(x,124)],width=.45,layer=MARK)
    s.line((5,108),(95,108),anno=True)
    s.text('A',5,110.5,h=1,width=4)
    s.text('A',94,110.5,h=1,width=3)
    s.text('CL CUSHION',75,111.3,h=.86,width=21)
    s.line((18,95),(18,121),anno=True)
    s.text('B',18,123,h=.95,width=4,align='center')
    s.text('B',18,94,h=.95,width=4,align='center')
    s.dim_v(96,120,8,5,"12'",h=.9)
    s.dim_h(41,44,96,91,"1.5' GAP",h=.78)
    for xx in (44,56):
        s.line((xx,96),(xx,90.4),anno=True)
        s.line((xx-.35,90.5),(xx+.35,91.5),anno=True)
    s.line((44,91),(56,91),anno=True)
    s.text("6'",50,89.5,h=.85,width=10,align='center')
    s.dim_h(56,59,96,91,"1.5' GAP",h=.78)
    s.text('1\' TAPER',25,94,h=.82,width=14)
    s.text('SIDEWALK / GUTTER',74,94,h=.82,width=22)
    s.text('A20A DETAIL 21; 20\' TYPICAL EXTENSION',5,86.5,h=.9,width=90)

    s.heading('Speed cushion cross-section A-A',5,81,width=90,h=1.15)
    # Three independent cushion pieces, showing the original center piece.
    xs=8
    s.poly([(8,62),(8,68),(12,68),(13,64),(41,64),(44,64),(46,67),(54,67),(56,64),(59,64),(87,64),(88,68),(92,68),(92,62)],closed=True)
    s.poly([(12,64),(14,65),(39,65),(41,64)])
    s.poly([(59,64),(61,65),(86,65),(88,64)])
    s.dash((12,63),(88,63),dash=1,gap=.65,layer=HIDDEN)
    s.dim_h(41,44,66,71,"1.5' GAP",h=.78)
    s.dim_h(44,56,67,75,"6'",h=.9)
    s.dim_h(46,54,67,71,"4'",h=.85)
    s.dim_h(56,59,66,71,"1.5' GAP",h=.78)
    s.text('1\' TAPER',15,70,h=.82,width=20)
    s.text('EXISTING CURB & GUTTER',5,59.5,h=.86,width=34)
    s.text('EXISTING AC / TACK COAT',52,59.5,h=.86,width=43)
    s.text('A.C. STANDARD 3/8" MIX D2-AR-4000.',5,56.8,h=.91,width=90)

    s.heading('Section B-B',5,52,width=90,h=1.15)
    profile(s,8,34,width=84,height=6,ordinates=ORD_2025)
    s.dim_h(8,92,34,30,"12'",h=.95)
    s.text('6\' FROM END TO CUSHION CENTERLINE',5,26,h=.88,width=90)
    s.text('PROFILE ORDINATES AT 6" STATIONS',5,23.3,h=.9,width=90)
    ordinate_table(s,21,ORD_2025)
    s.issues.append('Original geometry has a 6-foot-wide center cushion and two 1.5-foot gaps beside it. Prior site prose describing a gap on the centerline, or 6-foot-wide double-yellow markings, was incorrect and was not used.')
    return s.save()


def build_418_1():
    s=Sheet('BT-418','Standard 3-inch Speed Table',24,'07/23/2025',1,2)
    _calming_layout(s,table=True)
    s.line((29,97),(29,107),anno=True)
    s.text('A',30.3,97.2,h=.85,width=4)
    s.text('A',30.3,108,h=.85,width=4)
    s.text('ASPHALT SPEED TABLE; 8\' BUMP LEGEND',45,85.5,h=.9,width=50)
    s.text('MARKINGS: THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT',5,83.5,h=.85,width=90)
    s.heading('Advance signs',5,81,width=35,h=1.12)
    sign_assembly(s,17,66,diamond=12,label_y=45.5)
    s.text('AHEAD OF FIRST TABLE\nFROM EACH DIRECTION',5,75.5,h=.85,width=30)

    s.heading('Section A-A',52,81,width=42,h=1.12)
    curb_section(s,53,66,w=40,h=7,dimensions=False)
    s.text('6" CURB | 18" GUTTER | 12" TAPER',52,77.5,h=.83,width=43)
    s.paragraph('A.C. 3/8" MIX D2-AR-4000; 5.6% ASPHALT BINDER; PERFORMANCE GRADING PER CALTRANS. TACK COAT ON EXISTING AC.',52,64.5,width=43,h=.85)

    s.heading('Marking detail 1',36,57,width=29,h=1.0)
    chevron(s,47,47,size=9)
    s.text('6\' x 6\'; 12" SOLID WHITE\n16" INNER TRIANGLE',47,40.8,h=.84,width=29,align='center')
    s.heading('Marking detail 2',68,57,width=28,h=1.0)
    bump(s,81,47,height=10)
    s.text('6\'-4" x 8\'; 4" x 8" GRID',81,40.8,h=.84,width=29,align='center')

    s.heading('General notes',5,35,width=90,h=1.15)
    s.notes([
        '1. SPEED TABLES SHALL NOT BE PLACED OVER MANHOLES, WATER VALVES, ETC.',
        '2. EDGE OF SPEED TABLE SHALL BE 5 FEET MINIMUM FROM EDGE OF DRIVEWAY.',
        '3. WHENEVER POSSIBLE SPEED TABLES SHALL BE PLACED ADJACENT TO STREET LIGHTS.',
        '4. FINISH GRADE OF ASPHALT MAY VARY BY 1/4" (HIGHER OR LOWER).',
        '6. ALL MARKINGS SHALL BE THERMOPLASTIC.',
        '7. ALL SIGNS SHALL BE INSTALLED PER BURBANK STANDARD PLAN BT-412-1.',
    ],5,31.6,width=90,h=1.1,gap=.65)
    s.issues.append('The original plan callout says "THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT" while general note 6 requires all markings to be thermoplastic. Both source instructions are retained in this reconstruction metadata; confirm material disposition with the City before construction. Original general-note numbering omits 5.')
    s.issues.append('Original plan material callout: THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT.')
    return s.save()


def build_418_2():
    s=Sheet('BT-418','Standard 3-inch Speed Table',25,'07/23/2025',2,2)
    s.dim_h(8,92,120,124,'WIDTH OF ROADWAY',h=.9)
    x0,x1,y0,y1=12,88,76,120
    s.rect(x0,y0,x1-x0,y1-y0)
    for xx in (8,12,14,86,88,92):s.line((xx,y0),(xx,y1))
    for yy in (y0,y1):
        s.line((8,yy),(12,yy));s.line((88,yy),(92,yy))
    for yy in (88,108):s.dash((12,yy),(88,yy),dash=2,gap=.8,layer=HIDDEN)
    s.dash((12,98),(88,98),dash=4,gap=1,layer=HIDDEN)
    for xx in (49.4,50.6):s.poly([(xx,y0-2),(xx,y1+2)],width=.45,layer=MARK)
    for yy in (82,114):
        chevron(s,39,yy,size=12,angle=180)
        chevron(s,61,yy,size=12)
    s.dim_v(76,88,8,5,"6'",h=.9)
    s.dim_v(88,108,8,5,"10' FLAT TOP",h=.9)
    s.dim_v(108,120,8,5,"6'",h=.9)
    s.text('CL STREET',53,121.4,h=.8,width=20)
    s.text('CL SPEED TABLE',17,100.7,h=.85,width=30)
    s.dim_h(50,86,120,121.7,"18' TYPICAL",h=.82)
    s.dim_h(50,61,108,105,"5'",h=.85)
    s.text('SIDEWALK',93.8,98,h=.82,width=19,align='middle',rot=90)
    s.text('GUTTER',89.9,98,h=.78,width=18,align='middle',rot=90)
    s.line((24,74),(24,122),anno=True)
    s.text('B',24,122.5,h=1.05,width=4,align='center')
    s.text('B',24,74,h=1.05,width=4,align='center')
    s.text('1\'-2\' GUTTER;\n1\' TRANSVERSE TAPER',5,72,h=.8,width=24)
    s.symbol('CT-A24A-BIKE-LANE-ARROW',38,72,height=3,rotation=180)
    s.symbol('CT-A24A-BIKE-LANE-ARROW',62,72,height=3)
    s.leader([(88,76),(84,71.8),(76,71.8)],'EDGE OF GUTTER',x=76,y=74,width=19,h=.74)
    s.leader([(92,76),(89,69.3),(76,69.3)],'FLOWLINE',x=76,y=71,width=19,h=.74)
    s.text('MARKING DETAIL 1: SHEET 1',38,68.5,h=.8,width=36)
    s.text('INSTALL DETAIL 21 PER CALTRANS STANDARD PLAN A20A.',5,65.8,h=.95,width=90)

    s.heading('Section B-B',5,63,width=90,h=1.15)
    profile(s,8,44,width=84,height=7,table=True,ordinates=ORD_2025)
    s.dim_h(8,92,44,39,"22'",h=.95)
    s.dim_h(8,8+84*6/22,44,35,"6' RAMP",h=.9)
    s.dim_h(8+84*6/22,50,44,35,"5' TO CENTER",h=.9)
    s.text('RAMP ORDINATES AT 6" STATIONS; 10\' FLAT TOP.',5,30.8,h=.9,width=90)
    ordinate_table(s,28,ORD_2025)
    s.text('SEE SHEET 1 FOR ADVANCE SIGNING, MARKING DETAILS AND GENERAL NOTES.',5,17,h=.9,width=90)
    s.issues.append('The original profile centerline is labeled "CL OF ROADWAY" although the cut runs longitudinally through the speed table. Geometry follows the dimensioned 6 ft ramp + 10 ft flat top + 6 ft ramp; no perpendicular roadway section was inferred.')
    return s.save()


def build():
    """Generate only this agent's six source sheets; root handles DWG and publish."""
    return [f() for f in (build_414_1,build_414_2,build_417_1,build_417_2,build_418_1,build_418_2)]


if __name__ == '__main__':
    for path in build():
        print(path)
        print(render(path))
