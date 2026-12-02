"""Original-sheet rebuilds: crosswalks, turn arrows, stop bars and traffic notes."""
import math
from ezdxf import bbox
from .common import Sheet, source_page, render

DATE='11/14/2019'

def crosswalk():
    s=Sheet('BT-409A-1','Controlled High Visibility Crosswalk',13,DATE)
    # Intersection corner: parallel source alignment lines, 2-foot bars, and a
    # shortened gutter-side bar. Geometry and every label are separate entities.
    s.heading('CONTROLLED CROSSWALK PLAN',5,124)
    for y in (114.7,115.3):s.line((6,y),(62,y))
    for y in (104,92):s.dash((6,y),(58,y),dash=3,gap=3)
    s.rect(57,79,1,35.7,fill=True)
    for y in (82,87,92,98,104,110,115):
        start=67 if y==82 else 62
        s.rect(start,y-1,72-start,2,fill=True)
    s.line((6,79),(62,79));s.arc(62,64,15,0,90)
    s.line((6,77.5),(62,77.5));s.arc(62,64,13.5,0,90)
    s.dash((90,74),(90,121),dash=4,gap=2)
    for x in (62,72):s.dash((x,72),(x,121),dash=3,gap=1)
    s.circle(58.5,75.5,.65)
    s.dim_h(62,72,118,120.3,"10' MIN.")
    s.dim_h(58.5,62,76,71.2,"5' MAX.",h=.95)
    # Both source dimensions terminate on the curb face, not the gutter edge.
    s.dim_h(62,75.5,64,62.5,"'A'",h=1.0)
    s.line((62,64),(62,77.5),anno=True)
    for x in (72,75.5):
        s.line((x,64),(x,67.6),anno=True)
        s.line((x-.35,66.5),(x+.35,67.5),anno=True)
    s.line((72,67),(79,67),anno=True)
    s.text("'B'",80,68.2,h=1.0,width=6)
    s.text('STREET CENTERLINE',92,116,h=1.0,width=25,rot=270)
    s.symbol('CT-A24A-TYPE-IV-L',40,111,height=5.5,rotation=270)
    s.leader([(57.5,101),(46,106),(34,106)],'STOP LINE',34,108,width=21)
    s.leader([(27,79),(18,85),(6,85)],'EDGE OF GUTTER',6,87,width=24)
    s.leader([(25,77.5),(18,72),(6,72)],'CURB FACE',6,74,width=18)
    s.dim_v(97,99,72,79,"2'",h=.9)
    s.leader([(62,77.5),(54,82)],'BCR',48,83,width=7)
    s.text('ALIGNMENT LINE 2',61,91,h=.88,width=23,rot=90)
    s.text('ALIGNMENT LINE 1',74,91,h=.88,width=23,rot=90)
    s.text('DOUBLE YELLOW TO CROSSWALK BAR',6,119.8,h=.95,width=44)
    s.table(["'A'","'B'"],[["15' TO 19'","1'"],["20' TO 24'","2'"],
        ["25' TO 29'","3.5'"],["30' TO 34'","5'"],["35' TO 39'","6'"]],5,58,[17,12],rowh=4.2)
    s.heading('NOTES',39,59,width=56)
    s.notes([
        "1. Alignment line 1 shall be distance 'B' behind curb face based on distance 'A'.",
        '2. Alignment line 2 must be at least 10 feet from alignment line 1. At signalized intersections, alignment line 2 must be within 5 feet of a crosswalk push button.',
        '3. Longitudinal lines near the gutter may have length reduced.',
        '4. Center longitudinal lines at lane lines and at the midpoint of travel lanes.',
        '5. In curb lanes or approaches with one travel lane, separate longitudinal lines by 3 feet edge to edge (5 feet center to center).',
        'Alignment lines shall be parallel to street centerline. Longitudinal lines shall be 2 feet wide. Increase their length to keep curb ramps within the alignment lines.',
        'Install stop lines per Burbank Standard Plan BT-411-1.'
    ],39,55,width=56,h=1.0,gap=.65)
    return s.save()

