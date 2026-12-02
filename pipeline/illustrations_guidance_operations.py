#!/usr/bin/env python3
"""Source-bound original figures for markings and temporary traffic control.

Each recipe names one actual CA MUTCD paragraph and a distinct geometric or
operational mechanism. Source sections already containing artwork are excluded.
Rendered dimensions are only shown when explicitly authored from that paragraph.
"""
from __future__ import annotations
import argparse, hashlib, html, json, math, re, textwrap
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/'data/illustrations/source-assets'
OUT=ROOT/'public/illustrations/guidance-operations'
MANIFEST=ROOT/'data/illustrations/guidance-operations.json'
QA=ROOT/'artifacts/illustrations'
W,H=1600,1000
P={'ink':'#00242E','emerald':'#00574A','jade':'#1B795A','green':'#6BD688','pale':'#D9F1D6','blue':'#568CBB','gray':'#E7E8E8','cream':'#EEEDE8','white':'#FFFFFF','orange':'#FF6622','yellow':'#EBC450','red':'#B84538','road':'#53656B','muted':'#52696C'}
OFFICIAL='https://dot.ca.gov/programs/safety-programs/camutcd'

@lru_cache(maxsize=20)
def font(size,bold=False):
    name='AlbertSans-Bold.ttf' if bold else 'AlbertSans-Regular.ttf'
    return ImageFont.truetype(str(SRC/'fonts'/name),size)

def text(d,xy,value,size=28,fill=None,bold=False,anchor=None):
    d.text(xy,str(value),font=font(size,bold),fill=fill or P['ink'],anchor=anchor)

def wrap(d,value,maxwidth,size=28):
    lines=[];line=''
    for word in value.split():
        candidate=(line+' '+word).strip()
        if d.textlength(candidate,font=font(size))>maxwidth and line:lines.append(line);line=word
        else:line=candidate
    if line:lines.append(line)
    return lines

def label(d,x,y,value,width=300,size=25,fill=None,bold=False):
    for i,line in enumerate(wrap(d,value,width,size)):text(d,(x,y+i*(size+7)),line,size,fill,bold)

def arrow(d,points,fill=None,width=8,head=18):
    fill=fill or P['jade'];d.line(points,fill=fill,width=width,joint='curve')
    a,b=points[-2],points[-1];angle=math.atan2(b[1]-a[1],b[0]-a[0])
    d.polygon([b,(b[0]-head*math.cos(angle-.5),b[1]-head*math.sin(angle-.5)),(b[0]-head*math.cos(angle+.5),b[1]-head*math.sin(angle+.5))],fill=fill)

def dashed(d,a,b,color=P['white'],width=7,dash=30,gap=30):
    dx,dy=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dy)
    if length==0:return
    for k in range(0,int(length),dash+gap):
        e=min(k+dash,length);d.line((a[0]+dx*k/length,a[1]+dy*k/length,a[0]+dx*e/length,a[1]+dy*e/length),fill=color,width=width)

def dimension(d,a,b,value,offset=0):
    a=(a[0],a[1]+offset);b=(b[0],b[1]+offset)
    d.line((a,b),fill=P['ink'],width=2)
    vertical=abs(a[0]-b[0])<abs(a[1]-b[1])
    for x,y in [a,b]:
        d.line((x-8 if vertical else x,y if vertical else y-8,x+8 if vertical else x,y if vertical else y+8),fill=P['ink'],width=2)
    mid=((a[0]+b[0])/2,(a[1]+b[1])/2)
    tw=d.textlength(value,font=font(25,True))
    if vertical:
        tx=mid[0]+18 if mid[0]+tw+35<W else mid[0]-tw-18
        d.rectangle((tx-5,mid[1]-19,tx+tw+5,mid[1]+19),fill=P['white'])
        text(d,(tx,mid[1]-17),value,25,bold=True)
        return
    d.rectangle((mid[0]-tw/2-10,mid[1]-19,mid[0]+tw/2+10,mid[1]+19),fill=P['white'])
    text(d,mid,value,25,bold=True,anchor='mm')

def bubble(d,x,y,n):
    d.ellipse((x-18,y-18,x+18,y+18),fill=P['emerald'])
    text(d,(x,y),n,23,P['white'],True,'mm')

@lru_cache(maxsize=20)
def asset(key):
    candidates={
      'car':SRC/'multiview/sedan-blue__top.png',
      'car2':SRC/'multiview/sedan-white__top.png',
      'truck':SRC/'multiview/box-truck__top.png',
      'person':SRC/'multiview/person__top.png',
      'bike':SRC/'multiview/cyclist__top.png',
      'worker':next(iter((SRC/'fp').rglob('FP-053*.png')),None),
      'wheelchair':next(iter((SRC/'fp').rglob('FP-056*.png')),None)}
    p=candidates.get(key)
    if p and p.exists():
        im=Image.open(p).convert('RGBA');return im.crop(im.getbbox())
    return None

def sprite(im,key,x,y,size=100,angle=0):
    art=asset(key)
    if art is None:return
    art=art.copy();art.thumbnail((size,size),Image.Resampling.LANCZOS)
    if angle:art=art.rotate(angle,expand=True,resample=Image.Resampling.BICUBIC)
    im.alpha_composite(art,(round(x-art.width/2),round(y-art.height/2)))

def road(d,y=330,height=240,x1=80,x2=1520,lanes=2,opposed=False):
    d.rounded_rectangle((x1,y,x2,y+height),radius=10,fill=P['road'])
    d.line((x1,y+12,x2,y+12),fill=P['white'],width=5)
    d.line((x1,y+height-12,x2,y+height-12),fill=P['white'],width=5)
    for n in range(1,lanes):
        yy=y+height*n/lanes
        if opposed:
            d.line((x1,yy-5,x2,yy-5),fill=P['yellow'],width=4);d.line((x1,yy+5,x2,yy+5),fill=P['yellow'],width=4)
        else:dashed(d,(x1,yy),(x2,yy),width=5)

def cone(d,x,y,r=10):
    d.rectangle((x-r,y-r/2,x+r,y+r/2),fill=P['ink'])
    d.ellipse((x-r*.65,y-r*.65,x+r*.65,y+r*.65),fill=P['orange'])
    d.ellipse((x-r*.24,y-r*.24,x+r*.24,y+r*.24),fill=P['white'])

def cones(d,points):
    for a,b in zip(points,points[1:]):
        length=math.hypot(b[0]-a[0],b[1]-a[1]);steps=max(1,int(length/45))
        for i in range(steps):cone(d,a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps)
    cone(d,*points[-1])

def hatch(d,box,fill=None):
    fill=fill or P['orange'];x1,y1,x2,y2=box
    d.rectangle(box,fill='#F4E3DB',outline=fill,width=3)
    for x in range(int(x1),int(x2),32):
        d.line((x,y1,min(x+40,x2),min(y1+40,y2)),fill=fill,width=3)
    text(d,((x1+x2)/2,(y1+y2)/2),'WORK SPACE',23,fill,True,'mm')

def person(d,x,y,color=None,scale=1):
    color=color or P['orange']
    d.ellipse((x-10*scale,y-70*scale,x+10*scale,y-50*scale),fill=P['ink'])
    d.line((x,y-48*scale,x,y-14*scale),fill=color,width=int(20*scale))
    d.line((x,y-15*scale,x-13*scale,y+15*scale),fill=P['ink'],width=int(8*scale))
    d.line((x,y-15*scale,x+13*scale,y+15*scale),fill=P['ink'],width=int(8*scale))
    d.line((x-19*scale,y-38*scale,x+19*scale,y-38*scale),fill=color,width=int(8*scale))

def badge(d,x,y,word,color=None):
    color=color or P['orange'];d.rounded_rectangle((x-70,y-27,x+70,y+27),radius=5,fill=color)
    text(d,(x,y),word,22,P['white'],True,'mm')

def afad(d,x,y,state='SLOW'):
    d.rectangle((x-45,y+25,x+45,y+65),fill=P['orange'],outline=P['ink'],width=2)
    d.line((x,y-25,x,y+35),fill=P['ink'],width=7)
    cy=y-35;radius=47
    points=[(x+radius*math.cos(math.pi/8+k*math.pi/4),cy+radius*math.sin(math.pi/8+k*math.pi/4)) for k in range(8)]
    d.polygon(points,fill=P['red'] if state=='STOP' else P['orange'],outline=P['ink'])
    text(d,(x,cy),state,19,P['white'] if state=='STOP' else P['ink'],True,'mm')

def panel(im,d,box,label_text):
    d.rounded_rectangle(box,radius=12,fill='#F5F7F6',outline='#CDD8D5',width=2)
    text(d,(box[0]+20,box[1]+18),label_text,25,bold=True)

def line_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','solid')
    if mode=='width':
        widths=o.get('widths',[52]);centers=[420,1120] if len(widths)==2 else [800]
        for i,(cx,ww) in enumerate(zip(centers,widths)):
            d.rectangle((cx-285,265,cx+285,640),fill=P['road'])
            d.rectangle((cx-ww/2,300,cx+ww/2,610),fill=P['white'])
            d.line((cx-ww/2,600,cx-ww/2,690),fill=P['ink'],width=2)
            d.line((cx+ww/2,600,cx+ww/2,690),fill=P['ink'],width=2)
            dimension(d,(cx-ww/2,680),(cx+ww/2,680),o['dimensions'][i])
            label(d,cx-280,195,o['labels'][i],560,28,bold=True)
        return
    if mode in ('palecontrast','palemask'):
        for i,yy in enumerate((340,585)):
            d.rectangle((150,yy-82,1450,yy+82),fill='#D6D6CC')
            if mode=='palecontrast':
                if i==1:d.line((200,yy,1400,yy),fill='#171C1E',width=62)
                d.line((200,yy,1400,yy),fill=P['white'],width=22)
            elif i==0:d.line((200,yy,1400,yy),fill='#171C1E',width=45)
            else:d.line((200,yy+30,1400,yy-30),fill=P['white'],width=18)
            label(d,170,yy-140,o['labels'][i],1240,28,bold=True)
        return
    if mode in ('edges','bikeedge'):
        d.rectangle((120,330,1470,610),fill=P['road'])
        if mode=='edges':
            d.line((120,350,1470,350),fill=P['white'],width=8)
            d.line((120,590,1470,590),fill=P['white'],width=8)
            arrow(d,[(250,405),(1250,405)],P['pale'])
            arrow(d,[(1250,535),(250,535)],P['pale'])
        else:
            d.rectangle((120,520,1470,610),fill=P['jade'])
            d.line((120,520,1470,520),fill=P['white'],width=8)
            sprite(im,'bike',700,565,90)
            arrow(d,[(220,565),(1300,565)],P['pale'])
            label(d,160,650,'Physical curb / roadway edge',1200,27)
        label(d,160,225,o['labels'][0],1200,29,bold=True)
        return
    rows=o.get('rows',2);ys=[310+i*(300/max(1,rows-1)) for i in range(rows)] if rows>1 else [450]
    colors=o.get('colors',[P['white']]*rows)
    for i,yy in enumerate(ys):
        half=100 if rows==1 else 70
        d.rectangle((120,yy-half,1470,yy+half),fill=P['road'])
        col=colors[min(i,len(colors)-1)]
        if mode in ('broken','pattern','comparison','dotted'):
            dash=o.get('dash',[70,25])[i%len(o.get('dash',[70,25]))];gap=o.get('gap',[210,75])[i%len(o.get('gap',[210,75]))]
            dashed(d,(160,yy),(1420,yy),col,o.get('width',10),dash,gap)
        elif mode in ('double','contrast'):
            wid=o.get('width',8)
            if mode=='contrast':d.line((160,yy,1420,yy),fill='#171C1E',width=42)
            d.line((160,yy-15,1420,yy-15),fill=col,width=wid);d.line((160,yy+15,1420,yy+15),fill=col,width=wid)
        elif mode=='wide':
            d.line((160,yy,1420,yy),fill=col,width=[8,20][i%2])
        elif mode=='remove':
            if i==0:dashed(d,(160,yy-20),(1420,yy+20),P['white'],7,65,100)
            d.line((160,yy+25,1420,yy-25),fill=P['white'],width=8)
            if i==0:arrow(d,[(200,yy-45),(700,yy-5),(1150,yy+40)],P['orange'])
        elif mode=='curve':
            pts=[(160+j*120,yy+int(45*math.sin(j/3))) for j in range(11)]
            d.line(pts,fill=col,width=8,joint='curve')
        else:d.line((160,yy,1420,yy),fill=col,width=o.get('width',10))
        labels=o.get('labels',[])
        if labels and i<len(labels):label(d,160,yy-half-55,labels[i],1200,26,bold=True)
        if o.get('arrows'):
            direction=o['arrows'][i%len(o['arrows'])]
            arrow(d,[(350 if direction>0 else 1150,yy-34),(1150 if direction>0 else 350,yy-34)],P['pale'],5)
    if o.get('flow'):
        yy=ys[0]
        for j,direction in enumerate(o['flow']):
            yp=yy-35 if j==0 else yy+35
            arrow(d,[(300 if direction>0 else 1300,yp),(1300 if direction>0 else 300,yp)],P['pale'],5)
    if o.get('maneuver'):
        yy=ys[0]
        pts=[(270,yy+40),(650,yy+40),(1000,yy-40),(1350,yy-40)] if o['maneuver']=='cross' else [(270,yy+40),(1050,yy+40),(1400,yy+105)]
        arrow(d,pts,P['blue'],8)
    if o.get('dimension'):
        if mode in ('double','contrast'):
            label(d,400,650,o['dimension'],1100,27,bold=True)
            arrow(d,[(800,630),(800,ys[0]+60),(800,ys[0])],P['blue'],4)
        else:dimension(d,(160,700),(560 if mode=='pattern' else 600,700),o['dimension'])
    if o.get('marker'):None

def markers_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','supplement');rows=2 if o.get('compare') else 1
    for rr in range(rows):
        y=310+rr*270 if rows==2 else 450
        d.rectangle((100,y-90,1500,y+90),fill=P['road'])
        if mode=='recess':
            d.rectangle((300,y-10,1200,y+30),fill='#71878B')
            d.rectangle((600,y-10,830,y+25),fill=P['ink'])
            d.polygon([(650,y+12),(680,y-2),(770,y-2),(800,y+12)],fill=P['yellow'])
            d.line((250,y-30,1100,y-30),fill=P['blue'],width=8)
            label(d,300,y-140,'Recess protects the marker from a plow blade',1000)
        elif mode=='countdown':
            for count,x in [(3,350),(2,780),(1,1200)]:
                for k in range(count):d.rounded_rectangle((x-10,y-55+k*28,x+10,y-35+k*28),3,fill=P['white'])
                text(d,(x,y+130),{3:'2,100 ft',2:'1,400 ft',1:'700 ft'}[count],26,anchor='mm')
            arrow(d,[(180,y+35),(1380,y+35)],P['pale'],5)
        elif mode=='faces':
            for x in (380,1080):
                d.polygon([(x-70,y+20),(x-30,y-28),(x+50,y-28),(x+80,y+20)],fill=P['cream'])
            d.line((318,y+18,446,y+18),fill=P['red'],width=12)
            d.line((1018,y+18,1146,y+18),fill=P['white'],width=12)
            label(d,240,y+120,o.get('labels',['Wrong-way face','Approach face'])[0],430,29)
            label(d,950,y+120,o.get('labels',['Wrong-way face','Approach face'])[1],430,29)
            arrow(d,[(380,y+100),(380,y+40)],P['red']);arrow(d,[(1080,y+100),(1080,y+40)],P['jade'])
        else:
            color=o.get('colors',[P['yellow'] if o.get('yellow') else P['white']])[rr%len(o.get('colors',[0]))]
            def cy(xx):return y if not o.get('curve') or xx<=700 else y-65*math.sin((xx-700)/760*math.pi/2)
            if mode not in ('substitute','solid-substitute','dotted-substitute'):
                if o.get('double'):
                    d.line((140,y-10,1460,y-10),fill=color,width=5);d.line((140,y+10,1460,y+10),fill=color,width=5)
                elif o.get('double_broken'):
                    for off in (-15,15):dashed(d,(140,y+off),(1460,y+off),color,6,100,140)
                elif o.get('solid'):
                    d.line((140,y,1460,y),fill=color,width=o.get('paint_width',6))
                elif o.get('curve'):
                    for xx in range(140,1460,240):
                        d.line([(xx+z,cy(xx+z)) for z in range(0,min(100,1460-xx)+1,10)],fill=color,width=6)
                else:dashed(d,(140,y),(1460,y),color,6,100,140)
            if mode=='solid-substitute':
                xs=list(range(170,1450,o.get('spacing',60)))
            elif mode=='dotted-substitute':
                xs=[170+j*240 for j in range(6)]
            elif mode=='substitute':
                xs=[180+g*240+k*min(30,100/max(1,o.get('per',3)-1)) for g in range(5) for k in range(o.get('per',3))]
            else:xs=list(range(180,1450,o.get('spacing',180) if rr==0 else o.get('spacing2',90)))
            for j,x in enumerate(xs):
                if o.get('paint_dots'):d.line((x-25,y,x+25,y),fill=P['white'],width=12)
                offsets=[-14,14] if o.get('pair') else [0]
                for off in offsets:
                    c=color
                    if o.get('reflective_every') and j%o['reflective_every']:c='#92A4A6'
                    yy=cy(x)
                    d.rounded_rectangle((x-8,yy+off-8,x+8,yy+off+8),2,fill=c)
                    if j%o.get('reflective_every',1)==0:d.line((x-6,yy+off+7,x+6,yy+off+7),fill=P['blue'],width=3)
            if o.get('labels'):
                label(d,140,y-145,o['labels'][min(rr,len(o['labels'])-1)],1200,27,bold=True)
            if o.get('dimension'):dimension(d,(xs[0],y+125),(xs[1],y+125),o['dimension'])
            if o.get('curve'):
                arrow(d,[(xx,cy(xx)+48) for xx in range(160,1441,80)],P['pale'])
            if o.get('advance'):
                dimension(d,(180,y+180),(700,y+180),'At least 5 seconds of approach travel')
        None

