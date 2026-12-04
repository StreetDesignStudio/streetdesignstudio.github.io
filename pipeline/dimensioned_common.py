"""Editable orthographic technical figures with matching raster and vector output.

Dimensions name their actual measuring points; sources and rule status travel
with every figure. No illustration-count quota or perspective renderer is used.
"""
from __future__ import annotations

import base64
import hashlib
import html
import json
import math
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'data/illustrations/source-assets'
W, H = 1800, 1200
P = {'ink':'#00242E','emerald':'#00574A','jade':'#1B795A','green':'#6BD688',
     'pale':'#D9F1D6','blue':'#568CBB','gray':'#E7E8E8','cream':'#EEEDE8',
     'white':'#FFFFFF','orange':'#FF6622','red':'#B84538','road':'#53656B',
     'muted':'#52696C','yellow':'#EBC450'}


def printable(value):
    # Albert Sans does not include eighth fractions or arrow glyphs. Preserve
    # their meaning with readable text instead of publishing missing-glyph boxes.
    return str(value).translate(str.maketrans({'⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8','→':' to ','←':' from '}))


@lru_cache(maxsize=64)
def font(size=30, bold=False):
    path = ASSETS/'fonts'/('AlbertSans-SemiBold.ttf' if bold else 'AlbertSans-Regular.ttf')
    return ImageFont.truetype(str(path), round(size))


@lru_cache(maxsize=1)
def font_css():
    chunks=[]
    for weight,name in ((400,'AlbertSans-Regular.ttf'),(600,'AlbertSans-SemiBold.ttf')):
        payload=base64.b64encode((ASSETS/'fonts'/name).read_bytes()).decode()
        chunks.append('@font-face{font-family:Albert Sans;font-style:normal;font-weight:'+str(weight)
                      +';src:url(data:font/ttf;base64,'+payload+') format("truetype")}')
    return ''.join(chunks)


def wrap(value, size, width, bold=False):
    result=[]
    for para in str(value).split('\n'):
        line=''
        for word in para.split():
            test=(line+' '+word).strip()
            if line and font(size,bold).getlength(test)>width:
                result.append(line);line=word
            else: line=test
        result.append(line)
    return result


