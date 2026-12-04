"""Editable City of Burbank parking and access standard details.

Source: the original BT-series pages in data/docs/burbank__standard-plans.json.
All annotation is native model-space MTEXT; geometry belongs to one per-sheet block.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_DOC = ROOT / "data/docs/burbank__standard-plans.json"
PAGES = tuple(range(1, 13)) + (26,)


def source_page(page: int) -> dict:
    return json.loads(SOURCE_DOC.read_text())["pages"][page - 1]


def parking_table_rows(sheet: int) -> list[list[str]]:
    """Literal values, including the published numerical irregularities."""
    desc = source_page(sheet + 3)["clean"]["description"]
    if sheet < 5:
        rows = [[m.group(1)] + [c.strip() for c in m.group(2).split("|")]
                for m in re.finditer(r"(?m)^(\d+(?:\.\d+)?): (.+)$", desc)]
        assert len(rows) == 25 and all(len(r) == 7 for r in rows)
        if sheet == 1:
            rows[15][5] = "56'-3'"  # Published unit-mark typo retained.
        return rows
    rows = []
    for line in desc.splitlines():
        m = re.match(r"^(\d+(?:\.\d+)?) degrees: (.*)$", line)
        if not m:
            continue
        values = re.findall(r"\d+'-\d+\"", m.group(2))
        assert len(values) == 4, line
        rows.append([m.group(1)] + values)
    assert len(rows) == 24 and all(len(r) == 5 for r in rows)
    rows[-1][2] = "40'-4"  # Published missing inch mark retained.
    return rows


def transition_table_rows(which: int) -> list[list[str]]:
    desc = source_page(11)["clean"]["description"]
    key = f"Table, Case {which}"
    segment = desc.split(key, 1)[1]
    if which == 1:
        segment = segment.split("Table, Case 2", 1)[0]
    rows = [list(m.groups()) for m in re.finditer(
        r"(?m)^(\d+\.\d+) \| ([^|]+) \| ([^\n]+)$", segment)]
    assert len(rows) == 17, len(rows)
    return [[v.strip() for v in row] for row in rows]


def pt(x: float, y: float, angle: float, u: float, v: float) -> tuple[float,float]:
    a = math.radians(angle)
    return (x + u*math.cos(a) - v*math.sin(a),
            y + u*math.sin(a) + v*math.cos(a))


from .common import Sheet, render


def _table(s, headers, rows, x, y, widths, rowh=3.3, h=1.05, hh=6):
    """Table linework in the sheet block, with independent model-space MTEXT."""
    bottom = y-hh-len(rows)*rowh
    total = sum(widths)
    s.rect(x,bottom,total,y-bottom)
    xx=x
    for w in widths[:-1]:
        xx+=w;s.line((xx,y),(xx,bottom))
    for i in range(len(rows)+1):
        yy=y-hh-i*rowh;s.line((x,yy),(x+total,yy))
    for i,row in enumerate([headers]+rows):
        yy=y-hh/2 if i==0 else y-hh-(i-.5)*rowh
        xx=x
        for j,cell in enumerate(row):
            s.text(cell,xx+widths[j]/2,yy,h=h,width=widths[j]-.8,align="middle")
            xx+=widths[j]
    return bottom


def _panel(s, title, x, y, w, h):
    s.rect(x,y,w,h,layer="C-DETAIL-HIDDEN")
    s.heading(title,x+1.5,y+h-1.5,width=w-3,h=1.15)


def _hatch(s,x,y,w,h,step=1.1):
    s.rect(x,y,w,h)
    # clipped 45-degree hatch strokes, without a raster fill.
    t=-h
    while t<w:
        p=(x+max(0,t),y+max(0,-t))
        q=(x+min(w,t+h),y+min(h,w-t))
        if p!=q:s.line(p,q,layer="C-DETAIL-HIDDEN")
        t+=step


def _rotpoly(s,x,y,angle,pts,closed=True,layer=None):
    return s.poly([pt(x,y,angle,u,v) for u,v in pts],closed=closed,layer=layer)


def _dim(s,a,b,offset,label,h=1.0):
    """Aligned schematic dimension with simple technical ticks (not traffic arrows)."""
    dx,dy=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dy)
    ux,uy=dx/length,dy/length;nx,ny=-uy,ux
    aa=(a[0]+nx*offset,a[1]+ny*offset);bb=(b[0]+nx*offset,b[1]+ny*offset)
    ext=.7 if offset>=0 else -.7
    for p,q in ((a,aa),(b,bb)):
        s.line(p,(q[0]+nx*ext,q[1]+ny*ext),anno=True)
        s.line((q[0]-.42,q[1]-.42),(q[0]+.42,q[1]+.42),anno=True)
    s.line(aa,bb,anno=True)
    angle=math.degrees(math.atan2(dy,dx))
    if angle>90:angle-=180
    if angle<-90:angle+=180
    m=((aa[0]+bb[0])/2+nx*1.25,(aa[1]+bb[1])/2+ny*1.25)
    s.text(label,*m,h=h,width=max(length+3,10),align="middle",rot=angle)


def bt400():
    s=Sheet("BT-400","Driveway and Turning Areas",1,"06/01/1992")
    s.heading("Circulation driveways for various parking angles",4,124,h=1.3)
    s.notes([
      "ONE-WAY DRIVEWAY:",
      "13 ft MIN. for parking angles 45°–90°.",
      "16 ft MIN. for parking angles 30°–44°.",
      "Increase driveway dimension by 10 ft for two-way traffic.",
      "Bay width shall not be less than the applicable BT-403 table."
    ],4,118,width=23,h=1.05,gap=1)
    s.rect(31,84,61,34)
    s.text("PROPERTY LINE",61.5,120.8,h=1,width=40,align="center")
    s.dash((31,101),(92,101),dash=2,gap=.8)
    for i in range(4):
        x=43+i*8
        s.poly([(x,101),(x+8,101),(x+16,114),(x+8,114)],closed=True)
        s.poly([(x,101),(x+8,101),(x,88),(x-8,88)],closed=True)
    s.symbol("CT-A24A-BIKE-LANE-ARROW",65,116.5,height=4,rotation=90)
    s.symbol("CT-A24A-BIKE-LANE-ARROW",64,87,height=5,rotation=-90)
    s.symbol("CT-A24A-BIKE-LANE-ARROW",35,103,height=5,rotation=180)
    s.dim_h(31,43,101,97,"DRIVEWAY",h=.9)
    s.arc(52,101,20,140,220)
    s.line((52,101),(36.68,113.86),anno=True)
    s.text("R = 20 ft",38,114,h=.8,width=14,rot=-40)
    s.dim_v(84,118,92,95,"BAY WIDTH",h=.9)
    s.text("PARKING ANGLE",75,103,h=.8,width=16)

    s.heading("Obstructions adjoining stalls",4,79,h=1.2,width=43)
    x,y=7,54;w,h=34,15
    s.rect(x,y,w,h);s.line((x,y),(x+w,y+h));s.line((x,y+h),(x+w,y))
    _hatch(s,x+7.5,y+h,15,1.5)
    _hatch(s,x+7.5,y-1.5,15,1.5)
    _hatch(s,x+30.5,y+h,3.5,1.5)
    _hatch(s,x+30.5,y-1.5,3.5,1.5)
    for xa,xb,label in [(x,x+7.5,"4 ft"),(x+7.5,x+22.5,"8 ft"),(x+22.5,x+30.5,"4 ft"),(x+30.5,x+34,"2 ft")]:
        s.dim_h(xa,xb,y+h+1.5,y+h+4,label,h=.75)
    s.text("AISLE",43,61.5,h=1,width=14,align="middle",rot=90)
    s.dim_v(y,y+h,x,4.5,"BASIC STALL WIDTH",h=.8)
    s.notes([
      "Standard space: 10 ft MIN. wide when a post or obstruction is in the hatched area on either or both sides.",
      "End stall: 11 ft MIN. wide, or extend the access aisle 3 ft beyond the bay.",
      "Compact spaces: minimums are 1 ft less.",
      "For parking angles below 75°, see BT-405."
    ],4,48,width=43,h=1.0,gap=.7)

    s.heading("Circulation driveway turn",53,79,h=1.2,width=43)
    cx,cy=60,38;r=18;ro=27
    s.line((51,cy+r),(cx,cy+r));s.line((51,cy+ro),(cx,cy+ro))
    s.arc(cx,cy,r,0,90);s.arc(cx,cy,ro,0,90)
    s.line((cx+r,cy),(cx+r,31));s.line((cx+ro,cy),(cx+ro,31))
    s.line((cx,cy),(cx+r*.707,cy+r*.707),anno=True)
    s.text("R = 20 ft",70,51,h=.95,width=17,rot=45)
    s.dim_v(cy+r,cy+ro,51,49,"10 ft MIN.",h=.85)
    s.dim_h(cx+r,cx+ro,31,28,"10 ft MIN.",h=.85)
    s.text("ACCESS DRIVEWAY",54,70.5,h=1.05,width=38)
    s.notes([
      "Access-turn diagram dimensions: 31 ft 7 in and 37 ft 8 in overall in both directions; 12 ft end offsets.",
      "Add 9 ft to drive for two-way traffic, more than 20 cars in a C zone, or more than 40 cars in an R or M zone."
    ],53,24,width=42,h=1.0,gap=.5)
    return s.save()


def bt401():
    s=Sheet("BT-401","Allowable Standard and Compact Parking Width Dimension",2,"06/01/1992")
    s.heading("Parking adjoining an access aisle",4,124)
    s.heading("Chart 1 | Standard cars",5,119,width=43,h=1.15)
    s.heading("Chart 2 | Compact cars",53,119,width=43,h=1.15)
    _table(s,["BASIC STALL\nWIDTH","ACCESS AISLE\nWIDTH"],
           [["8'-6\"","27'-4\""],["8'-8\"","26'-8\""],["9'-0\"","25'-4\""],["9'-4\"","24'-0\""]],5,114,[21,21],rowh=4.4,h=1.25,hh=7)
    _table(s,["BASIC STALL\nWIDTH","ACCESS AISLE\nWIDTH"],
           [["7'-6\"","25'-4\""],["7'-10\"","24'-0\""],["8'-2\"","22'-8\""],["8'-4\"","22'-0\""]],53,114,[21,21],rowh=4.4,h=1.25,hh=7)
    y=s.paragraph("Where standard and compact automobile spaces share an access aisle, Chart No. 1 shall govern the minimum access aisle width.",5,85,width=90,h=1.2)-2
    s.heading("Special requirements",5,y);y-=4
    s.heading("Driveway widths and locations",5,y,h=1.15);y-=3
    y=s.notes([
      "A. 10 ft minimum in all zones.",
      "B. 19 ft minimum when serving more than 40 cars in an R or M zone, or more than 20 cars in a C zone; alternatively, two 10-ft-minimum access driveways. Traffic Division approval for driveway location and size is required for every parking area or garage."
    ],5,y,width=90,h=1.1,gap=.8)-2
    s.heading("Driveway slopes and ramps | See BT-406",5,y,h=1.15);y-=3
    y=s.notes([
      "A. Maximum driveway or ramp slope: 20%.",
      "B. Maximum driveway or ramp cross slope: 10%.",
      "C. Maximum parking stall slope in any direction: 5%.",
      "D. Transition slopes are required when driveway or ramp slope exceeds 10%. Maximum gradient change is 10% in any 10-ft section, including the approach within the street right-of-way. For a driveway sloping up from the property line, the first 5 ft from the property line shall not exceed 10%."
    ],5,y,width=90,h=1.1,gap=.7)-2
    s.heading("Parking stall location",5,y,h=1.15);y-=3
    s.notes([
      "A. No stall shall require an automobile to back onto a major or secondary highway.",
      "B. No automobile may back from a lot onto a street unless the parking area or garage and its driveway serve no more than two dwelling units."
    ],5,y,width=90,h=1.1,gap=.8)
    return s.save()


def bt402():
    s=Sheet("BT-402","General Parking Standards",3,"06/01/1992")
    s.heading("General off-street parking standards",5,124,h=1.5)
    s.text("GENERAL PROVISIONS | PARKING SPACE DIMENSIONS | B.M.C. 31-1041",5,119,h=1.1,width=90)
    s.text("The following minimum parking space widths shall be provided:",5,114,h=1.2,width=90)
    _table(s,["USE","MINIMUM WIDTH"],[
      ["Residential","8'-6\""],["Retail and services commercial","9'-0\""],
      ["Banks and savings and loan institutions","9'-0\""],["Medical offices","9'-0\""],
      ["Industrial","8'-6\""],["Offices","8'-6\""]
    ],5,109,[68,22],rowh=4.5,h=1.2,hh=5)
    y=73
    y=s.notes([
      "The minimum width of parking spaces adjacent to walls, columns or other vertical obstructions shall be determined by standards established by the Public Works Director.",
      "Widths for uses not listed shall be determined by the Public Works Director. Every residential parking space shall maintain 7 ft of vertical clearance. Every commercial parking space shall maintain 8 ft 2 in of vertical clearance.",
      "Where banks, savings and loan institutions, and retail/service commercial uses are part of an office building or retail complex, the Public Works Director shall determine the number and location of spaces required to have a 9-ft minimum width.",
      "For industrial and office uses, excluding medical offices, banks/savings and loan institutions, and retail commercial uses, 45% of all spaces may be small-car spaces when clearly marked and approved by the Public Works Director. Small-car spaces shall be at least 7 ft 6 in wide.",
      "The Drachman Parking System, which discourages use of small-car spaces by large vehicles, may be used where possible.",
      "The Public Works Director may authorize minor deviations to accommodate safe vehicle ingress and egress.",
      "Use BT-403 Tables 1–5 to determine overall parking space dimensions and aisle width."
    ],5,y,width=90,h=1.22,gap=1.3)
    return s.save()


def bt403(sheet):
    s=Sheet("BT-403","Parking Bay Widths",sheet+3,"06/01/1992",number=sheet,total=5)
    if sheet<5:
        captions={1:"ONE-WAY TRAFFIC | DOUBLE-LOADED AISLES",2:"ONE-WAY TRAFFIC | SINGLE-LOADED AISLES",3:"TWO-WAY TRAFFIC | DOUBLE-LOADED AISLES",4:"TWO-WAY TRAFFIC | SINGLE-LOADED AISLES"}
        s.heading(f"Standard cars | Table {sheet}",5,123,h=1.5)
        s.text(captions[sheet],5,118.5,h=1.2,width=90)
        headers=["PARKING\nANGLE"]+[v+"\nSTALLS" for v in ["8'-6\"","8'-8\"","8'-10\"","9'-0\"","9'-2\"","9'-4\""]]
        _table(s,headers,parking_table_rows(sheet),5,114,[12]+[13]*6,rowh=3.5,h=1.25,hh=7)
        s.text("Values are parking bay widths. Select the table for the traffic direction and aisle loading.",5,16,h=.95,width=90)
        if sheet==3:s.issues.append("Published Table 3 cell at 65° / 9'-4 inch stalls reads 58'-5 inch; retained exactly pending City clarification.")
    else:
        s.heading("Compact cars | Table 5",5,123,h=1.5)
        s.text("STANDARD STALL WIDTH 7'-6\" | STANDARD STALL LENGTH 15'-0\"",5,118.5,h=1.2,width=90)
        headers=["PARKING\nANGLE","ONE-WAY\nDOUBLE-LOADED","ONE-WAY\nSINGLE-LOADED","TWO-WAY\nDOUBLE-LOADED","TWO-WAY\nSINGLE-LOADED"]
        _table(s,headers,parking_table_rows(5),5,113,[12,19.5,19.5,19.5,19.5],rowh=3.5,h=1.2,hh=8)
        s.text("Values are parking bay widths. The original table does not list a 77.5° row.",5,16,h=1.0,width=90)
        s.issues.extend(["Published Table 5 omits the 77.5° row; no interpolated row added.","Published one-way / single-loaded 32.5° value 25'-6 inch retained exactly."])
    return s.save()



def _stall(s,x,y,angle,compact=False):
    scale=1.45;overall=(15 if compact else 18)*scale
    length=(13 if compact else 16)*scale
    width=(8 if compact else 9)*scale
    clear=(6 if compact else 7)*scale
    a=lambda u,v:pt(x,y,angle,u,v)
    # Four painted stripe boundaries are explicit polylines, separate from text.
    for u in (0,.67*scale,width-scale,width-.33*scale):
        _rotpoly(s,x,y,angle,[(u,0),(u+.33*scale,0),(u+.33*scale,length),(u,length)],layer="C-DETAIL-MARKING")
    s.poly([a(0,0),a(width,overall)],layer="C-DETAIL-HIDDEN")
    s.poly([a(width,0),a(0,overall)],layer="C-DETAIL-HIDDEN")
    _dim(s,a(0,overall),a(width,overall),2.8,"STALL WIDTH",h=.92)
    _dim(s,a(scale,overall*.48),a(width-scale,overall*.48),0,
         ("6'-0\" CLEAR" if compact else "7'-0\" CLEAR"),h=.9)
    if angle:
        _dim(s,a(0,0),a(0,overall),4.1,"15 ft STALL" if compact else "18 ft STALL",h=.9)
        s.arc(x,y,4,0,90+angle,anno=True)
        s.text("PARKING ANGLE",x+5,y-2.3,h=.78,width=22)
        s.line((x-2,y),(a(width,0)[0]+8,y),layer="C-DETAIL-HIDDEN")
    else:
        _dim(s,a(width,0),a(width,overall),-7,"15 ft STALL" if compact else "18 ft STALL",h=.9)
        _dim(s,a(width,0),a(width,length),-3.4,"13 ft MIN." if compact else "16 ft MIN.",h=.9)


def bt404():
    s=Sheet("BT-404","Striping for Parking Stalls",9,"06/01/1992")
    s.heading("Standard parking stalls",5,124,h=1.5)
    _stall(s,14,89,-25,False)
    _stall(s,67,89,0,False)
    s.text("16 ft MIN. for 45° and above\n15 ft MIN. for less than 45°",38,98,h=.92,width=24)
    s.heading("Compact parking stalls",5,79,h=1.5)
    _stall(s,14,46,-25,True)
    _stall(s,67,46,0,True)
    s.text("13 ft MIN. for 45° and above\n12 ft MIN. for less than 45°",38,55,h=.92,width=24)
    s.heading("B.M.C. 31-1417",5,36,h=1.2)
    s.notes([
      "Parking spaces shall be double-striped. Clearly define access lanes, including directional arrows to guide internal movements.",
      "Standard-car striping shall be white. Small-car striping shall be yellow, or may be white if marked COMPACT or SMALL CAR.",
      "All painted stripes shall be 4 inches wide."
    ],5,32,width=90,h=1.2,gap=1)
    s.issues.append("Clear dimensions 7 ft / 6 ft are between the inner stripes, not overall parking stall widths.")
    return s.save()


def _column_pair(s,x,y,angle,side=False):
    # Two adjacent 18-by-9-foot stalls, at a presentation scale of 1.05.
    sc=1.05;w=18*sc;h=9*sc
    a=lambda u,v:pt(x,y,angle,w-u if side else u,v)
    for j in range(2):
        s.poly([a(0,j*h),a(w,j*h),a(w,(j+1)*h),a(0,(j+1)*h)],closed=True)
    s.line(a(0,-3),a(0,2*h+3))
    # Restriction along the dividing stall line: 4-ft offset and 8-ft length.
    segments=[(4*sc,14*sc)] if side else [(4*sc,8*sc),(16*sc,2*sc)]
    for start,length in segments:
        poly=[a(start,h-.65),a(start+length,h-.65),a(start+length,h+.65),a(start,h+.65)]
        s.poly(poly,closed=True)
        for k in range(int(length/.8)):
            u=start+k*.8
            if u+1.2<=start+length:s.line(a(u,h-.65),a(u+1.2,h+.65),layer="C-DETAIL-HIDDEN")
    _dim(s,a(0,0),a(w,0),-3,"18 ft",h=.95)
    _dim(s,a(w,0),a(w,h),-3,"9 ft",h=.95)
    _dim(s,a(0,h),a(4*sc,h),2.5,"4 ft",h=.75)
    _dim(s,a(4*sc,h),a(12*sc,h),2.5,"8 ft",h=.75)


def bt405():
    s=Sheet("BT-405","Column Placement with Angle Parking",10,"06/01/1992")
    s.heading("Parking angles below 65°",5,124,h=1.4)
    _column_pair(s,10,96,-25)
    _column_pair(s,61,89,25,True)
    s.text("Orientation A",7,84,h=1.05,width=35)
    s.text("Orientation B",56,84,h=1.05,width=35)
    s.heading("Parking angles 65°–75°",5,75,h=1.4)
    _column_pair(s,23,47,-12)
    s.notes([
      "Angles greater than 75° shall use the 90° standard.",
      "See BT-400 for the 90° obstruction-adjoining-stalls detail."
    ],59,65,width=36,h=1.2,gap=1.5)
    s.heading("Notes",5,33,h=1.3)
    s.notes([
      "1. No columns shall be placed in cross-hatched areas.",
      "2. No columns shall be placed to the rear of any portion of any space."
    ],5,29,width=90,h=1.3,gap=1.5)
    return s.save()


def _profile(s,x,y,above=True):
    # Smooth schematic profiles; source station dimensions are annotations.
    # Separate kerb/gutter geometry and the top-of-curb datum.
    s.poly([(x,y),(x+9,y+1),(x+9,y+6),(x+12,y+6)])
    s.poly([(x,y-1.8),(x+10.4,y-1),(x+10.4,y+4.8),(x+12,y+4.8)])
    s.dash((x+9,y+6),(x+85,y+6),dash=2,gap=.8,layer="C-DETAIL-HIDDEN")
    if above:
        pts=[(x+12,y+6)]
        # Sampling represents the NTS source vertical curves as editable polylines.
        for i in range(1,19):
            t=i/18;pts.append((x+12+24*t,y+6+4*t*t))
        pts.extend([(x+59,y+19)])
        for i in range(1,19):
            t=i/18;pts.append((x+59+16*t,y+19+5*(2*t-t*t)))
        pts.append((x+87,y+24))
        s.poly(pts)
        s.text("GARAGE FLOOR LEVEL",x+62,y+28.7,h=.92,width=28)
        s.text("20%",x+44,y+16,h=1.2,width=12,rot=25)
        s.dim_h(x+9,x+75,y+25,y+32,"GARAGE SETBACK: 16.5 ft MIN. FROM CURB FACE",h=.95)
        for a,b,lab in [(x+12,x+36,"5 ft VERTICAL CURVE"),(x+36,x+59,"DISTANCE A"),(x+59,x+75,"6 ft VERTICAL CURVE")]:
            s.dim_h(a,b,y+22,y+26,lab,h=.74)
        s.text("MAX. RISE: 1.26 ft + 0.24 ft\nSee Table, Case 1",x+69,y+14,h=.85,width=23)
        s.dim_h(x+9,x+23,y+6,y+10,"5 ft MIN.",h=.8)
    else:
        pts=[(x+12,y+20),(x+26,y+20.6)]
        for i in range(1,19):
            t=i/18;pts.append((x+26+22*t,y+20.6-6*t*t))
        pts.extend([(x+69,y+4)])
        for i in range(1,13):
            t=i/12;pts.append((x+69+9*t,y+4-2*(2*t-t*t)))
        pts.append((x+87,y+2))
        s.poly(pts)
        # Separate below-street curb stem and sidewalk lead-in.
        s.poly([(x+9,y+6),(x+9,y+19.4),(x+12,y+20)])
        s.text("GARAGE FLOOR LEVEL",x+63,y-1,h=.9,width=29)
        s.text("20%",x+54,y+11,h=1.2,width=12,rot=-27)
        s.dim_h(x+9,x+78,y+25,y+31,"GARAGE SETBACK: 20.5 ft MIN. FROM CURB FACE",h=.95)
        for a,b,lab in [(x+26,x+48,"6 ft VERTICAL CURVE"),(x+48,x+69,"DISTANCE B"),(x+69,x+78,"2 ft V.C.")]:
            s.dim_h(a,b,y+22,y+26,lab,h=.72)
        s.text("MAX. FALL: 0.38 ft + 0.28 ft\nSee Table, Case 2",x+63,y+16,h=.82,width=29)
    s.text("TOP OF CURB (TC) DATUM",x+26,y+5,h=.8,width=31)
    s.text("SIDEWALK SLOPE: 1/4 in PER 1 ft",x+11,y+2,h=.8,width=35)


def _small_profile(s,x,y,above):
    w=41
    if above:
        s.dash((x,y+7),(x+w,y+7),dash=1,gap=.6,layer="C-DETAIL-HIDDEN")
        s.poly([(x,y+3),(x+4,y+3.5),(x+4,y+7),(x+9,y+7.6)])
        pts=[(x+9,y+7.6)]
        for i in range(1,14):
            t=i/13;pts.append((x+9+10*t,y+7.6+3*t*t))
        pts.append((x+29,y+17))
        for i in range(1,14):
            t=i/13;pts.append((x+29+7*t,y+17+2*(2*t-t*t)))
        pts.append((x+41,y+19));s.poly(pts)
        s.text("20%",x+23,y+15,h=.9,width=7,rot=30)
        s.dim_h(x+4,x+36,y+20,y+24,"16.5 ft MIN. SETBACK",h=.85)
        for xa,xb,label in [(x+9,x+19,"5 ft V.C."),(x+19,x+29,"A"),(x+29,x+36,"6 ft V.C.")]:
            s.dim_h(xa,xb,y+19,y+21,label,h=.65)
        s.text("GARAGE",x+34,y+17,h=.72,width=10)
        s.text("MAX. RISE: 1.26 ft + 0.24 ft",x+6,y+3,h=.82,width=38)
        s.text("Offsets: 0.16, 0.55, 0.45, 0.60 ft",x+1,y,h=.75,width=42)
        s.text("TC DATUM",x+29,y+8.7,h=.65,width=12)
    else:
        # Datum is the top of curb: the sidewalk starts just above it and
        # the garage is below it. Do not reuse the above-street datum.
        s.dash((x+4,y+16.7),(x+w,y+16.7),dash=1,gap=.6,layer="C-DETAIL-HIDDEN")
        s.poly([(x,y+12.4),(x+4,y+12.8),(x+4,y+16.7),(x+11,y+17.5),(x+17,y+17.8)])
        pts=[(x+17,y+17.8)]
        for i in range(1,14):
            t=i/13;pts.append((x+17+8*t,y+17.8-4*t*t))
        pts.append((x+31,y+7))
        for i in range(1,14):
            t=i/13;pts.append((x+31+5*t,y+7-2*(2*t-t*t)))
        pts.append((x+41,y+5));s.poly(pts)
        s.text("20%",x+27,y+12.8,h=.9,width=7,rot=-45)
        s.dim_h(x+4,x+36,y+21,y+24,"20.5 ft MIN. SETBACK",h=.85)
        for xa,xb,label in [(x+17,x+25,"6 ft V.C."),(x+25,x+31,"B"),(x+31,x+36,"2 ft V.C.")]:
            s.dim_h(xa,xb,y+19,y+21,label,h=.65)
        s.text("TC DATUM",x+4,y+15.6,h=.65,width=12)
        s.text("GARAGE",x+33,y+3,h=.72,width=10)
        s.text("MAX. FALL: 0.38 ft + 0.28 ft",x+6,y,h=.82,width=37)
        s.text("Offsets: 0.11, 0.54, 0.20, 0.12 ft",x+1,y-2.5,h=.75,width=42)


def bt406():
    s=Sheet("BT-406","Driveway Transitions",11,"06/01/1992")
    s.heading("Case 1 | Garage above street",5,124,h=1.1,width=43)
    s.heading("Case 2 | Garage below street",52,124,h=1.1,width=44)
    _small_profile(s,5,94,True)
    _small_profile(s,52,94,False)
    s.text("Street: 11.5 ft; grade ±0.3 ft MAX. Curb: 0.67 ft MAX. Sidewalk: 1/4 in per 1 ft.",5,89,h=.86,width=90)
    s.text("Case 1: curb lead-in 5 ft MIN.; half-curve 2.5 ft; garage level end 3 ft.",5,86.8,h=.8,width=90)
    s.text("Case 2: sidewalk 5 ft MIN.; curve lead-in 11.5 ft MIN.; half-curve 3 ft; garage level end 1 ft.",5,84.8,h=.8,width=90)
    headers=["MIN. SETBACK\n(ft)","DISTANCE\nA","RISE ABOVE\nTOP OF CURB"]
    _table(s,headers,transition_table_rows(1),5,83,[14,10,19],rowh=1.9,h=.91,hh=5.2)
    headers=["MIN. SETBACK\n(ft)","DISTANCE\nB","FALL BELOW\nTOP OF CURB"]
    _table(s,headers,transition_table_rows(2),52,83,[14,10,19],rowh=1.9,h=.91,hh=5.2)
    s.heading("Notes",5,42,h=1.1)
    s.notes([
      "1. Distances and vertical curves shown are the minimum which can be used with a minimum tangent slope of 20% without causing cars to drag on paved surfaces.",
      "2. Carry the sidewalk slope of 1/4 inch per foot from the curb to the beginning of the vertical curve for both cases.",
      "3. If the back of the existing sidewalk is more than 5 ft from curb face in Case 1, or 11.5 ft in Case 2, start the vertical curve at the back of existing sidewalk. Increase minimum garage setback accordingly for the desired rise or fall.",
      "4. Where existing conditions make this profile inapplicable, submit a proposed driveway plan and profile at 1 inch = 2 feet to the Traffic Engineer for approval.",
      "5. Nonconforming driveways require a special permit. Submit the request to the Traffic Engineer for checking and approval."
    ],5,39,width=90,h=.97,gap=.55)
    s.issues.append("Source note 1 literally calls the 20% tangent slope a minimum; BT-401 separately states a 20% maximum driveway/ramp slope. Original wording preserved.")
    return s.save()


def bt407():
    s=Sheet("BT-407","Alley-Driveway Intersection Cutoff",12,"06/01/1992")
    s.heading("Cutoff for combinations of alley and driveway width",5,124,h=1.35)
    left=12;start=44;step=5;top=107;dy=4
    s.line((left,42),(left,116))
    s.line((left,top),(start,top))
    s.text("DRIVEWAY",15,97,h=1.5,width=27)
    s.dim_h(left,start,top,115,"10 ft",h=1.1)
    for i in range(4):s.dim_h(start+i*step,start+(i+1)*step,top,115,"1 ft",h=.9)
    for i in range(5):s.line((start+i*step,top+4),(start+i*step,top-12*dy))
    for i,aw in enumerate(range(27,14,-1)):
        yy=top-i*dy
        xx=start+(27-aw)/3*step
        s.line((xx,yy),(91,yy))
        s.text(f"{aw} ft",92,yy,h=1.05,width=7,align="middle")
    s.line((start,top),(start+4*step,top-12*dy),layer="C-DETAIL-MARKING")
    s.line((8,24),(94,24))
    s.text("ALLEY",43,31,h=1.5,width=30,align="center")
    s.dim_v(24,top-12*dy,64,83,"ALLEY WIDTH",h=1.1)
    s.leader([(start+2.2*step,top-6.6*dy),(30,63),(14,63)],"REQUIRED CUTOFF",14,66,width=29,h=1.1)
    s.paragraph("Read the diagonal cutoff line for the alley width shown. The diagram supplies the relationship between alley width and driveway width.",5,18,width=90,h=1.05)
    return s.save()


def bt452():
    s=Sheet("BT-452","Residential Driveway Access Guidelines",26,"REV. 1 | 08/14/2006")
    s.heading("Proposed dwelling addition | Garage access",5,124,h=1.3)
    s.dash((12,22),(12,117),dash=2,gap=.6)
    s.dash((91,22),(91,117),dash=2,gap=.6)
    s.dash((6,113),(96,113),dash=2,gap=.6)
    s.dash((6,24),(96,24),dash=2,gap=.6)
    for x in (12,91):
        for y in (24,113):s.circle(x,y,.65)
    # Garage 19 ft square with 16-ft opening; presentation scale 1.5.
    gx,gy,sc=58,79,1.5;gw=28.5
    s.poly([(gx,gy),(gx,gy+gw),(gx+gw,gy+gw),(gx+gw,gy),(gx+26.25,gy)])
    s.line((gx,gy),(gx+2.25,gy))
    s.poly([(gx-1,gy),(gx-1,gy+gw+1),(gx+gw+1,gy+gw+1),(gx+gw+1,gy)])
    s.dim_h(gx,gx+gw,gy+gw,gy+gw-5,"19 ft",h=1.1)
    s.dim_v(gy,gy+gw,gx,gx+4,"19 ft",h=1.1)
    s.dim_h(gx+2.25,gx+26.25,gy,gy-3,"16 ft GARAGE DOOR",h=1.0)
    s.dim_h(gx+gw,91,gy+gw,gy+gw+3,"3 ft",h=.9)
    # Dwelling footprint and diagonal addition limit.
    s.poly([(22,28),(76,28),(76,45),(57,68),(40,68),(40,77),(22,77)],closed=True)
    s.poly([(23,29),(75,29),(75,44.7),(56.5,67),(39,67),(39,76),(23,76)],closed=True)
    s.line((gx,gy),(gx,64))
    s.line((gx,64),(76,41))
    s.line((76,41),(76,24))
    s.line((40,68),(40,45))
    s.line((40,45),(76,45))
    s.text("DWELLING",26,40,h=1.6,width=47)
    s.text("PROPOSED\nADDITION",40,62,h=1.35,width=26)
    s.text("AUTO BACKUP\nSPACE",65,71,h=1.15,width=23)
    s.text("DRIVEWAY",84,48,h=1.3,width=25,align="middle",rot=90)
    s.text("STREET",49,18.5,h=1.5,width=40,align="center")
    s.dim_h(76,91,30,33,"10 ft MIN.",h=.9)
    s.dim_v(64,gy,gx,54,"10 ft MIN.",h=.9)
    # Two legs establish the 7:10 limit at the proposed addition.
    s.dash((66,54),(76,54),dash=.7,gap=.5,anno=True)
    s.dash((76,54),(76,41),dash=.7,gap=.5,anno=True)
    s.text("7 ft",70,56,h=.85,width=10,align="center")
    s.text("10 ft",78,48,h=.85,width=10)
    s.text("7:10 RATIO",78,59,h=.9,width=16)
    s.leader([(65,55),(48,83),(17,83)],"CONSTRUCTION SHALL NOT\nEXTEND BEYOND THIS LINE",17,88,width=38,h=1.05)
    s.text("PROPERTY LINE",8,58,h=.8,width=30,align="middle",rot=90)
    s.issues.append("Source BT-452 revision date is 08/14/2006; source approval signature/date are blank. No approval recreated.")
    return s.save()



def build():
    """Return all 13 independent editable source-sheet DXF paths."""
    result=[bt400(),bt401(),bt402()]
    result.extend(bt403(i) for i in range(1,6))
    result.extend([bt404(),bt405(),bt406(),bt407(),bt452()])
    return result


if __name__ == "__main__":
    paths=build()
    for path in paths:
        print(path)
        print(render(path))