def crosswalk_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','bars');x=800;cw=o.get('wide',230)
    road(d,260,380,opposed=True)
    if o.get('island'):
        d.rounded_rectangle((710,420,900,480),radius=20,fill=P['cream'])
    if mode in ('transverse','ladder'):
        for xx in (x-cw/2,x+cw/2):d.rectangle((xx-8,260,xx+8,640),fill=P['white'])
    if mode!='transverse':
        for y in range(275,625,o.get('spacing',58)):
            if mode=='pairs':
                for off in (0,18):d.rectangle((x-cw/2,y+off,x+cw/2,y+off+9),fill=P['white'])
            else:d.rectangle((x-cw/2,y,x+cw/2,y+o.get('bar',21)),fill=P['white'])
    if o.get('ramps'):
        for y in (240,650):d.polygon([(680,y),(920,y),(885,y+35),(715,y+35)],fill=P['cream'],outline=P['ink'])
    if o.get('parking'):
        sprite(im,'car',490,304,130);sprite(im,'car2',1130,596,130,180)
        d.line((550,263,690,263),fill=P['red'],width=10)
        dimension(d,(550,230),(690,230),o.get('dimension','Clear approach'))
    if o.get('wheelpaths'):
        for y in (305,400,500,590):dashed(d,(130,y),(1450,y),P['blue'],3,16,9)
        label(d,130,670,'Bars positioned between wheel paths',900)
    if o.get('skew'):
        arrow(d,[(180,550),(500,520),(780,390),(1230,280)],P['blue'])
    else:
        arrow(d,[(200,540),(550,540)],P['pale']);arrow(d,[(1400,350),(1080,350)],P['pale'])
    sprite(im,'person',800,205,65);sprite(im,'person',800,690,65)
    None
    if o.get('dimension') and not o.get('parking'):dimension(d,(x-cw/2,700),(x+cw/2,700),o['dimension'])

