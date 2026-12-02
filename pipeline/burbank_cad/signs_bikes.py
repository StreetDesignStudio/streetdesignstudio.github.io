"""Clean CAD rebuilds of the Burbank signing and bicycle details.

Geometry is owned by each sheet's single geometry block. All words, section
labels, dimensions, keynote circles and leaders remain independent MTEXT / line
annotations in model space. Sign symbols are copied from the site's sourced
FHWA sign paths; bicycle symbols use the site's Caltrans A24 source contours.
"""
from __future__ import annotations

import hashlib
import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

try:
    from .common import Sheet, ROOT, render
except ImportError:
    from common import Sheet, ROOT, render


DATE = '11/14/2019'


def rounded_rect(s, x, y, w, h, r=.35, inset=False):
    s.line((x+r,y),(x+w-r,y))
    s.line((x+r,y+h),(x+w-r,y+h))
    s.line((x,y+r),(x,y+h-r))
    s.line((x+w,y+r),(x+w,y+h-r))
    for cx,cy,start,end in [(x+r,y+r,180,270),(x+w-r,y+r,270,360),
                             (x+w-r,y+h-r,0,90),(x+r,y+h-r,90,180)]:
        s.arc(cx,cy,r,start,end)


def source_sign(s, name, cx, cy, height):
    """Copy identifiable FHWA symbol contours, omitting PDF overlay artefacts.

    In the source SVG the first paths contain the actual sign face. Later tiny
    rectangles are artefacts of the publisher PDF import and are not sign art.
    The native SVG coordinates are y-up before its display-only matrix; the CAD
    transformation therefore uses those source coordinates without distortion.
    """
    from svgpathtools import parse_path
    p = ROOT/'public/signs'/f'{name}.svg'
    root = ET.fromstring(p.read_text())
    vb = [float(v) for v in root.get('viewBox').split()]
    factor = height/vb[3]
    paths = root.findall('{http://www.w3.org/2000/svg}path')
    if name == 'W12-1':
        selected = [0, 2, 3, 4, 5, 6, 7]
        filled = {4,5,6,7}
    elif name == 'R4-7':
        selected = [0,2,3,4,5]
        filled = {3,4,5}
    else:
        raise ValueError(name)
    for index in selected:
        path = parse_path(paths[index].get('d'))
        for subpath in path.continuous_subpaths():
            pts=[]
            for seg in subpath:
                count = 1 if seg.__class__.__name__ == 'Line' else max(8, int(seg.length()/12))
                for k in range(count):
                    z=seg.point(k/count)
                    pts.append((cx+(z.real-vb[2]/2)*factor, cy+(z.imag-vb[3]/2)*factor))
            if len(subpath):
                z=subpath[-1].end
                pts.append((cx+(z.real-vb[2]/2)*factor, cy+(z.imag-vb[3]/2)*factor))
            if len(pts)>2:
                s.poly(pts,closed=True,layer='C-DETAIL-MARKING')
                if index in filled:
                    # Concave symbol fills use native hatch loops, not triangle
                    # fans which could spill outside the original contour.
                    h=s.geom.add_hatch(color=7,dxfattribs={'layer':'C-DETAIL-MARKING'})
                    h.paths.add_polyline_path(pts,is_closed=True)
    source_rec=next(r for r in json.loads((ROOT/'data/signs/shs.json').read_text()) if r.get('code')==name)
    source=f"{source_rec['source']}; {name}; sheet {source_rec['page_label']}; PDF page {source_rec['pdf_page']}; public/signs/{name}.svg"
    if source not in s.symbol_sources:s.symbol_sources.append(source)
    if not hasattr(s,'sign_provenance'):s.sign_provenance=[]
    s.sign_provenance.append({
        'designation':name,'source':source_rec['source'],'page_label':source_rec['page_label'],
        'pdf_page':source_rec['pdf_page'],
        'source_url':'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/2024_SHS_Releases_1-4-Regulatory_Warning_TTC_School_Signs.pdf',
        'source_svg':f'public/signs/{name}.svg','svg_sha256':hashlib.sha256(p.read_bytes()).hexdigest(),
        'contour_path_indices_zero_based':selected,'solid_path_indices_zero_based':sorted(filled),
        'method':'Publisher source contours, uniformly scaled; SVG display y-flip omitted for native CAD y-up coordinates. Curves sampled at a maximum source step of 12 SVG units, with at least 8 steps per curve. No freehand traffic arrows.'})