def curb_returns(s,left,right,bottom,bcr,rx=3,ry=None,gutter=.45):
    """Full-road schematic with separate curb face and gutter edges.

    Return radii are deliberately undimensioned/NTS. For tall source panels a
    quarter ellipse provides the original visual separation of BCR and the
    cross-street curb datum without implying a project-specific curb radius.
    """
    ry=rx if ry is None else ry
    for side,base in ((-1,left),(1,right)):
        center=base+side*rx
        for offset in (0,gutter):
            edge=base-side*offset
            s.line((edge,bottom),(edge,bcr))
            pts=[]
            for i in range(25):
                a=math.pi*i/48
                pts.append((center-side*(rx+offset)*math.cos(a),bcr+(ry+offset)*math.sin(a)))
            s.poly(pts)


def centerline(s,x,y0,y1,continuation=None):
    for xx in (x,x+.45):s.line((xx,y0),(xx,y1))
    if continuation is not None:s.dash((x+.225,y1),(x+.225,continuation),dash=3,gap=1.5)


def crosswalk_bars(s,left,right,y,height=4,width=1.4,pitch=3.4):
    count=int((right-left-width)/pitch)+1
    span=(count-1)*pitch+width
    start=(left+right-span)/2
    for i in range(count):s.rect(start+i*pitch,y,width,height,fill=True)


def symbol_box(s,name,x,y,height,rotation=0):
    start=len(s.geom)
    s.symbol(name,x,y,height=height,rotation=rotation)
    return bbox.extents(list(s.geom)[start:])


def right_return_x(right,bcr,rx,ry,y):
    if y<=bcr:return right
    q=min(1,(y-bcr)/ry)
    return right+rx-rx*math.sqrt(1-q*q)


def stop_line(s,cl,right,y,thickness=1,bcr=None,rx=0,ry=1):
    # The bar only closes the approaching carriageway. Its far end follows the
    # curb-face return where the original unmarked-crosswalk detail does so.
    back=right if bcr is None else right_return_x(right,bcr,rx,ry,y)
    front=right if bcr is None else right_return_x(right,bcr,rx,ry,y+thickness)
    pts=[(cl,y),(back,y),(front,y+thickness),(cl,y+thickness)]
    s.poly(pts,closed=True)
    s.fill(pts)