def crossing_detail(im,d,r):
    o=r['o'];mode=o['mode'];d.rectangle((180,230,1420,690),fill=P['road'])
    if mode in ('barwidth','bargap','pairwidth','pairgap'):
        paired=mode.startswith('pair');width=35 if paired else 70;gap=width if paired else 150
        ys=[280,440,600] if not paired else [290,360,530,600]
        for y in ys:d.rectangle((400,y,1140,y+width),fill=P['white'])
        a=ys[0]+width if mode.endswith('gap') else ys[0]
        b=ys[1] if mode.endswith('gap') else ys[0]+width
        dimension(d,(1230,a),(1230,b),o['dimension'])
        d.line((1140,a,1260,a),fill=P['ink'],width=2);d.line((1140,b,1260,b),fill=P['ink'],width=2)
    elif mode=='elements':
        for y in (285,430,575):
            d.rectangle((540,y,1080,y+45),fill=P['white']);bubble(d,1150,y+22,(y-285)//145+1)
        text(d,(800,705),'At least three longitudinal elements',28,bold=True,anchor='mm')
    elif mode=='parallel':
        for y in (290,380,470,560):d.rectangle((540,y,1060,y+35),fill=P['white'])
        for y in (335,425,515,605):arrow(d,[(220,y),(440,y)],P['pale'])
        dimension(d,(540,215),(1060,215),'Bars parallel to approaching traffic')
    elif mode=='uniform':
        d.rectangle((760,230,840,690),fill=P['cream'])
        for x in (400,1000):
            for y in range(270,650,80):d.rectangle((x,y,x+220,y+30),fill=P['white'])
        dimension(d,(420,700),(1200,700),'Same element and gap dimensions')
    elif mode=='skew':
        for y in (300,390,480,570):d.polygon([(500,y),(930,y-90),(945,y-60),(515,y+30)],fill=P['white'])
        arrow(d,[(220,550),(440,505)],P['pale']);arrow(d,[(1140,350),(1340,305)],P['pale'])
        d.arc((270,300,570,600),-23,0,fill=P['blue'],width=4);label(d,240,235,'Rotate to approach direction',800,28,bold=True)
    label(d,210,175,o.get('label','Enlarged crosswalk geometry'),1100,27,bold=True)

def word_diagram(im,d,r):
    o=r['o'];mode=o['mode'];d.rectangle((210,210,1390,700),fill=P['road'])
    for x in (240,800,1360):d.line((x,220,x,690),fill=P['white'],width=5)
    if mode=='one-lane':
        text(d,(520,430),'ONLY',68,P['white'],True,'mm');arrow(d,[(520,610),(520,500)],P['white'],16,30)
        dimension(d,(280,270),(760,270),'Within one lane')
        sprite(im,'car',1080,540,150,90)
    elif mode=='spacing':
        for y,word in [(320,'AHEAD'),(600,'STOP')]:text(d,(520,y),word,56,P['white'],True,'mm')
        dimension(d,(1090,350),(1090,570),'4H to 10H spacing')
        dimension(d,(290,580),(290,620),'H')
    elif mode=='scale':
        text(d,(520,450),'ONLY',70,P['white'],True,'mm');text(d,(1080,450),'ONLY',52,P['white'],True,'mm')
        label(d,300,245,'Standard message',400,28,P['white'],True);label(d,870,245,'Below 25 mph',400,28,P['white'],True)
        dimension(d,(900,600),(1260,600),'Up to 25% smaller')
    elif mode=='three-lines':
        for y,word in [(290,'AHEAD'),(450,'TO'),(610,'STOP')]:text(d,(520,y),word,54,P['white'],True,'mm')
        arrow(d,[(1110,620),(1110,280)],P['pale']);label(d,900,200,'Read in travel order',450,27,bold=True)

def chevron_diagram(im,d,r):
    o=r['o'];mode=o['mode'];road(d,260,400,lanes=1)
    col=P['yellow'] if o.get('yellow') else P['white']
    if mode=='diagonal':
        for y in (380,530):d.line((130,y,1460,y),fill=col,width=6)
        for x in range(230,1400,130):d.line((x,380,x+80,530),fill=col,width=o.get('width',16))
        arrow(d,[(220,320),(1380,320)],P['pale']);arrow(d,[(1380,600),(220,600)],P['pale'] if o.get('yellow') else P['blue'])
    elif mode=='shoulder':
        d.line((130,400,1460,400),fill=P['white'],width=8)
        for x in range(220,1380,140):d.line((x,405,x+100,635),fill=P['white'],width=17)
        arrow(d,[(220,330),(1380,330)],P['pale'])
    else:
        for y in (380,540):d.line((130,y,1460,y),fill=P['white'],width=8)
        for x in range(300,1400,180):d.line([(x+90,385),(x,460),(x+90,535)],fill=P['white'],width=17,joint='curve')
        arrow(d,[(220,320),(1380,320)],P['pale']);arrow(d,[(220,605),(1380,605)],P['pale'])
        if o.get('tip'):d.ellipse((290,445,320,475),outline=P['orange'],width=4);label(d,250,200,'Point faces approaching traffic',1000,28,bold=True)
    if o.get('dimension'):dimension(d,(400,710),(650,710),o['dimension'])

def parking_diagram(im,d,r):
    o=r['o'];road(d,365,260,lanes=2)
    for x in (300,650,1000):
        d.rectangle((x-145,265,x+145,355),fill=P['gray'],outline=P['white'],width=5)
        if o.get('color')!=P['red']:sprite(im,'car2',x,310,150)
    col=o.get('color',P['white']);d.line((100,255,1500,255),fill=col,width=16)
    if o.get('blue'):
        d.line((505,265,795,265),fill=P['blue'],width=7);d.line((505,355,795,355),fill=P['blue'],width=7)
        text(d,(650,310),'ACCESS',22,P['blue'],True,'mm')
    if o.get('loading'):
        sprite(im,'truck',1060,310,160)
        for x in (1050,1110):d.rectangle((x,180,x+35,215),fill=P['cream'],outline=P['ink'],width=2)
        arrow(d,[(1050,280),(1050,230)],P['jade'])
    if o.get('crosswalk'):
        for y in range(370,625,40):d.rectangle((1180,y,1300,y+16),fill=P['white'])
        d.line((1000,255,1180,255),fill=P['red'],width=16)
        dimension(d,(1000,220),(1180,220),o['dimension'])
    elif o.get('dimension'):dimension(d,(505,210),(795,210),o['dimension'])
    if o.get('sign'):
        d.line((300,210,300,260),fill=P['ink'],width=5);badge(d,300,185,o['sign'],P['white'])
        text(d,(300,185),o['sign'],20,P['ink'],True,'mm')
    arrow(d,[(200,525),(550,525)],P['pale'])
    None

def workzone_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','lane')
    if mode=='median':
        road(d,280,120,lanes=1);road(d,540,120,lanes=1)
        d.rectangle((100,405,1500,535),fill=P['cream']);hatch(d,(650,435,1250,505))
        cones(d,[(590,420),(1300,420)]);cones(d,[(590,520),(1300,520)])
        arrow(d,[(1420,340),(180,340)],P['pale']);arrow(d,[(180,600),(1420,600)],P['pale'])
        sprite(im,'car',280,600,125)
        dimension(d,(1380,400),(1380,435),'Within 15 ft');dimension(d,(1380,505),(1380,540),'Within 15 ft')
        label(d,200,205,'Evaluate the work location from both carriageways',1200,29,bold=True)
        return
    road(d,340,250,lanes=o.get('lanes',2),opposed=o.get('opposed',False))
    area=(700,365,1380,460)
    if mode=='shoulder':area=(650,250,1330,325)
    elif mode=='median':area=(650,435,1250,495)
    elif mode=='outside':area=(650,185,1300,270)
    elif mode=='bothlanes':area=(700,350,1200,570)
    elif mode=='intersection':
        d.rectangle((760,180,1040,700),fill=P['road']);area=(800,350,1030,450)
    elif mode=='exit':
        d.polygon([(850,345),(1200,190),(1450,190),(1100,345)],fill=P['road']);area=(1110,210,1390,300)
    elif mode=='bridge':
        d.line((120,325,1500,325),fill=P['ink'],width=14);d.line((120,605,1500,605),fill=P['ink'],width=14)
        area=(650,360,1350,450)
    elif mode=='short':area=(850,350,1050,455)
    elif mode=='opposite':area=(620,475,1330,575)
    elif mode=='moving':
        sprite(im,'truck',1120,405,160);sprite(im,'truck',800,405,145)
        arrow(d,[(1040,280),(1260,280)],P['jade'])
        badge(d,800,265,'SHADOW');badge(d,1120,265,'WORK')
        area=None
    elif mode=='detour':
        area=(650,350,1150,580)
        d.line((300,580,300,680,1300,680,1300,580),fill=P['gray'],width=95)
        arrow(d,[(220,520),(300,520),(300,680),(1300,680),(1300,520),(1460,520)],P['jade'],7)
    elif mode=='crossover':
        area=(670,350,1260,455)
        arrow(d,[(170,400),(500,400),(700,530),(1200,530),(1380,400)],P['pale'])
    if area:
        hatch(d,area)
        if o.get('barrier'):
            d.rectangle((area[0]-40,area[3]+10,area[2]+40,area[3]+35),fill=P['cream'],outline=P['ink'],width=3)
        if mode in ('lane','short','bridge','crossover'):
            cones(d,[(350,345),(650,465),(1410,465)])
            arrow(d,[(160,400),(300,400),(600,525),(1410,525)],P['pale'])
        elif mode=='opposite':
            cones(d,[(350,580),(580,460),(1420,460)])
            arrow(d,[(180,530),(330,530),(600,400),(1420,400)],P['pale'])
        elif mode=='median':
            cones(d,[(560,460),(650,425),(1300,425)])
            cones(d,[(560,470),(650,505),(1300,505)])
        elif mode=='intersection':
            cones(d,[(650,345),(750,465),(1080,465)]);arrow(d,[(160,530),(680,530),(920,610),(920,695)],P['pale'])
        elif mode not in ('detour','exit','bothlanes'):
            cones(d,[(area[0]-40,area[3]+15),(area[2]+40,area[3]+15)])
            arrow(d,[(180,520),(1420,520)],P['pale'])
    if o.get('buffer') and area:
        d.rectangle((area[0]-200,area[1],area[0]-30,area[3]),outline=P['blue'],width=4)
        text(d,(area[0]-115,(area[1]+area[3])/2),'BUFFER',22,P['blue'],True,'mm')
    if o.get('sign'):
        badge(d,250,260,o['sign']);d.line((250,290,250,330),fill=P['ink'],width=4)
    if o.get('access') and area:
        d.rectangle((1050,195,1150,340),fill=P['cream']);arrow(d,[(1100,300),(1100,200)],P['jade'])
        label(d,970,160,'Property access',360)
    if o.get('night'):
        d.ellipse((1350,180,1420,250),fill=P['yellow']);d.polygon([(1370,230),(1150,340),(1480,340)],fill='#E4D9A6')
    sprite(im,'car',250,520,130)
    if area:sprite(im,'person',area[0]+70,(area[1]+area[3])/2,55)
    None
    if o.get('label'):label(d,180,640,o['label'],1250,27,bold=True)
    if o.get('offset'):dimension(d,(1410,270),(1410,340),'15 ft or more')
    if o.get('medianoffset'):label(d,250,665,'TTC when within 15 ft of either traveled-way edge',1150,28,bold=True)

def walk_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','bypass')
    road(d,500,170,lanes=1)
    d.rectangle((100,290,1500,470),fill=P['cream'])
    if mode not in ('surface','cane','aps'):hatch(d,(650,250,1050,440))
    if mode=='cross':
        for x in (430,1230):
            for y in range(510,650,28):d.rectangle((x-35,y,x+35,y+11),fill=P['white'])
        arrow(d,[(150,370),(430,370),(430,705),(1230,705),(1230,370),(1450,370)])
    elif mode=='closed':
        d.rectangle((490,290,515,470),fill=P['orange'])
        for y in (300,355,410):d.line((495,y,515,y+30),fill=P['white'],width=7)
        arrow(d,[(150,370),(440,370)])
        label(d,550,180,'Barrier spans the full closed route',900,30,bold=True)
    elif mode=='equipment':
        sprite(im,'truck',850,410,160,90)
        arrow(d,[(850,280),(850,500)],P['orange'])
        arrow(d,[(150,460),(1450,460)],P['jade'])
        badge(d,560,415,'CONTROL')
    elif mode=='separate':
        d.rectangle((100,490,1500,505),fill=P['ink'])
        arrow(d,[(140,410),(580,410),(580,480),(1110,480),(1110,410),(1450,410)],P['jade'])
    elif mode=='covered':
        d.rectangle((530,320,1170,460),fill='#CFDBD7',outline=P['ink'],width=4)
        for x in range(550,1160,120):d.rectangle((x,300,x+12,480),fill=P['ink'])
        arrow(d,[(140,400),(1450,400)],P['jade'])
        label(d,560,190,'Protected overhead passage',800,30,bold=True)
    elif mode=='cane':
        d.rectangle((140,420,1450,450),fill=P['orange'])
        person(d,520,410,P['blue'],1.7);d.line((550,345,700,430),fill=P['ink'],width=11);d.line((550,345,700,430),fill=P['white'],width=7)
        d.ellipse((690,420,710,440),fill=P['ink'])
        dimension(d,(1360,420),(1360,450),o.get('dimension','Continuous edge'))
    elif mode=='surface':
        for x in range(500,1060,95):d.line((x,310,x,460),fill='#92A5A6',width=2)
        sprite(im,'wheelchair',790,380,180)
        arrow(d,[(180,375),(520,375)],P['jade']);arrow(d,[(1050,375),(1420,375)],P['jade'])
        label(d,450,190,'Firm, continuous walking surface',950,30,bold=True)
    elif mode=='aps':
        arrow(d,[(150,370),(480,370),(480,690)])
        d.line((490,310,490,440),fill=P['ink'],width=7);d.rectangle((470,335,510,380),fill=P['blue'])
        for radius in (30,50,70):d.arc((500-radius,350-radius,500+radius,350+radius),-60,60,fill=P['blue'],width=4)
        label(d,650,180,'Accessible information at the decision point',820,29,bold=True)
    elif mode=='bicycle':
        d.rectangle((100,440,1500,495),fill=P['jade']);sprite(im,'bike',500,467,80)
        arrow(d,[(140,467),(1450,467)],P['pale'])
        cones(d,[(140,500),(1450,500)])
    else:
        d.rectangle((500,430,1200,490),fill=P['pale'])
        arrow(d,[(140,370),(530,370),(570,460),(1140,460),(1210,370),(1450,370)])
        cones(d,[(490,420),(560,500),(1170,500),(1230,420)])
    if o.get('obstruction'):
        d.rectangle((280,325,370,415),fill=P['gray'],outline=P['ink'],width=3)
        arrow(d,[(180,450),(440,450)],P['blue'])
    if o.get('gap'):
        d.rectangle((910,420,1010,450),fill=P['cream'])
        arrow(d,[(960,350),(960,470)],P['blue'])
    if o.get('sign'):badge(d,260,240,o['sign'])
    sprite(im,'person',250,365,65);sprite(im,'person',1330,370,65)
    None

def one_way_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','flaggers')
    road(d,330,260,opposed=True);hatch(d,(620,350,1120,450))
    cones(d,[(460,345),(600,465),(1200,465),(1370,345)])
    if mode=='signals':
        for x,col in [(300,P['green']),(1350,P['red'])]:
            sy=620 if x==300 else 220
            d.rounded_rectangle((x-22,sy,x+22,sy+80),6,fill=P['ink'])
            for j in range(3):d.ellipse((x-12,sy+10+j*21,x+12,sy+30+j*21),fill=col if j==(2 if x==300 else 0) else '#3B4A4F')
    elif mode=='yield':
        for x in (1350,):d.polygon([(x-38,250),(x+38,250),(x,310)],fill=P['white'],outline=P['red'],width=6)
        dashed(d,(1380,400),(260,520),P['blue'],3,15,10)
    elif mode=='single':
        person(d,360,690,P['orange'],1.3)
        arrow(d,[(380,630),(1360,400)],P['blue'],3)
    elif mode=='pilot':
        sprite(im,'car2',750,520,140);badge(d,750,660,'PILOT')
    elif mode=='pilotcross':
        d.rectangle((850,590,1010,710),fill=P['road'])
        sprite(im,'car2',930,670,100,90);badge(d,1080,665,'WAIT',P['red'])
        sprite(im,'car2',750,520,140);badge(d,690,650,'PILOT')
    elif mode=='afad':
        afad(d,335,645)
        person(d,230,690,P['orange'],1.2)
    elif mode=='self':
        dashed(d,(260,520),(1380,405),P['blue'],3,18,10)
    else:
        person(d,350,690,P['orange'],1.2);person(d,1330,300,P['orange'],1.2)
        badge(d,350,625,'SLOW',P['orange']);badge(d,1330,220,'STOP',P['red'])
        if o.get('coordination'):
            dashed(d,(370,625),(1300,260),P['blue'],3,16,12)
    if mode!='self':
        arrow(d,[(130,520),(550,520),(1190,520),(1450,520)],P['pale'])
        sprite(im,'car',270,520,130);sprite(im,'car2',1450,400,130,180)
    else:
        sprite(im,'car',450,520,130);sprite(im,'car2',1320,400,130,180)
    if o.get('label'):label(d,480,180,o['label'],850,28,bold=True)
    None

def device_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','cone');bottom=650
    d.line((150,bottom,1480,bottom),fill=P['ink'],width=3)
    centers=[480,1100] if o.get('compare') else [800]
    for i,x in enumerate(centers):
        h=o.get('heights',[260,380])[i%len(o.get('heights',[260,380]))]
        if mode=='cone':
            d.polygon([(x-90,bottom),(x-45,bottom-h),(x+45,bottom-h),(x+90,bottom)],fill=P['orange'])
            for z in (.35,.6):
                yy=bottom-h*z;half=90-45*z;d.polygon([(x-half,yy),(x+half,yy),(x+half-6,yy-30),(x-half+6,yy-30)],fill=P['white'])
            d.rectangle((x-130,bottom-10,x+130,bottom+12),fill=P['ink'])
        elif mode=='tube':
            d.rectangle((x-25,bottom-h,x+25,bottom),fill=P['orange'])
            for j in range(3):d.rectangle((x-25,bottom-h+35+j*50,x+25,bottom-h+58+j*50),fill=P['white'])
            d.ellipse((x-100,bottom-12,x+100,bottom+15),fill=P['ink'])
        elif mode=='drum':
            d.rounded_rectangle((x-115,bottom-h,x+115,bottom),radius=25,fill=P['orange'])
            for j in range(3):d.rectangle((x-110,bottom-h+35+j*75,x+110,bottom-h+68+j*75),fill=P['white'])
            d.ellipse((x-145,bottom-15,x+145,bottom+20),fill=P['ink'])
        elif mode in ('panel','barricade'):
            n=o.get('rails',1)
            d.line((x-130,bottom,x-100,bottom-h),fill=P['ink'],width=13);d.line((x+130,bottom,x+100,bottom-h),fill=P['ink'],width=13)
            for j in range(n):
                yy=bottom-h+j*90
                d.rectangle((x-170,yy,x+170,yy+65),fill=P['white'],outline=P['ink'],width=2)
                for xx in range(x-170,x+170,70):
                    d.polygon([(xx,yy),(min(xx+35,x+170),yy),(min(xx+95,x+170),yy+65),(min(xx+60,x+170),yy+65)],fill=P['orange'])
        elif mode=='edging':
            d.rectangle((x-300,bottom-130,x+300,bottom-20),fill=P['orange'])
            for j in (-1,0,1):d.rectangle((x+j*200-4,bottom-130,x+j*200+4,bottom),fill=P['ink'])
            person(d,x-200,bottom-15,P['blue'],2)
            d.line((x-165,bottom-125,x+20,bottom-30),fill=P['white'],width=7)
        elif mode=='separator':
            d.polygon([(x-350,bottom),(x-280,bottom-65),(x+280,bottom-65),(x+350,bottom)],fill=P['cream'],outline=P['ink'])
            for xx in (x-200,x,x+200):d.rectangle((xx-12,bottom-220,xx+12,bottom-50),fill=P['orange'])
        elif mode=='ballast':
            d.rectangle((x-180,bottom-80,x+180,bottom),fill=P['gray'],outline=P['ink'],width=3)
            d.rectangle((x-35,bottom-320,x+35,bottom-80),fill=P['orange'])
            label(d,x-240,bottom-410,'Ballast stays low',500,28,bold=True)
        elif mode=='paddle':
            pts=[(x+90*math.cos(math.pi/8+j*math.pi/4),bottom-h+90*math.sin(math.pi/8+j*math.pi/4)) for j in range(8)]
            d.polygon(pts,fill=P['red'] if i==0 else P['orange'],outline=P['white'])
            text(d,(x,bottom-h),'STOP' if i==0 else 'SLOW',34,P['white'] if i==0 else P['ink'],True,'mm')
            d.line((x,bottom-h+90,x,bottom),fill=P['ink'],width=9)
        if o.get('dimension'):
            vals=o['dimension'] if isinstance(o['dimension'],list) else [o['dimension']]
            dimension(d,(x+200,bottom-h+(90 if mode=='paddle' else 0)),(x+200,bottom),vals[min(i,len(vals)-1)])
        if o.get('labels'):label(d,x-250,210,o['labels'][min(i,len(o['labels'])-1)],500,28,bold=True)
    None

def barrier_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','continuous')
    road(d,410,210,lanes=1)
    if mode!='truck':hatch(d,(570,220,1400,350))
    if mode in ('cushion','truck'):
        if mode=='truck':
            sprite(im,'truck',650,470,190);d.rectangle((480,445,555,495),fill=P['yellow'],outline=P['ink'],width=3)
            hatch(d,(1020,420,1450,510));dimension(d,(760,370),(1020,370),'Roll-ahead allowance')
        else:
            d.rounded_rectangle((610,360,1470,405),radius=10,fill=P['cream'],outline=P['ink'],width=3)
            d.polygon([(450,360),(610,360),(610,405),(450,405),(400,382)],fill=P['yellow'],outline=P['ink'])
            arrow(d,[(180,470),(350,430),(450,382)],P['blue'])
    elif mode=='deflection':
        d.rounded_rectangle((200,365,1470,400),radius=10,fill=P['cream'],outline=P['ink'])
        d.line([(200,365),(600,300),(1100,300),(1470,365)],fill=P['blue'],width=5,joint='curve')
        dimension(d,(1000,300),(1000,365),'Deflection space')
    elif mode=='opposing':
        d.rectangle((180,500,1470,535),fill=P['cream'],outline=P['ink'],width=3)
        arrow(d,[(240,455),(1350,455)],P['pale']);arrow(d,[(1350,575),(240,575)],P['pale'])
    elif mode=='ends':
        for x in (280,720,1160):
            d.rounded_rectangle((x,365,x+180,405),radius=7,fill=P['cream'],outline=P['ink'],width=3)
            d.line((x,360,x,410),fill=P['orange'],width=8)
        label(d,220,670,'Exposed ends interrupt containment',1100,29,P['orange'],True)
    else:
        for x in range(200,1470,160):
            d.rectangle((x,365,min(x+160,1470),405),fill=P['cream'],outline=P['ink'],width=2)
            if o.get('reflectors'):d.rectangle((x+65,370,x+90,386),fill=P['yellow'])
        if mode=='connection':
            d.ellipse((610,330,760,450),outline=P['blue'],width=5)
            d.line((685,365,685,405),fill=P['blue'],width=9)
        if o.get('lights'):
            for x in range(300,1400,240):d.ellipse((x-12,335,x+12,359),fill=P['yellow'])
    sprite(im,'car',250,580 if mode=='opposing' else 540,130,180 if mode=='opposing' else 0)
    sprite(im,'person',1250,470 if mode=='truck' else 280,65)
    None

def light_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','work')
    d.rectangle((100,230,1500,690),fill=P['ink'])
    d.rectangle((100,540,1500,650),fill=P['road'])
    poles=[(450,250),(1130,250)] if mode=='both' else [(1000,250)]
    for x,y in poles:
        d.line((x,y,x,545),fill=P['gray'],width=9);d.rectangle((x-40,y-10,x+40,y+20),fill=P['yellow'])
        targetx=350 if mode=='flagger' else (600 if mode!='glare' else 250)
        d.polygon([(x-35,y+20),(x+35,y+20),(targetx+270,530),(targetx-150,530)],fill='#817B58')
    if mode!='flagger':person(d,700,520,P['orange'],2)
    sprite(im,'car',270,590,155)
    if mode=='glare':
        arrow(d,[(1000,280),(330,570)],P['orange'],5);label(d,180,180,'Glare direction to avoid',1250,30,bold=True)
    elif mode=='flagger':
        person(d,350,520,P['orange'],1.7);badge(d,350,365,'STOP',P['red'])
    elif mode=='shadow':
        d.rectangle((800,360,960,550),fill=P['gray']);person(d,1010,520,P['orange'],1.5)
        d.ellipse((960,400,1110,560),outline=P['orange'],width=5)
    elif mode=='both':
        arrow(d,[(160,600),(440,600)],P['pale']);arrow(d,[(1400,600),(1160,600)],P['pale'])
    None

def message_diagram(im,d,r):
    o=r['o'];mode=o.get('mode','board')
    road(d,470,170,lanes=1)
    if mode=='arrow':
        d.rounded_rectangle((600,210,1100,400),radius=8,fill=P['ink'])
        direction=o.get('direction',1)
        arrow(d,[(700 if direction>0 else 1000,305),(1000 if direction>0 else 700,305)],P['yellow'],20,38)
        d.line((850,400,850,465),fill=P['ink'],width=10)
        cones(d,[(1000,480),(1200,650)])
        arrow(d,[(180,535),(700,535),(1000,600),(1450,600)],P['pale'])
    elif mode=='phases':
        for j,words in enumerate(o.get('words',[['ROAD WORK','2 MILES'],['RIGHT LANE','CLOSED']])):
            x=180+j*680;d.rounded_rectangle((x,230,x+570,420),8,fill=P['ink'])
            for k,word in enumerate(words):text(d,(x+285,275+k*60),word,35,P['yellow'],True,'mm')
        arrow(d,[(760,325),(830,325)],P['blue'])
    else:
        d.rounded_rectangle((600,220,1150,420),8,fill=P['ink'])
        for j,word in enumerate(o.get('words',['ROAD WORK','AHEAD'])):text(d,(875,265+j*60),word,35,P['yellow'],True,'mm')
        d.line((875,420,875,470),fill=P['ink'],width=10)
        if mode=='sight':
            dashed(d,(220,560),(610,350),P['blue'],4,20,10)
            dimension(d,(220,690),(875,690),'Visible before the decision point')
    sprite(im,'car',300,555,150);None

RENDERERS={'lines':line_diagram,'markers':markers_diagram,'crosswalk':crosswalk_diagram,'crossdetail':crossing_detail,'words':word_diagram,'chevrons':chevron_diagram,'parking':parking_diagram,'workzone':workzone_diagram,'walk':walk_diagram,'oneway':one_way_diagram,'device':device_diagram,'barrier':barrier_diagram,'lighting':light_diagram,'message':message_diagram}

def planning_diagram(im,d,r):
    o=r['o'];mode=o['mode']
    if mode=='truckroute':
        road(d,300,120,lanes=1);road(d,570,120,lanes=1)
        d.line((280,420,280,570),fill=P['road'],width=90);d.line((1300,420,1300,570),fill=P['road'],width=90)
        d.rectangle((720,275,890,445),outline=P['ink'],width=16);text(d,(805,230),'RESTRICTED CLEARANCE',25,bold=True,anchor='mm')
        sprite(im,'car',580,360,130);sprite(im,'truck',820,630,190)
        arrow(d,[(210,360),(430,360),(610,360)],P['pale']);arrow(d,[(210,400),(280,430),(280,630),(1160,630),(1300,630),(1300,420)],P['green'])
        label(d,470,485,'Truck detour checks height, weight and turning geometry',850,28,bold=True)
    elif mode=='adjacent':
        road(d,350,250);hatch(d,(590,370,900,450));hatch(d,(1050,370,1390,450))
        cones(d,[(300,350),(550,470),(1450,470)])
        arrow(d,[(150,410),(300,410),(550,530),(1450,530)],P['pale'])
        dimension(d,(590,270),(1390,270),'Coordinate the combined work limits')
        label(d,200,660,'One continuous, compatible traffic path across both projects',1200,28,bold=True)
    elif mode=='transit':
        road(d,400,220,lanes=1);d.rectangle((100,240,1500,370),fill=P['cream'])
        hatch(d,(400,220,730,360));d.rectangle((980,240,1360,370),fill=P['pale'],outline=P['jade'],width=3)
        d.rectangle((1060,445,1370,540),fill=P['blue'],outline=P['ink'],width=4)
        for x in (1090,1170,1250):d.rectangle((x,457,x+45,485),fill=P['cream'])
        person(d,1030,340,P['blue'],1.3);sprite(im,'wheelchair',1200,325,90)
        arrow(d,[(850,305),(980,305)],P['jade']);arrow(d,[(1170,375),(1170,435)],P['jade'])
        label(d,850,170,'Accessible waiting area and boarding connection',650,29,bold=True)
    elif mode=='property':
        road(d,440,220,lanes=1);hatch(d,(470,245,920,410))
        d.rectangle((1070,200,1250,440),fill=P['cream']);d.rectangle((980,180,1380,230),fill=P['gray'],outline=P['ink'],width=3)
        text(d,(1180,200),'BUSINESS',28,bold=True,anchor='mm');arrow(d,[(300,560),(1170,560),(1170,250)],P['jade'])
        cones(d,[(450,425),(1030,425)]);cones(d,[(1290,425),(1470,425)])
    elif mode in ('speedzone','speedsteps'):
        road(d,430,180,lanes=1);hatch(d,(1010,250,1440,410))
        stages=[(260,'NORMAL'),(850,'REDUCED'),(1440,'END')] if mode=='speedzone' else [(210,'45'),(660,'35'),(1100,'25')]
        for x,val in stages:
            d.rectangle((x-65,245,x+65,335),fill=P['white'],outline=P['ink'],width=4);text(d,(x,290),val,30,bold=True,anchor='mm');d.line((x,335,x,420),fill=P['ink'],width=5)
        arrow(d,[(180,520),(1430,520)],P['pale'])
        if mode=='speedzone':dimension(d,(850,680),(1440,680),'Restrictive portion only')
        else:label(d,180,680,'Illustrative 45 → 35 → 25 mph sequence; establish the justified values',1250,26,bold=True)
    elif mode in ('cover','suspended'):
        for i,x in enumerate((420,1130)):
            panel(im,d,(x-290,215,x+290,700),['Condition applies','Condition has ended'][i])
            d.line((x,500,x,650),fill=P['ink'],width=8);d.rectangle((x-130,330,x+130,500),fill=P['orange'] if i==0 and mode=='suspended' else P['ink'])
            if i==0 and mode=='suspended':text(d,(x,410),'WORK\nAHEAD',35,P['ink'],True,'mm')
            else:
                for xx,yy in ((x-130,330),(x+130,330),(x-130,500),(x+130,500)):d.ellipse((xx-8,yy-8,xx+8,yy+8),fill=P['gray'])
                label(d,x-230,660,'Secure the opaque cover',460,27,bold=True)
            if mode=='suspended' and i==0:sprite(im,'worker',x+130,620,100)
            if mode=='cover':
                d.rectangle((x-270,225,x+270,285),fill='#F5F7F6')
                text(d,(x-250,240),'Daylight' if i==0 else 'Headlight exposure at night',25,bold=True)
                if i==0:
                    d.ellipse((x-230,300,x-190,340),fill=P['yellow'])
                    arrow(d,[(x-190,320),(x-140,350)],P['yellow'],4)
                else:
                    for yy in (600,625):arrow(d,[(x-230,yy),(x-140,455)],P['blue'],4)
    elif mode=='warningsequence':
        road(d,430,180,lanes=1)
        for x,word in ((260,'ROAD WORK'),(690,'LANE CLOSED'),(1130,'MERGE')):
            d.polygon([(x,220),(x+95,315),(x,410),(x-95,315)],fill=P['orange'],outline=P['ink'])
            label(d,x-83,295,word,166,22,bold=True)
        arrow(d,[(150,520),(1450,520)],P['pale'])
        dimension(d,(260,680),(1130,680),'General warning → specific condition → maneuver')
    elif mode in ('crossroad','aftercrossroad'):
        road(d,390,220,lanes=1);d.rectangle((650,180,850,390),fill=P['road']);hatch(d,(1130,280,1480,375))
        arrow(d,[(740,200),(740,490),(1400,490)],P['pale']);badge(d,550,275,'WARN')
        arrow(d,[(130,540),(1400,540)],P['pale']);badge(d,990 if mode=='aftercrossroad' else 250,290,'WARN')
        label(d,850,185,'Entering traffic also needs advance notice',650,28,bold=True)
    elif mode=='workersseparate':
        hatch(d,(160,220,1440,660));d.rectangle((220,350,1360,540),fill=P['gray'])
        sprite(im,'truck',550,440,220);arrow(d,[(420,440),(1180,440)],P['jade'])
        for x in (500,900,1250):sprite(im,'worker',x,285,110)
        cones(d,[(200,330),(1400,330)]);label(d,200,690,'Separate internal equipment circulation from work on foot',1200,28,bold=True)
    elif mode=='forwardaccess':
        hatch(d,(200,230,1400,640));d.line([(350,650),(350,390),(550,310),(1180,310),(1280,410),(1280,650)],fill=P['gray'],width=100,joint='curve')
        arrow(d,[(350,650),(350,390),(550,310),(1180,310),(1280,410),(1280,650)],P['jade'])
        sprite(im,'truck',900,310,180);label(d,500,520,'Plan entry and exit to reduce backing',650,30,bold=True)
    elif mode=='railqueue':
        road(d,340,250,lanes=2)
        for x in (860,895):d.line((x,190,x,700),fill=P['ink'],width=8)
        for y in range(200,700,35):d.line((835,y,920,y),fill=P['ink'],width=5)
        for x in (330,510,690):sprite(im,'car',x,520,120)
        badge(d,750,280,'HOLD',P['red']);hatch(d,(1170,360,1450,450))
        d.rectangle((800,335,950,595),outline=P['yellow'],width=6)
        label(d,200,650,'Store the queue entirely clear of the crossing',1200,29,bold=True)

def pedestrian_detail(im,d,r):
    o=r['o'];mode=o['mode']
    if mode in ('passing','clearwidth','protrusion','continuous'):
        d.rectangle((130,280,1470,620),fill=P['cream']);d.rectangle((130,460,1470,500),fill=P['pale'])
        if mode=='passing':
            d.rectangle((650,340,930,620),fill=P['pale']);sprite(im,'wheelchair',740,455,120);sprite(im,'wheelchair',860,535,110)
            dimension(d,(650,250),(930,250),'60 × 60 in passing space');dimension(d,(180,690),(650,690),'Every 200 ft where 60 in cannot be maintained')
        elif mode=='clearwidth':
            for x in (400,1100):d.rectangle((x,260,x+110,435),fill=P['gray'],outline=P['ink'],width=3)
            arrow(d,[(150,545),(1400,545)],P['jade']);dimension(d,(800,450),(800,620),'Usable width stays clear')
        elif mode=='protrusion':
            d.rectangle((800,250,825,640),fill=P['ink']);d.rectangle((655,290,825,390),fill=P['orange'])
            person(d,530,600,P['blue'],2.3);dimension(d,(655,430),(800,430),'4 in maximum projection');dimension(d,(1050,290),(1050,620),'Below 7 ft')
        else:
            for x in range(200,1450,180):d.line((x,455,x,625),fill='#A4B3B0',width=3)
            arrow(d,[(170,540),(1410,540)],P['jade']);sprite(im,'wheelchair',780,540,140)
            label(d,280,210,'No abrupt curb or grade break in the temporary route',1100,29,bold=True)
    elif mode in ('handrail','gap','wall','rope'):
        d.line((140,650,1480,650),fill=P['ink'],width=4)
        if mode=='rope':
            for x in (400,1100):d.line((x,340,x,650),fill=P['orange'],width=14)
            d.line((400,355,1100,355),fill=P['orange'],width=8);person(d,650,620,P['blue'],2.8);d.line((700,440,960,640),fill=P['ink'],width=11);d.line((700,440,960,640),fill=P['white'],width=7)
            d.ellipse((925,600,995,670),outline=P['red'],width=5);label(d,300,200,'A cane passes below the rope',1000,30,bold=True)
        elif mode=='wall':
            d.rectangle((350,330,1250,640),fill=P['cream'],outline=P['ink'],width=3)
            for x in range(350,1250,100):d.rectangle((x,330,x+50,380),fill=P['orange'])
            dimension(d,(1350,330),(1350,650),'32 in minimum');dimension(d,(260,640),(260,650),'2 in maximum gap')
        else:
            gap=45 if mode=='gap' else 0
            for x1,x2 in ((300,800-gap/2),(800+gap/2,1300)):
                d.rectangle((x1,580,x2,640),fill=P['orange']);d.rectangle((x1,350,x2,375),fill=P['orange']);d.line((x1+80,350,x1+80,650),fill=P['ink'],width=9)
            if mode=='gap':dimension(d,(800-gap/2,480),(800+gap/2,480),'1 in maximum recommended gap')
            else:
                dimension(d,(1380,350),(1380,650),'32–38 in hand edge');dimension(d,(180,580),(180,650),'Top ≥8 in');dimension(d,(500,640),(500,650),'Bottom ≤2 in')
    elif mode=='advanceclosure':
        road(d,420,200,lanes=1);d.rectangle((100,250,1500,370),fill=P['cream']);hatch(d,(1050,240,1400,370))
        for y in range(435,610,25):d.rectangle((480,y,570,y+10),fill=P['white'])
        badge(d,400,220,'CROSS');arrow(d,[(150,310),(525,310),(525,690),(1440,690)],P['jade'])
        d.rectangle((960,250,985,370),fill=P['orange']);label(d,700,160,'Direct the decision at the upstream crossing',800,28,bold=True)
    elif mode=='bikecontinuity':
        road(d,400,230,lanes=2);hatch(d,(800,410,1400,495));d.rectangle((100,325,1500,390),fill=P['jade'])
        sprite(im,'bike',500,355,90);arrow(d,[(140,355),(1440,355)],P['pale']);cones(d,[(700,400),(1450,400)])
        arrow(d,[(130,570),(1450,570)],P['pale']);label(d,200,235,'Keep the bicycle path continuous past the work',1200,29,bold=True)
    elif mode=='stopwork':
        d.rectangle((100,320,1500,580),fill=P['cream']);sprite(im,'truck',900,250,160,90)
        cones(d,[(630,300),(1200,300)]);badge(d,900,195,'PAUSED')
        arrow(d,[(160,460),(1420,460)],P['jade']);sprite(im,'wheelchair',780,460,150);sprite(im,'worker',550,275,100)
        label(d,280,660,'Personnel clear and hold the route while pedestrians pass',1100,28,bold=True)

RENDERERS.update({'planning':planning_diagram,'pedetail':pedestrian_detail})

def staging_diagram(im,d,r):
    o=r['o'];mode=o['mode']
    if mode in ('ends','install','detour'):
        road(d,320,280,lanes=1)
        if mode=='detour':
            hatch(d,(590,330,1100,580));d.line([(250,600),(250,700),(1390,700),(1390,600)],fill=P['road'],width=80,joint='curve')
            for aa,bb in zip([(250,570),(250,700),(1390,700)],[(250,700),(1390,700),(1390,570)]):dashed(d,aa,bb,P['white'],5,30,25)
            arrow(d,[(160,520),(270,520),(270,720),(1410,720),(1410,520),(1470,520)],P['pale'])
            badge(d,300,230,'CLOSED',P['red']);label(d,650,210,'Mark the entire paved detour before opening it',780,29,bold=True)
        else:
            for yy in (380,500):d.line([(120,yy),(400,yy),(650,yy+60),(1160,yy+60),(1420,yy),(1500,yy)],fill=P['white'],width=7,joint='curve')
            for x in (400,1420):d.ellipse((x-23,365,x+23,515),outline=P['blue'],width=4)
            if mode=='install':
                sprite(im,'truck',900,470,150);cones(d,[(600,340),(700,530),(1400,530)])
                label(d,250,220,'Install the next stage while the work lane is controlled',1150,29,bold=True)
            else:label(d,250,220,'Temporary alignment meets the existing path at both ends',1200,29,bold=True)
    elif mode in ('tape','duration','cycle','halfcycle','edge','review'):
        ys=(330,600)
        for i,y in enumerate(ys):
            d.rectangle((160,y-72,1460,y+72),fill=P['road'] if mode!='review' or i==0 else P['ink'])
            if mode=='tape':
                if i==0:d.line((200,y,1420,y),fill=P['white'],width=15)
                else:d.rectangle((200,y-22,1420,y+22),fill='#5A6B70')
            elif mode=='duration':
                dashed(d,(200,y),(1420,y),P['white'],8,25 if i==0 else 100,215 if i==0 else 140)
            elif mode=='cycle':dashed(d,(200,y),(1420,y),P['white'],8,100 if i==0 else 20,300 if i==0 else 380)
            elif mode=='halfcycle':dashed(d,(200,y),(1420,y),P['white'],8,30,330 if i==0 else 150)
            elif mode=='edge':
                if i==0:dashed(d,(200,y),(1420,y),P['white'],8,40,70)
                else:d.line((200,y,1420,y),fill=P['white'],width=8)
                arrow(d,[(250,y-35),(1370,y-35)],P['pale'])
            else:
                dashed(d,(200,y),(1420,y),P['white'],8,80,180)
                if i==1:
                    for x in (400,700,1000,1300):d.ellipse((x-9,y-9,x+9,y+9),fill=P['yellow'])
            label(d,170,y-128,o['labels'][i],1240,27,bold=True)
        if mode=='duration':dimension(d,(300,460),(1250,460),'Normally no more than 14 days')
        elif mode=='cycle':
            dimension(d,(200,415),(600,415),'Same cycle N');dimension(d,(200,690),(600,690),'Same cycle N; stripe ≥2 ft')
        elif mode=='halfcycle':dimension(d,(200,705),(380,705),'Half-cycle; stripe ≥2 ft')
    elif mode=='castate':
        d.rectangle((150,250,1450,440),fill=P['road']);dashed(d,(190,345),(1410,345),P['yellow'],8,55,605)
        dimension(d,(190,470),(850,470),'Approximately 24 ft spacing')
        d.rectangle((570,550,1030,670),fill=P['road']);d.rectangle((640,585,960,635),fill=P['yellow'])
        dimension(d,(640,710),(960,710),'24 in');dimension(d,(1090,585),(1090,635),'4 in')
        label(d,170,185,'California temporary centerline / lane-line pattern',1200,29,bold=True)
    elif mode in ('devices','edgedelineators'):
        road(d,290,340,lanes=1)
        pts=[(130,450),(500,450),(900,350),(1460,350)]
        cones(d,pts)
        arrow(d,[(150,600),(500,600),(900,500),(1430,500)],P['pale'])
        if mode=='devices':hatch(d,(850,230,1440,330))
        else:
            for x,y in pts[1:]:d.rectangle((x-6,y-75,x+6,y-12),fill=P['orange']);d.rectangle((x-8,y-70,x+8,y-40),fill=P['white'])
        label(d,200,190,'Delineation follows the changing edge of traveled way',1150,29,bold=True)
    elif mode=='nopass':
        road(d,440,190,lanes=2,opposed=False)
        for x,word in ((250,'DO NOT\nPASS'),(800,'DO NOT\nPASS'),(1330,'PASS WITH\nCARE')):
            d.rectangle((x-90,240,x+90,365),fill=P['white'],outline=P['ink'],width=4);text(d,(x,300),word,25,bold=True,anchor='mm');d.line((x,365,x,430),fill=P['ink'],width=5)
        dimension(d,(250,185),(800,185),'Approximately 2,000 ft');label(d,1110,675,'End of no-pass zone',380,25,bold=True)
        arrow(d,[(150,570),(1430,570)],P['pale'])
    elif mode in ('temp3','tempsolid','temp2'):
        d.rectangle((120,270,1480,630),fill=P['road'])
        if mode=='tempsolid':
            xs=list(range(180,1450,100))
            for j,x in enumerate(xs):d.rectangle((x-10,435,x+10,455),fill=P['white'] if j%2==0 else '#A5B3B5')
            dimension(d,(180,680),(280,680),'≤10 ft');dimension(d,(180,215),(380,215),'Reflectors ≤20 ft')
        else:
            group=3 if mode=='temp3' else 2;gap=50 if mode=='temp3' else 45
            for x0 in (230,800):
                for j in range(group):d.rectangle((x0+j*gap-10,435,x0+j*gap+10,455),fill=P['white'])
            dimension(d,(230,215),(800,215),'40 ft cycle' if mode=='temp3' else 'Permanent marking cycle')
            dimension(d,(230,680),(230+gap,680),'≤5 ft' if mode=='temp3' else '2–5 ft segment')
            label(d,300,540,'At least three reflective markers per group' if mode=='temp3' else 'Reflective markers at both ends of each segment',1100,27,P['white'],True)

RENDERERS['staging']=staging_diagram

def channel_diagram(im,d,r):
    o=r['o'];mode=o['mode']
    if mode in ('spacing','extend','sequence'):
        road(d,300,320,lanes=2)
        pts=[(220,310),(620,460),(1410,460)]
        cones(d,pts);hatch(d,(820,320,1410,430));arrow(d,[(140,380),(300,380),(650,540),(1450,540)],P['pale'])
        if mode=='spacing':
            dimension(d,(290,230),(560,230),'Taper: ≤1 × speed');dimension(d,(800,680),(1350,680),'Tangent: ≤2 × speed')
        elif mode=='extend':
            d.line((620,250,620,640),fill=P['blue'],width=3);dimension(d,(620,690),(1410,690),'Extend at least 2 × speed beyond transition')
        else:
            for j,(x,y) in enumerate(((260,325),(350,360),(440,395),(530,430))):
                d.ellipse((x-13,y-55,x+13,y-29),fill=P['yellow']);bubble(d,x,y-85,j+1)
            label(d,700,190,'Sequential flashes progress downstream',780,29,bold=True)
    elif mode=='drainage':
        d.rectangle((230,340,1370,600),fill=P['cream'],outline=P['ink'],width=4);d.line((150,650,1450,650),fill=P['ink'],width=4)
        arrow(d,[(180,625),(1380,625)],P['blue']);dimension(d,(1400,600),(1400,650),'2 in maximum')
        label(d,320,230,'Small continuous bottom gap permits drainage',1050,30,bold=True)
    elif mode=='narrow':
        road(d,330,300,lanes=2,opposed=True)
        for x in range(260,1400,220):d.rectangle((x-7,430,x+7,520),fill=P['orange']);d.rectangle((x-7,430,x+7,450),fill=P['white'])
        sprite(im,'truck',650,390,180);sprite(im,'car',1100,570,140,180)
        dimension(d,(550,450),(550,510),'Space-restricted separator')
        label(d,220,210,'Use slender devices where larger devices will not fit',1200,30,bold=True)
    elif mode in ('slope','noturns','localaccess'):
        d.rectangle((150,480,1450,700),fill=P['road'])
        x1,x2=300,1300
        for yy in (285,375,465):
            d.rectangle((x1,yy,x2,yy+60),fill=P['white'],outline=P['ink'],width=2)
            for xx in range(x1,x2,80):
                right=mode=='slope' or (mode=='noturns' and xx<800)
                points=[(xx,yy),(xx+32,yy),(xx+72,yy+60),(xx+40,yy+60)] if right else [(xx+40,yy),(xx+72,yy),(xx+32,yy+60),(xx,yy+60)]
                d.polygon(points,fill=P['orange'])
        for xx in (400,1200):d.line((xx,280,xx,610),fill=P['ink'],width=10)
        if mode=='slope':arrow(d,[(450,640),(1100,640),(1430,640)],P['pale'])
        elif mode=='noturns':label(d,410,195,'Stripes slope down toward the center',1000,30,bold=True)
        else:
            d.rectangle((1000,250,1450,700),fill=P['white']);d.rectangle((1000,480,1450,700),fill=P['road']);arrow(d,[(1200,680),(1200,520),(1200,390)],P['jade'])
            badge(d,1200,290,'LOCAL');label(d,150,190,'Preserve the authorized access opening',800,29,bold=True)
    elif mode=='barriertaper':
        road(d,320,300,lanes=2);cones(d,[(220,325),(680,475)]);hatch(d,(850,330,1430,440))
        d.rectangle((720,460,1450,490),fill=P['cream'],outline=P['ink'],width=3)
        arrow(d,[(140,400),(300,400),(700,550),(1430,550)],P['pale'])
        label(d,180,200,'Channelizing taper leads to the protected work segment',1200,30,bold=True)
    elif mode=='reflectors':
        road(d,390,220,lanes=1);d.rectangle((180,330,1440,375),fill=P['cream'],outline=P['ink'],width=3)
        for x in (280,560,840,1120,1400):d.rectangle((x-12,340,x+12,363),fill=P['white'])
        dimension(d,(280,255),(560,255),'Spacing in feet ≤ speed in mph');arrow(d,[(180,515),(1410,515)],P['pale'])
    elif mode=='interlock':
        d.rectangle((160,530,1450,660),fill=P['cream']);arrow(d,[(180,595),(1410,595)],P['jade'])
        for x in range(200,1400,240):
            d.rounded_rectangle((x,350,x+240,520),radius=15,fill=P['orange'],outline=P['ink'],width=3)
            d.rectangle((x+30,400,x+200,440),fill=P['white'])
        d.ellipse((640,320,720,550),outline=P['blue'],width=5);label(d,420,220,'Interlocked units keep the route edge continuous',1000,30,bold=True)
    elif mode=='nobarrier':
        road(d,430,220,lanes=1);hatch(d,(720,220,1390,360))
        for x in range(500,1450,230):d.rounded_rectangle((x,365,x+210,420),12,fill=P['orange'],outline=P['ink'],width=2)
        arrow(d,[(200,550),(580,500),(850,350)],P['red']);label(d,180,170,'Channelizing devices do not provide positive protection',1240,30,bold=True)
        sprite(im,'car',330,540,150)
    elif mode=='edgejoin':
        d.rectangle((140,480,1450,680),fill=P['cream'])
        for x in range(180,1400,200):d.rectangle((x,430,x+200,480),fill=P['orange'],outline=P['ink'],width=2)
        for x in range(380,1400,200):d.rectangle((x-10,415,x+10,480),fill=P['ink'])
        person(d,670,640,P['blue'],2);d.line((710,500,870,465),fill=P['ink'],width=12);d.line((710,500,870,465),fill=P['white'],width=8)
        label(d,220,240,'Connect and fix each edging section in place',1200,30,bold=True)
    elif mode=='shadowgap':
        road(d,390,240,lanes=1);sprite(im,'truck',520,510,190);hatch(d,(1160,410,1450,590))
        d.rectangle((350,485,425,535),fill=P['yellow']);arrow(d,[(150,510),(260,510),(400,420),(780,420),(1150,470)],P['orange'])
        dimension(d,(620,680),(1160,680),'Avoid an excessive bypass opening')

def message_detail(im,d,r):
    o=r['o'];mode=o['mode']
    if mode=='timing':
        for i,x in enumerate((170,850)):
            d.rectangle((x,260,x+570,450),fill=P['ink']);text(d,(x+285,310),'ROADWORK' if i==0 else 'USE LEFT',37,P['yellow'],True,'mm');text(d,(x+285,375),'2 MILES' if i==0 else '2 LANES',37,P['yellow'],True,'mm')
            d.rectangle((x,550,x+570,600),fill=P['pale']);text(d,(x+285,575),'At least 2 seconds',28,bold=True,anchor='mm')
        dimension(d,(170,680),(1420,680),'Both phases together: no more than 8 seconds')
    elif mode=='height':
        d.line((160,690,1450,690),fill=P['ink'],width=4)
        for x,base,val in ((480,390,'7 ft minimum (urban)'),(1110,470,'5 ft minimum (rural)')):
            d.rectangle((x-170,base-150,x+170,base),fill=P['ink']);text(d,(x,base-75),'ROADWORK',32,P['yellow'],True,'mm');d.line((x,base,x,680),fill=P['ink'],width=10)
            dimension(d,(x+200,base),(x+200,690),val)
    elif mode=='diversion':
        road(d,410,230,lanes=2);d.polygon([(1100,415),(1370,235),(1500,235),(1300,415)],fill=P['road'])
        d.rectangle((210,210,680,370),fill=P['ink']);text(d,(445,255),'USE EXIT',32,P['yellow'],True,'mm');text(d,(445,320),'AHEAD',32,P['yellow'],True,'mm')
        arrow(d,[(170,560),(650,560),(950,470),(1300,330),(1440,285)],P['pale'])
        label(d,720,180,'Room to change lanes before the diversion',760,28,bold=True)
    elif mode=='shield':
        road(d,470,180,lanes=1);d.rectangle((200,415,1440,450),fill=P['cream'],outline=P['ink'],width=4)
        d.rectangle((650,210,1190,370),fill=P['ink']);text(d,(920,260),'ROADWORK',32,P['yellow'],True,'mm');text(d,(920,320),'AHEAD',32,P['yellow'],True,'mm');d.line((920,370,920,410),fill=P['ink'],width=8)
        sprite(im,'car',400,560,150);label(d,180,160,'Place off the shoulder and behind a barrier where practical',1240,28,bold=True)
    elif mode in ('arrowstart','caution','multi','shift'):
        road(d,300,340,lanes=3 if mode=='multi' else 2)
        if mode=='shift':
            for yy in (390,520):d.line([(150,yy),(500,yy),(900,yy+50),(1450,yy+50)],fill=P['white'],width=7,joint='curve')
            arrow(d,[(150,445),(500,445),(900,495),(1450,495)],P['pale']);label(d,220,200,'A lane shift keeps the lane; it is not a lane closure',1200,30,bold=True)
        else:
            if mode=='caution':
                hatch(d,(800,200,1430,285));cones(d,[(650,290),(1450,290)]);bx,by=480,205
            else:
                hatch(d,(900,320,1430,430));cones(d,[(450,305),(780,460),(1450,460)]);bx,by=400,210
            d.rectangle((bx-150,by-55,bx+150,by+55),fill=P['ink'])
            if mode=='caution':
                for xx in (bx-110,bx+110):
                    for yy in (by-28,by+28):d.ellipse((xx-10,yy-10,xx+10,yy+10),fill=P['yellow'])
            else:arrow(d,[(bx-110,by),(bx+110,by)],P['yellow'],14,30)
            if mode=='multi':
                cones(d,[(890,455),(1130,565),(1460,565)]);d.rectangle((850,470,1080,550),fill=P['ink']);arrow(d,[(880,510),(1050,510)],P['yellow'],12,25)
            arrow(d,[(160,560),(500,560),(800,590),(1450,590)],P['pale'])
    elif mode=='lights':
        road(d,350,250,lanes=1)
        for i,x in enumerate((350,600,850,1100,1350)):
            cone(d,x,335,20);d.ellipse((x-12,275,x+12,299),fill=P['yellow'])
        arrow(d,[(160,480),(1450,480)],P['pale']);label(d,230,190,'A guiding series normally uses steady-burn lights',1200,30,bold=True)
        for x,y in ((330,650),(390,650),(360,700)):
            cone(d,x,y,16);d.ellipse((x-8,y-35,x+8,y-19),fill=P['yellow'])
        label(d,500,655,'A standalone warning cluster uses flashing lights',900,28,bold=True)

RENDERERS.update({'channel':channel_diagram,'messagedetail':message_detail})

def application_diagram(im,d,r):
    o=r['o'];mode=o['mode']
    if mode in ('advancefreeway','advanceurban','advancerural'):
        road(d,420,200,lanes=2 if mode=='advancefreeway' else 1);hatch(d,(1220,245,1460,395))
        positions={'advancefreeway':[200,550,900],'advanceurban':[500,940],'advancerural':[180,560,950]}[mode]
        for x in positions:
            d.polygon([(x,235),(x+65,300),(x,365),(x-65,300)],fill=P['orange'],outline=P['ink']);text(d,(x,300),'WORK',20,bold=True,anchor='mm');d.line((x,365,x,410),fill=P['ink'],width=4)
        arrow(d,[(150,550),(1420,550)],P['pale'])
        value={'advancefreeway':'Advance area: ½ mile or more','advanceurban':'Nearest sign: 4–8 × speed in mph, in feet','advancerural':'Sign placement: 8–12 × speed, in feet'}[mode]
        dimension(d,(positions[0] if mode=='advancefreeway' else positions[-1],690),(1220,690),value)
        if mode=='advancerural':dimension(d,(positions[0],200),(1220,200),'Multiple-sign advance area: 1,500 ft or more')
    elif mode in ('termination','downstreambuffer'):
        road(d,320,300,lanes=2);hatch(d,(180,340,650,440));cones(d,[(150,470),(850,470),(1170,330)])
        arrow(d,[(160,550),(850,550),(1180,390),(1450,390)],P['pale'])
        badge(d,1400,240,'END',P['white']);text(d,(1400,240),'END',25,bold=True,anchor='mm')
        if mode=='downstreambuffer':
            d.rectangle((680,340,850,440),outline=P['blue'],width=4);label(d,670,220,'Empty buffer before the downstream taper',730,28,bold=True)
        else:dimension(d,(650,690),(1450,690),'Return to the normal driving path')
    elif mode=='detourdiversion':
        for row,y in enumerate((320,610)):
            road(d,y-60,120,lanes=1);hatch(d,(680,y-50,990,y+50))
            yy=y-140 if row==0 else y+85
            d.line([(350,y),(350,yy),(1270,yy),(1270,y)],fill=P['gray'] if row==0 else P['cream'],width=60,joint='curve')
            arrow(d,[(170,y),(350,y),(350,yy),(1270,yy),(1270,y),(1450,y)],P['jade'],6)
            label(d,150,y+80 if row==0 else y-170,'Detour: an existing road' if row==0 else 'Diversion: a temporary alignment',1000,28,bold=True)
    elif mode in ('stopdistance','escape','afadposition','afadapproach','oneoperator','method'):
        road(d,350,230,opposed=True);hatch(d,(850,365,1390,450));cones(d,[(650,355),(830,465),(1430,465)])
        sprite(im,'car',280,515,130);arrow(d,[(180,515),(480,515)],P['pale'])
        if mode in ('stopdistance','escape'):
            person(d,590,690,P['orange'],1.3);badge(d,590,620,'STOP',P['red'])
            if mode=='stopdistance':dimension(d,(180,270),(590,270),'Sufficient approach stopping distance')
            else:
                arrow(d,[(590,680),(790,705)],P['blue']);d.rectangle((640,480,810,560),outline=P['blue'],width=4)
                label(d,850,660,'Escape route + room for an errant vehicle',650,28,bold=True)
        else:
            afad(d,580,640)
            if mode=='afadposition':
                d.line((480,470,480,570),fill=P['white'],width=8);dimension(d,(480,270),(650,270),'Stop point → AFAD → taper')
            elif mode=='afadapproach':
                d.ellipse((160,465,520,565),outline=P['blue'],width=5);label(d,200,230,'Only one approaching lane is controlled',1100,30,bold=True)
            elif mode=='method':
                afad(d,1380,280,'STOP');person(d,1270,290,P['orange'],1.2)
                label(d,200,200,'Method 1: an AFAD at each end',950,29,bold=True)
            else:
                afad(d,1380,280,'STOP');person(d,800,280,P['orange'],1.2)
                dashed(d,(800,280),(580,605),P['blue'],4);dashed(d,(800,280),(1380,245),P['blue'],4)
                dashed(d,(800,280),(250,515),P['blue'],3);dashed(d,(800,280),(1450,405),P['blue'],3)
                label(d,200,720,'The operator sees both devices and both traffic approaches',1250,26,bold=True)
    elif mode=='downhill':
        d.polygon([(130,330),(1450,610),(1450,680),(130,400)],fill=P['road'])
        arrow(d,[(200,340),(1200,550)],P['pale']);sprite(im,'car',400,410,170,-12)
        person(d,1280,590,P['orange'],1.3);badge(d,1280,490,'STOP',P['red'])
        dimension(d,(200,230),(1280,230),'Downgrade may require more stopping distance')
    elif mode in ('signalrail','signalnear'):
        road(d,410,220,lanes=2)
        for x in ((500,1250) if mode=='signalnear' else (500,)):
            d.rectangle((x-22,270,x+22,365),fill=P['ink'])
            for y,col in ((290,P['red']),(320,'#58605E'),(350,'#58605E')):d.ellipse((x-11,y-11,x+11,y+11),fill=col)
        if mode=='signalrail':
            for x in (1000,1030):d.line((x,200,x,710),fill=P['ink'],width=7)
            for y in range(200,710,30):d.line((980,y,1050,y),fill=P['ink'],width=4)
            dashed(d,(500,285),(1000,285),P['blue'],4);dimension(d,(500,200),(1000,200),'Within 200 ft: crossing protection required')
            label(d,240,680,'Preemption or an officer / flagger prevents crossing blockage',1170,27,bold=True)
        else:
            dashed(d,(500,300),(1250,300),P['blue'],4);dimension(d,(500,200),(1250,200),'Within ½ mile: consider interconnection')
    elif mode in ('islandsection','islandgap','separatorsection'):
        if mode!='islandgap':
            d.line((170,650,1450,650),fill=P['ink'],width=4)
            d.polygon([(500,650),(570,500),(1100,500),(1170,650)],fill=P['cream'],outline=P['ink'],width=4)
            dimension(d,(500,710),(1170,710),'At least 12 in' if mode=='islandsection' else '1 ft maximum')
            dimension(d,(1300,500),(1300,650),'4 in high' if mode=='islandsection' else '4 in maximum')
            if mode=='separatorsection':d.rectangle((800,270,830,500),fill=P['orange']);d.rectangle((800,290,830,345),fill=P['white'])
            else:label(d,420,260,'Rounded or chamfered island corners',950,30,bold=True)
        else:
            road(d,300,330,lanes=2,opposed=True)
            for box in ((150,450,650,495),(950,450,1450,495)):d.rounded_rectangle(box,12,fill=P['cream'],outline=P['ink'],width=3)
            arrow(d,[(800,220),(800,700)],P['jade']);dimension(d,(650,250),(950,250),'60 in minimum passage')
            sprite(im,'person',800,215,70)
    elif mode in ('screen','screensight'):
        road(d,450,200,lanes=1);d.rectangle((180,400,1450,440),fill=P['cream'],outline=P['ink'],width=3)
        d.rectangle((350,240,1300,400),fill='#9EB2AC',outline=P['ink'],width=3)
        for x in range(350,1300,90):d.line((x,240,x,400),fill=P['ink'],width=2)
        sprite(im,'car',350,550,140)
        if mode=='screen':
            sprite(im,'truck',1000,200,150);dashed(d,(410,535),(950,200),P['blue'],4);d.line((650,365,720,435),fill=P['red'],width=7)
            label(d,180,690,'Screen blocks the distracting work beyond the traffic barrier',1250,28,bold=True)
        else:
            d.rectangle((1050,240,1450,440),fill=P['white']);d.line((1150,200,1150,450),fill=P['gray'],width=70)
            dashed(d,(410,535),(1150,250),P['blue'],4);label(d,160,180,'End the screen before it blocks a needed sight line',1250,29,bold=True)
    elif mode in ('mobile','movingsigns'):
        for row,y in enumerate((320,620)):
            road(d,y-75,150,lanes=1);offset=row*300
            sprite(im,'truck',1000+offset,y,150);badge(d,430+offset,y-130,'WARN');arrow(d,[(500+offset,y),(900+offset,y)],P['pale'])
            if mode=='movingsigns':
                badge(d,230+offset,y-130,'SIGN');dimension(d,(230+offset,y+100),(1000+offset,y+100),'Reposition as the work progresses')
        if mode=='mobile':label(d,180,705,'Advance warning and work area move together',1200,28,bold=True)
    elif mode=='rolling':
        road(d,260,420,lanes=3)
        for y in (330,470,610):sprite(im,'car',600,y,140);arrow(d,[(250,y),(510,y)],P['pale'])
        hatch(d,(1220,280,1450,660));d.rectangle((720,280,1140,660),outline=P['blue'],width=4)
        label(d,800,400,'GAP',300,40,P['blue'],True);label(d,200,185,'One pacing vehicle per lane creates a downstream work gap',1250,28,bold=True)
    elif mode=='edges':
        road(d,300,330,lanes=2);d.line((100,312,1500,312),fill=P['yellow'],width=10)
        d.line((100,618,1500,618),fill=P['white'],width=10)
        for y in (390,550):arrow(d,[(200,y),(1420,y)],P['pale'])
        label(d,200,210,'Left edge: yellow on this one-way roadway',1200,29,bold=True);label(d,200,680,'Right edge: white',1200,29,bold=True)
    elif mode=='edgeintersection':
        road(d,350,250,lanes=1);d.rectangle((690,200,930,710),fill=P['road'])
        for yy in (365,585):
            d.line((120,yy,690,yy),fill=P['white'],width=8);d.line((930,yy,1480,yy),fill=P['white'],width=8)
        arrow(d,[(150,480),(1400,480)],P['pale']);arrow(d,[(800,230),(800,675)],P['pale'])
        label(d,200,185,'Ordinary edge lines stop across the intersection opening',1250,28,bold=True)
    elif mode=='delineator':
        d.line((180,660,1450,660),fill=P['ink'],width=3)
        for x in (400,800,1200):d.rectangle((x-14,330,x+14,660),fill=P['gray'],outline=P['ink'],width=2)
        d.rectangle((368,290,432,354),fill=P['white'],outline=P['blue'],width=4)
        for yy in (260,350):d.rectangle((768,yy,832,yy+64),fill=P['white'],outline=P['blue'],width=4)
        d.rectangle((1168,260,1232,414),fill=P['white'],outline=P['blue'],width=4)
        for x,word in ((400,'Single'),(800,'Double'),(1200,'Vertically elongated')):text(d,(x,710),word,28,bold=True,anchor='mm')
    elif mode=='reflectivity':
        d.line((170,650,1450,650),fill=P['ink'],width=5);d.rectangle((1180,640,1340,650),fill=P['white'],outline=P['ink'],width=2)
        d.rectangle((180,560,340,640),fill=P['gray'],outline=P['ink'],width=3)
        sy=640-940*math.tan(math.radians(1.24));oy=640-940*math.tan(math.radians(2.29))
        d.ellipse((304,sy-7,318,sy+7),fill=P['yellow']);d.ellipse((304,oy-7,318,oy+7),fill=P['blue'])
        arrow(d,[(320,sy),(1260,640)],P['yellow'],4);arrow(d,[(1260,640),(320,oy)],P['blue'],4)
        d.line((1260,290,1260,640),fill=P['muted'],width=2)
        label(d,520,255,'Entrance angle 88.76° from the surface normal',800,28,bold=True)
        label(d,520,330,'Observation angle 1.05° between light and observation paths',900,28,bold=True)
        dimension(d,(320,710),(1260,710),'30-meter measurement geometry')

RENDERERS['application']=application_diagram

RECIPES=[]
def add(key,paragraph,title,kind,o,notes,topic=None,scope='ca-mutcd'):
    topic={'sidewalks':'accessibility','crossings':'crosswalks','curb-management':'curb-parking-loading'}.get(topic,topic)
    RECIPES.append(dict(scope=scope,section=key,paragraph=paragraph,title=title,kind=kind,o=o,notes=notes,
                        topic=topic or ('striping-intersections' if key.startswith('3') else 'temporary-traffic-control')))

# Authored recipe catalogue follows.
add('3A.01','05','Remove obsolete guidance before opening the new path','lines',{'mode':'remove','rows':2,'labels':['Conflicting old and new alignments','One unambiguous current alignment']},['Remove markings that no longer apply.','The remaining stripe defines one travel path.','Do not leave a second apparent lane.'])
add('3A.01','08','Dark masking can remain visible on pale pavement','lines',{'mode':'palemask','labels':['Black masking leaves an apparent line on pale pavement','The intended current marking remains a different path']},['A dark patch can still read as a stripe.','Low light and glare can expose the old path.','Permanent obliteration is addressed in the source.'])
add('3A.03','03','Yellow separates opposing travel directions','lines',{'mode':'double','rows':1,'colors':[P['yellow']],'flow':[1,-1],'labels':['Opposing traffic on the two sides of the yellow line']},['Yellow identifies opposing flows.','A double center line adds its prescribed restrictions.','Read the source for the exact passing application.'])
add('3A.03','04','White separates traffic moving the same way','lines',{'mode':'broken','rows':1,'dash':[75],'gap':[200],'flow':[1,1],'labels':['Same-direction lane division']},['The two adjacent lanes move in the same direction.','White carries the lane division.','Line pattern controls the crossing message.'])
add('3A.03','02','Contrast borders improve light-pavement legibility','lines',{'mode':'palecontrast','labels':['White marking on pale pavement','Black border improves contrast around the white marking']},['The traffic-control color remains visible.','Black provides contrast against pale pavement.','Black alone does not replace the prescribed marking.'])
add('3A.03','02b','Painted state-highway centerlines include black separation','lines',{'mode':'contrast','rows':1,'colors':[P['yellow']],'width':12,'dimension':'Black separation between yellow paint','labels':['California painted centerline contrast provision']},['This is the California paint-specific provision.','The dark line lies between the yellow lines.','The paragraph specifies state-highway application.'])
add('3A.04','01','Broken lines indicate a permissive condition','lines',{'mode':'broken','rows':1,'dash':[95],'gap':[210],'flow':[1,1],'labels':['A lane change crosses a broken lane line'],'maneuver':'cross'},['The line is interrupted by regular gaps.','A permissive condition still requires a safe maneuver.','The figure explains the line function, not right-of-way.'])
add('3A.04','01','Dotted lines warn of a downstream lane change','lines',{'mode':'dotted','rows':1,'dash':[25],'gap':[70],'flow':[1,1],'labels':['Short segments distinguish a changing lane function'],'maneuver':'exit'},['Dotted segments differ from ordinary broken lines.','They warn that the lane function changes downstream.','Read the applicable lane-drop or exit-lane provision.'])
add('3A.04','02','A wide line is at least twice a normal line','lines',{'mode':'width','widths':[50,100],'labels':['Normal line, enlarged','Wide line, enlarged'],'dimensions':['W','At least 2W']},['Line width changes the degree of emphasis.','The wide line is drawn visibly wider.','The relationship comes from the source definition.'])
add('3A.04','02','Double lines retain a visible separation','lines',{'mode':'double','rows':1,'colors':[P['yellow']],'width':10,'labels':['Two parallel lines with a discernible space'],'dimension':'Visible pavement between the lines'},['The two stripes remain distinct.','The intervening surface is visible.','Contrast treatment is a separately stated exception.'])
add('3A.04','02a','California state-highway longitudinal lines are six inches','lines',{'mode':'width','widths':[150],'labels':['State highway longitudinal line, enlarged'],'dimensions':['6 in']},['This diagram addresses the California addition.','The source specifies longitudinal traffic-line width.','Special wide-line applications remain separate.'])
add('3A.04','02b','Local-roadway longitudinal lines have a four-inch floor','lines',{'mode':'width','widths':[100],'labels':['Local-roadway longitudinal line, enlarged'],'dimensions':['4 in minimum']},['The California local-roadway provision is a minimum.','A wider line may be selected as permitted.','Do not apply the local minimum as a state-highway value.'])
add('3A.04','06','Broken-line rhythm relates stripe length to gap','lines',{'mode':'pattern','rows':1,'dash':[100],'gap':[300],'labels':['Long line segment followed by a longer gap'],'dimension':'10 ft stripe + 30 ft gap'},['The source describes a 1:3 stripe-to-gap rhythm.','Other dimensions may preserve that ratio as appropriate.','California detail-specific requirements also apply.'])
add('3A.04','07','Lane-function dots and intersection dots have different rhythms','lines',{'mode':'comparison','rows':2,'dash':[60,40],'gap':[180,60],'labels':['Lane-function dotted line: 3 ft + 9 ft','Intersection extension: 2 ft + 2–6 ft']},['The first pattern warns of a changed lane function.','The second guides a continuing path through an intersection.','The source distinguishes the two dotted applications.'])
add('3B.10','04','Edge lines can define a road without a centerline','lines',{'mode':'edges','rows':1,'colors':[P['white']],'flow':[1,-1],'labels':['Roadway edges remain visible without a painted center']},['Edge delineation and centerline warrants are separate.','The edge lines define the traveled-way limits.','Do not infer one-way operation from an absent centerline.'])
add('3B.10','06','The outside edge of a bicycle lane can omit a second edge line','lines',{'mode':'bikeedge','rows':1,'labels':['Bike-lane boundary and physical roadway edge']},['The bicycle-lane boundary remains legible.','The source permits omission of the outside edge line.','The diagram does not change bicycle-lane width requirements.'],'bikeways')
add('3B.14','01','Marker faces match the marking they serve','markers',{'mode':'supplement','compare':True,'colors':[P['yellow'],P['white']],'spacing':200,'spacing2':200,'labels':['Yellow line and yellow marker faces','White line and white marker faces']},['Marker color follows the longitudinal marking.','Daytime and nighttime color both matter.','The same rule applies when a marker supplements or substitutes.'])
add('3B.14','02','A wrong-way marker can show red only to the wrong direction','markers',{'mode':'faces','labels':['Wrong-way view: red','Permitted-direction view']},['The red face is aimed at wrong-way traffic.','The opposite approach sees the intended forward face.','Marker orientation is part of installation.'])
add('3B.14','07','Marker spacing N equals one stripe-and-gap cycle','markers',{'mode':'supplement','spacing':240,'dimension':'N = stripe + gap','labels':['One complete broken-line cycle establishes N']},['Count the stripe and its following gap together.','Subsequent marker rules use multiples or fractions of N.','Do not equate N with stripe length alone.'])
add('3B.14','11','Recess the marker below the snowplow path','markers',{'mode':'recess'},['The marker sits in a recess.','The plow path passes above the protruding face.','The source points to Caltrans Standard Plan A20-D.'])
add('3B.14','13','Exit advance markers form a three-two-one countdown','markers',{'mode':'countdown'},['Three markers identify the first advance location.','The next locations have two and one.','California specifies 2,100, 1,400 and 700 feet before the gore.'])
add('3B.15','01','Positioning markers can lie between a double centerline','markers',{'mode':'supplement','double':True,'yellow':True,'spacing':220,'labels':['One marker row between the two longitudinal lines']},['The raised row reinforces vehicle positioning.','It is located between the two painted lines.','Passing meaning remains with the prescribed markings.'])
add('3B.15','02','Ordinary positioning-guide spacing is twice N','markers',{'mode':'supplement','spacing':480,'dimension':'2N','labels':['Positioning guides with longitudinal markings']},['The source gives 2N as the ordinary guidance.','Specific curve and freeway provisions create exceptions.','N is one complete broken-line cycle.'])
add('3B.15','03','Path changes can use closer positioning markers','markers',{'mode':'supplement','spacing':95,'curve':True,'dimension':'N or less','labels':['Curve or lateral shift receives closer delineation']},['Closely spaced markers make the changing path legible.','The source permits N or less for these applications.','California details govern the selected pattern.'])
add('3B.15','04','Straight freeway segments can use longer marker spacing','markers',{'mode':'supplement','spacing':720,'dimension':'3N','labels':['Relatively straight, level freeway or expressway']},['This is an optional freeway/expressway application.','Engineering judgment must support wet-night delineation.','It does not replace the closer path-change provision.'])

# Raised-marker placement, message legibility and crosswalk geometry.
add('3B.16','01','Supplement a double line with paired marker faces','markers',{'double':True,'pair':True,'yellow':True,'spacing':240,'labels':['Paired markers align with the two painted lines']},['Both components of the double line remain legible.','Markers sit in line with or just outside the two lines.','This illustrates the paired double-line application.'])
add('3B.16','01','A wide line can be reinforced by laterally paired markers','markers',{'solid':True,'paint_width':32,'pair':True,'spacing':240,'labels':['Two marker faces reinforce one wide painted line']},['The raised pair spans the wide marking.','The pair is lateral, not two successive marker stations.','Use the source spacing for the marking function.'])
add('3B.16','01','Solid-line supplements have a maximum spacing of N','markers',{'solid':True,'spacing':240,'dimension':'N maximum','labels':['Retroreflective markers supplement a solid longitudinal line']},['The paint remains a continuous solid line.','Raised-marker spacing is no greater than one cycle N.','Channelizing and edge lines have a separate closer rule.'])
add('3B.16','01','Edge and channelizing supplements use half-cycle spacing','markers',{'solid':True,'paint_width':18,'spacing':120,'dimension':'N/2 maximum','labels':['Closer retroreflective reinforcement of an edge or channelizing line']},['The line stays continuous.','The raised spacing is at most one-half cycle.','This rule is tighter than the general solid-line supplement.'])
add('3B.16','01','Broken-line supplements can be spaced at three cycles','markers',{'spacing':720,'dimension':'3N maximum','labels':['Broken lane line with retroreflective supplements']},['The broken painted pattern is retained.','The supplementary marker may recur every three cycles.','The source sets a maximum, not a required spacing.'])
add('3B.16','01','Reversible-lane supplements recur within each cycle','markers',{'yellow':True,'pair':True,'double_broken':True,'spacing':240,'dimension':'N maximum','labels':['Paired yellow raised markers supplement a reversible-lane pattern']},['The paired marker treatment follows the reversible line.','Marker spacing does not exceed N.','Operating control of the reversible lane is addressed separately.'])
add('3B.16','01','Intersection dots receive at least one reflective marker each','markers',{'mode':'dotted-substitute','paint_dots':True,'dimension':'One per dot minimum','labels':['Each intersection-extension dot remains delineated']},['The source calls for a marker for each dot.','A dot represents an extension through the intersection.','The marker pattern must follow that path.'])
add('3B.16','04','Begin curve reinforcement before the curve','markers',{'spacing':120,'curve':True,'advance':True,'labels':['Centerline reinforcement extends upstream of the horizontal curve']},['Reinforcement covers the entire curve.','It begins at least five seconds of travel in advance.','Approach distance depends on travel speed.'])
add('3B.17','05','A substitute broken stripe is a group of three to five markers','markers',{'mode':'substitute','per':4,'reflective_every':4,'labels':['A compact marker group replaces each painted stripe']},['Three to five markers simulate one stripe.','Marker separation within the group is no greater than N/8.','The prescribed retroreflective component remains necessary.'])
add('3B.17','06','Solid substitutes use close markers and regular reflectors','markers',{'mode':'solid-substitute','spacing':60,'reflective_every':2,'dimension':'N/4 maximum','labels':['All markers form the solid line; reflectors occur at least every N/2']},['Markers are no farther apart than N/4.','Retroreflective markers are no farther apart than N/2.','The close series simulates a continuous line.'])
add('3B.17','09','Wide-line substitutes use two adjacent marker rows','markers',{'mode':'solid-substitute','spacing':60,'pair':True,'reflective_every':2,'labels':['Paired raised rows retain the wide-line appearance']},['A lateral pair forms each marker station.','The line remains visibly wider than a single-marker row.','The applicable solid or broken spacing still governs.'])
add('3B.20','08','Keep an ordinary pavement word within one lane','words',{'mode':'one-lane'},['A word message fits the lane that it controls.','A second lane remains visually distinct.','The source states a separate SCHOOL exception.'])
add('3B.20','07','Space repeated pavement words by letter height','words',{'mode':'spacing'},['H represents letter height in the travel direction.','The source provides spacing limits of four to ten times H.','Named message exceptions remain applicable.'])
add('3B.20','11','Low-speed pavement words may use a smaller scale','words',{'mode':'scale'},['This option applies below 25 mph.','The reduction can be up to 25 percent.','Relative message proportions remain intact.'])
add('3B.20','06','Keep a pavement message to three lines or fewer','words',{'mode':'three-lines'},['A driver reads the nearest line first.','The source recommends no more than three lines.','The words form one related message.'])
add('3B.25','05','A chevron point faces approaching traffic','chevrons',{'mode':'chevron','tip':True},['The point of the white chevron faces the approach.','Both traffic streams shown move in the same direction.','The marking emphasizes the neutral area.'])
add('3B.25','08','Yellow diagonals separate opposing traffic','chevrons',{'mode':'diagonal','yellow':True},['Yellow identifies the opposing-direction separation.','The diagonals slant away from the adjacent traffic path.','The surrounding longitudinal treatment remains required.'])
add('3B.25','09','Right-shoulder diagonals are white','chevrons',{'mode':'shoulder'},['White diagonals mark the shoulder-side area.','Their slope carries the eye away from the travel lane.','They supplement the roadway edge treatment.'])
add('3B.25','14','Chevrons sit between same-direction channelizing lines','chevrons',{'mode':'chevron'},['The channelizing lines bound the neutral area.','Chevrons occupy the space between them.','The two outside travel paths continue in the same direction.'])
add('3B.27','01','White lines define ordinary parking spaces','parking',{'color':P['white']},['The parking-space marking is white.','The stalls align with the curb.','Parking control remains subject to applicable signs and restrictions.'])
add('3B.27','03','Blue may supplement white accessible-space markings','parking',{'color':P['white'],'blue':True},['The basic parking lines remain white.','Blue supplements the accessible-space marking.','The graphic isolates color use, not a full accessible-space detail.'])
add('3B.27','11','Keep California approach parking clear of the crosswalk','parking',{'color':P['white'],'crosswalk':True,'dimension':'20 ft approach clearance'},['California prohibits parking within 20 feet of the approach side.','The provision applies to marked and unmarked crosswalks.','The source states a 15-foot exception where a curb extension is present.'])
add('3B.27','09','Metered parallel spaces need a usable stall length','parking',{'color':P['white'],'dimension':'24 ft desirable; 20 ft minimum'},['The source recommends an 8-foot-wide metered space.','A 24-foot length is desirable.','The stated minimum length is 20 feet.'])
add('3C.03','05','The crosswalk band has a six-foot minimum width','crosswalk',{'mode':'transverse','wide':240,'dimension':'6 ft minimum'},['Width is the clear band between the transverse limits.','The source gives a six-foot minimum.','Other context-specific width provisions remain applicable.'],'crossings')
add('3C.03','06','Higher-speed nonintersection crossings need a wider band','crosswalk',{'mode':'transverse','wide':320,'dimension':'8 ft minimum at 40 mph or more'},['This provision concerns nonintersection crossings.','At 40 mph or more, the source calls for at least eight feet.','Crossing treatment selection requires the remaining source provisions.'],'crossings')
add('3C.03','09','Curb ramps stay within crosswalk extensions','crosswalk',{'mode':'transverse','wide':280,'ramps':True},['The ramp locations fall inside the projected crosswalk edges.','The marked crossing aligns with the accessible route.','The drawing shows alignment rather than ramp construction dimensions.'],'crossings')
add('3C.06','02','Longitudinal-bar width is measured across each bar','crossdetail',{'mode':'barwidth','dimension':'12–24 in','label':'Enlarged longitudinal bars'},['Each white bar has a measurable transverse width.','The source specifies 12 to 24 inches.','Overall crosswalk width is a separate dimension.'],'crossings')
add('3C.06','03','Crosswalk-bar gaps relate to bar width','crossdetail',{'mode':'bargap','dimension':'12–60 in','label':'Clear gap between neighboring white bars'},['The clear gap is measured between bar edges.','The source permits 12 to 60 inches.','The gap also cannot exceed 2.5 times the bar width.'],'crossings')
add('3C.07','01','A ladder combines transverse limits with longitudinal bars','crosswalk',{'mode':'ladder','wide':300,'spacing':70,'bar':25},['Two transverse boundary lines define the crossing width.','Longitudinal bars fill the crossing band.','Use the source dimensions for both kinds of line.'],'crossings')
add('3C.07','07','Ladder bars can rotate to match the approach','crossdetail',{'mode':'skew'},['Bars may rotate to align with approaching traffic.','The source permits a rotation up to 45 degrees.','The crossing route itself remains clearly bounded.'],'crossings')
add('3C.08','03','A bar pair uses two equal narrow elements','crossdetail',{'mode':'pairwidth','dimension':'8–12 in','label':'Enlarged bar-pair element'},['Each bar is 8 to 12 inches wide.','The companion bar uses the same width.','The gap within the pair equals that width.'],'crossings')
add('3C.08','03','The gap inside a bar pair equals the bar width','crossdetail',{'mode':'pairgap','dimension':'Gap = bar width','label':'The short internal gap distinguishes a pair'},['The internal gap is equal to one bar width.','The larger space between pairs is a separate dimension.','The repeated paired rhythm identifies this crosswalk style.'],'crossings')
add('3C.08','05','Bar-pair crosswalks omit transverse boundary lines','crosswalk',{'mode':'pairs','wide':300,'spacing':90},['Pairs repeat across the roadway.','The ends define the crossing band without transverse lines.','The source does not combine this pattern with transverse boundaries.'],'crossings')
add('3C.05','06','Keep crossing elements uniform across a refuge','crossdetail',{'mode':'uniform'},['The two crossing stages use matching bar dimensions.','A refuge does not justify a change in the marking rhythm.','The source calls for consistent element and gap dimensions.'],'crossings')
add('3C.05','07','Longitudinal crosswalk elements run with approaching traffic','crossdetail',{'mode':'parallel'},['The long axis of each bar follows the traffic approach.','People cross across that series of bars.','Bar orientation and pedestrian travel direction are different.'],'crossings')
add('3C.05','08','Position bars to reduce wheel-path wear','crosswalk',{'mode':'bars','wide':300,'spacing':82,'bar':23,'wheelpaths':True},['The dashed blue traces indicate wheel paths.','Bar placement can avoid repeated tire tracking.','The pattern still follows the permitted gap and element dimensions.'],'crossings')
add('3C.05','04','A longitudinal crosswalk uses at least three elements','crossdetail',{'mode':'elements'},['The source requires at least three longitudinal elements.','A paired bar counts as one element for this purpose.','The crosswalk band must also meet its width provisions.'],'crossings')
add('3C.03','08','Keep the crosswalk approach visible around parked vehicles','crosswalk',{'mode':'bars','wide':240,'spacing':70,'parking':True,'dimension':'Keep the approach clear'},['Approach-side parking control improves the view of the crossing.','The source directs agencies to establish parking prohibitions.','California clearance requirements also apply.'],'crossings')
add('3B.18','09','A yellow curb identifies a loading-use segment','parking',{'color':P['yellow'],'loading':True},['The curb color corresponds to the California loading restriction.','The loading activity occurs next to the designated curb.','Time limits and vehicle eligibility remain subject to the source and signs.'],'curb-management')
add('3B.18','09','A red curb carries a no-stopping restriction','parking',{'color':P['red'],'crosswalk':True,'dimension':'No stopping along the red segment'},['The California provision assigns no stopping to red curbs.','The restriction follows the marked curb segment.','Apply the stated exceptions and applicable traffic-control signs.'],'curb-management')

# TTC planning and continuity: different networks and operating conditions.
add('6A.03','04','Suspend the message when its condition no longer applies','planning',{'mode':'suspended'},['The active-work condition makes the warning relevant.','When that condition ends, remove or cover the device.','Retain devices that still serve an applicable restriction.'])
add('6A.03','05','A sign cover must block the message by day and night','planning',{'mode':'cover'},['The cover extends across the complete message face.','It must be opaque in both day and night conditions.','Secure the cover against wind movement.'])
add('6B.01','04','A truck detour may need a different route','planning',{'mode':'truckroute'},['A route suitable for cars can contain a truck restriction.','Check height, bridge weight and turning geometry.','The plan may require a separate commercial-vehicle route.'])
add('6B.01','08','Join adjacent projects into a compatible traffic path','planning',{'mode':'adjacent'},['The end of one project can overlap the next project.','Coordinate signs and channelization across the boundary.','Avoid duplicate or conflicting instructions.'])
add('6B.01','15','A temporary transit stop needs an accessible connection','planning',{'mode':'transit'},['Maintain effective continuity of transit service.','Provide an accessible waiting and boarding area where applicable.','The pedestrian connection is part of the temporary-stop plan.'],'transit')
add('6B.01','16','Preserve a legible access route to abutting property','planning',{'mode':'property'},['The work arrangement retains a defined access opening.','Traffic reaches the property without entering the work space.','Coordinate acceptable access with the affected property.'])
add('6B.01','18','Limit a reduced speed zone to the restrictive portion','planning',{'mode':'speedzone'},['A specific work condition supports the reduced zone.','Avoid frequent changes in the speed limit.','The source recommends designing for no more than a 10 mph reduction.'])
add('6B.01','20l','California stages a larger speed reduction in advance','planning',{'mode':'speedsteps'},['This example shows successive 10 mph steps.','The California provision calls for sequential reductions when 15 mph or more is required.','The final values must follow the justified site condition.'])
add('6H.02','02','Start the advance sequence with the general road-work warning','planning',{'mode':'warningsequence'},['The ROAD WORK AHEAD sign begins the sequence.','Subsequent signs identify the condition and required maneuver.','Spacing depends on the applicable roadway and source provisions.'])
add('6H.03','02','Warn traffic entering from a crossroad','planning',{'mode':'crossroad'},['A driver entering partway through a work zone misses upstream signs.','Provide advance warning on the crossroad or major driveway.','The side approach receives information before joining the affected road.'])
add('6C.04','02','Separate moving equipment from workers on foot','planning',{'mode':'workersseparate'},['An internal equipment route is separated from work on foot.','Separation improves clearance and sight lines.','The worksite plan addresses equipment movements as well as public traffic.'])
add('6C.04','03','Plan equipment circulation to minimize backing','planning',{'mode':'forwardaccess'},['Entry and exit geometry supports forward movement.','The circulation path avoids an unnecessary backing maneuver.','The source identifies run-over and back-over exposure as a planning concern.'])
add('6C.04','04','A shadow vehicle travels upstream of a mobile operation','workzone',{'mode':'moving'},['The shadow vehicle precedes the exposed work from the approach side.','Appropriate warning lights and signs alert approaching drivers.','A rear-mounted attenuator may be part of the selected protection.'])
add('6C.04','04','A full closure can remove traffic exposure from the work space','workzone',{'mode':'detour','sign':'DETOUR'},['The work space occupies the closed roadway.','An available alternate route carries road users around it.','The closure strategy depends on the ability of that route to serve traffic.'])
add('6N.17','01','Keep the work-zone queue clear of a grade crossing','planning',{'mode':'railqueue'},['The queue is held entirely upstream of the tracks.','Lane restrictions and flagging must not trap vehicles on the crossing.','Coordinate the traffic-control arrangement with the railroad or transit agency.'])
# Pedestrian and bicycle continuity through active work.
add('6C.02','03','Provide a usable bypass around a sidewalk work area','walk',{'mode':'bypass'},['Pedestrian access continues past the work.','The temporary route stays outside the occupied work space.','The bypass must satisfy the applicable accessibility provisions.'],'sidewalks')
add('6C.02','05','A staffed short-duration site can pause work for passage','pedetail',{'mode':'stopwork'},['Personnel stop the work and clear the pedestrian route.','The option concerns attended short-duration or short-term stationary work.','Provide assistance and limit delay as described by the source.'],'sidewalks')
add('6C.02','09','Place the pedestrian decision before the closed sidewalk','pedetail',{'mode':'advanceclosure'},['Advance information appears at the upstream crossing.','People can choose a usable route before reaching the obstruction.','The source discourages forcing an improvised midblock crossing.'],'sidewalks')
add('6C.02','11','Provide passing spaces when a continuous wide route is impractical','pedetail',{'mode':'passing'},['The source describes 60 by 60 inch passing spaces.','Provide them at least every 200 feet where a 60 inch width cannot be maintained.','The passing area connects flush with the temporary route.'],'sidewalks')
add('6C.02','11','Keep materials and device bases outside the usable walking width','pedetail',{'mode':'clearwidth'},['The usable walking band stays clear of stored materials.','Device supports also count as intrusions.','Preserve the existing width where practical.'],'sidewalks')
add('6C.02','11','Limit low-mounted sign projection into a temporary walking route','pedetail',{'mode':'protrusion'},['The figure shows the sign face projecting from its support.','Below seven feet, the source limits projection to four inches.','Apply the accessible-route requirements to the entire installation.'],'sidewalks')
add('6C.02','11','Provide a continuous hard surface through the temporary route','pedetail',{'mode':'continuous'},['The temporary path has a smooth continuous hard surface.','Avoid abrupt curb or terrain changes.','Joints and transitions must not create a mobility barrier.'],'sidewalks')
add('6C.02','16','Control equipment crossings of a pedestrian path','walk',{'mode':'equipment'},['The equipment movement crosses the pedestrian route at a defined point.','Minimize these movements.','Use flaggers or other traffic control when the crossing is necessary.'],'sidewalks')
add('6C.02','18','A canopy protects the pedestrian passage from falling debris','walk',{'mode':'covered'},['The overhead structure covers the walking passage.','The source permits a canopied walkway for falling-debris exposure.','Structural adequacy and nighttime lighting remain necessary.'],'sidewalks')
add('6C.02','20','Consider a traffic barrier where the temporary path moves close to traffic','walk',{'mode':'separate'},['The temporary pedestrian route runs beside the travel lane.','The source calls for considering a temporary traffic barrier.','The installation must suit the site and preserve the walking route.'],'sidewalks')
add('6C.02','22','Allow space for barrier movement behind the traffic face','barrier',{'mode':'deflection'},['A barrier can deflect under vehicle impact.','The blue envelope represents required consideration of that movement.','Locate the pedestrian route and work beyond the selected system envelope.'],'sidewalks')
add('6C.02','28','A rope does not provide cane-detectable pedestrian guidance','pedetail',{'mode':'rope'},['A long cane can pass underneath the suspended rope.','Tape, rope and plastic chain are not acceptable pedestrian movement controls.','Use a continuous detectable edge.'],'sidewalks')
add('6C.03','04','A closure barrier spans the full pedestrian route','walk',{'mode':'closed'},['The detectable device blocks the whole closed-route width.','It prevents an ambiguous opening toward the work.','Provide accessible information and a usable alternate route.'],'sidewalks')
add('6C.03','06','Give nonvisual information at the temporary-route decision','walk',{'mode':'aps'},['The decision point provides accessible information.','Audible, tactile or vibrating information can support route finding.','Select devices and messages that fit the actual temporary condition.'],'sidewalks')
add('6M.04','02','A continuous edge lets a long cane follow the temporary path','walk',{'mode':'cane','dimension':'Continuous detectable edge'},['The cane contacts a continuous edge at the walking surface.','The edge is fixed and interconnected.','The source specifies the vertical extent and allowable bottom gap.'],'sidewalks')
add('6C.101(CA)','01','Keep the bicycle route continuous past the work space','pedetail',{'mode':'bikecontinuity'},['The bicycle route remains outside the occupied work space.','California calls for a route retaining desirable bikeway characteristics.','Do not lead bicyclists into opposing traffic or work equipment.'],'bikeways')
add('6K.02','08','Align the hand-trailing edge with the cane-detection plate','pedetail',{'mode':'handrail'},['Both edges share a common vertical plane.','The hand-trailing edge is 32 to 38 inches above the walkway.','The detection plate reaches at least eight inches high with no more than a two-inch bottom gap.'],'sidewalks')
add('6K.02','09','Keep joints in pedestrian devices nearly continuous','pedetail',{'mode':'gap'},['The hand and cane edges continue across adjacent units.','The source recommends a gap no greater than one inch.','Avoid a joint that invites a person off the designated route.'],'sidewalks')
add('6K.02','19','A continuous wall can define the temporary pedestrian route','pedetail',{'mode':'wall'},['The wall presents a common vertical face.','Its lower edge is no more than two inches above the walkway.','The source describes a 32 inch minimum height and contrasting surface.'],'sidewalks')
# One-lane two-way operation and flagger placement.
add('6D.05','06','Place the flagger on the shoulder before stopping traffic','oneway',{'mode':'flaggers','label':'Visible shoulder positions upstream of the work'},['The flagger begins on the shoulder or within the closed lane.','Stay visible and separate from other workers and equipment.','Enter a moving-traffic lane only after road users have stopped.'])
add('6E.01','01','Coordinate control at both ends of the shared lane','oneway',{'mode':'flaggers','coordination':True,'label':'One direction released; opposing direction held'},['Both directions depend on the same open lane.','The two end controls operate as one coordinated system.','Do not release opposing streams into the shared section together.'])
add('6E.02','02','A single flagger needs a view through the whole one-lane section','oneway',{'mode':'single','label':'The short section remains visible from the control point'},['This option applies where the source visibility condition is met.','One flagger can control both directions only with that view.','A longer or obscured section needs another control arrangement.'])
add('6E.01','04','Self-regulating flow depends on a short visible low-volume section','oneway',{'mode':'self','label':'Both ends and opposing traffic are mutually visible'},['The source limits this option to a short low-volume section.','Road users can see the full restriction from each end.','Other conditions require coordinated control.'])
add('6E.04','01','A pilot vehicle leads the queue through the work zone','oneway',{'mode':'pilot','label':'The queue follows the designated pilot vehicle'},['The pilot car guides the released stream.','End controls prevent an opposing release.','Use the prescribed conspicuous pilot-car sign.'])
add('6E.04','05','An AFAD in a pilot operation remains attended and visible','oneway',{'mode':'afad','label':'The flagger stays near and within sight of the AFAD'},['The flagger operates the device from a nearby visible position.','The source prohibits leaving an operating AFAD unattended.','Coordinate the device with the pilot operation.'])
add('6E.05','01','Temporary signals can alternate the shared lane','oneway',{'mode':'signals','label':'Green release on one approach; red hold on the other'},['The signals control the one-lane two-way section.','The opposing approach is held during the release.','Signal design and clearance timing follow the referenced signal provisions.'])
add('6E.06','01','STOP or YIELD control needs visibility across the restriction','oneway',{'mode':'yield','label':'The driver can see conflicting traffic from the opposite end'},['The source allows this arrangement on low-volume roads.','Visibility must support safe passage through the shared section.','Place the controlling sign on the approach to the closed side.'])
add('6E.04','08','A side-road arrival must wait for the pilot operation','oneway',{'mode':'pilotcross','label':'An intersecting approach joins only under the pilot control'},['The side-road approach receives the prescribed wait-and-follow instruction.','Where traffic cannot self-regulate, provide flaggers.','The approach cannot independently enter the reversible shared lane.'])
add('6D.02','04','Mount the paddle bottom at least six feet above the ground','device',{'mode':'paddle','heights':[360],'dimension':'6 ft minimum to sign bottom','labels':['Rigid support for the STOP/SLOW paddle']},['The dimension runs from the ground to the sign bottom.','The paddle remains supported in a visible position.','The source specifies the minimum mounting height for a rigid staff.'])
add('6M.08','06','Illuminate the flagger station during nighttime work','lighting',{'mode':'flagger'},['The flagger and control device must be visible to the approach.','The source requires nighttime station illumination except in emergencies.','Aim lighting to avoid glare for drivers and the flagger.'])

# Explicit equivalent federal placements. California-only additions stay excluded.
for _r in RECIPES:
    if (_r['section']=='3A.04' and _r['paragraph'] in ('01','02','06','07')) or _r['section'] in ('3B.15','3B.16') or _r['section']=='6E.06':
        _r['scope']='mutcd'
        _r['notes']=[n.replace('California detail-specific requirements also apply.','Apply the source exceptions for the selected marking.').replace('California details govern the selected pattern.','Use the applicable source pattern for the selected condition.') for n in _r['notes']]
    if _r['title']=='Blue may supplement white accessible-space markings':
        _r['section']='3A.03';_r['paragraph']='06'
    elif _r['title']=='A wrong-way marker can show red only to the wrong direction':
        _r['section']='3A.03';_r['paragraph']='05'
    elif _r['title']=='A rope does not provide cane-detectable pedestrian guidance':
        _r['section']='6M.04';_r['paragraph']='01'
    elif _r['title']=='Consider a traffic barrier where the temporary path moves close to traffic':
        _r['section']='6M.02';_r['paragraph']='03'
        _r['notes'][1]='Close proximity to open travel lanes is a stated positive-protection consideration.'
    elif _r['title']=='An AFAD in a pilot operation remains attended and visible':
        _r['section']='6L.02';_r['paragraph']='11';_r['title']='An operating AFAD remains attended by a trained flagger'
        _r['o']['label']='The trained operator controls the AFAD from outside traffic'
        _r['notes']=['A trained flagger operates the AFAD.','The source prohibits leaving an operating AFAD unattended.','The operator remains outside the traffic lane.']
    elif _r['title']=='Temporary signals can alternate the shared lane':
        _r['section']='6L.01';_r['paragraph']='03'

# Unillustrated temporary-marking clauses.
add('6J.01','03','Match temporary markings to the existing path at both ends','staging',{'mode':'ends'},['Both connections meet the existing lane alignment.','The temporary travel path remains continuous through the work zone.','The source requires the ends to match.'])
add('6J.01','03','Mark the whole paved detour before opening it','staging',{'mode':'detour'},['The detour is delineated throughout its full paved length.','It is still closed while that marking is installed.','Open it only after the path is complete.'])
add('6J.01','02','Stage marking installation within a controlled work lane','staging',{'mode':'install'},['The striping operation occupies a controlled work area.','Plan installation and removal to limit disruption.','The transition is prepared before the next traffic stage.'])
add('6J.01','06','Temporary masking tape should blend with the pavement','staging',{'mode':'tape','labels':['Existing stripe before temporary covering','Removable nonreflective tape approximately matches the pavement']},['The covering material is preformed and removable.','Its color approximates the pavement surface.','The source permits it for temporary covering.'])
add('6J.02','02','Replace temporary marking after the short interim period','staging',{'mode':'duration','labels':['Interim pattern after surface work','Final pavement marking restored']},['The usual guidance limits temporary marking to 14 days.','The interval starts after surface treatment or final pavement construction.','Engineering judgment can justify a different duration.'])
add('6J.02','04','Use devices when paint cannot define a clear temporary path','staging',{'mode':'devices'},['The channelizing devices define the intended route.','Signs and delineation supplement that route.','Use this arrangement where pavement marking cannot provide a clear path.'])
add('6J.02','05','Temporary broken stripes preserve the permanent cycle length','staging',{'mode':'cycle','labels':['Permanent stripe and gap','Temporary shorter stripe, same full cycle']},['The full stripe-plus-gap cycle is retained.','A temporary stripe is at least two feet long.','The figure illustrates the federal cycle rule.'],scope='mutcd')
add('6J.02','07','Severe curvature can use a half-cycle temporary pattern','staging',{'mode':'halfcycle','labels':['Ordinary temporary cycle','Half-cycle alternative for severe curvature']},['The shorter cycle provides more frequent visual references.','The stripe remains at least two feet long.','The federal option concerns passing-zone centerlines and lane lines.'],scope='mutcd')
add('6J.02','11','California temporary stripes have a prescribed short-segment pattern','staging',{'mode':'castate'},['The temporary stripe is approximately 24 inches long.','The California provision specifies four-inch width.','The stated spacing is approximately 24 feet.'])
add('6J.02','13','Keep the temporary right-edge message continuous','staging',{'mode':'edge','labels':['Do not simulate the right edge with a dashed pattern','A continuous right edge avoids that ambiguity']},['The dashed example can resemble a lane division.','The source advises against dashed or raised-marker simulation of the right edge.','Use the applicable edge treatment and additional delineation.'])
add('6J.02','06','Review the temporary travel path in daylight and darkness','staging',{'mode':'review','labels':['Daytime path review','Nighttime path review']},['Daytime visibility does not establish nighttime legibility.','Review both markings and other delineating devices.','Maintain a readable path through the entire stage.'])
add('6J.02','14','Delineators can reinforce a narrowing or curving temporary edge','staging',{'mode':'edgedelineators'},['The elevated markers follow the edge of traveled way.','They provide additional guidance through the changing alignment.','The source identifies curves and narrowing pavement as examples.'])
add('6J.02','16','Repeat no-passing control through an extended temporary zone','staging',{'mode':'nopass'},['Repeat DO NOT PASS at approximately 2,000-foot intervals.','Place PASS WITH CARE at the end of the zone.','Use the complete California sign package described in the source.'])
add('6J.03','03','Temporary broken-line substitutes use reflective marker groups','staging',{'mode':'temp3'},['Each group has at least three retroreflective markers.','Markers within the group are no more than five feet apart.','The group repeats every 40 feet.'])
add('6J.03','04','Temporary solid-line markers have two spacing limits','staging',{'mode':'tempsolid'},['All markers are no more than ten feet apart.','Reflective or internally illuminated units are no more than twenty feet apart.','The close sequence simulates the solid line.'])
add('6J.03','05','A temporary stripe can be represented by reflective endpoints','staging',{'mode':'temp2'},['Use at least two retroreflective markers at the segment ends.','The represented segment is two to five feet long.','Repeat at the permanent marking cycle length.'])
# Figure-free channelizing-device application clauses.
add('6K.09','04','Use a channelizing taper before the protected work segment','channel',{'mode':'barriertaper'},['The transition uses channelizing devices before the barrier.','The source generally discourages a temporary barrier as a merging taper.','Its stated exception concerns low-speed urban areas.'])
add('6K.09','09','Barrier reflector spacing relates to the work-zone speed','channel',{'mode':'reflectors'},['The reflectors face approaching road users.','Spacing in feet should not exceed the speed limit in mph.','The source permits side or top-mounted reflectors.'])
add('6K.10','07','Interlock longitudinal units used for pedestrian channelization','channel',{'mode':'interlock'},['Adjacent units lock into a continuous line.','Do not leave gaps that let pedestrians stray from the route.','Channelization must remain continuous through the temporary condition.'],'accessibility')
add('6K.10','08','A longitudinal channelizer does not shield an obstacle','channel',{'mode':'nobarrier'},['The light channelizer defines a path.','It has not met the requirements for a temporary traffic barrier.','Do not use it as positive protection for workers or pedestrians.'])
add('6M.04','02','Fix and connect each detectable edging section','channel',{'mode':'edgejoin'},['The sections form one continuous cane-detectable boundary.','Connect and fix them to prevent displacement.','The installed edge must not become a hazard itself.'],'accessibility')
# Federal portable-message application clauses without existing source figures.
add('6L.05','20','Give each message phase time to be read','messagedetail',{'mode':'timing'},['Each of two phases should be displayed for at least two seconds.','Together the phases should take no more than eight seconds.','Each phase also needs to make sense on its own.'],scope='mutcd')
add('6L.05','26','Portable message-board mounting height depends on location','messagedetail',{'mode':'height'},['The dimension is from roadway to the board bottom.','The minimum mounting height is seven feet in urban areas.','The minimum is five feet in rural areas.'],scope='mutcd')
add('6L.05','28','Place diversion information before the necessary lane change','messagedetail',{'mode':'diversion'},['The message appears before the exit maneuver.','Provide time to change lanes and adjust speed.','The sign location depends on the actual diversion path.'],scope='mutcd')
add('6L.05','30','Place a portable message sign beyond the shoulder when practical','messagedetail',{'mode':'shield'},['The preferred location is off the shoulder.','A traffic barrier can shield the sign installation.','The source gives other placement and delineation provisions where shielding is unavailable.'],scope='mutcd')
add('6L.07','10','A guiding light series normally remains steady','messagedetail',{'mode':'lights'},['Steady-burn lights define a continuous path.','Standalone or clustered warning devices flash.','The source states a separate sequential-flash exception for merging tapers.'])
# Barrier, attenuator and lighting mechanisms in figure-free source sections.
add('6M.02','03','A bridge work zone can leave workers without an escape space','workzone',{'mode':'bridge','barrier':True},['Bridge edges limit the space available for an evasive movement.','The source lists work with no escape route as a positive-protection consideration.','Select the system and location for the actual site.'])
add('6M.02','06','A temporary barrier can separate opposing traffic streams','barrier',{'mode':'opposing'},['The barrier divides two-way operation.','The arrows show the opposing travel directions.','Channelization and delineation must remain appropriate to the operating layout.'])
add('6M.02','07','Delineate the barrier when it also guides traffic','barrier',{'mode':'continuous','reflectors':True},['The barrier protects the work space and guides the traffic path.','Supplement it with standard delineation, markings or devices.','Delineation color follows the applicable pavement marking.'])
add('6M.02','09','Do not interrupt containment with short separate barrier segments','barrier',{'mode':'ends'},['Each disconnected segment adds an exposed leading end.','Short intermittent segments lose the intended containment function.','Use a properly connected installation.'])
add('6M.02','09','Barrier connections carry the installation as a continuous system','barrier',{'mode':'connection'},['The enlarged joint represents a required connection.','Adjacent segments must be properly connected.','Connection strength is part of the barrier system.'])
add('6M.05','03','Protect an exposed barrier end with the selected crash cushion','barrier',{'mode':'cushion'},['A stationary cushion addresses the exposed end.','The installation is designed for the specific application.','Use a crashworthy end treatment appropriate to the selected system.'])
add('6M.05','07','Leave the shadow truck its required forward-movement space','barrier',{'mode':'truck'},['An impact can move the shadow vehicle forward.','Position it far enough upstream to protect workers and equipment.','The selected installation and manufacturer requirements determine the allowance.'])
add('6M.05','07','An excessive shadow-truck gap can expose the work to a bypass','channel',{'mode':'shadowgap'},['The illustrated errant path goes around the shadow vehicle.','Avoid excessive separation that permits that route to the work.','Balance the bypass concern with the necessary impact movement allowance.'])
add('6M.08','02','Floodlighting covers the work and equipment-crossing areas','lighting',{'mode':'work'},['Direct task lighting onto the work activity.','Equipment crossings also need usable visibility.','The source identifies both locations for floodlighting.'])
add('6M.08','03','Aim work lighting away from approaching sight lines','lighting',{'mode':'glare'},['The orange ray illustrates an undesirable glare direction.','Aim floodlights to minimize glare for road users and workers.','Check the installed arrangement from the actual approaches.'])
add('6M.08','04','Check nighttime visibility from both approaches','lighting',{'mode':'both'},['Inspect after the initial light setup and periodically.','Travel each approach through the illuminated area.','Verify that workers remain recognizable and shadows do not conceal them.'])

# Further genuine gaps: advance areas, stations, mobile work and roadway edges.
add('6B.04','03','Freeway advance warning extends farther upstream','application',{'mode':'advancefreeway'},['Freeway drivers expect uninterrupted flow.','The source recommends extending advance warning a half mile or more.','The actual layout follows the roadway and expected traffic conditions.'])
add('6B.04','04','Urban warning placement scales with the approach speed','application',{'mode':'advanceurban'},['The nearest warning-sign distance is expressed in feet.','The source gives a range of four to eight times the speed limit in mph.','Use the higher end for relatively high speeds and adjust for the site.'])
add('6B.04','06','Rural advance warning allows a longer response distance','application',{'mode':'advancerural'},['The source gives eight to twelve times the speed limit for the first warning placement.','With multiple signs, open-highway advance warning extends 1,500 feet or more.','Use the source tables and field conditions to establish actual spacing.'])
add('6B.04','08','A warning can move downstream of a major entering approach','planning',{'mode':'aftercrossroad'},['Entering traffic must receive the upcoming work-zone warning.','A sign immediately downstream of a major driveway or intersection can address that need.','The source permits adjusting spacing for this field condition.'])
add('6B.04','09','Work sufficiently beyond the traveled way can leave traffic undisturbed','workzone',{'mode':'outside','offset':True},['The work is removed from the normal traffic path.','The California source identifies a distance of at least 15 feet from the traveled-way edge.','Advance warning may be eliminated only where the work does not interfere with normal flow.'])
add('6B.05','02','Channelize the transition from the normal path to the temporary path','workzone',{'mode':'lane','buffer':True},['The taper leads road users out of the normal path.','Devices define the transition to the usable lane.','The source requires appropriate control when the path is redirected, except for its mobile-operation provision.'])
add('6B.07','01','The termination area returns traffic to its normal path','application',{'mode':'termination'},['The work space has ended upstream of the return taper.','Traffic resumes the normal lane alignment.','The termination area continues to the last applicable control device.'])
add('6B.07','03','Leave an optional buffer before the downstream return taper','application',{'mode':'downstreambuffer'},['The buffer lies after the work space.','The downstream taper begins beyond that empty area.','The source permits this longitudinal buffer.'])
add('6B.09','01','A detour uses another road while a diversion uses a temporary alignment','application',{'mode':'detourdiversion'},['The upper route uses an existing highway.','The lower route is a temporary alignment around the work.','The source distinguishes detour and diversion by the route being used.'])
add('6D.06','01','Provide approach stopping distance before the flagger station','application',{'mode':'stopdistance'},['The intended stopping point is upstream of the work.','Approaching road users need sufficient distance to stop there.','Use the source stopping-distance provisions and site conditions.'])
add('6D.06','03','A downgrade can require additional distance to the flagger','application',{'mode':'downhill'},['The approach profile descends toward the control point.','The source allows increasing stopping distance for a downgrade.','Use the applicable California table and other stopping-distance factors.'])
add('6D.06','04','Give the flagger an escape route and extra stopping space','application',{'mode':'escape'},['The escape route leads away from the approaching traffic path.','Additional stopping space lies before the occupied work area.','The flagger identifies the escape route before operating the station.'])
add('6L.02','04','An AFAD controls only one approaching lane in a direction','application',{'mode':'afadapproach'},['The controlled approach has one lane.','The source restricts AFAD use to that approach condition.','Do not use one device to control a multilane approach.'])
add('6L.02','09','Place the AFAD after the stop point and before the taper','application',{'mode':'afadposition'},['The driver stops before reaching the device.','The device remains upstream of the one-lane taper.','This order makes the stopping instruction and changing path distinct.'])
add('6L.02','12','AFADs can control both ends of the one-lane section','application',{'mode':'method'},['An AFAD is placed at each end under Method 1.','The source also permits an AFAD paired with a flagger under Method 2.','The staffing and visibility provisions still apply.'])
add('6L.02','14','One AFAD operator needs views of both devices and approaches','application',{'mode':'oneoperator'},['Both device locations remain visible to the operator.','Approaching traffic in both directions is also unobstructed.','The source allows a single operator only when both visibility conditions hold.'])
add('6L.01','13','A temporary signal near tracks requires crossing protection','application',{'mode':'signalrail'},['The source addresses a signal within 200 feet of a grade crossing.','Provide the specified preemption or an officer or flagger at the crossing.','The operation must prevent vehicles from stopping within the crossing.'],'rail-crossings')
add('6L.01','12','Consider coordination when a temporary signal is close to another signal','application',{'mode':'signalnear'},['The temporary and adjacent signals are within a half mile.','The source calls for considering interconnected operation.','Evaluate the two signals as a connected traffic operation.'])
add('6M.03','04','Temporary raised islands have a low rounded section','application',{'mode':'islandsection'},['The recommended island height is four inches.','Its width is at least twelve inches.','The corners are rounded or chamfered.'])
add('6M.03','06','Leave a pedestrian opening through the temporary island','application',{'mode':'islandgap'},['The island is interrupted at the pedestrian crossing.','The source requires a passage at least 60 inches wide.','The opening aligns with the pedestrian route.'],'accessibility')
add('6K.11','02','Temporary lane-separator bases have sloping sides','application',{'mode':'separatorsection'},['The base is no higher than four inches and no wider than one foot.','Sloping sides facilitate emergency-vehicle crossover.','The source requires an appropriate channelizing device on the base.'])
add('6M.07','01','A screen can block a distracting view beyond the traffic barrier','application',{'mode':'screen'},['The screen interrupts the view of the work activity.','The source identifies distracting activity and opposing headlight glare.','Use a screen without compromising needed visibility.'])
add('6M.07','02','Keep a traffic screen out of a necessary sight line','application',{'mode':'screensight'},['The screen ends before the side approach sight line.','A driver retains the view needed for the movement.','The source prohibits mounting that adversely restricts visibility or sight distance.'])
add('6N.01','15','The advance warning area moves with a mobile work area','application',{'mode':'mobile'},['The two positions show the operation at successive locations.','Warning remains upstream of the moving activity.','The source describes continuous or intermittent movement along the road.'])
add('6N.01','20','Reposition stationary signs as a slow mobile operation advances','application',{'mode':'movingsigns'},['The sign positions advance with the work.','This source option applies to operations moving below three mph.','Retrieve and reposition signs in the advance warning area.'])
add('6N.01','21','A rolling roadblock creates a temporary downstream work gap','application',{'mode':'rolling'},['Each lane has a pacing vehicle.','The moving control creates a downstream gap for the work.','The complete operation includes the source clearing and advance-warning vehicles.'])
add('6N.08','02','Median work close to either travel edge needs traffic control','workzone',{'mode':'median','medianoffset':True},['The median work lies close to both traffic directions.','The source calls for TTC when work is within 15 feet of either traveled-way edge.','Evaluate both sides of the divided roadway.'])
add('3B.09','03','A one-way roadway uses yellow on the left and white on the right','application',{'mode':'edges'},['The arrows establish the one-way travel direction.','The left edge is yellow under the cited federal provision.','The right edge is white, subject to the source exceptions.'],scope='mutcd')
add('3B.09','07','Ordinary edge lines stop at the intersection opening','application',{'mode':'edgeintersection'},['The solid roadway edges do not continue across the junction.','The source separately permits dotted extensions and the far side of a T-intersection.','Select the extension treatment under the referenced provision.'],scope='mutcd')
add('3G.02','03','Single double and elongated delineators have distinct target forms','application',{'mode':'delineator'},['A single delineator has one element for the travel direction.','A double delineator has two identical elements mounted together.','An elongated element approximates the double target height.'],scope='mutcd')
add('3A.05','04','Pavement retroreflectivity uses defined light and observation geometry','application',{'mode':'reflectivity'},['The measurement uses an 88.76 degree entrance angle.','The observation angle between the light and receiver paths is 1.05 degrees.','The source identifies this as 30-meter geometry.'],scope='mutcd')

def source_sections():
    """Read the same effective CA wording that prepare_reference publishes.

    Figure references anywhere in the section exclude that entire section.
    Federal placements are selected explicitly; they are never automatic fallbacks.
    """
    source={}
    for scope in ('ca-mutcd','mutcd'):
        for chapter in sorted((ROOT/'src/content/docs'/scope).glob('*.md')):
            if chapter.stem[0] not in '36':continue
            raw=chapter.read_text()
            records_path=ROOT/'data/reference/provisions'/(chapter.stem+'.json')
            records=json.loads(records_path.read_text()) if scope=='ca-mutcd' and records_path.exists() else {}
            for m in re.finditer(r'^## ([^\n]+)\n(.*?)(?=^## |<h2\b|\Z)',raw,re.M|re.S):
                key=m[1].split()[0];body=m[2];paragraphs={};seen={}
                def revised(par):
                    number=re.search(r'<(?:span|a)\b[^>]*class="pn"[^>]*>([^<]+)</(?:span|a)>',par[0])
                    if not number:return par[0]
                    n=number[1];seen[n]=seen.get(n,0)+1;nn=n if seen[n]==1 else f'{n}-{seen[n]}'
                    entry=records.get(key,{}).get(nn)
                    if isinstance(entry,list):
                        wording=' '.join(text for style,text in entry[1] if text.strip())
                        active=' '.join(text for style,text in entry[1] if text.strip() and not style&1)
                        # Keep source matching compatible with the published markup.
                        paragraphs[nn]=re.sub(r'\s+',' ',wording).strip()
                        return '<p>'+html.escape(wording)+'</p>'
                    wording=html.unescape(re.sub(r'<[^>]+>',' ',par[0]));wording=re.sub(r'\s+',' ',wording).strip().removeprefix(n).strip()
                    paragraphs[nn]=wording;return par[0]
                body=re.sub(r'<p\b[^>]*>.*?</p>',revised,body,flags=re.S)
                plain=html.unescape(re.sub(r'<[^>]+>',' ',body))
                blocked=bool(re.search(r'<(?:figure|img)\b|!\[',body,re.I) or re.search(r'\bFigures?\s+\d',plain,re.I))
                source[scope+':'+key]=dict(scope=scope,chapter=chapter.stem,title=m[1],paragraphs=paragraphs,blocked=blocked)
    return source

def render(recipe,source):
    im=Image.new('RGBA',(W,H),P['white']);d=ImageDraw.Draw(im)
    title=recipe['title'];fs=42
    while d.textlength(title,font=font(fs,True))>1480:fs-=1
    text(d,(60,45),title,fs,bold=True)
    edition='California MUTCD 2026' if recipe['scope']=='ca-mutcd' else 'Federal MUTCD 11th Edition, Revision 1'
    text(d,(60,110),edition+'  ·  '+recipe['section']+'  ·  Paragraph '+recipe['paragraph'],25,P['jade'])
    d.line((60,165,1540,165),fill=P['gray'],width=2)
    RENDERERS[recipe['kind']](im,d,recipe)
    for i,note in enumerate(recipe['notes']):
        x=65+i*515
        d.line((x,760,x+465,760),fill=P['pale'],width=4)
        text(d,(x,785),str(i+1),28,P['jade'],True)
        label(d,x+40,782,note,415,25)
    d.line((60,945,1540,945),fill=P['gray'],width=2)
    text(d,(60,963),'SCHEMATIC · Apply the cited provision and the applicable agency details.',21,P['muted'])
    return im.convert('RGB')

def build(limit=None):
    src=source_sections();rows=[];geom=set();sources=set();drafts=[]
    OUT.mkdir(parents=True,exist_ok=True);(OUT/'thumbs').mkdir(exist_ok=True);QA.mkdir(parents=True,exist_ok=True)
    for i,r in enumerate(RECIPES[:limit] if limit else RECIPES):
        if r['title']=='Broken-line supplements can be spaced at three cycles':
            drafts.append(dict(title=r['title'],section=r['section'],reason='The 3N marker geometry is already explained by the retained freeway-positioning figure'))
            continue
        s=src.get(r['scope']+':'+r['section'])
        if s and s['blocked']:
            drafts.append(dict(title=r['title'],section=r['section'],reason='Section already references or contains an agency figure'))
            continue
        if not s or r['paragraph'] not in s['paragraphs']:
            raise ValueError(('Source section absent, illustrated or paragraph missing',r['section'],r['paragraph']))
        clause=s['paragraphs'][r['paragraph']]
        if 'deleted for application' in clause or 'shall not be used in California' in clause:raise ValueError(('Retired clause',r['section']))
        signature=json.dumps([r['kind'],r['o']],sort_keys=True)
        assert signature not in geom,('Repeated visual recipe',r['title'])
        geom.add(signature)
        slug=re.sub(r'[^a-z0-9]+','-',r['title'].lower()).strip('-')
        ident='guidance-operations-'+slug
        im=render(r,s);path=OUT/(ident+'.webp');im.save(path,'WEBP',quality=88,method=5)
        thumb=im.copy();thumb.thumbnail((480,480));thumb.save(OUT/'thumbs'/(ident+'.webp'),'WEBP',quality=84,method=4)
        anchor=re.sub('[^a-z0-9]','',r['section'].lower())
        route='/'+r['scope']+'/'+s['chapter']+'/'
        match=' '.join(clause.split()[:12])
        edition='California MUTCD 2026' if r['scope']=='ca-mutcd' else 'Federal MUTCD 11th Edition with Revision 1'
        description=' '.join(r['notes'])+' See '+edition+' §'+r['section']+', paragraph '+r['paragraph']+'.'
        rows.append(dict(id=ident,title=r['title'],description=description,alt=r['title']+'. '+r['notes'][0],
                         category='Pavement markings' if r['section'].startswith('3') else 'Temporary traffic control',
                         view='detail' if r['kind'] in ('device','lighting','lines','markers') else 'plan',
                         src='/illustrations/guidance-operations/'+ident+'.webp',
                         thumb='/illustrations/guidance-operations/thumbs/'+ident+'.webp',
                         width=W,height=H,topics=[r['topic']],keywords=[r['section'],r['title']],related=[route+'#'+anchor],
                         source_urls=[OFFICIAL if r['scope']=='ca-mutcd' else 'https://mutcd.fhwa.dot.gov/kno_11th_Edition.htm'],concept=True,
                         source_placements=[dict(page=route,anchor=anchor,match=match)],
                         source_clause=dict(scope=r['scope'],section=r['section'],paragraph=r['paragraph'],text=clause),
                         geometry=dict(renderer=r['kind'],parameters=r['o']),
                         sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bytes=path.stat().st_size,
                         credit='Original technical illustration; supplied F&P street assets and Albert Sans.'))
    MANIFEST.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
    (QA/'guidance-operations-excluded-drafts.json').write_text(json.dumps(drafts,indent=2)+'\n')
    valid_files={row['id']+'.webp' for row in rows}
    if not limit:
        for folder in (OUT,OUT/'thumbs'):
            for path in folder.glob('*.webp'):
                if path.name not in valid_files:path.unlink()
    for n,start in enumerate(range(0,len(rows),20),1):
        sheet=Image.new('RGB',(2000,1500),'white')
        for k,row in enumerate(rows[start:start+20]):
            pic=Image.open(ROOT/'public'/row['thumb'].lstrip('/'));pic.thumbnail((390,244))
            x=(k%4)*500+5;y=(k//4)*300+5
            sheet.paste(pic,(x,y))
            sd=ImageDraw.Draw(sheet)
            label(sd,x,y+246,str(start+k+1)+'. '+row['title'],485,18)
        sheet.save(QA/f'guidance-operations-contact-{n:02d}.jpg',quality=92)
    print(json.dumps(dict(count=len(rows),source_paragraphs=len({(r['source_clause']['section'],r['source_clause']['paragraph']) for r in rows}),
                         sections=len({r['source_clause']['section'] for r in rows}),bytes=sum(r['bytes'] for r in rows))))
    return rows

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--limit',type=int);args=p.parse_args()
    build(args.limit)