def concrete(s, boundary, spacing=2.8):
    """Sparse clipped hatch, kept in the geometry block."""
    s.poly(boundary,closed=True)
    h=s.geom.add_hatch(color=7,dxfattribs={'layer':'C-DETAIL-HIDDEN'})
    h.set_pattern_fill('ANSI31',color=7,scale=spacing)
    h.paths.add_polyline_path(boundary,is_closed=True)
    # Keep the exact clipped pattern as native LINE geometry. R2000 readers
    # disagree about ANSI31 pattern-angle units; explicit segments preserve the
    # reviewed spacing and direction through both independent DWG readers.
    from ezdxf.render.hatching import hatch_entity
    segments=list(hatch_entity(h,jiggle_origin=False))
    s.geom.delete_entity(h)
    for a,b in segments:
        s.line(a,b,layer='C-DETAIL-HIDDEN')


def save_sheet(s):
    path=s.save()
    if getattr(s,'sign_provenance',None):
        record_path=ROOT/'data/cad/burbank'/f'{path.stem}.json'
        record=json.loads(record_path.read_text())
        record['source_symbol_provenance']=s.sign_provenance
        record_path.write_text(json.dumps(record,indent=2)+'\n')
    return path


def post_detail(s, median=False):
    x=43.0; ground=48.0
    # Post / sleeve are deliberately distinct closed linework, matching the
    # source's schematic elevation and 2-foot sleeve dimension.
    s.rect(x-.62,ground-8,1.24,69 if median else 66)
    s.rect(x-.86,ground-10,1.72,12)
    s.circle(x,ground+1.35,.22)
    s.poly([(x+1.0,ground-4.0),(x+1.8,ground-5.2),(x+1.0,ground-5.2),
            (x+1.8,ground-6.4)],layer='C-DETAIL-HIDDEN')
    if median:
        # Both edges of the raised median are shown; the post's location and
        # the repeated 6-inch sign-edge clearance remain explicit dimensions.
        concrete(s,[(16,43.8),(23,44.2),(23.8,48),(62,48),(62.8,44.2),
                    (70,43.8),(70,40.4),(58,40.4),(58,44.8),(27,44.8),(27,40.4),(16,40.4)])
        s.dash((7,43.8),(16,43.8),dash=2,gap=.7)
        s.dash((70,43.8),(79,43.8),dash=2,gap=.7)
        s.dash((7,40.4),(16,40.4),dash=2,gap=.7)
        s.dash((70,40.4),(79,40.4),dash=2,gap=.7)
    else:
        concrete(s,[(23,48),(63,48),(64,44.2),(71,43.7),(71,40.4),
                    (59,40.4),(59,44.6),(23,44.6)])
        s.dash((71,43.7),(80,43.7),dash=2,gap=.7)
        s.dash((71,40.4),(80,40.4),dash=2,gap=.7)
    # Existing asphalt break at the free end.
    s.poly([(80,45),(79.3,43.7),(80.7,42.5),(79.3,41.3),(80.7,40),(80,38.8)])
    return x,ground