def arrows():
    s=Sheet('BT-410-1','Pavement Turn Arrows',14,DATE)
    s.heading('UNCONTROLLED: TWO-WAY LEFT TURN',4,124,width=43,h=1.15)
    s.heading('UNCONTROLLED: TURN LANES',54,124,width=42,h=1.15)
    # Two-way left-turn lane bounded by source double lines, with a travel lane
    # and curb on both sides. Dimension endpoints use actual marking extents.
    curb_returns(s,11,39,86,112,rx=5)
    for x in (20,20.45,29.55,30):s.line((x,86),(x,117))
    upper=symbol_box(s,'CT-A24A-TYPE-IV-L',25,108,height=5.8,rotation=180)
    lower=symbol_box(s,'CT-A24A-TYPE-IV-L',25,94.2,height=5.8)
    s.dim_v(upper.extmax.y,117,30,35.5,"25'",h=.9)
    s.dim_v(lower.extmax.y,upper.extmin.y,20,16.6,"8'",h=.9)
    s.tag(1,43,103)
    s.leader([(upper.extmax.x,107),(36.5,103),(41.8,103)])

    # Full-road turn-lane example: opposing lane, left-turn pocket, through
    # lanes, and right-turn pocket. The beginning of each pocket is y=86.
    curb_returns(s,55,91,86,112,rx=5)
    centerline(s,68,86,117)
    s.line((73.75,86),(73.75,117))
    s.dash((79.5,86),(79.5,117),dash=2.5,gap=2)
    s.line((85.25,86),(85.25,104))
    s.dash((85.25,104),(85.25,117),dash=2.5,gap=2)
    lt=symbol_box(s,'CT-A24A-TYPE-IV-L',71.125,95.5,height=5)
    rt=symbol_box(s,'CT-A24A-TYPE-IV-R',88.125,95.5,height=5)
    s.dim_v(86,rt.extmin.y,91,95,"8'",h=.9)
    s.tag(2,79.5,111)
    s.leader([(lt.extmin.x,lt.extmax.y-1),(78.7,109.8)])
    s.leader([(rt.extmax.x,rt.extmax.y-1),(80.3,109.8)])
    titles=['UNCONTROLLED','SIGNALIZED','STOP CONTROLLED']
    for i,title in enumerate(titles):
        x=5+i*32
        s.heading(title,x,80,width=28,h=1.15)
        left,right,cl,pocket=x+3,x+23,x+9.5,x+16.1
        curb_returns(s,left,right,45,72,rx=3)
        centerline(s,cl,45,75 if i==0 else 74)
        s.line((pocket,45),(pocket,75 if i==0 else 65))
        if i>0:
            crosswalk_bars(s,left,right,70,height=4)
            stop_line(s,cl,right,65,thickness=.8)
        arrow_y=64 if i==0 else 54.6
        if i==2:arrow_y=48.8
        arrow=symbol_box(s,'CT-A24A-TYPE-IV-L',x+13,arrow_y,height=5.2)
        top=75 if i==0 else 65
        if i==2:
            legend=symbol_box(s,'CT-A24D-STOP',x+13,59.6,height=4.8)
            top=legend.extmin.y
        s.dim_v(arrow.extmax.y,top,x+13,x+7.2,"8'",h=.85)
        s.tag(3,x+25.5,51)
        s.leader([(arrow.extmax.x,arrow_y),(x+24.3,51)])
        if i==1:
            s.leader([(right-.7,65.4),(right+2,68)],'STOP LINE',right-1.8,69,width=8,h=.72)
    s.heading('PLACEMENT NOTES',5,40,width=90)
    s.notes([
        '1. At an intersection with a two-way left-turn lane, install two arrows 25 feet from the end of stripe.',
        '2. At an intersection with a turn lane, install one arrow 8 feet from the beginning of the turn lane.',
        '3. If a turn lane is longer than 60 feet, install one additional arrow 8 feet from: end of stripe (uncontrolled); stop line (signalized); or STOP marking (stop controlled).',
        'Left-turn lane: Caltrans Standard Plan A24A, Type IV(L). Right-turn lane: Caltrans Standard Plan A24A, Type IV(R).',
        'Crosswalks: Burbank BT-409A-1. Stop lines and STOP markings: Burbank BT-411-1.'
    ],5,36.7,width=90,h=1.12,gap=.8)
    return s.save()

