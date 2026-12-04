#!/usr/bin/env python3
"""Original Street Design Studio plan illustrations, using F&P source assets.

The 36 treatment families each have five geometric/operational recipes. These
are teaching concepts, not agency standard drawings. World coordinates are feet;
all general traffic lanes are at least 10 ft. No regulatory signs are invented.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "data/illustrations/source-assets"
OUT = ROOT / "public/illustrations/plans"
QA = ROOT / "artifacts/illustrations"
W, H, SS = 1600, 1000, 2
SCALE = 7.15
CX, CY = 620, 548
C = dict(slate="#00242E", emerald="#00574A", jade="#1B795A", green="#6BD688",
         pale="#D9F1D6", cream="#EEEDE8", white="#FFFFFF", blue="#568CBB",
         road="#50656B", sidewalk="#E8E8E1", line="#F9FAF7", gold="#D9B85F",
         red="#AF554A", muted="#52686E", light="#DCE3E4", gray="#A9B4B5", raised="#819699")
FONTS = ASSETS / "fonts"
# Reuse the verified publication URL used by the source-specific street figures
# and the chapter URLs already used by the California provision reader.
COMPLETE_STREETS_PDF = "https://planning.lacity.gov/odocument/c9596f05-0f3a-4ada-93aa-e70bbde68b0b/Complete_Street_Design_Guide.pdf"
CA_CHAPTER_URLS = json.loads((ROOT / "data/reference/ca-chapter-urls.json").read_text())
SOURCES = {
    "curb": "https://nacto.org/publication/urban-street-design-guide/street-design-elements/curb-extensions/",
    "refuge": "https://nacto.org/publication/urban-street-design-guide/intersection-design-elements/crosswalks-and-crossings/pedestrian-safety-islands/",
    "table": "https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-table/",
    "cushion": "https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-cushion/",
    "transit": "https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/transit-stops/boarding-islands/",
    "bike": "https://nacto.org/publication/urban-bikeway-design-guide/designing-safe-intersections/design-strategies-for-signalized-intersections/",
    "hump": "https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-hump/",
    "markings": CA_CHAPTER_URLS["3B"],
    "temporary": CA_CHAPTER_URLS["6C"],
    "angled-parking": COMPLETE_STREETS_PDF + "#page=163",
    "loading": COMPLETE_STREETS_PDF + "#page=164",
    "bus-lane": COMPLETE_STREETS_PDF + "#page=145",
    "median": COMPLETE_STREETS_PDF + "#page=159",
    "diverter": COMPLETE_STREETS_PDF + "#page=198",
    "neighborhood": COMPLETE_STREETS_PDF + "#page=25",
    "one-way": COMPLETE_STREETS_PDF + "#page=132",
    "contra-flow": COMPLETE_STREETS_PDF + "#page=134",
}


@lru_cache(maxsize=100)
def font(size, weight="Regular"):
    return ImageFont.truetype(str(FONTS / f"AlbertSans-{weight}.ttf"), round(size*SS))


@lru_cache(maxsize=120)
def asset_image(name):
    if name.startswith("FP-"):
        files = list((ASSETS / "fp").glob(f"**/{name}_*.png"))
        if not files:
            raise FileNotFoundError(name)
        return Image.open(files[0]).convert("RGBA")
    return Image.open(ASSETS / "multiview" / f"{name}__top.png").convert("RGBA")


def slug(s):
    return "-".join("".join(c.lower() if c.isalnum() else " " for c in s).split())


class Plan:
    def __init__(self, spec):
        self.spec = spec
        self.im = Image.new("RGB", (W*SS, H*SS), C["white"])
        self.d = ImageDraw.Draw(self.im)
        self.features = []
        self.text_bounds = []
        self.vehicles = []
        self.geometry = []
        self.lanes = []
        self.half = 19
        self.parking = 0
        self.bike = 0
        self.buffer = 0
        self.median = 0
        self.lane_w = 11
        self.n = 1
        self.oneway = False
        self.px_rect((46, 172, 1184, 893), C["white"], radius=0)

    def p(self, x, y):
        return (round((CX+x*SCALE)*SS), round((CY+y*SCALE)*SS))

    def px_rect(self, box, fill, outline=None, radius=0, width=1):
        box = tuple(round(v*SS) for v in box)
        if radius:
            self.d.rounded_rectangle(box, radius*SS, fill=fill, outline=outline, width=width*SS)
        else:
            self.d.rectangle(box, fill=fill, outline=outline, width=width*SS)

    def rect(self, x1, y1, x2, y2, fill, outline=None, radius=0, width=.22):
        if x2 < x1 or y2 < y1:
            raise ValueError((x1,y1,x2,y2))
        pts = (*self.p(x1,y1), *self.p(x2,y2))
        if radius:
            self.d.rounded_rectangle(pts, round(radius*SCALE*SS), fill=fill, outline=outline,
                                     width=max(1,round(width*SCALE*SS)))
        else:
            self.d.rectangle(pts, fill=fill, outline=outline, width=max(1,round(width*SCALE*SS)))

    def poly(self, pts, fill, outline=None, width=.25):
        pp = [self.p(*p) for p in pts]
        self.d.polygon(pp, fill=fill)
        if outline:
            self.d.line(pp+[pp[0]], fill=outline, width=max(1,round(width*SCALE*SS)), joint="curve")

    def line(self, pts, fill=None, width=.35, dash=None):
        fill = fill or C["line"]
        if dash:
            for (x1,y1),(x2,y2) in zip(pts,pts[1:]):
                length=math.hypot(x2-x1,y2-y1)
                if not length:
                    continue
                t=0
                while t<length:
                    end=min(length,t+dash[0])
                    self.line([(x1+(x2-x1)*t/length,y1+(y2-y1)*t/length),
                               (x1+(x2-x1)*end/length,y1+(y2-y1)*end/length)],fill,width)
                    t+=sum(dash)
        else:
            self.d.line([self.p(*p) for p in pts],fill=fill,width=max(1,round(width*SCALE*SS)),joint="curve")

    def ellipse(self,x,y,rx,ry,fill,outline=None,width=.2):
        self.d.ellipse((*self.p(x-rx,y-ry),*self.p(x+rx,y+ry)),fill=fill,outline=outline,
                       width=max(1,round(width*SCALE*SS)))

    def text(self,xy,text,size=24,fill=None,weight="Regular",anchor="lt",max_width=None):
        f=font(size,weight)
        x,y=xy
        if max_width:
            while self.d.textlength(text,font=f)>max_width*SS and size>16:
                size-=1; f=font(size,weight)
        box=self.d.textbbox((x*SS,y*SS),text,font=f,anchor=anchor)
        self.text_bounds.append([round(v/SS,1) for v in box])
        self.d.text((x*SS,y*SS),text,font=f,fill=fill or C["slate"],anchor=anchor)
        return box

    def wrap(self,text,width,size=23,weight="Regular"):
        lines=[];line=""
        for w in text.split():
            candidate=(line+" "+w).strip()
            if line and self.d.textlength(candidate,font=font(size,weight))>width*SS:
                lines.append(line);line=w
            else:line=candidate
        if line:lines.append(line)
        return lines

    def label(self,x,y,text,size=16,fill=None):
        px,py=self.p(x,y)
        self.text((px/SS,py/SS),text,size,fill,weight="SemiBold",anchor="mm")

    def asset(self,name,x,y,length=None,width=None,angle=0,flip=False):
        a=asset_image(name).copy()
        bb=a.getbbox()
        if bb:a=a.crop(bb)
        if flip:a=a.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if length:
            tw=length*SCALE*SS;th=tw*a.height/a.width
            if width:th=width*SCALE*SS
        elif width:
            th=width*SCALE*SS;tw=th*a.width/a.height
        else:
            tw=a.width*SCALE*SS/20;th=a.height*SCALE*SS/20
        a=a.resize((max(1,round(tw)),max(1,round(th))),Image.Resampling.LANCZOS)
        if angle:a=a.rotate(angle,expand=True,resample=Image.Resampling.BICUBIC)
        xx,yy=self.p(x,y)
        self.im.paste(a,(round(xx-a.width/2),round(yy-a.height/2)),a)

    def mark(self,kind,x,y,direction=1,length=8):
        """Place an official CA MUTCD pavement-direction arrow, never a generic icon.

        Caltrans A24A contours are uniformly scaled, rotated and (for right
        turns) mirrored; left/right are driver-relative. A sharrow is not a
        turn/lane arrow and continues using the separate bicycle symbol asset.
        """
        ids={"straight":"through","left":"left","right":"right",
             "both-left":"through-left","both-right":"through-right"}
        if kind == "sharrow":
            a=asset_image("FP-216").copy();a=a.crop(a.getbbox())
            th=length*SCALE*SS;tw=th*a.width/a.height
            a=a.resize((max(1,round(tw)),max(1,round(th))),Image.Resampling.LANCZOS)
            a=a.rotate(-90 if direction==1 else 90,expand=True,resample=Image.Resampling.BICUBIC)
            xx,yy=self.p(x,y);self.im.paste(a,(round(xx-a.width/2),round(yy-a.height/2)),a)
            return
        if kind not in ids or direction not in (-1,1):
            raise ValueError("Unsupported pavement arrow or approach direction: " + str((kind,direction)))
        from mutcd_arrows import arrow_points
        cx,cy=self.p(x,y)
        points,official=arrow_points(cx,cy,kind=ids[kind],
                                      length=length*SCALE*SS,
                                      heading=90 if direction==1 else 270)
        self.d.polygon(points,fill=C["white"])
        self.geometry.append(dict(
            kind="pavement_arrow",x=x,y=y,direction=direction,
            arrow_kind=ids[kind],symbol=official["id"],
            standard=official["standard"],figure=official["figure"],
            source_contour_sha256=official["source_contour_sha256"],
            geometry_transform="uniform scale, rotation, optional mirror"))

    def pavement_word(self,word,x,y,direction=1,length=8,width=7):
        """Draw a pavement word with its letter tops toward the travel direction.

        Text is upright in a northbound reference frame before rotation. The
        length is in the travel direction, rather than an ordinary map label.
        """
        f=font(72,"Bold")
        box=f.getbbox(word)
        a=Image.new("RGBA",(box[2]-box[0]+12,box[3]-box[1]+12),(0,0,0,0))
        ImageDraw.Draw(a).text((6-box[0],6-box[1]),word,font=f,fill=C["white"])
        a=a.resize((round(width*SCALE*SS),round(length*SCALE*SS)),Image.Resampling.LANCZOS)
        a=a.rotate(-90 if direction==1 else 90,expand=True,resample=Image.Resampling.BICUBIC)
        xx,yy=self.p(x,y);self.im.paste(a,(round(xx-a.width/2),round(yy-a.height/2)),a)
        self.geometry.append(dict(kind="pavement_word",text=word,x=x,y=y,direction=direction,
                                  letter_height_ft=length,word_width_ft=width))

    def bus_lane_legend(self,x,y,direction=1):
        # BUS is the first word encountered. 8 ft words and a 32 ft clear gap
        # follow the supplied LADOT marking convention, with tops toward travel.
        self.pavement_word("BUS",x,y,direction)
        self.pavement_word("LANE",x+direction*40,y,direction)

    def bicycle(self,x,y,direction=1):
        # Riderless bicycle from the primary sharrow asset. FP-217 is deliberately
        # excluded because its historic rider silhouette is unsuitable here.
        a=asset_image("FP-216").copy();a=a.crop(a.getbbox())
        a=a.crop((0,round(a.height*.53),a.width,a.height))
        a=a.crop(a.getbbox());a=a.rotate(-90 if direction==1 else 90,expand=True)
        # Pavement symbols are intentionally elongated in the travel direction.
        # Keep the transverse symbol inside even a six-foot bicycle lane.
        tw=6*SCALE*SS;th=3.2*SCALE*SS
        a=a.resize((round(tw),round(th)),Image.Resampling.LANCZOS)
        xx,yy=self.p(x,y);self.im.paste(a,(round(xx-a.width/2),round(yy-a.height/2)),a)

    def car(self,x,y,direction=1,kind="sedan-blue",angle=None):
        length=15.5 if not kind.startswith("bus") else 40
        self.asset(kind,x,y,length=length,width=9.4 if kind.startswith("bus") else None,
                   angle=(0 if direction==1 else 180) if angle is None else angle)
        self.vehicles.append(dict(x=x,y=y,length=length,direction=direction,kind=kind))

    def person(self,x,y,angle=90):
        self.asset("person",x,y,length=2.1,angle=angle)

    def rider(self,x,y,direction=1):
        self.asset("cyclist",x,y,length=6.7,angle=0 if direction==1 else 180)

    def tree(self,x,y,diam=11):
        self.rect(x-1.8,y-1.8,x+1.8,y+1.8,C["gray"])
        self.asset("tree-street",x,y,length=diam)

    def planter(self,x,y,length=7,width=3):
        self.rect(x-length/2,y-width/2,x+length/2,y+width/2,C["gray"],radius=.55)
        self.rect(x-length/2+.4,y-width/2+.4,x+length/2-.4,y+width/2-.4,C["jade"],radius=.45)
        for xx in [x-length*.22,x,x+length*.22]:self.ellipse(xx,y,.65,.6,C["green"])

    def bollards(self,x1,x2,y,step=10):
        x=x1
        while x<=x2:
            self.ellipse(x,y,.40,.40,C["white"],C["slate"],.15);x+=step

    def hatch(self,box,spacing=5,fill=None):
        x1,y1,x2,y2=box;fill=fill or C["line"]
        x=x1-(y2-y1)
        while x<x2:
            lo=max(0,x1-x);hi=min(y2-y1,x2-x)
            if hi>lo:self.line([(x+lo,y1+lo),(x+hi,y1+hi)],fill,.22)
            x+=spacing

    def frontage(self,half):
        for side in [-1,1]:
            y=side*(half+12)
            if abs(y)>43:continue
            self.rect(-78,min(y,side*48),78,max(y,side*48),C["light"])
            for k in range(8):
                x=-78+k*20
                self.line([(x,y),(x,side*48)],C["white"],.35)
                self.line([(x+3,y),(x+15,y)],C["blue"] if k%3==0 else C["gray"],.6)

    def street(self,n=1,lane=11,parking=0,bike=0,buffer=0,median=0,oneway=False,trees=True,bike_before_parking=False):
        """Draw the physical cross-section in construction order.

        The default retains existing outer-edge bikeways. For back-in angled
        stalls the bicycle lane must lie between the travel lane and parking.
        """
        if bike_before_parking and (not bike or not parking or buffer):
            raise ValueError('Inner bicycle-lane layout requires a bike lane and parking without buffer')
        assert lane>=10
        self.n=n;self.lane_w=lane;self.parking=parking;self.bike=bike;self.buffer=buffer;self.median=median;self.oneway=oneway;self.bike_before_parking=bike_before_parking
        h=n*lane+parking+bike+buffer+median/2;self.half=h
        self.geometry.append(dict(kind="street",lanes_each_side=n,lane_width_ft=lane,parking_ft=parking,bike_ft=bike,buffer_ft=buffer,median_ft=median,curb_to_curb_ft=2*h,oneway=oneway,facility_order=('travel-bike-parking' if bike_before_parking else 'travel-parking-buffer-bike')))
        self.frontage(h)
        self.rect(-79,-h-10,79,h+10,C["sidewalk"])
        self.rect(-79,-h,79,h,C["road"])
        self.line([(-79,-h),(79,-h)],C["white"],.42)
        self.line([(-79,h),(79,h)],C["white"],.42)
        for side in [-1,1]:
            direction=1 if side==1 or oneway else -1
            for i in range(n):
                cy=side*(median/2+lane*(i+.5))
                self.lanes.append((cy,lane,direction))
                if i:self.line([(-79,side*(median/2+lane*i)),(79,side*(median/2+lane*i))],dash=(6,8))
            edge=median/2+n*lane
            def draw_bike(at):
                lo=min(side*at,side*(at+bike));hi=max(side*at,side*(at+bike))
                self.rect(-79,lo,79,hi,C["jade"])
                self.line([(-79,side*at),(79,side*at)],C["line"],.35)
                self.bicycle(-57 if side==1 else 57,side*(at+bike/2),direction)
            if bike_before_parking:
                draw_bike(edge)
                edge+=bike
            if parking:
                self.line([(-79,side*edge),(79,side*edge)],C["line"],.25)
                edge+=parking
            if buffer:
                low=min(side*edge,side*(edge+buffer));hi=max(side*edge,side*(edge+buffer))
                self.hatch((-79,low,79,hi))
                self.line([(-79,side*edge),(79,side*edge)],width=.3)
                edge+=buffer
            if bike and not bike_before_parking:
                draw_bike(edge)
                edge+=bike
            if trees and h<32:
                for x in [-61,55]:self.tree(x,side*(h+6),10)
        if median:
            self.rect(-79,-median/2,79,median/2,C["sidewalk"])
            self.line([(-79,-median/2),(79,-median/2)],C["white"],.35)
            self.line([(-79,median/2),(79,median/2)],C["white"],.35)
        else:
            if oneway:self.line([(-79,0),(79,0)],dash=(6,8))
            else:
                for y in [-.23,.23]:self.line([(-79,y),(79,y)],C["gold"],.20)
        return h

    def traffic(self,exclude=18,bus=False):
        for i,(y,lane,d) in enumerate(self.lanes):
            x=-47 if d==1 else 48
            self.car(x,y,d,"bus-40" if bus and i==len(self.lanes)-1 else ("sedan-white" if i%2 else "sedan-blue"))
            self.mark("straight",26 if d==1 else -26,y,d,length=7)

    def parked(self,side=0,exclude=(-18,18),count=4):
        if not self.parking:return
        for s in ([-1,1] if side==0 else [side]):
            y=s*(self.median/2+self.n*self.lane_w+(self.bike if self.bike_before_parking else 0)+self.parking/2)
            for x in [-63,-37,36,63][:count]:
                if exclude[0]-10<x<exclude[1]+10:continue
                self.car(x,y,1 if s==1 or self.oneway else -1,"sedan-white" if x<0 else "sedan-blue")
                for xx in [x-11,x+11]:self.line([(xx,y-self.parking/2),(xx,y+self.parking/2)],C["line"],.20)

    def ramp(self,x,y,side):
        # Flush crossing opening and a two-foot detectable-warning band.
        self.rect(x-5,min(y,y+side*5),x+5,max(y,y+side*5),C["white"])
        lo=min(y,y+side*2);hi=max(y,y+side*2)
        self.rect(x-4.5,lo,x+4.5,hi,C["gold"])
        for xx in [-3.5,-1.75,0,1.75,3.5]:
            for dy in [.5,1.5]:self.ellipse(x+xx,y+side*dy,.12,.12,C["slate"])

    def crosswalk(self,x=0,y1=None,y2=None,width=10,stops=True,ramps=True):
        y1=-self.half if y1 is None else y1;y2=self.half if y2 is None else y2
        # Remove centerline beneath the crossing before adding continental bars.
        if not self.median:self.rect(x-width/2,-.55,x+width/2,.55,C["road"])
        y=y1+.7
        while y<y2-.7:
            if not(self.median and -self.median/2<=y<=self.median/2):
                self.rect(x-width/2,y,x+width/2,min(y+2,y2-.5),C["line"])
            y+=4
        if ramps:
            self.ramp(x,y1,-1);self.ramp(x,y2,1)
        if stops:
            for cy,lw,d in self.lanes:
                if cy+lw/2 <= y1 or cy-lw/2 >= y2:continue
                sx=x-width/2-5 if d==1 else x+width/2+5
                a,b=(sx-2,sx) if d==1 else (sx,sx+2)
                self.rect(a,cy-lw/2+.5,b,cy+lw/2-.5,C["line"])
        self.geometry.append(dict(kind="crosswalk",x=x,y_min=y1,y_max=y2,width_ft=width,span_ft=y2-y1,stop_setback_ft=5 if stops else None))

    def refuge(self,x=0,median=8,offset=0,plant=False):
        # Two physical noses, separated by the clear crossing opening.
        for xa,xb in [(-36,x-6),(x+6,36)]:
            self.rect(xa,-median/2,xb,median/2,C["sidewalk"],outline=C["white"],radius=median/2)
            if plant and xb-xa>14:self.planter((xa+xb)/2,0,min(14,xb-xa-5),max(2,median-3))
        self.rect(x-5.8,-median/2,x+5.8,median/2,C["white"])
        for s in [-1,1]:
            self.rect(x-5.3,min(s*median/2,s*(median/2-2)),x+5.3,max(s*median/2,s*(median/2-2)),C["gold"])

    def extension(self,x=0,side=1,depth=7,length=36,planted=False,painted=False):
        h=self.half; inner=side*(h-depth);outer=side*(h+1)
        x1=x-length/2;x2=x+length/2
        pts=[(x1-6,side*h),(x1+3,inner),(x2-3,inner),(x2+6,side*h),(x2+6,outer),(x1-6,outer)]
        self.poly(pts,C["pale"] if painted else C["sidewalk"],C["white"],.3)
        if painted:self.bollards(x1+4,x2-4,inner+side*1.0,9)
        if planted:
            self.planter(x1+9,side*(h-depth/2),7,3)
            self.planter(x2-9,side*(h-depth/2),7,3)
        return inner

    def feature(self,n,x,y,title,body):
        self.features.append((n,x,y,title,body))

    def dimension(self,x1,y1,x2,y2,label):
        self.geometry.append(dict(kind="dimension",x1=x1,y1=y1,x2=x2,y2=y2,length_ft=round(math.hypot(x2-x1,y2-y1),3),label=label))
        self.line([(x1,y1),(x2,y2)],C["slate"],.18)
        dx=x2-x1;dy=y2-y1;l=math.hypot(dx,dy)
        nx=-dy/l;ny=dx/l
        for x,y in [(x1,y1),(x2,y2)]:self.line([(x-nx*.7,y-ny*.7),(x+nx*.7,y+ny*.7)],C["slate"],.2)
        mx=(x1+x2)/2;my=(y1+y2)/2
        xx,yy=self.p(mx,my)
        tw=self.d.textlength(label,font=font(17,"SemiBold"))/SS
        self.px_rect((xx/SS-tw/2-7,yy/SS-12,xx/SS+tw/2+7,yy/SS+12),C["white"],radius=4)
        self.text((xx/SS,yy/SS),label,17,weight="SemiBold",anchor="mm")

    def intersection(self,side_width=22,x=0,tee=False):
        # Straight orthogonal intersection; rounded sidewalk corners are graphical
        # context, not an asserted curb-return radius.
        h=self.half;sw=side_width/2
        end=0 if tee else -49
        self.rect(x-sw-9,end,x+sw+9,49,C["sidewalk"])
        self.rect(x-sw,end,x+sw,49,C["road"])
        self.rect(-79,-h,79,h,C["road"])
        for side in [-1,1]:
            self.line([(-79,side*h),(x-sw,side*h)],C["white"],.4)
            self.line([(x+sw,side*h),(79,side*h)],C["white"],.4)
        for side in [-1,1]:
            if not tee:self.line([(x+side*sw,-49),(x+side*sw,-h)],C["white"],.4)
            self.line([(x+side*sw,h),(x+side*sw,49)],C["white"],.4)
        for yy in [-.23,.23]:
            self.line([(-79,yy),(x-sw,yy)],C["gold"],.2)
            self.line([(x+sw,yy),(79,yy)],C["gold"],.2)
        for xx in [x-.23,x+.23]:
            if not tee:self.line([(xx,-49),(xx,-h)],C["gold"],.2)
            self.line([(xx,h),(xx,49)],C["gold"],.2)

    def horizontal_crosswalk(self,y,x1,x2,width=9):
        x=x1+.7
        while x<x2-.7:
            self.rect(x,y-width/2,min(x+2,x2-.5),y+width/2,C["white"]);x+=4

    def finish(self):
        spec=self.spec
        # Keep every world-space object inside the drawing viewport, including
        # oblique parking lines and roadway continuations at the page edges.
        viewport=(46*SS,172*SS,1185*SS,894*SS)
        diagram=self.im.crop(viewport)
        mask=Image.new("L",diagram.size,0)
        ImageDraw.Draw(mask).rectangle((0,0,diagram.width-1,diagram.height-1),fill=255)
        self.im=Image.new("RGB",(W*SS,H*SS),C["white"])
        self.im.paste(diagram,(viewport[0],viewport[1]),mask)
        self.d=ImageDraw.Draw(self.im)
        self.text((54,35),"PLAN  /  "+spec["category"].upper(),21,C["slate"],"Bold")
        self.text((52,69),spec["title"],42,weight="SemiBold",max_width=1490)
        self.text((54,126),spec["subtitle"],22,C["muted"],max_width=1490)
        self.px_rect((1213,173,1546,893),C["white"],outline=C["gray"],radius=0)
        self.text((1236,197),"NOTES",21,C["slate"],"Bold")
        for i,(n,x,y,title,body) in enumerate(self.features[:3]):
            yy=254+i*204
            self.px_rect((1236,yy,1270,yy+34),C["white"],outline=C["slate"],radius=0)
            self.text((1253,yy+17),str(n),19,C["slate"],"Bold",anchor="mm")
            lines=self.wrap(title,244,24,"SemiBold")
            for j,line in enumerate(lines):self.text((1282,yy+2+j*29),line,24,weight="SemiBold")
            by=yy+max(42,len(lines)*29+10)
            for j,line in enumerate(self.wrap(body,280,22)):
                self.text((1236,by+j*28),line,22,C["muted"])
            px,py=self.p(x,y)
            # High-contrast numbered anchors are deliberately few and large.
            r=17*SS
            self.d.ellipse((px-r,py-r,px+r,py+r),fill=C["white"],outline=C["slate"],width=2*SS)
            self.text((px/SS,py/SS),str(n),19,C["slate"],"Bold",anchor="mm")
        self.text((55,925),"SDS SCHEMATIC · NTS",19,C["slate"],"Bold")
        self.text((340,925),"Explanatory geometry; verify governing criteria at the source.",20,C["muted"])
        self.text((55,963),"STREET DESIGN STUDIO  /  NOT AN ISSUED AGENCY DETAIL",18,C["slate"])
        # A scale bar makes the geometric drawings inspectable without suggesting
        # that the concept is an issued engineering standard.
        xx,yy=1260,945
        for k in range(2):self.px_rect((xx+k*10*SCALE,yy,xx+(k+1)*10*SCALE,yy+6),C["slate"] if k==0 else C["white"],C["slate"])
        self.text((xx,yy-7),"0",14,anchor="lb")
        self.text((xx+20*SCALE,yy-7),"20 ft",14,anchor="rb")
        # Guaranteed crop: graphical content is restrained to the drawing field.
        bad=[b for b in self.text_bounds if b[0]<0 or b[1]<0 or b[2]>W or b[3]>H]
        if bad:raise AssertionError((spec["id"],"text outside canvas",bad))
        result=self.im.resize((W,H),Image.Resampling.LANCZOS)
        return result


def family_crosswalk(p,v):
    configs=[(1,11,0,0),(1,11,8,0),(2,11,0,8),(1,12,0,8),(1,11,0,0)]
    n,l,park,med=configs[v];p.street(n,l,park,median=med)
    x=[0,8,0,-8,0][v]
    p.crosswalk(x,width=12 if v==4 else 10)
    width=12 if v==4 else 10
    p.dimension(x-width/2,-p.half-8,x+width/2,-p.half-8,f"{width} ft crossing")
    if med:p.refuge(x,med,plant=v==3)
    p.traffic();p.parked(exclude=(x-20,x+20))
    p.person(x+1,-p.half-5);p.person(x-2,p.half+5)
    p.feature(1,x,-p.half+4,"Visible crossing","Continental bars identify the pedestrian path.")
    p.feature(2,x-10,5,"Set back stop line","Shown 5 ft before the crossing on each approach.")
    p.feature(3,x,0 if med else p.half+2,"Crossing refuge" if med else "Aligned landings","A clear island opening separates stages." if med else "Both ends line up with the marked route.")


def family_curb_extension(p,v):
    p.street(parking=8,median=8 if v==3 else 0)
    x=0;d=6 if v<3 else 7
    low=-p.half;high=p.half
    if v!=2:low=p.extension(x-12 if v==1 else x,-1,d,44 if v==4 else 36,planted=v==3,painted=v==4)
    high=p.extension(x+12 if v==1 else x,1,d,44 if v==4 else 36,planted=v==3,painted=v==4)
    if v==1:
        # Offset curb bulbs frame a straight, unobstructed crossing.
        p.crosswalk(0,low,high)
    else:p.crosswalk(x,low,high)
    if v==3:p.refuge(0,8)
    p.traffic();p.parked(exclude=(-30,30))
    p.feature(1,-12,low,"Shorter crossing","Curb extensions occupy the parking edge.")
    p.feature(2,0 if v==3 else 20,0 if v==3 else high,"Median refuge" if v==3 else "Clear through lanes","The crossing also has a protected median waiting area." if v==3 else "The two 11 ft travel lanes remain continuous.")
    p.feature(3,44,p.half-4,"Defined curb use","Parking ends before the crossing area.")


def family_refuge(p,v):
    med=[8,10,8,10,12][v];n=2 if v==1 else 1
    p.street(n=n,median=med,lane=11 if n==2 else 12,parking=8 if v==2 else 0)
    if v==3:
        p.crosswalk(-4,y1=-p.half,y2=-med/2,stops=True,ramps=False)
        p.crosswalk(4,y1=med/2,y2=p.half,stops=True,ramps=False)
        p.ramp(-4,-p.half,-1);p.ramp(4,p.half,1)
    else:p.crosswalk(0,stops=True)
    p.refuge(0,med,plant=v==4)
    if v==3:
        p.rect(-9,-med/2,9,med/2,C["white"])
        p.rect(-8.5,-med/2,.5,-med/2+2,C["gold"])
        p.rect(-.5,med/2-2,8.5,med/2,C["gold"])
        p.line([(-4,-med/2),(-4,0),(4,0),(4,med/2)],C["blue"],.6,dash=(1.4,1.2))
    p.traffic()
    if v==2:p.parked(exclude=(-27,27))
    p.dimension(52,-med/2,52,med/2,f"{med} ft median")
    p.feature(1,0,0,"Protected waiting area","A level opening separates the two crossing stages.")
    p.feature(2,22,0,"Visible island nose","The raised island begins outside the crossing.")
    p.feature(3,-28,med/2+5,"Approach alignment","Lane edges stay clear of the refuge area.")


def family_raised_crossing(p,v):
    p.street(parking=8 if v in [1,4] else 0,lane=12 if v==2 else 11)
    if v==4:
        lo=p.extension(0,-1,6,42,planted=True);hi=p.extension(0,1,6,42,planted=True)
    else:lo=-p.half;hi=p.half
    length=[18,22,26,30,22][v]
    p.rect(-length/2,lo,length/2,hi,C["raised"])
    for sx,sgn in [(-length/2,-1),(length/2,1)]:
        p.rect(min(sx,sx+sgn*5),lo,max(sx,sx+sgn*5),hi,C["gray"])
        for y in [-p.lane_w/2,p.lane_w/2]:
            p.poly([(sx+sgn*5,y-3),(sx+sgn*5,y+3),(sx,y)],C["white"])
    p.crosswalk(0,lo,hi,stops=False,ramps=False)
    for s in [-1,1]:p.rect(-5,s*abs(lo) if s<0 else hi,-3,(s*abs(lo) if s<0 else hi)+.01,C["white"])
    p.traffic(bus=v==2);p.parked(exclude=(-28,28))
    p.dimension(-length/2,hi+10,length/2,hi+10,f"{length} ft table")
    p.feature(1,0,-3,"Level crossing table","The pedestrian path continues across the raised area.")
    p.feature(2,-length/2-3,6,"Vehicle ramp","Approaches transition up to the table.")
    p.feature(3,0,hi+4,"Connected sidewalk","Keep the pedestrian route and drainage coordinated.")


def family_school_frontage(p,v):
    p.street(parking=8,lane=11,trees=False)
    top=-p.half
    p.rect(-72,top-17,70,top-10,C["light"])
    p.label(0,top-13.5,"SCHOOL",20,C["slate"])
    cx=[-15,0,18,-18,12][v]
    lo=p.extension(cx,-1,7,40,planted=v==4);hi=p.extension(cx,1,7,40)
    p.crosswalk(cx,lo,hi)
    if v in [0,2]:
        loading_start=max(25,cx+28)
        p.rect(loading_start,-p.half if v==0 else 11,72,-11 if v==0 else p.half,C["blue"])
        p.label((loading_start+72)/2,-15 if v==0 else 15,"LOADING",13,C["white"])
    elif v==1:
        p.rect(-72,11,-30,p.half,C["pale"])
        for x in [-64,-54,-44]:p.person(x,15)
    elif v==3:
        p.rect(10,-p.half,72,-11,C["road"])
        p.line([(10,-p.half),(72,-p.half)],C["red"],.7)
        p.car(43,-14,-1,"bus-40")
        p.person(24,top-5);p.person(33,top-5)
    else:
        p.rect(-74,-p.half,-36,-11,C["jade"])
        p.bicycle(-54,-15,-1)
    for xx in [cx-5,cx+3,cx+9]:p.person(xx,top-6)
    p.car(-58,5.5,1);p.car(54,-5.5,-1,"sedan-white")
    p.feature(1,cx,lo,"Front-door crossing","The crossing aligns with the school frontage.")
    fx,fy=[(48,-15),(-52,15),(59,15),(43,-14),(-54,-15)][v]
    ft=["School-side pickup","Arrival waiting area","Opposite-side pickup","Bus arrival space","Bicycle arrival area"][v]
    fb=["Passengers reach the school without crossing the street.",
        "Waiting space occupies the curb edge, outside the travel lanes.",
        "The marked crossing connects the pickup bay to the school.",
        "The bus boards directly at the school-side curb.",
        "Bicycle arrival space is separate from passenger loading."][v]
    p.feature(2,fx,fy,ft,fb)
    p.feature(3,cx+13,top-6,"Waiting outside traffic","Sidewalk space supports arrival and dismissal.")


def family_accessible_crossing(p,v):
    p.street(parking=8 if v>1 else 0,lane=11,median=8 if v==4 else 0)
    lo=-p.half;hi=p.half
    if v in [2,3]:lo=p.extension(0,-1,6,36);hi=p.extension(0,1,6,36)
    p.crosswalk(0,lo,hi,width=12 if v==1 else 10)
    if v==4:p.refuge(0,8)
    # Blue guidance line is an explanatory overlay, not pavement marking.
    p.line([(0,lo-8),(0,hi+8)],C["blue"],.45,dash=(1,1.5))
    if v==3:
        p.planter(19,hi+3,10,3);p.planter(-19,lo-3,10,3)
    p.traffic()
    width=12 if v==1 else 10
    p.dimension(-width/2,lo-10,width/2,lo-10,f"{width} ft crossing")
    p.feature(1,0,lo-4,"Aligned route","The crossing connects the two sidewalk approaches.")
    p.feature(2,3,hi+1,"Detectable warning","The warning band marks the roadway edge.")
    p.feature(3,0,0 if v==4 else hi+7,"Clear passage","Furniture and planting stay outside the route.")


def family_corner_clearance(p,v):
    p.street(parking=8);p.intersection(22,x=5,tee=v==3)
    for x in [-14,24]:p.crosswalk(x,stops=False)
    p.horizontal_crosswalk(27,-6,16)
    if v in [1,4]:p.horizontal_crosswalk(-27,-6,16)
    if v in [2,4]:
        for s in [-1,1]:p.planter(-29,s*15,12,4)
    for s in [-1,1]:
        for x in [-61,59]:p.car(x,s*15,1 if s==1 else -1,"sedan-white")
    if v==0:p.rect(-38,11,-22,19,C["pale"])
    elif v==1:p.rect(33,-19,45,-11,C["pale"])
    elif v==3:
        p.rect(-40,-19,52,-11,C["pale"]);p.planter(0,-15,20,4)
    p.car(-55,5.5,1);p.car(55,-5.5,-1)
    p.feature(1,-27,15,"Open sight line","The approach corner is kept free of parked vehicles.")
    p.feature(2,-14,-12,"Visible pedestrian","The crossing remains legible at the intersection.")
    p.feature(3,57,15,"Parking farther back","Curb activity begins beyond the corner space.")


def family_protected_intersection(p,v):
    lane=11;p.street(lane=lane,bike=7,buffer=4,trees=False)
    ix=[0,8,-8,0,12][v];sidew=22 if v!=3 else 26
    p.intersection(sidew,x=ix,tee=v==4)
    sw=sidew/2;h=p.half
    # Restore protected bikeways through the horizontal approaches.
    for s in [-1,1]:
        yc=s*(lane+4+3.5)
        p.rect(-79,min(s*(lane+4),s*h),79,max(s*(lane+4),s*h),C["jade"])
        for k in range(5):
            xx=ix-sw+2+k*(sidew-4)/5
            p.rect(xx,yc-3.4,xx+2,yc+3.4,C["green"])
        for side in [-1,1]:
            p.rect(ix+side*sw+(1 if side==1 else -7),min(s*lane,s*(lane+4)),
                   ix+side*sw+(7 if side==1 else -1),max(s*lane,s*(lane+4)),C["sidewalk"],C["white"],radius=1)
        p.bicycle(-58 if s==1 else 58,yc,1 if s==1 else -1)
    for xx in [ix-sw-13,ix+sw+13]:p.crosswalk(xx,y1=-h,y2=h,stops=False,ramps=True)
    p.car(-55,5.5,1);p.car(57,-5.5,-1,"sedan-white")
    p.rider(-35,h-3.5,1);p.rider(36,-h+3.5,-1)
    if v==1:p.rect(ix-sw+2,h+5,ix+sw-2,h+11,C["jade"])
    if v==2:
        for s in [-1,1]:p.planter(ix+sw+15,s*(lane+2),11,2.5)
    if v==3:p.horizontal_crosswalk(h+8,ix-sw,ix+sw,width=10)
    p.feature(1,ix-sw-4,lane+2,"Corner protection","Small islands maintain separation at the approach.")
    p.feature(2,ix,h-3.5,"Legible bicycle path","Green crossing areas connect the bikeway segments.")
    p.feature(3,ix+sw+13,4,"Separate crossing spaces","Walking and cycling paths are shown independently.")


def family_setback_crossing(p,v):
    p.street(parking=0,lane=11,bike=7,buffer=4,trees=False)
    ix=[-12,0,12,0,-8][v];gap=[18,22,28,34,26][v]
    h=p.half;bc=h-3.5
    p.rect(ix-gap/2,11,ix+gap/2,48,C["road"])
    p.rect(-79,15,79,22,C["jade"])
    p.line([(ix-gap/2,22),(ix-gap/2,48)],C["white"],.4)
    p.line([(ix+gap/2,22),(ix+gap/2,48)],C["white"],.4)
    for x in range(round(ix-gap/2)+1,round(ix+gap/2),4):p.rect(x,15,x+2,22,C["green"])
    for sx in [ix-gap/2-5,ix+gap/2+5]:p.rect(sx-3,11,sx+3,15,C["sidewalk"],C["white"],radius=1)
    p.horizontal_crosswalk(32,ix-gap/2,ix+gap/2,width=9)
    if v in [1,4]:p.rect(ix-gap/2+1,38,ix-1,40,C["white"])
    if v==2:p.planter(ix+gap/2+12,13,14,2.5)
    if v==3:p.line([(ix,42),(ix,27)],C["gold"],.3)
    p.car(-51,5.5,1);p.car(50,-5.5,-1);p.rider(-32,bc,1)
    p.feature(1,ix,18.5,"Setback bicycle crossing","The bicycle path is separate from the vehicle junction.")
    p.feature(2,ix+gap/2+5,13,"Protected approach","Island ends frame the conflict area.")
    p.feature(3,ix,32,"Pedestrian crossing","The sidewalk crossing sits beyond the bikeway.")


def family_driveway(p,v):
    p.street(lane=11,bike=7,buffer=3,parking=0,trees=False)
    h=p.half;bc=h-3.5
    centers=[0] if v!=3 else [-25,27]
    widths=[16,22,30,16,24];dw=widths[v]
    for cx in centers:
        p.rect(cx-dw/2,h,cx+dw/2,47,C["light"])
        p.rect(cx-dw/2,11,cx+dw/2,14,C["road"])
        p.rect(cx-dw/2,14,cx+dw/2,h,C["jade"])
        p.line([(cx-dw/2,h+7),(cx+dw/2,h+7)],C["blue"],.35,dash=(1.5,1.5))
        for k in range(5):p.rect(cx-dw/2+1+k*dw/5,14,cx-dw/2+2+k*dw/5,h,C["green"])
        if v==4:
            p.poly([(cx-dw/2,h),(cx-dw/2-5,h+8),(cx+dw/2+5,h+8),(cx+dw/2,h)],C["sidewalk"])
    for xa,xb in [(-75,centers[0]-dw/2-4),(centers[-1]+dw/2+4,75)]:p.bollards(xa,xb,12.5,12)
    p.car(-53,5.5,1);p.car(53,-5.5,-1,"sedan-white");p.rider(-30,bc,1)
    p.person(centers[-1]+dw/2+9,h+5)
    p.feature(1,centers[0],bc,"Continuous bikeway","Green pavement carries the bicycle route across the access.")
    p.feature(2,centers[0],h+6,"Continuous sidewalk","The pedestrian route remains direct across the driveway.")
    p.feature(3,centers[-1]+dw/2+6,12.5,"Protection resumes","Separators stop at the driveway and restart beyond it.")


def family_two_way_bike(p,v):
    p.street(lane=11,parking=0,trees=False)
    by=19;bw=[12,14,16,14,12][v];buffer=[4,5,4,10,5][v]
    p.rect(-79,11,79,11+buffer,C["sidewalk"])
    p.rect(-79,11+buffer,79,11+buffer+bw,C["jade"])
    p.rect(-79,11+buffer+bw,79,11+buffer+bw+9,C["sidewalk"])
    mid=11+buffer+bw/2
    p.line([(-79,mid),(79,mid)],C["gold"],.23,dash=(4,5))
    p.bollards(-72,72,11+buffer/2,14)
    if v in [1,2]:
        gx=0;gw=20 if v==1 else 28
        p.rect(-gw/2,11,gw/2,11+buffer,C["road"])
        for x in range(-gw//2,gw//2,4):p.rect(x,11+buffer,x+2,11+buffer+bw,C["green"])
    if v==3:
        p.rect(-28,11,28,11+buffer,C["sidewalk"],C["white"],radius=2)
        p.rect(-24,11,24,13,C["gold"])
        p.line([(-24,11),(24,11)],C["red"],.55)
        p.crosswalk(17,11+buffer,11+buffer+bw,stops=False,ramps=False,width=8)
        p.person(8,16);p.car(-1,6,1,"bus-40")
    if v==4:
        p.rect(-5,11,5,11+buffer,C["sidewalk"])
        p.crosswalk(0,stops=True,ramps=False)
        p.crosswalk(0,11+buffer,11+buffer+bw,stops=False,ramps=False)
    p.bicycle(-55,mid-bw/4,-1);p.bicycle(55,mid+bw/4,1)
    p.rider(-25,mid+bw/4,1);p.rider(25,mid-bw/4,-1)
    if v!=3:p.car(-53,5.5,1)
    p.car(53,-5.5,-1)
    p.dimension(66,11+buffer,66,11+buffer+bw,f"{bw} ft bikeway")
    p.feature(1,-35,mid,"Two bicycle directions","The centerline separates opposing bicycle movements.")
    p.feature(2,0 if v==3 else 36,11+buffer/2,"Boarding island" if v==3 else "Continuous separation","The platform separates passengers from both bicycle directions." if v==3 else "The buffer separates the cycle track from traffic.")
    p.feature(3,0,mid if v in [1,2] else 11+buffer+bw+4,"Access coordination" if v in [1,2] else "Sidewalk alongside","Crossing points interrupt protection only where needed." if v in [1,2] else "Walking stays outside the two-way bicycle space.")


def family_bike_box(p,v):
    p.street(lane=11,bike=6,buffer=0,trees=False,n=2 if v==2 else 1)
    h=p.half;x=20;depth=[10,12,10,14,12][v]
    p.rect(x-depth,0,x,h,C["jade"])
    p.rect(x-depth-2,0,x-depth,h-6,C["white"])
    p.crosswalk(x+10,stops=False)
    if v==3:
        p.rect(x+20,-h,x+20+depth,0,C["jade"])
        p.rect(x+20+depth,-h+6,x+22+depth,0,C["white"])
        p.bicycle(x+20+depth/2,-5,-1)
    if v==4:
        p.rect(-79,h-6,0,h,C["jade"]);p.bollards(-75,-8,h-6.8,12)
    p.bicycle(x-depth/2,5,1);p.bicycle(-40,h-3,1)
    p.rider(x-depth/2,10,1);p.car(-30,5.5,1);p.car(71 if v==3 else 58,-5.5,-1)
    p.dimension(x-depth,-h-8,x,-h-8,f"{depth} ft box")
    p.feature(1,x-depth/2,4,"Bicycle waiting space","The box sits ahead of the motor-vehicle stop line.")
    p.feature(2,x-depth-2,9,"Set back vehicle queue","Drivers wait behind the bicycle space.")
    p.feature(3,x+10,-5,"Separate crosswalk","Pedestrian crossing space remains beyond the box.")


def family_two_stage_box(p,v):
    p.street(lane=11,bike=6,buffer=3,trees=False)
    ix=[0,8,-8,0,10][v];sidewidth=30 if v==4 else 22
    p.intersection(sidewidth,x=ix,tee=False)
    h=p.half;bx=ix+sidewidth/2+6;by=h+4
    p.rect(bx-5,by-4,bx+7,by+5,C["jade"],C["white"],radius=.4)
    if v==1:p.rect(ix-23,-h-9,ix-11,-h,C["jade"],C["white"])
    if v==2:p.rect(bx+7,by-4,bx+13,by+5,C["sidewalk"])
    if v==3:
        p.rect(bx-5,by-4,bx+15,by+5,C["jade"],C["white"],radius=.4)
        p.rider(bx+8,by,1)
    for s in [-1,1]:
        yy=s*(h-3);p.rect(-79,min(yy-3,yy+3),79,max(yy-3,yy+3),C["jade"])
        p.bicycle(-55 if s==1 else 55,yy,1 if s==1 else -1)
    # Numbered blue path is an explanatory route, not a pavement marking.
    p.line([(-45,h-3),(bx,h-3),(bx,by),(ix+5,by),(ix+5,-30)],C["blue"],.6,dash=(2,2))
    p.rider(-38,h-3,1);p.car(-49,5.5,1);p.car(48,-5.5,-1)
    p.feature(1,-22,h-3,"First movement","Ride straight across the first junction leg.")
    p.feature(2,bx,by,"Second-stage waiting","Reorient in a dedicated space outside through traffic.")
    p.feature(3,ix+5,-26,"Second movement","Continue with the next permitted crossing movement.")


def family_bike_transition(p,v):
    p.street(lane=11,parking=0,bike=7,buffer=3,trees=False)
    # Both bicycle-lane edges shift together. Clear bicycle width stays 7 ft.
    offset=[2,3,4,3,2][v];transition=[24,34,44,52,36][v]
    p.rect(-79,11,79,35,C["sidewalk"])
    inner=[(-79,14),(-transition/2,14),(transition/2,14+offset),(79,14+offset)]
    outer=[(x,y+7) for x,y in inner]
    p.poly(inner+list(reversed(outer)),C["jade"])
    p.line(inner,C["white"],.35);p.line(outer,C["white"],.35)
    if v in [1,3]:p.bollards(transition/2+4,73,12.5+offset/2,10)
    if v==2:p.planter(45,12.5+offset/2,22,2.5)
    if v==4:
        p.rect(-8,11,8,14+offset/2,C["road"])
        for x in [-7,-3,1,5]:p.rect(x,14+offset/2,x+1.8,21+offset/2,C["green"])
        p.rect(-8,21+offset/2,8,35,C["light"])
    p.bicycle(-55,17.5,1);p.bicycle(53,17.5+offset,1);p.rider(-35,17.5,1)
    p.car(-51,5.5,1);p.car(53,-5.5,-1)
    p.dimension(-transition/2,32,transition/2,32,f"{transition} ft transition")
    p.geometry.append(dict(kind="bicycle_transition",clear_bicycle_width_ft=7,lateral_shift_ft=offset,transition_ft=transition))
    p.feature(1,-transition/2,17.5,"Gradual lateral shift","Both edges shift together, preserving the bicycle lane width.")
    p.feature(2,45,12.5+offset/2,"Protection begins","Separator space is introduced outside the riding path.")
    p.feature(3,-45,5.5,"Stable through lane","The motor-vehicle lane keeps a continuous alignment.")


def family_parking_protection(p,v):
    p.street(lane=11,parking=8,bike=7,buffer=3,trees=False)
    h=p.half;bc=h-3.5
    p.parked(exclude=(-20,20));p.traffic()
    if v==1:
        p.rect(-16,11,16,19,C["pale"]);p.planter(0,15,24,5)
    if v==4:
        p.rect(-22,11,22,19,C["sidewalk"],C["white"])
        p.person(-7,15)
        p.crosswalk(14,19,h,stops=False,ramps=False,width=8)
    if v==2:
        p.crosswalk(0,stops=True)
        p.rect(-5,19,5,22,C["white"])
    if v==3:
        p.rect(-18,11,18,19,C["blue"]);p.label(0,15,"LOADING",13,C["white"])
    p.rider(-22,bc,1);p.rider(26,-bc,-1)
    p.feature(1,-42,bc,"Bikeway at the curb","The bicycle lane is outside the parked-car row.")
    p.feature(2,35,20.5,"Door buffer","A separate buffer lies between parking and cycling.")
    p.feature(3,0,15,"Managed access" if v else "Parking protection","Curb changes are coordinated with the bicycle path." if v else "The parked-car row separates riders from moving traffic.")


def family_buffered_bike(p,v):
    # Buffers differ in which interface they address, not just in color.
    buffer=[2,3,4,3,5][v];bike=[6,7,6,8,7][v]
    p.street(lane=11,parking=0,bike=bike,buffer=buffer,trees=False)
    if v in [2,4]:p.bollards(-72,72,11+buffer/2,10 if v==2 else 15)
    if v==1:
        for side in [-1,1]:p.planter(0,side*(11+buffer/2),28,2)
    if v==3:
        # Wider riding space allows a clear two-rider illustration, still one-way.
        p.rider(-15,11+buffer+2,1);p.rider(-15,11+buffer+6,1)
    else:p.rider(-24,11+buffer+bike/2,1)
    p.traffic()
    p.dimension(65,11+buffer,65,11+buffer+bike,f"{bike} ft riding space")
    p.feature(1,0,11+buffer/2,"Separate buffer band","The buffer is additional to the usable bicycle lane.")
    p.feature(2,31,11+buffer+bike/2,"Clear riding space","The green lane stays free of posts and planters.")
    p.feature(3,-38,-5.5,"Predictable traffic edge","Through lanes remain continuous along the segment.")


def family_boarding_island(p,v):
    p.street(lane=12,parking=0,trees=False)
    island=[9,10,9,10,11][v];bike=[7,7,8,7,8][v];length=[52,60,68,76,64][v]
    h=12;top=h+island;outer=top+bike
    p.rect(-79,h,79,outer+8,C["sidewalk"])
    p.rect(-79,top,79,outer,C["jade"])
    p.rect(-length/2,h,length/2,top,C["sidewalk"],C["white"],radius=2)
    p.rect(-length/2+4,h,length/2-4,h+2,C["gold"])
    p.line([(-length/2+3,h),(length/2-3,h)],C["red"],.55)
    if v in [1,3]:
        p.rect(-14,h+4,2,top-1,C["blue"]);p.label(-6,h+6,"SHELTER",11,C["white"])
    if v==2:p.planter(-length/2+10,h+island/2,9,3)
    accessx=length/2-9 if v!=4 else -length/2+9
    p.crosswalk(accessx,top,outer,stops=False,ramps=False,width=8)
    p.car(0,6,1,"bus-40");p.car(56,-6,-1,"sedan-white")
    p.rider(-45,top+bike/2,1);p.person(10,h+5)
    p.dimension(-length/2,outer+5,length/2,outer+5,f"{length} ft island")
    p.feature(1,0,h+4,"Boarding island","Passengers wait between the bus and the bikeway.")
    p.feature(2,-22,top+bike/2,"Bicycle bypass","The bicycle route passes behind the island.")
    p.feature(3,accessx,top+3,"Defined pedestrian access","A marked crossing connects sidewalk and platform.")


def family_curb_bus_stop(p,v):
    p.street(lane=12,parking=8,trees=False)
    h=p.half;length=[50,60,70,80,64][v];start=-length/2
    p.rect(start,10,-start,h,C["road"])
    p.line([(start,h),(-start,h)],C["red"],.7)
    p.car(0,15,1,"bus-40");p.car(71 if v==4 else 54,-6,-1,"sedan-blue")
    for x in [-63,64]:
        if (v==2 and x<0) or (v==4 and x>0):continue
        p.car(x,-16,-1,"sedan-white")
    if v in [1,3]:
        p.rect(-18,h+3,0,h+7,C["blue"]);p.label(-9,h+5,"SHELTER",11,C["white"])
    if v==2:p.crosswalk(-50,stops=True)
    if v==4:p.crosswalk(49,stops=True)
    p.person(13,h+4);p.person(20,h+5)
    p.dimension(start,h+10,-start,h+10,f"{length} ft curb zone")
    p.feature(1,12,h,"Boarding edge","A clear curb face aligns with the bus doors.")
    p.feature(2,-27,16,"Bus approach space","The curbside stop stays free of parked vehicles.")
    p.feature(3,1,h+6,"Sidewalk access","Waiting and shelter space sit outside the through route.")


def family_bus_bulb(p,v):
    p.street(lane=12,parking=8,trees=False)
    length=[44,52,60,68,56][v];h=p.half
    inner=p.extension(0,1,8,length,planted=v==4)
    p.line([(-length/2+3,inner),(length/2-3,inner)],C["red"],.6)
    p.car(-2,6,1,"bus-40");p.car(66 if v==2 else 52,-6,-1,"sedan-white")
    p.parked(exclude=(-length/2-8,length/2+8))
    if v in [1,3]:p.rect(-14,15,2,18,C["blue"])
    if v==2:p.crosswalk(length/2+11,stops=False)
    if v==3:p.crosswalk(-length/2-11,stops=False)
    p.person(15,15)
    p.dimension(-length/2,h+8,length/2,h+8,f"{length} ft bulb")
    p.feature(1,4,15,"Extended boarding area","The sidewalk reaches the travel-lane edge.")
    p.feature(2,-15,6,"In-lane bus stop","The bus serves the stop without pulling into parking space.")
    p.feature(3,42,16,"Curb transition","Parking resumes outside the boarding area.")


def family_bus_priority(p,v):
    p.street(n=2,lane=12,trees=False,oneway=v==4)
    p.rect(-79,12,79,24,C["red"])
    p.bus_lane_legend(-68,18,1)
    p.car(-2,18,1,"bus-40");p.car(-50,6,1,"sedan-blue");p.car(70 if v==1 else 52,-6,-1 if v!=4 else 1,"sedan-white")
    if v==0:
        p.line([(-79,12),(79,12)],C["white"],.4)
    elif v==1:
        p.crosswalk(47,stops=True)
    elif v==2:
        p.rect(35,12,79,24,C["road"]);p.line([(35,12),(79,12)],C["white"],.3,dash=(2,3));p.mark("right",58,18,1)
    elif v==3:
        p.rect(-12,24,30,31,C["sidewalk"]);p.rect(3,27,21,30,C["blue"])
    else:
        p.rect(-79,-24,79,-12,C["jade"]);p.bicycle(-40,-18,1)
    p.feature(1,-48,18,"Dedicated transit space","The red lane makes the bus allocation easy to read.")
    p.feature(2,45,12,"Approach coordination","Intersection and turning movements need a clear transition.")
    p.feature(3,-26,6,"Adjacent through lane","General traffic remains in a separate lane.")


def family_loading(p,v):
    p.street(lane=11,parking=8,trees=False)
    a,b=[(-28,28),(-40,18),(-16,42),(-48,-4),(8,58)][v]
    p.rect(a,11,b,19,C["blue"])
    p.label((a+b)/2,15,"LOADING",15,C["white"])
    if v==0:p.car((a+b)/2,15,1,"sedan-white")
    elif v==1:p.asset("delivery-van",(a+b)/2,15,length=20)
    elif v==2:p.asset("box-truck",(a+b)/2,15,length=28)
    elif v==3:
        p.planter(23,15,18,5);p.crosswalk(43,stops=True)
    else:
        p.crosswalk(-20,stops=True);p.person(27,24)
    p.car(-60,5.5,1);p.car(66 if v==3 else 56,-5.5,-1)
    for x in [-60,58]:p.car(x,-15,-1,"sedan-white")
    p.dimension(a,30,b,30,f"{b-a} ft bay")
    p.feature(1,(a+b)/2,15,"Defined loading bay","The curb allocation is separate from the through lane.")
    p.feature(2,b+4,15,"Clear bay end","Keep the loading envelope distinct from nearby uses.")
    p.feature(3,(a+b)/2,25,"Direct sidewalk access","Deliveries and passengers connect to the frontage.")


def family_parklet(p,v):
    p.street(lane=11,parking=8,trees=False)
    length=[24,36,48,40,32][v]
    p.rect(-length/2,11,length/2,19,C["sidewalk"],C["white"],radius=.5)
    p.planter(-length/2+2,15,3,6);p.planter(length/2-2,15,3,6)
    if v in [0,1,3]:
        for x in [-length/5,length/5]:
            p.ellipse(x,15,1.8,1.8,C["blue"])
            p.ellipse(x,12.5,.65,.65,C["slate"]);p.ellipse(x,17.5,.65,.65,C["slate"])
    elif v==2:
        p.rect(-13,12,13,14,C["blue"]);p.rect(-13,16,13,18,C["blue"])
    else:
        p.planter(-6,15,8,4);p.ellipse(7,15,2.2,2.2,C["blue"])
    p.line([(-length/2,11),(length/2,11)],C["slate"],.6)
    p.rect(-5,18.7,5,21,C["sidewalk"])
    if v==3:p.crosswalk(38,stops=True)
    p.parked(exclude=(-length/2-10,length/2+10))
    if v==3:
        p.car(-47,5.5,1);p.car(66,-5.5,-1);p.mark("straight",-26,-5.5,-1);p.mark("straight",0,5.5,1)
    else:p.traffic()
    p.person(0,24)
    p.dimension(-length/2,30,length/2,30,f"{length} ft parklet")
    p.feature(1,0,15,"Curbside public space","Seating occupies a defined portion of the parking edge.")
    p.feature(2,0,20,"Sidewalk connection","A direct opening connects the parklet to the sidewalk.")
    p.feature(3,length/2-2,15,"Protected ends","Planters frame the usable space and curb transitions.")


def family_daylighting(p,v):
    p.street(lane=11,parking=8,trees=False)
    x=[0,12,-12,0,8][v]
    if v!=4:p.crosswalk(x,stops=True)
    clear=[26,28,34,40,30][v]
    p.rect(x-clear,11,x-6,19,C["pale"])
    p.rect(x+6,-19,x+clear,-11,C["pale"])
    if v in [1,3]:
        p.bollards(x-clear+3,x-9,12,8);p.bollards(x+9,x+clear-3,-12,8)
    if v==2:
        p.planter(x-clear+5,15,6,4);p.planter(x+clear-5,-15,6,4)
    if v==4:
        p.extension(x,1,6,30);p.extension(x,-1,6,30);p.crosswalk(x,-13,13)
    # Far parking deliberately does not enter either open approach.
    p.car(-63,15,1,"sedan-white");p.car(65,-15,-1,"sedan-white")
    p.car(-55,5.5,1);p.car(56,-5.5,-1)
    p.dimension(x-clear,26,x-6,26,f"{clear-6} ft clear band")
    p.feature(1,x-clear/2,15,"Open crossing approach","The curb immediately before the crossing is kept clear.")
    p.feature(2,x,-p.half+3,"Visible pedestrian edge","Pedestrians can be seen before entering the crossing.")
    p.feature(3,63,-15,"Parking beyond the opening","The parking row begins outside the visibility area.")


def family_angled_parking(p,v):
    angle=[30,45,60,45,60][v];back=v in [3,4]
    # Exact 11 ft one-way aisle; parking strip depth follows the stall footprint.
    depth=19*math.sin(math.radians(angle))+9*math.cos(math.radians(angle))
    p.street(lane=11,parking=0,oneway=True,trees=False)
    p.rect(-79,11,79,11+depth,C["road"])
    p.rect(-79,11+depth,79,11+depth+8,C["sidewalk"])
    pitch=9/math.sin(math.radians(angle));a=math.radians(angle)
    dx=depth/math.tan(a)
    for i in range(7):
        x=-73+i*pitch
        p.line([(x,11),(x+(-dx if back else dx),11+depth)],C["white"],.25)
    for i in [1,3,5]:
        x=-73+i*pitch+pitch/2+(-dx/2 if back else dx/2)
        p.car(x,11+depth/2,1,"sedan-blue" if i==3 else "sedan-white",angle=(angle if back else -angle))
    p.car(-48,5.5,1);p.car(26,-5.5,1,"sedan-white");p.mark("straight",31,5.5,1)
    p.feature(1,-31,11+depth/2,"Angled parking row",f"{angle} degree {'back-in' if back else 'front-in'} spaces change the curb footprint.")
    p.feature(2,4,5.5,"One-way circulation","Both through lanes move in the indicated direction.")
    p.feature(3,42,11+depth+4,"Sidewalk outside stalls","Vehicle overhang and the walking route remain distinct.")


def family_parallel_parking(p,v):
    p.street(lane=11,parking=8,trees=False)
    p.parked(exclude=(-17,17));p.traffic()
    if v==0:
        p.line([(-12,11),(-12,19)],C["white"],.25);p.line([(12,11),(12,19)],C["white"],.25)
    elif v==1:
        p.rect(-14,11,14,19,C["blue"]);p.label(0,15,"LOADING",13,C["white"])
    elif v==2:
        p.extension(0,1,8,26,planted=True)
    elif v==3:
        p.rect(-16,11,16,19,C["pale"])
        for x in [-10,-3,4,11]:p.ellipse(x,15,.8,2.2,None,C["slate"],.25)
    else:
        p.extension(0,-1,6,30);p.crosswalk(0,-13,19)
    p.feature(1,-38,15,"Parallel parking bay","The parking strip has its own clear lane edge.")
    p.feature(2,0,15,"Purposeful curb break","The central bay serves a specific frontage need.")
    p.feature(3,32,5.5,"Continuous travel lane","Moving traffic remains outside the parked-car envelope.")


def family_speed_hump(p,v):
    p.street(lane=11,parking=8 if v in [1,4] else 0,bike=6 if v==2 else 0,buffer=2 if v==2 else 0,trees=False)
    centers=[0] if v!=3 else [-31,31]
    length=[12,14,16,12,14][v]
    for x in centers:
        p.rect(x-length/2,-11,x+length/2,11,C["gray"])
        for side in [-1,1]:
            for y in [-5.5,5.5]:p.poly([(x+side*length/2,y-3),(x+side*length/2,y+3),(x,y)],C["white"])
    if v==1:p.parked(exclude=(-26,26))
    if v==2:
        p.rider(-29,16,1);p.bollards(-70,70,12,12)
    if v==4:
        p.crosswalk(35,stops=True);p.parked(exclude=(-26,52))
    p.car(-61,5.5,1);p.car(60,-5.5,-1)
    p.dimension(centers[0]-length/2,-p.half-7,centers[0]+length/2,-p.half-7,f"{length} ft hump")
    p.feature(1,centers[0],-5.5,"Raised speed-control area","A short vertical treatment spans the through lanes.")
    p.feature(2,centers[0]-length/2,5.5,"Visible approach","Contrasting ramp marks show the treatment ahead.")
    p.feature(3,0 if v!=4 else 35,16 if v==2 else 0 if v==4 else p.half+4,
              "Level bicycle bypass" if v==2 else "Downstream crossing" if v==4 else "Sidewalk continuity",
              "The bicycle lane passes outside the raised footprint." if v==2 else "The crossing is spatially separated from the speed hump." if v==4 else "The pedestrian route remains outside the treatment.")


def family_speed_table(p,v):
    p.street(lane=12 if v==2 else 11,parking=8 if v in [1,4] else 0,bike=6 if v==3 else 0,buffer=2 if v==3 else 0,trees=False)
    length=[22,26,30,34,28][v];flat=length-12
    p.rect(-length/2,-p.n*p.lane_w,length/2,p.n*p.lane_w,C["gray"])
    p.rect(-flat/2,-p.lane_w,flat/2,p.lane_w,C["raised"])
    for side in [-1,1]:
        for yy in [-p.lane_w/2,p.lane_w/2]:p.poly([(side*length/2,yy-3),(side*length/2,yy+3),(side*flat/2,yy)],C["white"])
    if v in [2,4]:p.crosswalk(0,stops=False,ramps=False)
    if v==3:
        p.rider(-32,16,1);p.bollards(-70,70,12,12)
    p.car(-57,p.lane_w/2,1);p.car(57,-p.lane_w/2,-1);p.parked(exclude=(-length/2-10,length/2+10))
    p.dimension(-length/2,-p.half-7,length/2,-p.half-7,f"{length} ft table")
    p.feature(1,0,-5,"Flat table area","A longer raised plateau extends between the ramps.")
    p.feature(2,-length/2+3,5,"Approach ramp","Vehicle paths transition onto the raised surface.")
    p.feature(3,0,p.half+4,"Coordinated street edge","Drainage and sidewalk interfaces are resolved together.")


def family_speed_cushion(p,v):
    p.street(lane=11 if v!=2 else 12,parking=8 if v==4 else 0,trees=False)
    length=[10,12,14,12,14][v];wide=[6,6.5,7,6.5,6][v]
    centers=[0] if v!=3 else [-27,27]
    for x in centers:
        for yy in [-p.lane_w/2,p.lane_w/2]:
            p.rect(x-length/2,yy-wide/2,x+length/2,yy+wide/2,C["gray"],radius=.6)
            for side in [-1,1]:p.poly([(x+side*length/2,yy-wide/2+.6),(x+side*length/2,yy+wide/2-.6),(x,yy)],C["white"])
    p.car(-61,p.lane_w/2,1);p.car(60,-p.lane_w/2,-1,"sedan-white")
    if v==4:p.parked(exclude=(-26,26))
    p.dimension(centers[0]-length/2,-p.half-7,centers[0]+length/2,-p.half-7,f"{length} ft cushion")
    p.feature(1,centers[0],p.lane_w/2,"Individual cushions","Separate raised elements lie within each travel lane.")
    p.feature(2,centers[0],0,"Continuous gaps","The cushion layout leaves longitudinal wheel-path gaps.")
    p.feature(3,-28,-p.lane_w/2,"Approach alignment","Vehicles approach each cushion along a clear lane path.")


def family_chicane(p,v):
    p.street(lane=11,parking=8,trees=False)
    amplitude=[4,5,6,5,4][v];space=[26,32,38,44,30][v]
    # Both lane boundaries translate together, preserving each 11 ft lane.
    path=[(-79,0),(-space-14,0),(-space,amplitude),(0,amplitude),(space,-amplitude),(space+14,0),(79,0)]
    min_lane=min(11/math.sqrt(1+((b[1]-a[1])/(b[0]-a[0]))**2) for a,b in zip(path,path[1:]))
    assert min_lane>=10
    p.geometry.append(dict(kind="chicane",minimum_normal_lane_width_ft=round(min_lane,3),lateral_shift_ft=amplitude,spacing_ft=space))
    upper=[(x,y-11) for x,y in path];lower=[(x,y+11) for x,y in path]
    p.rect(-79,-19,79,19,C["sidewalk"])
    p.poly(upper+list(reversed(lower)),C["road"])
    p.line(upper,C["white"],.4);p.line(lower,C["white"],.4)
    p.line([(x,y-.23) for x,y in path],C["gold"],.2);p.line([(x,y+.23) for x,y in path],C["gold"],.2)
    if v in [0,2,4]:
        p.planter(-space/2,-15,16,5);p.planter(space/2,15,16,5)
    if v in [1,3]:
        p.bollards(-space-4,-5,-12,9);p.bollards(5,space+4,12,9)
    p.car(-63,5.5,1);p.car(63,-5.5,-1)
    p.feature(1,-space/2,amplitude,"Lateral deflection","The alignment shifts instead of running straight through.")
    p.feature(2,space/2,15,"Alternating street edge","Curb features create the sequence of bends.")
    p.feature(3,60,0,"Clear travel lanes","Both lanes remain at least 10 ft wide through the shifts.")


def family_turn_pocket(p,v):
    lane=11;med=[12,14,12,14,12][v]
    p.street(lane=lane,median=med,parking=0,trees=False)
    p.rect(-79,-med/2,79,med/2,C["road"])
    # Opposing left-turn pocket shown as a separated center allocation.
    start=[-25,-35,-45,-30,-40][v];end=48
    for side in [-1,1]:p.line([(-79,side*med/2),(79,side*med/2)],C["gold"],.25)
    p.poly([(-79,-med/2),(-79,med/2),(start,med/2),(start+20,-med/2)],C["sidewalk"],C["white"],.25)
    p.mark("left",20,0,1,length=10);p.car(-2,0,1,"sedan-white")
    if v==1:p.planter(-60,0,18,med-4)
    if v==2:
        # The median has become a turn lane here; the crossing must continue
        # through that center lane rather than leave an unmarked gap.
        old_median=p.median;p.median=0;p.crosswalk(55,stops=False);p.median=old_median
    if v==3:p.rect(51,-med/2,79,med/2,C["sidewalk"])
    if v==4:
        p.rect(-79,-med/2, -48,med/2,C["sidewalk"]);p.planter(-62,0,18,med-4)
    p.car(-58,med/2+5.5,1);p.car(71 if v==2 else 58,-med/2-5.5,-1)
    p.feature(1,22,0,"Dedicated turn pocket","Turning vehicles wait outside the through lane.")
    p.feature(2,start+9,0,"Tapered approach","The center allocation transitions into the turn lane.")
    p.feature(3,-36,med/2+5.5,"Continuous through movement","The adjacent lane retains its full width.")


def family_diverter(p,v):
    p.street(lane=11,trees=False);p.intersection(22,tee=v==4)
    if v in [0,1]:
        p.poly([(-12,-12),(-5,-12),(12,5),(12,12),(5,12),(-12,-5)],C["sidewalk"],C["white"])
        p.rect(-14,2.5,14,8.5,C["jade"])
        p.rect(-14,-8.5,14,-2.5,C["jade"])
        if v==1:p.planter(-8,-10.5,5,3);p.planter(8,10.5,5,3)
    elif v==2:
        p.rect(-4,-11,4,11,C["sidewalk"],C["white"])
        p.rect(-4,2,4,7,C["jade"])
        p.rect(-4,-7,4,-2,C["jade"])
    elif v==3:
        p.rect(-11,-4,11,4,C["sidewalk"],C["white"])
        p.rect(-7,-4,-2,4,C["jade"]);p.rect(2,-4,7,4,C["jade"])
    else:
        p.rect(-11,13,11,20,C["sidewalk"],C["white"]);p.rect(-3,13,3,20,C["jade"])
    p.car(-48,5.5,1);p.car(48,-5.5,-1)
    p.rider(-23,5.5,1)
    p.feature(1,0 if v<4 else -7,0 if v<4 else 16,"Filtered connection","The physical filter changes motor-vehicle circulation.")
    p.feature(2,-4.5 if v==3 else 0 if v==4 else -3,0 if v==3 else 16 if v==4 else 5,"Bicycle opening","A clear gap maintains the bicycle connection.")
    p.feature(3,24,-5.5,"Local street access","Access remains on the adjoining street segments.")


def family_greenway(p,v):
    p.street(lane=11,parking=8 if v in [0,2,4] else 0,trees=True)
    p.mark("sharrow",-27,5.5,1,10);p.mark("sharrow",-28 if v==2 else 29,-5.5,-1,10)
    p.rider(-3,5.5,1);p.rider(5,-5.5,-1)
    p.car(-62,5.5,1,"sedan-white");p.car(62,-5.5,-1)
    if v==0:p.extension(0,1,6,24,planted=True)
    if v==1:
        for yy in [-5.5,5.5]:p.rect(-8,yy-3,8,yy+3,C["gray"])
    if v==2:
        p.extension(30,1,6,30);p.crosswalk(30,-19,13)
    if v==3:
        p.rect(-3,-11,3,11,C["sidewalk"],C["white"])
        p.rect(-3,2,3,9,C["jade"]);p.rect(-3,-9,3,-2,C["jade"])
        p.ellipse(0,0,.4,.4,C["white"],C["slate"])
    if v==4:
        p.rect(-14,11,14,19,C["pale"])
        for x in [-8,0,8]:p.ellipse(x,15,.7,2,None,C["slate"],.2)
    p.feature(1,-22,5.5,"Shared neighborhood route","Riders use the local street rather than a separate bike lane.")
    p.feature(2,30 if v==2 else 0,0 if v==3 else 5.5 if v==1 else p.half-3,"Bicycle-permeable filter" if v==3 else "Context-specific treatment","Bicycle openings retain the route while motor traffic turns back." if v==3 else "Calming and curb use reinforce the route character.")
    p.feature(3,45,-5.5,"Two-way local access","The concept retains access in both directions.")


def family_one_way(p,v):
    if v==0:p.street(lane=11,parking=8,oneway=True,trees=False)
    elif v==1:p.street(lane=11,bike=7,buffer=3,oneway=True,trees=False)
    elif v==2:p.street(lane=12,parking=8,oneway=True,trees=False)
    elif v==3:p.street(lane=11,bike=6,buffer=2,oneway=True,trees=False)
    else:p.street(lane=11,parking=8,oneway=True,trees=False)
    for y in [-p.lane_w/2,p.lane_w/2]:
        p.car(-45 if y>0 else 25,y,1,"sedan-blue" if y>0 else "sedan-white")
        p.mark("straight",30 if y>0 else -25,y,1)
    if v==2:
        p.rect(-79,0,79,12,C["red"]);p.bus_lane_legend(-68,6,1);p.car(20,6,1,"bus-40")
    if v==3:
        # Contra-flow bicycle lane clearly marked with opposing direction.
        p.rect(-79,-p.half,79,-p.half+6,C["jade"])
        p.bicycle(-40,-p.half+3,-1);p.rider(27,-p.half+3,-1)
    if v==4:p.crosswalk(0,stops=True)
    if p.parking:p.parked(exclude=(-20,20))
    p.feature(1,-20,5.5,"One-way traffic","Both motor-vehicle lanes travel in the same direction.")
    p.feature(2,35,p.half-3,"Purposeful street edge","The curb allocation reflects the selected street use.")
    p.feature(3,-30,-p.half+3 if v==3 else -5.5,"Separate bicycle direction" if v==3 else "Clear lane assignment","Contra-flow cycling is shown in its own marked lane." if v==3 else "Lane markings communicate the permitted movement.")


def family_temp_walkway(p,v):
    p.street(lane=11,parking=8,trees=False)
    length=[40,50,60,46,56][v];h=p.half
    if v==1:
        p.rect(-25,h,25,h+10,C["gray"])
        for x in range(-25,25,5):p.line([(x,h),(min(x+8,25),h+8)],C["white"],.3)
        p.crosswalk(-45,stops=True);p.crosswalk(45,stops=True)
        p.line([(-65,h+6),(-45,h+6),(-45,-h-6),(45,-h-6),(45,h+6),(65,h+6)],C["blue"],.45,dash=(2,2))
        p.person(0,-h-6);p.car(-70,5.5,1);p.car(70,-5.5,-1)
        p.feature(1,0,h+5,"Closed sidewalk segment","Work occupies the original frontage route.")
        p.feature(2,0,-h-6,"Opposite-sidewalk detour","The route uses the continuous sidewalk across the street.")
        p.feature(3,45,0,"Two accessible crossings","Both ends connect through defined crossing locations.")
        return
    p.rect(-length/2,h,length/2,h+10,C["gray"])
    for x in range(round(-length/2),round(length/2),5):p.line([(x,h),(min(x+8,length/2),h+8)],C["white"],.3)
    # Protected temporary sidewalk occupies the former parking strip.
    p.rect(-length/2-13,12,length/2+13,18,C["pale"])
    p.line([(-length/2-13,12),(length/2+13,12)],C["slate"],.8)
    for x in range(round(-length/2-13),round(length/2+13),6):p.rect(x-1,10.8,x+1,12.8,C["white"],C["slate"],radius=.2)
    p.poly([(-length/2-18,h+5),(-length/2-18,16),(-length/2-12,12),(-length/2-8,18),(-length/2-10,h+5)],C["pale"])
    p.poly([(length/2+18,h+5),(length/2+18,16),(length/2+12,12),(length/2+8,18),(length/2+10,h+5)],C["pale"])
    p.line([(-length/2-16,h+6),(-length/2-16,16),(0,15),(length/2+16,16),(length/2+16,h+6)],C["blue"],.45,dash=(2,2))
    if v==2:
        p.rect(-4,15,4,h+10,C["pale"])
        p.line([(0,15),(0,h+10)],C["blue"],.45,dash=(2,2))
    if v==3:
        p.rect(-8,12,8,20,C["pale"])
        p.dimension(-6,12,-6,20,"8 ft")
    if v==4:p.crosswalk(-length/2-22,stops=True)
    p.person(0,15);p.car(-71 if v==4 else -57,5.5,1);p.car(57,-5.5,-1)
    p.feature(1,-length/4 if v==2 else 0,h+5,"Work area","The original sidewalk segment is unavailable.")
    p.feature(2,0,15,"Passing space" if v==3 else "Protected walking route","A local widening provides additional maneuvering space." if v==3 else "A continuous temporary path uses the parking edge.")
    p.feature(3,0 if v==2 else length/2+16,h+7 if v==2 else 18,"Frontage access" if v==2 else "Accessible transition","A clear opening reconnects the temporary path to the entrance." if v==2 else "Both ends reconnect to the existing sidewalk.")


def family_temp_bikeway(p,v):
    p.street(lane=11,parking=8,bike=0,trees=False)
    h=p.half;length=[40,50,60,48,56][v]
    p.rect(-length/2,h,length/2,h+9,C["gray"])
    p.rect(-79,13,79,19,C["jade"])
    p.line([(-79,11.7),(79,11.7)],C["white"],.4)
    if v==1:
        p.rect(-79,11,79,13,C["gray"],C["white"])
        for x in range(-75,76,10):p.line([(x,11),(x,13)],C["white"],.25)
    else:p.bollards(-73,73,12,12)
    if v==2:
        p.rect(-9,11,9,13,C["road"])
        for x in range(-8,9,4):p.rect(x,13,x+2,19,C["green"])
        p.rect(-9,19,9,40,C["light"])
    if v==3:
        p.crosswalk(0,13,19,stops=False,ramps=False,width=8)
        for yy in [14,16,18]:p.poly([(-15,yy-.7),(-15,yy+.7),(-13.5,yy)],C["white"])
        p.person(0,24)
    if v==4:
        p.crosswalk(40,stops=True)
        p.person(40,24)
    p.bicycle(-47,16,1);p.bicycle(50,16,1);p.rider(-31 if v==3 else -15,16,1)
    p.car(-53,5.5,1);p.car(63 if v==4 else 53,-5.5,-1)
    p.feature(1,-25,16,"Continuous bicycle route","The temporary lane remains in the street corridor.")
    p.feature(2,26,12,"Physical separation","Temporary separators stay outside the bicycle clear space.")
    p.feature(3,40 if v==4 else -18 if v==2 else 0,h+5,"Street crossing" if v==4 else "Pedestrian access" if v==3 else "Work-zone edge","The temporary route continues through the crossing approach." if v==4 else "A defined crossing connects pedestrians across the bikeway." if v==3 else "The work area and bicycle path remain distinct.")


def family_lane_assignment(p,v):
    p.street(n=2,lane=11,trees=False,median=0)
    x=43;p.crosswalk(x,stops=True)
    arrows=[("left","straight"),("straight","right"),("both-left","straight"),("straight","both-right"),("left","right")][v]
    p.mark(arrows[0],18,5.5,1,10);p.mark(arrows[1],18,16.5,1,10)
    p.car(-24,5.5,1,"sedan-blue");p.car(-48,16.5,1,"sedan-white")
    p.car(-17,-5.5,-1,"sedan-blue");p.car(-50,-16.5,-1,"sedan-white")
    p.line([(0,11),(36,11)],C["white"],.35)
    p.feature(1,18,5.5,"Inside-lane movement","The pavement arrow identifies the lane assignment.")
    p.feature(2,18,16.5,"Outside-lane movement","The adjacent lane has its own indicated movement.")
    p.feature(3,x-5-5,15,"Crossing approach","Stop lines remain 5 ft before the marked crossing.")


# Each variant changes geometry, access, operation, or the number of treatments.
# All descriptions refer to visible drawing content, not unverified outcomes.
FAMILIES = [
    ("high-visibility-crossing","Intersections and crossings","crosswalks",family_crosswalk,
     ["Two-lane crossing","Crossing on a parking street","Multilane crossing with refuge","Planted-median crossing","Wide pedestrian crossing"],
     "Continental markings, aligned landings, and a readable approach.",["refuge"]),
    ("curb-extension","Walking and accessibility","crosswalks",family_curb_extension,
     ["Paired curb extensions","Offset curb extensions","One-sided curb extension","Curb extensions with median refuge","Painted curb extensions"],
     "Reassign the parking edge to make the crossing and waiting space visible.",["curb"]),
    ("pedestrian-refuge","Walking and accessibility","crosswalks",family_refuge,
     ["Two-lane refuge island","Refuge on a four-lane street","Refuge on a parking street","Offset refuge path","Broad median refuge"],
     "A protected median opening divides the pedestrian crossing into stages.",["refuge"]),
    ("raised-crossing","Traffic calming","speed-and-calming",family_raised_crossing,
     ["Compact raised crossing","Raised crossing with parking","Raised transit-street crossing","Extended crossing plateau","Raised crossing with curb bulbs"],
     "Show how a crossing table connects the sidewalk edges.",["table"]),
    ("school-frontage","Walking and accessibility","school-zones",family_school_frontage,
     ["School-side passenger loading","School arrival waiting space","School pickup across the street","School-side bus arrival zone","School bicycle arrival space"],
     "Coordinate the school entrance, crossing, waiting area, and curb activity.",["curb"]),
    ("accessible-crossing","Walking and accessibility","accessibility",family_accessible_crossing,
     ["Aligned crossing landings","Broad accessible crossing","Curb bulbs and aligned ramps","Crossing with clear furniture zones","Accessible refuge connection"],
     "Keep a direct pedestrian route across the street and through each landing.",["refuge","curb"]),
    ("corner-visibility","Intersections and crossings","crosswalks",family_corner_clearance,
     ["Clear approach corner","Four-leg corner visibility","Planted corner parking breaks","T-intersection visibility","Paired corner sight-line spaces"],
     "Separate parked vehicles and curb activity from the crossing approaches.",["curb"]),
    ("protected-intersection","Bikeways","bikeways",family_protected_intersection,
     ["Protected four-leg junction","Junction with bicycle waiting area","Planted protected corners","Broad side-street bike crossing","Protected T-intersection"],
     "Make bicycle continuity, corner protection, and crossing spaces explicit.",["bike"]),
    ("setback-bike-crossing","Bikeways","bikeways",family_setback_crossing,
     ["Compact setback bike crossing","Stop-controlled side-street crossing","Broad access bike crossing","Divided side-street approach","Setback crossing with waiting area"],
     "Separate the bicycle crossing from the vehicle junction and sidewalk crossing.",["bike"]),
    ("bikeway-driveway","Bikeways","bikeways",family_driveway,
     ["Narrow driveway across a bikeway","Two-way driveway across a bikeway","Commercial driveway crossing","Paired driveway crossings","Driveway with flared apron"],
     "Continue the bicycle and pedestrian routes across a driveway opening.",["bike"]),
    ("two-way-cycle-track","Bikeways","bikeways",family_two_way_bike,
     ["Two-way cycle track at the curb","Cycle track at a local driveway","Wide cycle track access crossing","Two-way cycle track behind a boarding island","Pedestrian crossing of a cycle track"],
     "Show both bicycle directions and keep the adjacent walking route distinct.",["bike"]),
    ("bike-box","Bikeways","bikeways",family_bike_box,
     ["Single-approach bike box","Deep bicycle waiting box","Bike box across two lanes","Paired-direction bicycle box","Protected approach to a bike box"],
     "Place bicycle waiting space ahead of the motor-vehicle queue.",["bike"]),
    ("two-stage-turn","Bikeways","bikeways",family_two_stage_box,
     ["Two-stage bicycle turn","Paired two-stage turn spaces","Turn box with refuge edge","Expanded two-stage bicycle queue","Two-stage turn at a broad junction"],
     "Explain the first crossing, reorientation, and second crossing as separate moves.",["bike"]),
    ("bikeway-transition","Bikeways","bikeways",family_bike_transition,
     ["Painted-to-buffered bikeway shift","Transition to post protection","Transition to planted separation","Long protected-bikeway transition","Bikeway transition at access"],
     "Keep a continuous bicycle path while the separation and alignment change.",["bike"]),
    ("parking-protected-bike","Bikeways","bikeways",family_parking_protection,
     ["Parking-protected bicycle lane","Planted gap in the parking row","Crossing a parking-protected lane","Loading beside a protected lane","Passenger access island beside a bikeway"],
     "Distinguish the riding lane, door buffer, parking row, and travel lane.",["bike"]),
    ("buffered-bike-lane","Bikeways","bikeways",family_buffered_bike,
     ["Painted bicycle buffer","Bikeway with planted buffer","Post-separated bicycle lane","Wide one-way bicycle lane","Broad bikeway protection band"],
     "The separation band is additional to the usable bicycle space.",["bike"]),
    ("transit-boarding-island","Transit","transit",family_boarding_island,
     ["Compact transit boarding island","Boarding island with shelter","Wide bikeway behind a stop","Long sheltered boarding island","Boarding island with rear access"],
     "A bicycle bypass runs behind the passenger platform and its access crossing.",["transit"]),
    ("curbside-bus-stop","Transit","transit",family_curb_bus_stop,
     ["Curbside bus stop","Sheltered curbside bus stop","Far-side curbside stop","Long curbside stopping zone","Near-side curbside stop"],
     "Keep the bus approach, boarding edge, and sidewalk waiting area clear.",["transit"]),
    ("bus-bulb","Transit","transit",family_bus_bulb,
     ["Compact in-lane bus bulb","Sheltered bus bulb","Bus bulb before a crossing","Bus bulb beyond a crossing","Planted bus-bulb ends"],
     "The sidewalk extends through the parking strip to meet the bus lane edge.",["curb","transit"]),
    ("bus-priority-lane","Transit","transit",family_bus_priority,
     ["Continuous curbside bus lane","Bus lane at a pedestrian crossing","Bus-lane turning transition","Bus lane with boarding space","One-way transit and bicycle street"],
     "A clear transit allocation connects to its intersection and stop conditions.",["bus-lane","markings"]),
    ("curb-loading","Curb and parking","curb-parking-loading",family_loading,
     ["Passenger loading bay","Van loading bay","Long delivery loading bay","Loading beside a planted curb break","Loading beyond a crossing"],
     "Make the loading envelope and sidewalk connection visible.",["loading"]),
    ("parklet","Curb and parking","curb-parking-loading",family_parklet,
     ["Two-table parklet","Long curbside seating area","Linear seating parklet","Parklet beside a crossing","Planted pocket parklet"],
     "Convert a portion of the parking edge into connected public space.",["curb"]),
    ("daylighting","Walking and accessibility","crosswalks",family_daylighting,
     ["Open crossing approaches","Post-defined daylighting","Planted daylighting ends","Extended clear approach zones","Daylighting with curb extensions"],
     "Keep the approach side of the crossing visible and free of parked vehicles.",["curb"]),
    ("angled-parking","Curb and parking","curb-parking-loading",family_angled_parking,
     ["30-degree front-in parking","45-degree front-in parking","60-degree front-in parking","45-degree back-in parking","60-degree back-in parking"],
     "Compare stall angle, parking depth, and one-way circulation in plan.",["angled-parking"]),
    ("parallel-parking","Curb and parking","curb-parking-loading",family_parallel_parking,
     ["Marked parallel parking","Loading break in a parking row","Planted break in a parking row","Bicycle parking in the curb lane","Parking row at a crossing"],
     "Define the parking strip and give each curb break a clear purpose.",["markings"]),
    ("speed-hump","Traffic calming","speed-and-calming",family_speed_hump,
     ["Compact speed hump","Speed hump on a parking street","Speed hump with level bicycle bypasses","Paired speed humps","Speed hump before a crossing"],
     "Show the footprint and approach markings of a short raised treatment.",["hump","markings"]),
    ("speed-table","Traffic calming","speed-and-calming",family_speed_table,
     ["Short speed table","Speed table with parking","Speed table with a crossing","Speed table with level bicycle bypasses","Crossing table between parking bays"],
     "A flat plateau lies between the vehicle approach ramps.",["table"]),
    ("speed-cushion","Traffic calming","speed-and-calming",family_speed_cushion,
     ["Paired lane cushions","Extended lane cushions","Cushions on wider lanes","Repeated cushion sequence","Cushions on a parking street"],
     "Individual cushions leave longitudinal gaps between raised areas.",["cushion"]),
    ("chicane","Traffic calming","speed-and-calming",family_chicane,
     ["Compact planted chicane","Post-defined chicane","Broad planted chicane","Long chicane transition","Alternating curbside chicane"],
     "Translate both travel lanes together through a sequence of lateral shifts.",["curb"]),
    ("turn-pocket","Markings and operations","striping-intersections",family_turn_pocket,
     ["Center left-turn pocket","Planted-median turn pocket","Turn pocket at a crossing","Turn pocket between islands","Long median approach pocket"],
     "Reserve center space for turning vehicles while keeping through lanes continuous.",["median","markings"]),
    ("traffic-diverter","Traffic calming","speed-and-calming",family_diverter,
     ["Diagonal neighborhood filter","Planted diagonal diverter","East-west motor-vehicle filter","North-south motor-vehicle filter","Filtered T-intersection"],
     "A physical filter changes driving routes while retaining a bicycle opening.",["diverter"]),
    ("neighborhood-greenway","Street context","bikeways",family_greenway,
     ["Greenway with planted curb break","Greenway with speed cushions","Greenway crossing treatment","Greenway with a modal filter","Greenway with curbside bike parking"],
     "Combine shared-lane bicycle travel with a specific neighborhood treatment.",["neighborhood","diverter","cushion"]),
    ("one-way-allocation","Markings and operations","striping-intersections",family_one_way,
     ["One-way street with parking","One-way protected-bikeway street","One-way street with bus priority","One-way street with contra-flow cycling","One-way street at a crossing"],
     "Make traffic direction and the allocation of the street edge unambiguous.",["one-way","contra-flow","bus-lane","markings"]),
    ("temporary-walkway","Walking and accessibility","temporary-traffic-control",family_temp_walkway,
     ["Short protected sidewalk bypass","Detour using the opposite sidewalk","Sidewalk bypass with frontage access","Sidewalk bypass with passing space","Sidewalk bypass at a crossing"],
     "A protected temporary pedestrian route reconnects to both sidewalk ends.",["temporary"]),
    ("temporary-bikeway","Bikeways","temporary-traffic-control",family_temp_bikeway,
     ["Temporary protected bicycle lane","Temporary bikeway with continuous barrier","Temporary bikeway at access","Temporary bikeway at pedestrian access","Temporary bikeway at a street crossing"],
     "Maintain a continuous bicycle route beside a defined work area.",["temporary"]),
    ("intersection-lane-use","Markings and operations","striping-intersections",family_lane_assignment,
     ["Left-turn and through lanes","Through and right-turn lanes","Shared-left and through lanes","Through and shared-right lanes","Separate left and right approaches"],
     "Source pavement arrows show each lane movement before the pedestrian crossing.",["markings"]),
]


def make_specs():
    specs=[]
    for fam,cat,topic,fn,titles,subtitle,sources in FAMILIES:
        for v,title in enumerate(titles):
            ident=f"plan-{fam}-{v+1:02d}"
            related=[f"/topics/{topic}/"]
            topics=[topic]
            if fam in ["school-frontage","accessible-crossing","corner-visibility","raised-crossing"]:
                if "crosswalks" not in topics:topics.append("crosswalks");related.append("/topics/crosswalks/")
            if fam in ["transit-boarding-island","protected-intersection","setback-bike-crossing","bikeway-driveway"] and "bikeways" not in topics:
                topics.append("bikeways");related.append("/topics/bikeways/")
            specs.append(dict(id=ident,title=title,subtitle=subtitle,description=subtitle,
                              alt=f"Plan-view concept of {title.lower()}, with three numbered annotations explaining the visible street layout.",
                              category=cat,view="plan",src=f"/illustrations/plans/{ident}.webp",
                              thumb=f"/illustrations/plans/thumbs/{ident}.webp",width=W,height=H,
                              topics=topics,keywords=list(dict.fromkeys([fam.replace('-',' '),title.lower(),topic.replace('-',' ')])),
                              related=related,source_urls=[SOURCES[s] for s in sources],concept=True,
                              recipe=dict(family=fam,variant=v+1),_fn=fn,_v=v))
    assert len(specs)==180
    return specs


def render(spec):
    p=Plan(spec);spec["_fn"](p,spec["_v"]);im=p.finish()
    path=OUT/f"{spec['id']}.webp";im.save(path,"WEBP",quality=90,method=6)
    thumb=im.resize((480,300),Image.Resampling.LANCZOS)
    thumb.save(OUT/"thumbs"/path.name,"WEBP",quality=85,method=5)
    clean={k:v for k,v in spec.items() if not k.startswith("_") and k!="subtitle"}
    clean["recipe"]["geometry"]=p.geometry
    clean["annotations"]=[dict(number=n,title=title,text=body,x_ft=x,y_ft=y)
                          for n,x,y,title,body in p.features]
    clean["description"]=(spec["title"]+". "+" ".join(body for _,_,_,_,body in p.features))
    clean["alt"]=("Plan view: "+spec["title"]+". "+"; ".join(title for _,_,_,title,_ in p.features)+".")
    assert [n for n,_,_,_,_ in p.features]==[1,2,3], spec["id"]
    for _,x,y,_,_ in p.features:
        px,py=p.p(x,y)
        assert 46*SS<=px<=1184*SS and 172*SS<=py<=893*SS,(spec["id"],"callout outside drawing",x,y)
    if spec["recipe"]["family"] in {"accessible-crossing","two-stage-turn","temporary-walkway"} or (spec["recipe"]["family"]=="pedestrian-refuge" and spec["recipe"]["variant"]==4):
        clean["description"]+=" The blue dashed path is an explanatory overlay."
    clean["sha256"]=hashlib.sha256(path.read_bytes()).hexdigest()
    clean["bytes"]=path.stat().st_size
    return clean,dict(id=spec["id"],text_boxes=len(p.text_bounds),features=len(p.features),vehicles=len(p.vehicles),geometry=p.geometry)


def contacts(items,prefix="plans",per=12):
    QA.mkdir(parents=True,exist_ok=True)
    for batch in range(math.ceil(len(items)/per)):
        group=items[batch*per:(batch+1)*per]
        cols=3;rows=math.ceil(len(group)/cols);cw,ch=533,370
        im=Image.new("RGB",(cols*cw,rows*ch+56),C["cream"]);d=ImageDraw.Draw(im)
        f=ImageFont.truetype(str(FONTS/"AlbertSans-Medium.ttf"),18)
        d.text((18,15),f"STREET DESIGN STUDIO / PLAN REVIEW {batch+1:02d}",font=f,fill=C["slate"])
        for i,it in enumerate(group):
            a=Image.open(OUT/f"{it['id']}.webp").resize((520,325),Image.Resampling.LANCZOS)
            x=7+(i%cols)*cw;y=52+(i//cols)*ch;im.paste(a,(x,y))
            d.text((x+4,y+330),it["id"].replace("plan-","")[:48],font=f,fill=C["slate"])
        im.save(QA/f"{prefix}-contact-{batch+1:02d}.jpg",quality=90)


def main():
    ap=argparse.ArgumentParser();ap.add_argument("--sample",action="store_true");ap.add_argument("--start",type=int,default=0);ap.add_argument("--count",type=int);args=ap.parse_args()
    OUT.mkdir(parents=True,exist_ok=True);(OUT/"thumbs").mkdir(exist_ok=True);QA.mkdir(parents=True,exist_ok=True)
    specs=make_specs()
    if args.sample:
        # First ten families give a useful sample of crossings and bikeways.
        specs=[specs[i*5] for i in range(10)]
    else:specs=specs[args.start:args.start+args.count if args.count else None]
    items=[];checks=[]
    for i,s in enumerate(specs):
        item,check=render(s);items.append(item);checks.append(check)
        if (i+1)%10==0:print(f"Rendered {i+1}/{len(specs)}",flush=True)
    if args.sample:
        contacts(items,"plans-sample",10)
        (QA/"plans-sample.json").write_text(json.dumps(items,indent=2)+"\n")
    else:
        manifest=ROOT/"data/illustrations/plans.json"
        if args.start or args.count:
            existing=json.loads(manifest.read_text()) if manifest.exists() else []
            byid={x["id"]:x for x in existing};byid.update({x["id"]:x for x in items})
            items=list(byid.values())
        items.sort(key=lambda x:x["id"])
        manifest.write_text(json.dumps(items,indent=2)+"\n")
        contacts(items)
        (QA/"plans-geometry-check.json").write_text(json.dumps(checks,indent=2)+"\n")
        hashes=[it["sha256"] for it in items]
        assert len(hashes)==len(set(hashes)),"Duplicate illustration bytes"
    print(json.dumps(dict(count=len(items),bytes=sum(it["bytes"] for it in items),manifest=str(ROOT/"data/illustrations/plans.json"))))


if __name__=="__main__":main()