def build_sign_post():
    s=Sheet('BT-412-1','SIGN POST',16,DATE)
    s.heading('STANDARD SIGN POST ELEVATION',4,124,h=1.5)
    x,g=post_detail(s)
    rounded_rect(s,x-6.2,90,12.4,15.8,.65)
    rounded_rect(s,x-5.75,90.45,11.5,14.9,.35)
    for yy in [91.4,104.4]:s.circle(x,yy,.24)
    s.dim_v(g,90,x-6.2,11,"7' MINIMUM",h=1.2)
    s.dim_h(x+6.2,63,90,113,'6" MIN.',h=1.15)
    s.line((63,g),(63,90),anno=True)
    s.dim_h(23,x-.62,g,59,'36" MIN.',h=1.1)
    s.dim_v(g,g+2,x-.86,36,'4"',h=1.05)
    s.dim_v(g-10,g+2,x-.86,32,"2'",h=1.05)
    s.leader([(x,104.4),(63,108),(68,108)],'SECURE SIGN WITH\nDRIVE RIVET',68,110,width=26,h=1.15)
    s.leader([(x,91.4),(62,106),(67,106)])
    s.leader([(x+.62,79),(64,86),(68,86)],'2" x 2" SQUARE POST\n(12 GAGE)',68,88,width=25,h=1.15)
    s.leader([(x,g+1.35),(60,68),(68,68)],'3/8" HOLES. INSERT SIGN\nPOST AND FASTEN\nWITH RIVETS.',68,70,width=25,h=1.1)
    s.leader([(23,g),(20,39),(8,39)],'EX. EDGE OF\nSIDEWALK',8,37,width=23,h=1.1)
    s.leader([(64,45.8),(70,54),(76,54)],'EX. CONCRETE\nCURB AND GUTTER',73,58,width=23,h=1.0)
    s.leader([(76,43.7),(80,39),(85,39)],'EX. ASPHALT\nPAVING',79,36,width=18,h=1.0)
    s.leader([(x+.86,39),(54,30),(61,30)],'2-1/4" x 2-1/4" SQUARE\nHEAVY-DUTY GALVANIZED\nANCHOR SLEEVE\n(TELESPAR OR EQUAL)',61,32,width=34,h=1.1)
    s.heading('SIGN MATERIAL',4,23,h=1.25)
    s.paragraph('ALL REGULATORY AND WARNING SIGNS SHALL BE MINIMUM 0.063 INCH WITH 3M HIGH INTENSITY PRISMATIC SHEETING (SERIES #3930) WITH 3M PREMIUM PROTECTIVE OVERLAY FILM (SERIES #1160).',4,20.2,width=91,h=1.13)
    s.issues.append('Original title block identifies BT-412-1. The current City index label says BT-412-2 while retaining the BT-412-1 PDF filename. This reconstruction follows the actual source sheet.')
    return save_sheet(s)