class Canvas:
    def __init__(self, title, subtitle='', view='PLAN / SECTION', source=''):
        self.im=Image.new('RGB',(W,H),P['white'])
        self.d=ImageDraw.Draw(self.im)
        self.svg=[];self.boxes=[];self.dimensions=[]
        self.title=title;self.source=source
        self.line([(60,22),(1740,22)],P['ink'],2)
        self.text(60,34,'SDS  /  TECHNICAL EXPLANATION  /  '+view,22,P['ink'],True)
        end=self.text(60,76,title,44,P['ink'],True,width=1680)
        if subtitle: self.text(62,end+10,subtitle,26,P['muted'],width=1660)
        self.line([(60,1000),(1740,1000)],P['ink'],2)
        self.text(60,1100,'SDS EXPLANATORY PLATE  /  NOT AN ISSUED AGENCY STANDARD',18,P['ink'],True)
        self.text(60,1140,source,20,P['muted'],width=1680)

    def text(self,x,y,value,size=30,color=None,bold=False,width=None,anchor='lt'):
        color=color or P['ink']
        value=printable(value)
        lines=wrap(value,size,width,bold) if width else str(value).split('\n')
        ft=font(size,bold)
        for index,line in enumerate(lines):
            yy=y+index*size*1.25
            # Pillow uses t/m/b for vertical anchors; SVG uses its baseline.
            anch=anchor if len(anchor)==2 else 'lt'
            bbox=self.d.textbbox((x,yy),line,font=ft,anchor=anch)
            self.d.text((x,yy),line,font=ft,fill=color,anchor=anch)
            self.boxes.append({'text':line,'box':list(bbox),'size':size})
            horizontal={'l':'start','m':'middle','r':'end'}.get(anch[0],'start')
            baseline=yy+size*.80
            if anch[1]=='m':baseline=yy+size*.31
            elif anch[1]=='b':baseline=yy-size*.17
            self.svg.append(f'<text x="{x:g}" y="{baseline:g}" fill="{color}" font-family="Albert Sans" '
                            f'font-size="{size:g}" font-weight="{600 if bold else 400}" text-anchor="{horizontal}">{html.escape(line)}</text>')
        return y+len(lines)*size*1.25

    def rect(self,box,fill,outline=None,width=2,radius=0):
        x1,y1,x2,y2=box
        if radius:self.d.rounded_rectangle(box,radius=radius,fill=fill,outline=outline,width=width)
        else:self.d.rectangle(box,fill=fill,outline=outline,width=width)
        self.svg.append(f'<rect x="{x1:g}" y="{y1:g}" width="{x2-x1:g}" height="{y2-y1:g}" '
                        f'rx="{radius:g}" fill="{fill or "none"}" stroke="{outline or "none"}" stroke-width="{width:g}"/>')

    def line(self,points,color=None,width=3,dash=None):
        color=color or P['ink']
        if points and isinstance(points[0],(int,float)):
            points=list(zip(points[::2],points[1::2]))
        if dash:
            step=tuple(dash) if isinstance(dash,(list,tuple)) else (dash,dash)
            for a,b in zip(points,points[1:]):
                dx,dy=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dy)
                if not length:continue
                t=0
                while t<length:
                    end=min(t+step[0],length)
                    self.d.line([(a[0]+dx*t/length,a[1]+dy*t/length),(a[0]+dx*end/length,a[1]+dy*end/length)],fill=color,width=round(width))
                    t+=sum(step)
            extra=' stroke-dasharray="'+','.join(map(str,step))+'"'
        else:
            self.d.line(points,fill=color,width=round(width),joint='curve');extra=''
        self.svg.append('<polyline points="'+' '.join(f'{x:g},{y:g}' for x,y in points)
                        +f'" fill="none" stroke="{color}" stroke-width="{width:g}"'+extra+'/>')

    def poly(self,points,fill,outline=None,width=2):
        self.d.polygon(points,fill=fill)
        if outline:self.d.line([*points,points[0]],fill=outline,width=round(width),joint='curve')
        self.svg.append('<polygon points="'+' '.join(f'{x:g},{y:g}' for x,y in points)
                        +f'" fill="{fill or "none"}" stroke="{outline or "none"}" stroke-width="{width:g}"/>')

    def circle(self,x,y,r,fill,outline=None,width=2):
        self.d.ellipse((x-r,y-r,x+r,y+r),fill=fill,outline=outline,width=round(width))
        self.svg.append(f'<circle cx="{x:g}" cy="{y:g}" r="{r:g}" fill="{fill or "none"}" stroke="{outline or "none"}" stroke-width="{width:g}"/>')

    def arrow(self,a,b,color=None,width=4,double=False,*,purpose=None):
        if purpose not in {'dimension', 'leader', 'drainage', 'measurement'}:
            raise ValueError('Generic arrow requires an explicit technical purpose; use mutcd_arrows for traffic or turn symbols')
        color=color or P['blue'];self.line([a,b],color,width)
        angle=math.atan2(b[1]-a[1],b[0]-a[0]);length=14
        def head(p,t):
            self.poly([p,(p[0]-length*math.cos(t-.43),p[1]-length*math.sin(t-.43)),
                       (p[0]-length*math.cos(t+.43),p[1]-length*math.sin(t+.43))],color)
        head(b,angle)
        if double:head(a,angle+math.pi)

    def dim_h(self,x1,x2,y,label,ref_y=None):
        label=printable(label)
        if ref_y is not None:
            for x in (x1,x2):self.line([(x,ref_y),(x,y+(-10 if y<ref_y else 10))],P['muted'],2)
        for x in (x1,x2):self.line([(x,y-10),(x,y+10)],P['ink'],2)
        self.arrow((x1,y),(x2,y),P['ink'],2,True,purpose='dimension')
        tw=font(30,True).getlength(label)
        # Keep the full measurement line visible even when the label is wider
        # than a short physical feature. The label sits above, never over it.
        self.rect(((x1+x2-tw)/2-8,y-42,(x1+x2+tw)/2+8,y-6),P['white'])
        self.text((x1+x2)/2,y-39,label,30,P['ink'],True,anchor='mt')
        self.dimensions.append({'axis':'horizontal','points':[[x1,ref_y if ref_y is not None else y],[x2,ref_y if ref_y is not None else y]],'label':label})

    def dim_v(self,y1,y2,x,label,ref_x=None,label_side='right'):
        label=printable(label)
        if ref_x is not None:
            for y in (y1,y2):self.line([(ref_x,y),(x+(-10 if x<ref_x else 10),y)],P['muted'],2)
        for y in (y1,y2):self.line([(x-10,y),(x+10,y)],P['ink'],2)
        self.arrow((x,y1),(x,y2),P['ink'],2,True,purpose='dimension')
        xx=x+20 if label_side=='right' else x-20
        tw=font(30,True).getlength(label)
        left=xx if label_side=='right' else xx-tw
        self.rect((left-8,(y1+y2)/2-22,left+tw+8,(y1+y2)/2+24),P['white'])
        self.text(xx,(y1+y2)/2-17,label,30,P['ink'],True,anchor='lt' if label_side=='right' else 'rt')
        self.dimensions.append({'axis':'vertical','points':[[ref_x if ref_x is not None else x,y1],[ref_x if ref_x is not None else x,y2]],'label':label})

    def callout(self,points,label,width=320):
        self.line(points,P['muted'],2)
        self.circle(*points[0],4,P['ink'])
        x,y=points[-1]
        return self.text(x+8,y-15,label,30,P['ink'],width=width)

    def panel(self,box,title):
        self.rect(box,P['white'],P['ink'],2,radius=0)
        return self.text(box[0]+22,box[1]+20,title,28,P['ink'],True,width=box[2]-box[0]-44)

    def note(self,x,y,text,width=800):
        return self.text(x,y,text,28,P['muted'],width=width)

    def save(self,row,family='details'):
        bad=[b for b in self.boxes if b['box'][0]<20 or b['box'][1]<12 or b['box'][2]>W-20 or b['box'][3]>H-14]
        if bad:raise ValueError(f'Out-of-frame labels in {row["id"]}: {bad}')
        if not self.dimensions:raise ValueError('A dimensioned figure needs actual measurement lines: '+row['id'])
        out=ROOT/'public/illustrations'/('dimensioned-'+family)
        thumbs=out/'thumbs';thumbs.mkdir(parents=True,exist_ok=True)
        name=row['id'];full=out/(name+'.webp');thumb=thumbs/(name+'.webp');vector=out/(name+'.svg')
        self.im.save(full,'WEBP',quality=91,method=6)
        self.im.resize((480,320),Image.Resampling.LANCZOS).save(thumb,'WEBP',quality=86,method=6)
        vector.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200" viewBox="0 0 1800 1200" role="img"><title>'
                          +html.escape(row['title'])+'</title><desc>'+html.escape(row.get('description',row['title']))
                          +'</desc><defs><style>'+font_css()+'</style></defs><rect width="1800" height="1200" fill="#fff"/>'
                          +''.join(self.svg)+'</svg>')
        row=dict(row)
        if getattr(self, 'traffic_arrows', None):
            row['traffic_arrow_standard'] = 'MUTCD / CA MUTCD source contours only'
            row['traffic_arrows'] = self.traffic_arrows
        row.update(width=W,height=H,concept=True,dimensioned=True,src='/'+full.relative_to(ROOT/'public').as_posix(),
                   thumb='/'+thumb.relative_to(ROOT/'public').as_posix(),vector='/'+vector.relative_to(ROOT/'public').as_posix(),
                   dimensions={'measurements':self.dimensions},sha256=hashlib.sha256(full.read_bytes()).hexdigest(),bytes=full.stat().st_size)
        row.setdefault('alt',row['title']+'. '+row.get('description',''))
        row.setdefault('credit','Street Design Studio dimensioned explanatory drawing. Dimensions retain the status and scope stated in the cited guidance.')
        qa=ROOT/'artifacts/illustrations/dimensioned-layout';qa.mkdir(parents=True,exist_ok=True)
        qa.joinpath(name+'.json').write_text(json.dumps({'id':name,'labels':self.boxes,'measurements':self.dimensions},indent=2)+'\n')
        return row


def write_manifest(rows,family):
    path=ROOT/'data/illustrations'/('dimensioned-'+family+'.json')
    path.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'family':family,'figures':len(rows),'measurements':sum(len(r['dimensions']['measurements']) for r in rows)},indent=2))
    return rows
