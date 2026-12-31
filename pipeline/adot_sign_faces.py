"""SDS-built Arizona panels from printed numbers. No issuer artwork is distributed."""
from pathlib import Path
import os
import math
import json
import fitz
import numpy as np
from shapely.geometry import box, Point, Polygon
from shapely.affinity import rotate
from shapely.ops import unary_union
from sign_faces import draw, encode, sha
from sign_face_check import report

# Width, height, black width, yellow width, corner radius, application.
SCHEDULES = {
    'OM101-1':[(13.5,27.5,3.30,3.125,0,'ET-PLUS and FLEAT'),
               (16,16,3.31,3.125,0,'SRT-350 and SRT M10'),
               (17.5,17.5,3.75,3.25,0,'SKT-350 and ET-2000'),
               (12,18,3.053,3,0,'X-Lite'),(5.5,20,2.633,2.5,0,'SoftStop')],
    'OM101-2':[(48,24,3.52,3.25,0,'48 in attenuator'),
               (36,24,3.38,3.125,0,'36 in attenuator'),
               (10,24,3.57,3.25,0,'ADIEM'),(20.5,20.25,3.263,3.125,0,'QuadGuard M10')],
    'OM3-a':[(24,96,7.89,7.5,1.5,'Type 3')]*3,
}
SOURCE = 'https://apps.azdot.gov/files/traffic/moas/pdf/om/'


def blank(w,h,r):
    if not r:
        return box(-w/2,-h/2,w/2,h/2)
    return box(-w/2+r,-h/2+r,w/2-r,h/2-r).buffer(r,quad_segs=32)


def bands(panel,hand,b,g,phase):
    pitch = (b+g)*math.sqrt(2)
    half = b/math.sqrt(2)
    parts = []
    for i in range(-15,16):
        low = pitch*(i+phase)-half
        for sign in ([1,-1] if hand=='C' else [1] if hand=='L' else [-1]):
            start,end = (0,100*sign) if hand=='C' else (-100,100)
            def edge(x,z):
                return x,low+z-sign*x
            band = Polygon([edge(start,0),edge(end,0),edge(end,2*half),edge(start,2*half)])
            parts.append(panel.intersection(band))
    return unary_union(parts)


def sample(p,rect,w,h):
    # Compare the two possible centered phases and three printed directions
    # against actual sheet pixels. Dimensions always come from the printed table.
    z = 5
    im = p.get_pixmap(matrix=fitz.Matrix(z,z),clip=rect)
    a = np.frombuffer(im.samples,dtype=np.uint8).reshape(im.height,im.width,3)
    y,x = np.mgrid[0:im.height:3,0:im.width:3]
    x0 = (x+.5+im.x)/z
    y0 = (y+.5+im.y)/z
    u,v = (x0-rect.x0)*w/rect.width-w/2,h/2-(y0-rect.y0)*h/rect.height
    mask = (abs(u)<w/2-.1)&(abs(v)<h/2-.1)&(a[y,x,2]<80)
    return u[mask],v[mask],(a[y,x,0]<128)[mask]


def panels(source):
    for series,rows in SCHEDULES.items():
        data=(source/('az-'+series+'.pdf')).read_bytes()
        for n,(w,h,b,g,r,label) in enumerate(rows,1):
            p=fitz.open(stream=data,filetype='pdf')[n-1]
            rects=sorted([d['rect'] for d in p.get_drawings()
                          if d['fill']==(1.,1.,0.) and d['rect'].width>10],key=lambda rect: rect.y0)
            hands = 'LR' if series=='OM101-1' else 'LCR' if series=='OM101-2' else 'LCR'[n-1]
            assert len(rects)==len(hands)
            for hand,rect in zip(hands,rects,strict=True):
                x,y,actual=sample(p,rect,w,h)
                projected = y+({'C':abs(x),'L':x,'R':-x}[hand])
                pitch=(b+g)*math.sqrt(2)
                def mismatch(phase):
                    residual=(projected+pitch*(.5-phase))%pitch-pitch/2
                    return np.mean((abs(residual)<b/math.sqrt(2))!=actual)
                error,phase=min((mismatch(f),f) for f in [0,.5])
                code=series+hand
                print(code,w,h,phase,round(float(error),4),flush=True)
                panel=blank(w,h,r)
                yield dict(code=code,title='Object marker · '+label+' · '+{'L':'left','C':'center','R':'right'}[hand],
                           size=f'{w}x{h}',bounds=[w,h],cap=0,source=SOURCE+series.lower().replace('3-a','003a')+'.pdf',
                           page=n,pdfSha256=sha(data),drawingDate='2013-05' if series=='OM3-a' else '2017-03',
                           stripes=[b,g],radius=r,phase=phase,maskDifferencePct=round(float(error)*100,4)),[
                               ('ffff00',panel),('000000',bands(panel,hand,b,g,phase))]
    for series in ('OM1-2','OM4-2','OM2-2a'):
        data=(source/('az-'+series+'.pdf')).read_bytes()
        code=series
        desc='Solid yellow panel'
        if series=='OM2-2a':
            code+='V'
            w,h=6,24
            geo=[('ffff00',blank(w,h,1))]
        else:
            w=h=18
            color='ffff00' if series=='OM1-2' else 'ff0000'
            desc=('Yellow' if color=='ffff00' else 'Red')+' reflectors on black · 4 in diameter'
            geo=[('000000',rotate(blank(w,h,1.5),45))]
            for i in range(-1,2):
                for j in range(-1,2):
                    geo.append((color,rotate(Point(i*5.375,j*5.375).buffer(2,quad_segs=32),45,origin=(0,0))))
        yield dict(code=code,title=desc,size=f'{w}x{h}',bounds=list(np.ceil(np.array(geo[0][1].bounds[2:])*2)),
                   cap=0,source=SOURCE+series.lower().replace('om','om00')+'.pdf',page=1,pdfSha256=sha(data),
                   drawingDate='2013-05' if w==6 else '2017-03',radius=1 if w==6 else 1.5),geo


def build(source):
    os.chdir(source/'production')
    jobs = {}
    for m,geometry in panels(source):
        name='AZ-'+m['code']+'-'+m['size']
        assert m.get('maskDifferencePct',0)<3, name
        fills=[(c,[list(p.exterior.coords)[:-1]]) for c,poly in geometry
               for p in getattr(poly,'geoms',[poly]) if p.area>1e-8]
        draw(name,[(m,fills,0,0)])
        m['file']=name+'.dwg'
        jobs[name]=m
    encode(source,list(jobs))
    Path('adot.json').write_text(json.dumps([report(m,None) for m in jobs.values()]))


if __name__=='__main__':
    import sys
    build(Path(sys.argv[1]).resolve())