def build_median_post():
    s=Sheet('BT-413-1','SIGN AND POST IN MEDIAN',17,DATE)
    s.heading('MEDIAN SIGN ELEVATION',4,124,h=1.5)
    x,g=post_detail(s,median=True)
    source_sign(s,'W12-1',x,100,18.0)
    s.poly([(x,72),(x+8.5,80.5),(x,89),(x-8.5,80.5)],closed=True)
    for yy in [91.6,108.1,73.5,87.5]:s.circle(x,yy,.20)
    s.dim_v(g,91,x,9,"7' MINIMUM",h=1.15)
    s.dim_v(g,72,x,16,"4'",h=1.15)
    s.dim_h(23.8,34.0,100,114,'6" MIN.',h=1.08)
    s.dim_h(23.8,34.5,80.5,83.2,'6" MIN.',h=1.08)
    s.line((23.8,g),(23.8,100),anno=True)
    s.dim_v(g,g+2,x-.86,36,'4"',h=1.05)
    s.dim_v(g-10,g+2,x-.86,32,"2'",h=1.05)
    s.leader([(x,108.1),(57,119),(62,119)],'SECURE SIGN WITH DRIVE RIVET',62,121,width=33,h=1.05)
    s.leader([(51,101),(58,111),(63,111)],'INSTALL W12-1 (24" x 24")\nOR R4-7 (24" x 30")*',63,113,width=32,h=1.08)
    s.leader([(x+.62,90),(56,98),(62,98)],'2" x 2" SQUARE POST\n(12 GAGE)',62,100,width=31,h=1.05)
    s.leader([(50,80),(58,86),(62,86)],'INSTALL OM1-3 YELLOW\nOBJECT MARKER (24" x 24")*',62,88,width=32,h=1.05)
    s.leader([(x,g+1.35),(57,65),(63,65)],'3/8" HOLES. INSERT SIGN POST\nAND FASTEN WITH RIVETS.',63,68,width=32,h=1.03)
    s.leader([(53,g),(63,58),(68,58)],'EXIST. CONCRETE\nOR ASPHALT PAVING',68,61,width=26,h=1.02)
    s.leader([(63,45),(73,52),(79,52)],'EX. CONCRETE CURB\nAND GUTTER',75,55,width=21,h=.98)
    s.leader([(77,43.7),(82,43),(85,43)],'EX. ASPHALT\nPAVING',81,40,width=15,h=.98)
    s.leader([(x+.86,39),(54,30),(61,30)],'2-1/4" x 2-1/4" SQUARE HEAVY-DUTY\nGALVANIZED ANCHOR SLEEVE\n(TELESPAR OR EQUAL)',61,33,width=35,h=1.02)
    # The alternative is placed in an independent visual box without interfering
    # with the elevation's leaders. Its dimensions are given in the callout.
    source_sign(s,'R4-7',81,77.2,8.6)
    s.text('R4-7 ALTERNATIVE',81,71.5,h=.85,width=24,align='center')
    s.heading('NOTES',4,25,h=1.25)
    s.notes(['* IF MEDIAN WIDTH IS LESS THAN 3 FEET, USE R4-7 (18" x 24") SIGN AND OM3-L OBJECT MARKER.',
             'ALL REGULATORY AND WARNING SIGNS SHALL BE MINIMUM 0.063 INCH THICK AND HAVE 3M HIGH INTENSITY PRISMATIC SHEETING (SERIES #3930) WITH 3M PREMIUM PROTECTIVE OVERLAY FILM (SERIES #1160).'],4,22.1,width=91,h=1.06,gap=1)
    return save_sheet(s)


def octagon(x,y,size):
    a=size/3
    return [(x+a,y),(x+2*a,y),(x+size,y+a),(x+size,y+2*a),
            (x+2*a,y+size),(x+a,y+size),(x,y+2*a),(x,y+a)]


def twisted(s,x1,y1,x2,y2,amplitude=.23,turns=6):
    dx,dy=x2-x1,y2-y1;length=math.hypot(dx,dy)
    ux,uy=dx/length,dy/length
    ends=[]
    for phase in (0,math.pi):
        pts=[]
        for k in range(turns*16+1):
            t=k/(turns*16);off=amplitude*math.cos(t*turns*2*math.pi+phase)
            pts.append((x1+dx*t-uy*off,y1+dy*t+ux*off))
        s.poly(pts)
        ends.append((pts[0],pts[-1]))
    return ends


def electrical_arrow(s,point,direction,size=.30):
    """Small open conductor-direction cue, kept with annotations."""
    dx,dy=direction;length=math.hypot(dx,dy);ux,uy=dx/length,dy/length
    x,y=point
    s.poly([(x-ux*size-uy*size*.65,y-uy*size+ux*size*.65),(x,y),
            (x-ux*size+uy*size*.65,y-uy*size-ux*size*.65)],anno=True)