def stopbars():
    s=Sheet('BT-411-1','Stop Bar Detail',15,DATE)
    s.heading('SINGLE LANE / UNMARKED',4,124,width=28,h=1.05)
    s.heading('SINGLE LANE / MARKED',37,124,width=28,h=1.05)
    s.heading('MULTIPLE LANE',70,124,width=28,h=1.05)
    for i,x in enumerate((5,37,69)):
        left=x+3
        right=x+20 if i<2 else x+23
        cl=x+9
        bcr=105 if i==0 else 110
        rx,ry=3.5,12 if i==0 else 7
        curb_returns(s,left,right,77,bcr,rx=rx,ry=ry)
        stop_y=108 if i==0 else 107
        centerline(s,cl,77,stop_y if i==0 else 112,continuation=120)
        s.text('C/L',cl+.2,122,h=.85,width=7,align='center')
        if i>0:crosswalk_bars(s,left,right,112,height=4)
        stop_line(s,cl,right,stop_y,thickness=1,bcr=bcr,rx=rx,ry=ry)
        if i<2:
            legend=symbol_box(s,'CT-A24D-STOP',x+14.4,stop_y-11.2,height=6.4)
            dim_x=x+6 if i==0 else x+23
            s.dim_v(legend.extmax.y,stop_y,cl if i==0 else right,dim_x,"8'",h=.88)
            s.dim_h(cl+.45,legend.extmin.x,legend.extmin.y,legend.extmin.y-3,"2'",h=.88)
            s.tag(3,x+25,91)
            s.leader([(legend.extmax.x,stop_y-12),(x+23.8,91)])
            s.tag(4,x+5.2,81)
            s.leader([(cl+.225,84),(x+5.2,82.2)])
        else:
            divider=(cl+right)/2
            s.dash((divider,77),(divider,stop_y),dash=2.5,gap=2)
            boxes=[symbol_box(s,'CT-A24D-STOP',xx,96.05,height=5.9)
                   for xx in ((cl+divider)/2,(divider+right)/2)]
            s.symbol('CT-A24A-TYPE-IV-L',(cl+divider)/2,84,height=5)
            s.dim_v(boxes[0].extmax.y,stop_y,right,x+26,"8'",h=.88)
            s.tag(5,x+26,90.5)
            for box in boxes:s.leader([(box.extmax.x,95),(x+24.8,91)])
        if i==0:
            s.dim_v(bcr,bcr+ry,right,x+26,"'A'",h=.9)
            s.dim_v(bcr,stop_y,right,x+23.5,"'B'",h=.82)
            s.leader([(right,bcr),(right+1.1,100.5),(right+5,100.5)],'BCR',right+1.3,99.3,width=6,h=.82)
            s.tag(1,x+15,114)
            s.leader([(x+15,stop_y+.6),(x+15,112.8)])
        elif i==1:
            s.dim_v(stop_y+1,112,cl,cl-2,"4'",h=.88)
            s.tag(2,x+17,119)
            s.leader([(x+15,stop_y+.5),(x+18,114),(x+17,117.8)])
    s.table(["'A'","'B'"],[["15' TO 19'","-3'"],["20' TO 24'","1'"],
        ["25' TO 29'","4.5'"],["30' TO 34'","8'"],["35' TO 39'","12'"]],5,67,[18,12],rowh=4.4)
    s.heading('NOTES',41,68,width=54)
    s.notes([
        "1. Install a solid white 12-inch stop line at distance 'B' from beginning of curb return (BCR), based on distance 'A'.",
        '2. Install a solid white 12-inch stop line 4 feet from a marked crosswalk.',
        '3. Install STOP marking 2 feet from the double yellow stripe and 8 feet from the stop line.',
        '4. Install 50 feet of Detail 21 stripe per Caltrans Standard Plan A20A: up to the stop line at an unmarked crosswalk; up to the crosswalk at a marked crosswalk.',
        '5. Install STOP marking centered in each lane and 8 feet from the stop line.',
        'Marked crosswalks: Burbank BT-409A-1. Pavement arrows: Burbank BT-410-1.'
    ],41,64,width=54,h=1.06,gap=.85)
    s.text('BCR = BEGINNING OF CURB RETURN',5,35.8,h=1,width=31)
    return s.save()

def traffic_requirements():
    s=Sheet('TC-REQ','General Traffic Requirements',27,'03/19/2019')
    s.heading('DEPARTMENT OF PUBLIC WORKS / TRAFFIC DIVISION',5,123,width=90,h=1.25)
    items=source_page(27)['clean']['notes'].split('\nApproved:')[0].split('\n')
    s.notes(items,5,118,width=90,h=1.08,gap=1.0)
    s.issues.append('Historical contact information transcribed from the 03/19/2019 source; current contacts not reverified. TC-REQ is the site index label, not a printed standard drawing number.')
    return s.save()

def build():
    return [crosswalk(),arrows(),stopbars(),traffic_requirements()]

if __name__=='__main__':
    for p in build():
        print(p)
        print(render(p))