def detector_coil(s,cx,cy,kind,mirror=1):
    """Continuous source winding paths; returns the two conductor ends.

    The case-2 diagonal loop has four turns in each half (eight conductors in
    section B-B). The plain circular loop has three turns (section C-C).
    """
    pts=[]
    if kind=='octagon':
        for k in range(4):
            r=4-k*.5
            verts=[(r/3,-r),(-r/3,-r),(-r,-r/3),(-r,r/3),
                   (-r/3,r),(r/3,r),(r,r/3),(r,-r/3)]
            pts.extend((cx+mirror*x,cy+y) for x,y in verts)
            electrical_arrow(s,(cx-mirror*r,cy),(0,1))
            electrical_arrow(s,(cx+mirror*r,cy),(0,-1))
    elif kind=='circle':
        for k in range(3):
            r=4-k*.5
            for j in range(68):
                a=math.radians(-55-j*335/67)
                pts.append((cx+r*math.cos(a),cy+r*math.sin(a)))
            for angle in [45,225]:
                a=math.radians(angle)
                electrical_arrow(s,(cx+r*math.cos(a),cy+r*math.sin(a)),(math.sin(a),-math.cos(a)))
    elif kind=='quadrupole':
        for k in range(4):
            r=4-k*.48
            for j in range(37):
                a=math.radians(222-180*j/36)
                pts.append((cx+r*math.cos(a),cy+r*math.sin(a)))
            for j in range(37):
                a=math.radians(228+180*j/36)
                pts.append((cx+r*math.cos(a),cy+r*math.sin(a)))
            for angle,clockwise in [(135,True),(315,False)]:
                a=math.radians(angle);d=(math.sin(a),-math.cos(a))
                if not clockwise:d=(-d[0],-d[1])
                electrical_arrow(s,(cx+r*math.cos(a),cy+r*math.sin(a)),d)
        # The eighth diagonal is the inner-turn lead returning to the lower
        # left, matching the source's eight-conductor B-B section.
        pts.append((cx-2.45,cy-3.50))
    else:raise ValueError(kind)
    s.poly(pts)
    return pts[0],pts[-1]


def winding_pair(s,left,cy,bicycle):
    x1=left+9; x2=left+28; center=left+18.5
    for j,cx in enumerate((x1,x2)):
        coil_ends=detector_coil(s,cx,cy,'octagon' if bicycle else ('circle' if j==0 else 'quadrupole'),mirror=1 if j==0 else -1)
        # Lead pair following the source's V-shaped route to the pullbox.
        endx=center+(-.7 if j==0 else .7)
        startx=cx+(1.8 if j==0 else -1.8)
        ends=twisted(s,startx,cy-5.1,endx,cy-11,turns=5)
        for coil,(begin,end) in zip(coil_ends,ends):
            s.line(coil,begin)
            s.line(end,(end[0],cy-14))
    s.text('1 2 3 4',center,cy-15.1,h=.85,width=10,align='center')
    s.text('TO PULLBOX',center,cy-17,h=.82,width=18,align='center')


def small_section(s,x,y,label,wires,wide=False):
    width=4.5 if wide else 3.2;depth=10.2
    concrete(s,[(x,y),(x+width,y),(x+width,y+depth-.4),
                (x+width*.5,y+depth-.6),(x,y+depth-.4)],spacing=2.0)
    s.line((x,y),(x,y+depth+.4));s.line((x+width,y),(x+width,y+depth+.4))
    s.line((x-1,y+depth+.4),(x,y+depth+.4))
    s.line((x+width,y+depth+.4),(x+width+1,y+depth+.4))
    rr=.48
    if wires==8:
        for xx in [x+width/2-.58,x+width/2+.58]:
            for k in range(4):
                s.circle(xx,y+.75+k*1.2,rr);s.circle(xx,y+.75+k*1.2,.23)
    else:
        for k in range(wires):
            s.circle(x+width/2,y+.75+k*1.2,rr);s.circle(x+width/2,y+.75+k*1.2,.23)
    s.text('SECTION '+label,x+width/2,y-1.8,h=.95,width=15,align='center')
    s.dim_h(x,x+width,y+depth,y+depth+1.6,'NOTE 4' if wide else 'NOTE 3',h=.82)


def build_detector():
    s=Sheet('BT-415-1','BICYCLE DETECTOR',20,DATE)
    s.heading('CASE 1 | BICYCLE LANES',5,124,h=1.35,width=43)
    s.heading('CASE 2 | VEHICLE LANES',54,124,h=1.35,width=43)
    winding_pair(s,5,113,True)
    winding_pair(s,54,113,False)
    s.text('WINDING DETAILS',50,94,h=1.02,width=30,align='center')
    s.text('TWIST CLOCKWISE, AT LEAST 2 TURNS PER FOOT (TYP.)',50,91.7,h=.98,width=88,align='center')
    # Bicycle layout: 3-foot octagons, 3-foot spacing, 1 foot to stopline.
    x0,y0,k=11,67,2.65
    s.poly(octagon(x0,y0,3*k),closed=True)
    s.poly(octagon(x0+6*k,y0,3*k),closed=True)
    stop=x0+10*k;gutter=y0-3*k
    s.line((stop,gutter),(stop,y0+5*k))
    s.line((8,gutter),(43,gutter))
    s.line((8,gutter-1.5),(43,gutter-1.5))
    s.line((8,gutter-2),(43,gutter-2))
    meet=(x0+4.5*k,gutter+4)
    s.poly([(x0+1.5*k,y0),meet,(meet[0],gutter-4)])
    s.line((x0+7.5*k,y0),meet)
    s.rect(meet[0]-1,gutter-4,2,1)
    s.rect(meet[0]-.8,gutter-.45,1.6,.9)
    for a,b,label in [(0,3,"3'"),(3,6,"3'"),(6,9,"3'"),(9,10,"1'")]:
        s.dim_h(x0+a*k,x0+b*k,y0+3*k,y0+4*k,label,h=.92)
    for a,b in [(0,1),(1,2),(2,3),(6,7),(7,8),(8,9),(9,10)]:
        s.dim_h(x0+a*k,x0+b*k,y0+3*k,y0+3.1*k,"1'",h=.77)
    for a,b in [(0,1),(1,2),(2,3)]:
        s.dim_v(y0+a*k,y0+b*k,x0+3*k,x0+4.0*k,"1'",h=.74)
    s.dim_v(gutter,y0,x0+9*k,x0+10.8*k,"3'",h=.9)
    s.text('STOPLINE',41,79,h=.91,width=9)
    s.text('CURB FACE',4,55.3,h=.9,width=18)
    s.text('PULLBOX',24,52.5,h=.9,width=18,align='center')
    s.text('GUTTER',41,58.5,h=.88,width=9)
    s.tag(1,10,61.8,r=.9);s.leader([(meet[0],gutter),(11.5,61.8)])
    for t,xx,yy in [('A-A',14,69),('A-A',35.5,69),('D-D',18,63.8),('D-D',31.6,63.8),('E-E',26,60.8)]:
        s.text(t,xx,yy,h=.72,width=6,align='center',rot=45 if t!='E-E' else 0)
    # Vehicle lane layout: 6-foot loops, 10-foot gap, 1 foot to stopline.
    vx,vy,vs=58,67.4,1.29
    for xx in [vx+3*vs,vx+19*vs]:s.circle(xx,vy+3*vs,3*vs)
    for off in [-.55,0,.55]:s.line((vx+17*vs+off,vy+vs),(vx+21*vs+off,vy+5*vs))
    vstop=vx+23*vs;vg=57.8
    s.line((vstop,vg),(vstop,82))
    s.line((54,vy+8*vs),(vstop+1,vy+8*vs))
    s.line((54,vg),(95,vg));s.line((54,vg-1.3),(95,vg-1.3));s.line((54,vg-1.8),(95,vg-1.8))
    vm=(vx+11*vs,vg+4)
    s.poly([(vx+3*vs,vy),vm,(vm[0],vg-4)])
    s.line((vx+19*vs,vy),vm)
    s.rect(vm[0]-1,vg-4,2,1);s.rect(vm[0]-.8,vg-.45,1.6,.9)
    for a,b,label in [(0,6,"6'"),(6,16,"10'"),(16,22,"6'"),(22,23,"1'")]:
        s.dim_h(vx+a*vs,vx+b*vs,vy+6*vs,79.1,label,h=.9)
    s.dim_v(vy+6*vs,vy+8*vs,vstop,92.5,"2'",h=.9)
    s.text('LANE LINE',79,84.5,h=.92,width=16)
    s.text('STOPLINE',90,74,h=.9,width=9)
    s.text('GUTTER',90,60.8,h=.88,width=9)
    s.text('CURB FACE',53,54.3,h=.88,width=17)
    s.text('PULLBOX',74,51.8,h=.9,width=18,align='center')
    s.tag(1,57,62,r=.9);s.leader([(vm[0],vg),(58.2,62)])
    for t,xx,yy in [('C-C',58.7,66.2),('A-A',84,65.8),('B-B',84.2,71.5),('D-D',65.5,63.5),('D-D',79.5,63.5),('E-E',74,61.5)]:
        s.text(t,xx,yy,h=.7,width=6,align='center',rot=45 if t!='E-E' else 0)
    # Five source saw-cut sections.
    for x,label,wires,wide in [(12,'A-A',4,False),(30,'B-B',8,True),(49,'C-C',3,False),
                               (67,'D-D',2,False),(85,'E-E',4,True)]:
        small_section(s,x,34,label,wires,wide)
    s.dim_v(34,44.2,12,8,'NOTE 2 (TYP.)',h=.82)
    s.text('1/8" MAX. BELOW SURFACE (TYP.)',50,49.5,h=.88,width=70,align='center')
    s.heading('NOTES',4,28.5,h=1.2)
    s.notes(['1. CURB TERMINATION SHALL BE TYPE A PER CALTRANS STANDARD PLAN ES-5D.',
             '2. SAWCUT DEPTH SHALL BE 3.5 INCHES TO 4 INCHES.',
             '3. SAWCUT WIDTH SHALL BE 1/4 INCH TO 3/8 INCH.',
             '4. SAWCUT WIDTH SHALL BE 1/2 INCH TO 5/8 INCH.',
             'USE CASE 1 FOR BICYCLE LANES. USE CASE 2 FOR VEHICLE LANES.',
             'LOOPS SHALL BE CENTERED IN LANE, UNLESS OTHERWISE NOTED.'],4,26,width=91,h=1.02,gap=.45)
    return save_sheet(s)


def bike_panel(s, y, title, parking=False, buffer=False, shared=False):
    """Five schematic striping layouts, using uniform standard contours."""
    left,right=25.0,87.0
    low=y-7.0;top=y+1.5
    s.text(title,4,y+1.5,h=1.03,width=19)
    s.line((left,top),(right,top)) if shared else s.line((left,top),(69,top))
    if not shared:s.dash((69,top),(right,top),dash=2,gap=2)
    s.dash((left,low),(right,low),dash=5,gap=1)
    s.line((left,low-.8),(right,low-.8))
    # Native curb-return curves provide readable ECR/BCR datums.
    s.arc(left,low-8,8,90,150);s.arc(right,low-8,8,30,90)
    s.text('ECR',19,low-3,h=.82,width=6)
    s.text('BCR',89,low+1,h=.82,width=7)
    if shared:
        s.symbol('CT-A24C-SHARROW',32,y-2.2,height=6,rotation=-90)
        s.symbol('CT-A24C-SHARROW',73,y-2.2,height=6,rotation=-90)
        s.tag(6,37,y+4.7,r=.8);s.leader([(34,y-1.7),(37,y+3.8)])
        s.tag(6,66,low-5.2,r=.8);s.leader([(74,y-3),(66,low-4.3)])
        s.dim_v(low,top,42,43,'A',h=.9)
        s.dim_v(low,y-3.0,38,38.6,'B',h=.9)
        s.dim_h(left,29,low,low-3.2,"6'",h=.88)
        s.text("INSTALL IF GREATER THAN 250' FROM ECR",49,low-4.2,h=.82,width=26,align='center')
        s.dim_h(69,right,top,top+3.5,"100'",h=.9)
        return
    mark_y=y-.4 if parking and buffer else (y-2.3 if buffer else y-1.0)
    s.symbol('CT-A24C-BIKE-SYMBOL-PERSON',31.5,mark_y,height=4.6,rotation=-90)
    s.symbol('CT-A24A-BIKE-LANE-ARROW',40.0,mark_y,height=4.3,rotation=-90)
    s.dim_h(left,29.2,low,low-3.2,"6'",h=.88)
    s.dim_h(33.8,37.8,low,low-.2,"6'",h=.88)
    s.dim_h(69,right,top,top+3.4,"100'",h=.9)
    callouts=[(1,29.1,(31.5,mark_y)),(2,39.1,(40,mark_y)),(4,92,(80,top))]
    if not (buffer and not parking):callouts.append((3,49,(46,top)))
    for n,x,point in callouts:
        ty=y+5.5 if n<4 else y+.8
        s.tag(n,x,ty,r=.8)
        s.leader([point,(x,ty-.85)])
    if parking:
        edge=low+3.2 if buffer else low+3.5
        s.line((left,edge),(78,edge))
        s.dim_h(69,78,edge,low+1.2,"50'",h=.85)
        s.tag(5,58,low-3.0,r=.8);s.leader([(55,edge),(58,low-2.1)])
    if buffer:
        edge=low+4.6 if parking else top-1.5
        if parking:
            s.dash((left,edge),(75,edge),dash=3,gap=3)
            s.poly([(75,edge),(78,low+3.2)])
            s.tag(4,57,y+5.5,r=.8);s.leader([(53,edge),(57,y+4.6)])
            s.text('1:1',79,edge+1.4,h=.85,width=8)
        else:
            s.line((left,edge),(67.2,edge))
            s.line((67.2,edge),(69,top))
            s.tag(5,57,low-3,r=.8)
            s.leader([(62,edge),(57,low-2.1)])
            s.leader([(62,top),(57,low-2.1)])
            s.text('1:1',72,edge,h=.85,width=8)


def build_bicycle_markings():
    s=Sheet('BT-416','BICYCLE MARKINGS',21,DATE)
    bike_panel(s,116,'CLASS II LANE\nWITH PARKING',parking=True)
    bike_panel(s,96,'CLASS II LANE\nWITHOUT PARKING')
    bike_panel(s,76,'CLASS II LANE\nWITH BUFFER\nAND PARKING',parking=True,buffer=True)
    bike_panel(s,56,'CLASS II LANE\nWITH BUFFER\nWITHOUT PARKING',buffer=True)
    bike_panel(s,37,'CLASS III LANE',shared=True)
    s.heading('NOTES',4,22,h=1.05)
    s.notes(['1. BICYCLE LANE SYMBOL WITH PERSON: CALTRANS STD PLAN A24C.',
             '2. BIKE LANE ARROW: CALTRANS STD PLAN A24A.',
             '3. BIKE LANE LINE, DETAIL 39: CALTRANS STD PLAN A20D.',
             '4. BIKE LANE INTERSECTION LINE, DETAIL 39A: CALTRANS STD PLAN A20D.',
             '5. RIGHT EDGELINE, DETAIL 27B: CALTRANS STD PLAN A20B.',
             '6. SHARED ROADWAY BICYCLE MARKING: CALTRANS STD PLAN A24C.'],4,20.3,width=65,h=.86,gap=.2)
    s.table(['A','B'],[("10' TO 13'","4'"),("14' TO 16'","1.5'"),("17' TO 18'","12'"),
                      ("19' TO 20'","13'"),("21' TO 23'","14'"),("24'+","11.5'")],
            75,25.5,[12,9],rowh=2.0,h=.82,header_h=2.1)
    s.issues.append('Original BT-416 table prints B = 1.5 feet for A = 14 to 16 feet. Retained exactly as shown; this apparent source anomaly requires City confirmation before project application.')
    return save_sheet(s)


def build():
    paths=[build_sign_post(),build_median_post(),build_detector(),build_bicycle_markings()]
    for path in paths:render(path)
    return paths


if __name__=='__main__':
    for path in build():print(path)
