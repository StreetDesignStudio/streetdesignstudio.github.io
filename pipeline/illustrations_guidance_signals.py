#!/usr/bin/env python3
"""Source-anchored explanatory signal diagrams, limited to figure-free sections.
Every recipe represents a distinct provision. Drawings are schematic, and source
language retains its Standard / Guidance / Option status in the article.
"""
from pathlib import Path
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont
import argparse,html,json,math,re,hashlib,textwrap
try:
 from .illustration_sources import prepared_manual
except ImportError:
 from illustration_sources import prepared_manual
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public/illustrations/guidance-signals'
ART=ROOT/'artifacts/illustrations'
FONT=ROOT/'data/illustrations/source-assets/fonts'
W,H=1440,960
P={'ink':'#00242E','jade':'#1B795A','emerald':'#00574A','green':'#1B795A','light':'#6BD688','pale':'#D9F1D6','cream':'#EEEDE8','blue':'#568CBB','gray':'#E7E8E8','muted':'#5F7276','red':'#C74436','yellow':'#DFAE35','white':'#FFFFFF'}
@lru_cache(None)
def font(n,w='Regular'):return ImageFont.truetype(str(FONT/f'AlbertSans-{w}.ttf'),n)
def text(d,x,y,s,n=25,c='ink',bold=False,anchor='la'):
 d.text((x,y),str(s),font=font(n,'SemiBold' if bold else 'Regular'),fill=P.get(c,c),anchor=anchor)
def wrap(d,x,y,s,width=1250,n=26,c='ink',bold=False,gap=8):
 words=s.split();line='';yy=y
 for word in words:
  test=(line+' '+word).strip()
  if font(n,'SemiBold' if bold else 'Regular').getlength(test)>width:
   text(d,x,yy,line,n,c,bold);yy+=n+gap;line=word
  else:line=test
 if line:text(d,x,yy,line,n,c,bold)
 return yy+n

def arr(d,pts,c='jade',width=10,head=21):
 col=P.get(c,c);d.line(pts,fill=col,width=width,joint='curve')
 a,b=pts[-2],pts[-1];ang=math.atan2(b[1]-a[1],b[0]-a[0]);delta=.53
 poly=[b,(b[0]-head*math.cos(ang-delta),b[1]-head*math.sin(ang-delta)),(b[0]-head*math.cos(ang+delta),b[1]-head*math.sin(ang+delta))];d.polygon(poly,fill=col)
def dash(d,a,b,c='muted',width=3,step=17):
 L=math.dist(a,b)
 for k in range(0,int(L),step*2):
  t=k/L;u=min(k+step,L)/L;d.line((a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u),fill=P[c],width=width)
def dim(d,a,b,label,c='emerald'):
 d.line((*a,*b),fill=P[c],width=3);vertical=abs(a[0]-b[0])<2
 for x,y in (a,b):d.line((x-9,y,x+9,y) if vertical else (x,y-9,x,y+9),fill=P[c],width=3)
 if vertical:wrap(d,a[0]+15,(a[1]+b[1])/2-30,label,min(260,W-a[0]-27),25,c,True)
 else:
  tw=font(25,'SemiBold').getlength(label);cx=(a[0]+b[0])/2;cy=(a[1]+b[1])/2
  d.rectangle((cx-tw/2-8,cy-18,cx+tw/2+8,cy+25),fill='white');text(d,cx,cy,label,25,c,True,'mm')
def person(d,x,y,c='ink',size=1):
 col=P.get(c,c);d.ellipse((x-9*size,y-35*size,x+9*size,y-17*size),fill=col)
 d.line((x,y-14*size,x-3*size,y+13*size),fill=col,width=max(2,int(9*size)))
 d.line((x-2*size,y+10*size,x-17*size,y+31*size),fill=col,width=max(2,int(7*size)))
 d.line((x-2*size,y+10*size,x+16*size,y+29*size),fill=col,width=max(2,int(7*size)))
 d.line((x-2*size,y-9*size,x+18*size,y+4*size),fill=col,width=max(2,int(6*size)))
 d.line((x-2*size,y-9*size,x-17*size,y+4*size),fill=col,width=max(2,int(6*size)))
def bike(d,x,y,c='ink',s=1,stroke=4):
 col=P.get(c,c);r=16*s
 for xx in (x-30*s,x+30*s):d.ellipse((xx-r,y-r,xx+r,y+r),outline=col,width=max(2,int(stroke*s)))
 d.line([(x-30*s,y),(x-10*s,y-28*s),(x+5*s,y),(x-30*s,y),(x+22*s,y-28*s),(x+30*s,y)],fill=col,width=max(2,int(stroke*s)))
 d.line((x+22*s,y-28*s,x+15*s,y-39*s,x+26*s,y-39*s),fill=col,width=max(2,int(stroke*s)))
 d.line((x-17*s,y-28*s,x-3*s,y-28*s),fill=col,width=max(2,int(stroke*s)))
def hand(d,x,y,c='yellow',s=1):
 col=P.get(c,c);d.rounded_rectangle((x-23*s,y-10*s,x+23*s,y+35*s),radius=int(9*s),fill=col)
 for i,ht in enumerate([25,40,46,40]):d.rounded_rectangle((x-24*s+i*13*s,y-ht*s,x-14*s+i*13*s,y+7*s),radius=max(1,int(4*s)),fill=col)
 d.line((x-19*s,y+24*s,x-39*s,y-2*s),fill=col,width=max(2,int(12*s)))
def pulse(d,x,y,c='blue',s=1):
 for r in (18,30,42):d.arc((x-r*s,y-r*s,x+r*s,y+r*s),-60,60,fill=P[c],width=3)
def car(d,x,y,c='blue',horiz=False):
 if horiz:d.rounded_rectangle((x-35,y-19,x+35,y+19),8,fill=P[c]);d.rectangle((x+9,y-14,x+22,y+14),fill=P['ink'])
 else:d.rounded_rectangle((x-19,y-35,x+19,y+35),8,fill=P[c]);d.rectangle((x-14,y-22,x+14,y-9),fill=P['ink'])
def signal(d,x,y,state='GREEN',kind='vehicle',scale=1):
 """Schematic display. x/y is center; inactive lamps remain dark."""
 ww=88*scale;hh=244*scale
 if kind=='ped':
  d.rounded_rectangle((x-90*scale,y-90*scale,x+90*scale,y+90*scale),12,fill=P['ink'])
  if 'WALK' in state and 'HAND' not in state:person(d,x,y,c='white',size=1.6*scale)
  else:hand(d,x-18*scale if 'COUNT' in state else x,y,c='yellow',s=1.1*scale)
  if 'COUNT' in state:text(d,x+48*scale,y+10*scale,'n',int(50*scale),'yellow',True,'mm')
 elif kind=='lane':
  d.rounded_rectangle((x-74*scale,y-74*scale,x+74*scale,y+74*scale),8,fill=P['ink'])
  if 'GREEN' in state:arr(d,[(x,y-42*scale),(x,y+40*scale)],'light',int(12*scale),25*scale)
  else:
   col='yellow' if 'YELLOW' in state else 'red'
   for z in (-1,1):d.line((x-37*scale,y-z*37*scale,x+37*scale,y+z*37*scale),fill=P[col],width=int(13*scale))
 else:
  d.rounded_rectangle((x-ww/2,y-hh/2,x+ww/2,y+hh/2),14,fill=P['ink'])
  colors=['RED','GREEN'] if kind=='meter' else ['RED','YELLOW','GREEN']
  for i,col in enumerate(colors):
   yy=y+(i-(len(colors)-1)/2)*72*scale;active=col in state;lit='light' if col=='GREEN' else col.lower();fill=P[lit] if active else '#153C43';r=29*scale
   d.ellipse((x-r,yy-r,x+r,yy+r),fill=fill if 'ARROW' not in state and kind!='bike' else '#153C43')
   if active and kind=='bike':bike(d,x,yy+6*scale,lit,.48*scale,stroke=7)
   elif active and 'ARROW' in state:
    dr=-1 if 'RIGHT' not in state else 1;arr(d,[(x-dr*20*scale,yy),(x+dr*20*scale,yy)],lit,max(3,int(10*scale)),15*scale)
 if 'FLASH' in state:
  fy=y
  if kind not in ('ped','lane'):
   active_index=next((i for i,col in enumerate(['RED','YELLOW','GREEN']) if col in state),1);fy=y+(active_index-1)*72*scale
  for ang in range(0,360,45):
   r=110*scale if kind in ('ped','lane') else 37*scale;xx=x+r*math.cos(math.radians(ang));yy=fy+r*math.sin(math.radians(ang))
   d.line((xx,yy,xx+12*math.cos(math.radians(ang)),yy+12*math.sin(math.radians(ang))),fill=P['yellow'],width=4)

def label_list(d,items,x=1040,y=300,width=320):
 for i,line in enumerate(items):
  d.rounded_rectangle((x,y+5,x+9,y+47),4,fill=P['jade' if i%2==0 else 'blue'])
  y=wrap(d,x+24,y,line,width-24,26,'ink',i==0)+34

def bottom_notes(d,items):
 """Two short notes below geometry, with a reserved margin above the footer."""
 d.rectangle((60,792,1380,888),fill='white')
 for i,line in enumerate(items[:2]):
  x=80+i*660;d.rounded_rectangle((x,802,x+8,847),4,fill=P['jade' if i==0 else 'blue'])
  wrap(d,x+22,798,line,610,23,'ink',i==0,gap=4)

def intersection(d,r):
 cx,cy=620,505;w=115
 d.rectangle((cx-w,250,cx+w,780),fill=P['gray']);d.rectangle((340,cy-w,945,cy+w),fill=P['gray'])
 for x in range(cx-w+12,cx+w-4,25):
  for yy in (cy-155,cy+135):
   if r.get('crosswalks',True):d.rectangle((x,yy,x+14,yy+22),fill='white')
 for y in range(cy-w+12,cy+w-4,25):
  for xx in (cx-155,cx+135):
   if r.get('crosswalks',True):d.rectangle((xx,y,xx+22,y+14),fill='white')
 for a,b in [((cx,250),(cx,cy-165)),((cx,cy+165),(cx,780)),((340,cy),(cx-165,cy)),((cx+165,cy),(945,cy))]:dash(d,a,b,'yellow',4,14)
 if r.get('stopline',True):d.line((cx+8,cy+171,cx+w-7,cy+171),fill='white',width=8)
 mode=r.get('mode','through');paths={'through':[(cx+57,760),(cx+57,280)],'left':[(cx+57,760),(cx+57,cy+45),(cx+20,cy-53),(370,cy-53)],'right':[(cx+57,760),(cx+57,cy+95),(cx+100,cy+55),(920,cy+55)],'uturn':[(cx+57,760),(cx+57,cy+25),(cx+20,cy-30),(cx-57,cy+25),(cx-57,740)],'ped':[(cx+146,cy+110),(cx+146,cy-110)],'bike':[(cx+92,760),(cx+92,280)],'counter':[(cx-91,760),(cx-91,280)]}
 if mode in ('bike','counter'):
  xx=cx+(92 if mode=='bike' else -91);d.rectangle((xx-16,250,xx+16,780),fill=P['pale']);bike(d,xx,735,'ink',.55)
 elif mode!='ped':car(d,cx+57,730)
 if mode=='ped':person(d,cx+146,cy+130,'ink',.75)
 stop=r.get('stop',False)
 if stop:
  target=(cx+146,cy+120) if mode=='ped' else (cx+92,cy+188) if mode=='bike' else (cx+57,cy+(135 if not r.get('crosswalks',True) else 170 if not r.get('stopline',True) else 188))
  arr(d,[paths.get(mode,paths['through'])[0],target],'red',11)
 else:arr(d,paths.get(mode,paths['through']),'jade',11)
 if r.get('conflict')=='oncoming':arr(d,[(cx-57,270),(cx-57,755)],'blue',10);car(d,cx-57,310,'blue')
 if r.get('conflict')=='ped':
  px=cx-146 if mode=='left' else cx+146;arr(d,[(px,cy-108),(px,cy+108)],'blue',9);person(d,px,cy-70,'blue',.7)
 if r.get('conflict')=='crossbike':arr(d,[(355,cy-90),(930,cy-90)],'red',9);bike(d,390,cy-90,'red',.55)
 if r.get('cross_stop'):
  signal(d,915,325,'FLASH RED',scale=.48);car(d,915,cy-53,'muted',True)
 if r.get('opposing_stop'):
  d.line((cx-w+7,cy-171,cx-7,cy-171),fill='white',width=8);car(d,cx-57,285,'muted');arr(d,[(cx-57,290),(cx-57,cy-190)],'red',10)
 signal(d,170,445,r.get('state','GREEN'),r.get('kind','vehicle'),.85)
 wrap(d,67,595,r.get('state','GREEN').title(),220,25,'ink',True)
 label_list(d,r.get('labels',["Movement shown","Yield to users already lawfully present."]))

def sequence(d,r):
 states=r['states'];n=len(states);gap=1190/max(1,n-1);xs=[125+i*gap for i in range(n)] if n>1 else [720]
 for i,(state,cap) in enumerate(states):
  signal(d,xs[i],435,state,r.get('kind','vehicle'),.87 if n>4 else 1)
  wrap(d,xs[i]-110,605,cap,220,25,'ink',True)
  if i in r.get('prohibited',[]):
   d.line((xs[i]-90,330,xs[i]+90,540),fill=P['red'],width=9);d.line((xs[i]-90,540,xs[i]+90,330),fill=P['red'],width=9)
  if i<n-1 and not r.get('comparison'):arr(d,[(xs[i]+85,440),(xs[i+1]-85,440)],'muted',5,16)
 if r.get('note'):wrap(d,100,760,r['note'],1240,26,'emerald')

def timeline(d,r):
 rows=r['rows'];x0,x1=370,1330;y0=320;rh=min(124,430/len(rows))
 for i,(name,segments) in enumerate(rows):
  y=y0+i*rh;wrap(d,75,y+13,name,270,25,'ink',True);total=sum(v[1] for v in segments);x=x0
  for lab,weight,col in segments:
   w=(x1-x0)*weight/total;d.rectangle((x,y,x+w-3,y+64),fill=P[col]);
   n=24
   while font(n,'SemiBold').getlength(lab)>w-15 and n>16:n-=1
   tc='white' if col in ('jade','red','ink','blue') else 'ink'
   if font(n,'SemiBold').getlength(lab)>w-15:wrap(d,x+7,y+9,lab,w-14,18,tc,True,gap=2)
   else:text(d,x+w/2,y+32,lab,n,tc,True,'mm')
   x+=w
  d.line((x0,y+75,x1,y+75),fill=P['muted'],width=1)
 arr(d,[(x0,y0+len(rows)*rh+15),(x1,y0+len(rows)*rh+15)],'muted',3,14)
 text(d,(x0+x1)/2,y0+len(rows)*rh+43,r.get('axis','Sequence only; interval lengths are not to scale'),22,'muted',anchor='mm')
 if r.get('note'):wrap(d,90,785,r['note'],1260,26,'emerald')

def elevation(d,r):
 mode=r.get('mode','height');ground=750
 d.rectangle((80,ground,1360,790),fill=P['cream']);d.line((80,ground,1360,ground),fill=P['ink'],width=4)
 if mode=='roadlight':
  d.polygon([(440,750),(470,695),(720,695),(750,750)],fill=P['ink']);d.rectangle((505,702,685,722),fill=P['yellow']);dim(d,(850,695),(850,750),'3/4 in maximum')
  label_list(d,r['labels'],120,320,1100)
 elif mode=='cabinet':
  d.rectangle((100,630,1350,750),fill=P['cream']);d.rectangle((520,650,740,730),fill=P['gray']);d.rectangle((520,460,740,650),fill=P['ink']);text(d,630,548,'CONTROL',25,'white',True,'mm')
  arr(d,[(130,705),(410,705),(490,755),(800,755),(880,705),(1320,705)],'jade',12);person(d,250,690,'ink',.9);label_list(d,r['labels'],950,330,340)
 elif mode in ('horizontal','backplate','diameter'):
  if mode=='horizontal':
   colors=r.get('colors',['red','yellow','green']);n=len(colors);ww=145*n;xx=720-ww/2
   d.rounded_rectangle((xx,385,xx+ww,555),16,fill=P['ink'])
   for i,col in enumerate(colors):
    sx=xx+73+145*i;lit='light' if col=='green' else col
    d.ellipse((sx-47,410,sx+47,504),fill='#153C43' if r.get('arrows') else P[lit])
    if r.get('arrows'):arr(d,[(sx+31,457),(sx-31,457)],lit,12,22)
    if i==r.get('flash_index'):
     for ang in range(0,360,45):
      dx,dy=math.cos(math.radians(ang)),math.sin(math.radians(ang));d.line((sx+54*dx,457+54*dy,sx+65*dx,457+65*dy),fill=P['yellow'],width=4)
   arr(d,[(xx,620),(xx+ww,620)],'muted',4);text(d,720,655,'Left to right',26,'muted',anchor='mm');label_list(d,r['labels'],110,280,1190)
  elif mode=='backplate':
   d.rectangle((565,260,875,695),fill=P['yellow'] if r.get('border') else P['ink']);d.rectangle((580,275,860,680),fill=P['ink']);signal(d,720,480,'GREEN',scale=1.35)
   label_list(d,r['labels'],980,340,330)
   if r.get('dimension'):dim(d,(565,720),(580,720),r['dimension'])
  else:
   nums=r.get('sizes',[4,8,12]);mx=max(nums)
   for i,n in enumerate(nums):
    x=720 if len(nums)==1 else 270+i*410;rad=112*n/mx;d.ellipse((x-rad,470-rad,x+rad,470+rad),fill=P['ink'] if r.get('symbol')=='arrow' else P['jade']);dim(d,(x-rad,650),(x+rad,650),f'{n}-inch diameter')
    if r.get('symbol')=='arrow':arr(d,[(x+rad*.6,470),(x-rad*.6,470)],'light',13,32)
   label_list(d,r['labels'],120,280,1200)
 else:
  d.line((500,ground,500,275),fill=P['muted'],width=15);signal(d,590,420,r.get('state','GREEN'),r.get('kind','bike'),.72)
  d.line((500,420,558,420),fill=P['muted'],width=10)
  if mode=='separation':
   signal(d,900,420,'RED','vehicle',.72);dim(d,(590,615),(900,615),r.get('dimension','3 ft minimum (guidance)'))
  elif mode=='offset':
   d.rectangle((90,750,380,790),fill=P['gray']);d.line((380,725,380,790),fill=P['ink'],width=4);dim(d,(380,690),(558,690),r.get('dimension','2 ft minimum (guidance)'))
  elif mode=='foundation':
   d.rectangle((450,705,550,750),fill=P['gray']);dim(d,(660,705),(660,750),'4 in maximum')
  else:dim(d,(750,508),(750,750),r.get('dimension','7 ft minimum'))
  label_list(d,r['labels'],990,300,350)

def aps(d,r):
 mode=r.get('mode','arrow');cx,cy=640,520
 d.rectangle((150,400,1260,650),fill=P['gray'])
 for x in range(350,1000,48):d.rectangle((x,430,x+29,620),fill='white')
 d.rectangle((150,650,1260,780),fill=P['cream']);d.rectangle((150,270,1260,400),fill=P['cream'])
 for x,y in [(330,704),(1030,345)]:
  d.ellipse((x-13,y-13,x+13,y+13),fill=P['muted']);d.rounded_rectangle((x-35,y-65,x+35,y+15),8,fill=P['ink']);arr(d,[(x,y-5),(x,y-48)] if y>500 else [(x,y-48),(x,y-5)],'white',5,12)
 person(d,470,700,'ink',1.05)
 if mode!='median':arr(d,[(470,670),(470,370)],'jade',11)
 if mode in ('arrow','contrast'):arr(d,[(330,704),(330,638)],'light',7,17);dash(d,(330,625),(470,625),'blue',3)
 if mode in ('sound','beacon','locator','close','median','channels'):
  pulse(d,1030,345,'blue',1.7);pulse(d,330,700,'blue',.8)
 if mode=='median':
  d.rectangle((150,497,1260,553),fill=P['pale']);d.ellipse((570,502,594,526),fill=P['ink']);arr(d,[(470,670),(470,548)],'jade',9);text(d,800,522,'Refuge + actuator',25,'ink',True,'mm')
 if mode=='close':
  d.rounded_rectangle((240,670,295,745),8,fill=P['ink']);arr(d,[(255,708),(283,708)],'white',5,12);dim(d,(270,810),(330,810),'<10 ft')
 if mode=='beacon':dim(d,(1120,280),(1120,390),'7–10 ft high');text(d,1030,250,'Far end speaker',27,'ink',True,'mm')
 if mode=='locator':d.ellipse((210,585,450,825),outline=P['blue'],width=3);text(d,145,550,'6–12 ft or building line',25,'blue',True)
 if mode=='contrast':
  d.rounded_rectangle((1070,690,1280,800),12,fill=P['ink']);arr(d,[(1110,745),(1240,745)],'white',12,24)
 label_list(d,r['labels'],70,245,840)

def wave(d,r):
 rows=r['waves'];x0=265;width=1050;y0=300 if len(rows)>2 else 350;rowgap=125 if len(rows)>2 else 145
 for i,(name,values) in enumerate(rows):
  y=y0+i*rowgap;wrap(d,70,y+20,name,170,25,'ink',True);total=sum(w for on,w in values);x=x0;pts=[]
  for on,w in values:
   z=x+width*w/total;yy=y+(0 if on else 65)
   if pts:pts.append((x,yy))
   pts.extend([(x,yy),(z,yy)]);d.rectangle((x,y+95,z-2,y+112),fill=P['yellow'] if on else P['gray']);x=z
  d.line(pts,fill=P[r.get('color','jade')],width=6)
  text(d,1350,y,'ON',20,'muted',anchor='ra');text(d,1350,y+65,'OFF',20,'muted',anchor='ra')
 dim(d,(x0,730),(x0+width,730),r.get('dimension','One repeating sequence'))
 if r.get('note'):wrap(d,80,800,r['note'],1280,25,'emerald')

def lanes(d,r):
 states=r.get('states',['GREEN','RED','GREEN']);x0=240;lw=310
 if r.get('longitudinal'):
  d.rectangle((100,550,1340,790),fill=P['gray']);arr(d,[(150,680),(1300,680)],'jade',12)
  for xx in (370,780,1190):d.line((xx,390,xx,540),fill=P['muted'],width=8);signal(d,xx,350,'GREEN','lane',.65)
  text(d,720,850,r['note'],25,'emerald',anchor='mm');return
 if r.get('canopy'):
  d.rectangle((190,240,1230,290),fill=P['muted'])
  for xx in (195,1225):d.line((xx,240,xx,810),fill=P['muted'],width=14)
 d.rectangle((x0,470,x0+lw*len(states),810),fill=P['gray'])
 for i,st in enumerate(states):
  x=x0+lw*(i+.5);signal(d,x,350,st,'vehicle' if r.get('circular') else 'lane',.9)
  if r.get('circular'):
   d.line((x-80,245,x+80,455),fill=P['red'],width=9);d.line((x-80,455,x+80,245),fill=P['red'],width=9)
  if 'GREEN' in st:arr(d,[(x,775),(x,530)],'jade',12)
  else:d.line((x-40,620,x+40,700),fill=P['red'],width=12);d.line((x-40,700,x+40,620),fill=P['red'],width=12)
  if i:dash(d,(x0+lw*i,470),(x0+lw*i,810),'white',5)
 if r.get('height'):dim(d,(1280,417),(1280,810),r['height'])
 text(d,720,855,r.get('note','Each overhead display controls the lane directly below it.'),25,'emerald',anchor='mm')

def rail(d,r):
 d.rectangle((110,420,1330,675),fill=P['gray']);xtrack=r.get('trackx',600)
 for x in (xtrack-35,xtrack+35):
  for y in range(270,810,28):d.line((x-19,y,x+19,y),fill=P['muted'],width=7)
  d.line((x-8,260,x-8,820),fill=P['ink'],width=4);d.line((x+8,260,x+8,820),fill=P['ink'],width=4)
 stopx=1030;d.line((stopx,430,stopx,540),fill='white',width=9);signal(d,1130,330,'RED',scale=.55)
 for x in r.get('cars',[870,960]):car(d,x,480,'blue',True)
 d.rectangle((xtrack-85,390,xtrack+85,705),outline=P['red'],width=4)
 d.line((xtrack-85,425,xtrack-85,540),fill=P['red'],width=8)
 for yy in range(425,540,25):d.line((xtrack-85,yy,xtrack-85,yy+12),fill='white',width=8)
 if r.get('zone')=='storage':dim(d,(xtrack+85,745),(stopx,745),'Clear storage distance')
 elif r.get('zone')=='track':dim(d,(xtrack-85,745),(xtrack+85,745),'Minimum track clearance distance')
 elif r.get('zone')=='clear':arr(d,[(xtrack-180,480),(1250,480)],'jade',13);signal(d,1130,330,'GREEN ARROW' if r.get('left_turn') else 'GREEN',scale=.55)
 elif r.get('zone')=='detector':d.rectangle((730,445,820,515),outline=P['jade'],width=4);dash(d,(775,440),(1130,330),'jade',3)
 elif r.get('zone')=='turn':arr(d,[(1050,795),(1050,620),(805,620)],'red',10)
 elif r.get('zone')=='parallel':
  d.rectangle((1140,250,1280,810),fill=P['gray']);arr(d,[(1210,780),(1210,275)],'jade',11)
 if r.get('left_turn'):arr(d,[(805,480),(1030,480),(1085,435),(1085,260)],'jade',11)
 if r.get('train'):d.rounded_rectangle((xtrack-20,275,xtrack+20,400),8,fill=P['red']);arr(d,[(xtrack,300),(xtrack,410)],'red',8)
 bottom_notes(d,r['labels'])

def bottleneck(d,r):
 d.rectangle((100,400,1340,700),fill=P['gray']);d.rectangle((510,400,930,475),fill=P['cream']);d.rectangle((510,625,930,700),fill=P['cream'])
 signal(d,280,310,r.get('a','GREEN'),r.get('kind','vehicle'),scale=.55);signal(d,1160,310,r.get('b','RED'),r.get('kind','vehicle'),scale=.55)
 arr(d,[(170,540),(1250,540)],'jade' if r.get('a')!='RED' else 'red',11)
 car(d,730,540,'blue',True)
 if r.get('prohibited'):
  d.line((600,475,830,625),fill=P['red'],width=14);d.line((600,625,830,475),fill=P['red'],width=14)
 dim(d,(510,750),(930,750),r.get('dimension','Entire one-lane section'))
 bottom_notes(d,r['labels'])

def ramp(d,r):
 d.polygon([(240,800),(530,800),(1050,380),(850,290)],fill=P['gray']);d.polygon([(700,250),(915,250),(1340,800),(1125,800)],fill=P['gray'])
 arr(d,[(370,750),(740,455),(870,440),(1180,750)],'jade',12)
 signal(d,530,490,r.get('state','RED'),r.get('kind','vehicle'),scale=.6);car(d,420,685)
 if r.get('bypass'):arr(d,[(510,760),(790,520),(930,600)],'blue',11);text(d,780,740,'Unmetered bypass',25,'blue',True)
 if r.get('two'):signal(d,700,585,'GREEN',r.get('kind','vehicle'),scale=.55);arr(d,[(555,780),(670,690)],'jade',10)
 label_list(d,r['labels'],70,245,1170)

def visibility(d,r):
 d.rectangle((100,615,1320,740),fill=P['gray'])
 if r.get('target')=='bicycle':bike(d,230,675,'jade',1.1)
 else:car(d,230,675,'blue',True)
 signal(d,1120,400,'GREEN',scale=.75)
 mode=r.get('mode','clear')
 if mode=='setback':
  d.line((1120,500,1120,610),fill=P['muted'],width=12);arr(d,[(270,640),(1120,400)],'jade',5);dim(d,(1120,745),(1290,745),'Set back as practicable')
 elif mode=='obstruction':d.rectangle((700,390,830,620),fill=P['muted']);dash(d,(260,650),(1120,400),'red',5)
 elif mode=='supplement':
  d.rectangle((700,390,830,620),fill=P['muted']);signal(d,540,465,'GREEN',scale=.6);arr(d,[(270,640),(540,465)],'jade',5,15)
 elif mode=='shield':
  signal(d,900,410,'RED',scale=.6);arr(d,[(270,640),(1120,400)],'jade',5);dash(d,(270,640),(900,410),'red',3);d.line((850,350,850,475),fill=P['ink'],width=10)
 else:arr(d,[(270,640),(1120,400)],'jade',5);signal(d,1300,400,'GREEN',scale=.75);arr(d,[(270,640),(1300,400)],'blue',4)
 label_list(d,r['labels'],70,245,1240)

def beacon(d,r):
 x=720;mode=r.get('mode','warning')
 if mode=='stop':
  pts=[(x+130*math.cos(math.radians(22.5+i*45)),480+130*math.sin(math.radians(22.5+i*45))) for i in range(8)];d.polygon(pts,fill=P['red']);text(d,x,480,'STOP',54,'white',True,'mm')
 elif mode=='speed':
  d.rounded_rectangle((x-115,370,x+115,650),10,fill='white',outline=P['ink'],width=5);text(d,x,420,'SPEED LIMIT',27,'ink',True,'mm');text(d,x,515,'XX',70,'ink',True,'mm');text(d,x,595,'AS POSTED',20,'muted',anchor='mm')
 else:
  d.polygon([(x,350),(x+155,505),(x,660),(x-155,505)],fill=P['yellow'],outline=P['ink']);person(d,x,500,'ink',1.8)
 d.line((x,650,x,810),fill=P['muted'],width=12)
 lights=[(x-120,290),(x+120,290)] if r.get('horizontal',True) else [(x,275),(x,740)]
 if mode=='rrfb':
  d.rectangle((650,680,790,735),fill=P['yellow'],outline=P['ink'],width=3);arr(d,[(757,694),(690,722)],'ink',8,17)
  d.rounded_rectangle((615,765,825,825),10,fill=P['ink'])
  for xx in (635,735):d.rectangle((xx,780,xx+70,810),fill=P['yellow'])
  lights=[]
 for i,(xx,yy) in enumerate(lights):
  col='red' if mode=='stop' else 'yellow';d.ellipse((xx-34,yy-34,xx+34,yy+34),fill=P[col] if not r.get('alternate') or i==0 else P['ink']);
  if not r.get('alternate') or i==0:pulse(d,xx,yy,col,.9)
 label_list(d,r['labels'],95,280,380);wrap(d,1000,370,r.get('note','Schematic device arrangement'),340,27,'emerald',True)

def bicycle_placement(d,r):
 d.rectangle((150,520,1320,720),fill=P['gray']);d.rectangle((150,655,1320,720),fill=P['pale']);d.line((450,526,450,720),fill='white',width=10)
 bike(d,370,690,'ink',1);signal(d,1150,390,'GREEN','bike',.75);arr(d,[(400,690),(1250,690)],'jade',9)
 if r.get('near'):signal(d,420,405,'GREEN','bike',.5)
 dim(d,(450,790),(1150,790),r.get('dimension','Primary face downstream'))
 label_list(d,r['labels'],80,260,1190)

def bicycle_sign(d,r):
 signal(d,520,490,'GREEN','bike',1.25);d.line((520,643,520,810),fill=P['muted'],width=12)
 d.rounded_rectangle((710,350,990,685),12,fill='white',outline=P['ink'],width=4)
 bike(d,850,445,'ink',1.15);text(d,850,510,'SIGNAL',37,'ink',True,'mm');arr(d,[(850,620),(850,555)],'ink',10,22)
 dim(d,(710,740),(990,740),r.get('width','Immediately adjacent'))
 if r.get('height'):dim(d,(1040,350),(1040,685),r['height'])
 label_list(d,r['labels'],85,245,1200)

def inroad(d,r):
 d.rectangle((100,420,1340,700),fill=P['gray']);dash(d,(100,560),(1340,560),'yellow',4)
 for yy in range(435,695,40):d.rectangle((650,yy,790,yy+23),fill='white')
 for xx in (620,820):
  for yy in (430,560,690):
   d.ellipse((xx-9,yy-9,xx+9,yy+9),fill=P['yellow'])
   arr(d,[(xx,yy),(xx+(-36 if xx==620 else 36),yy)],'yellow',4,11)
 car(d,300,620,'blue',True);arr(d,[(350,620),(570,620)],'jade',9)
 person(d,720,360,'ink',1.1);arr(d,[(720,390),(720,730)],'blue',8)
 label_list(d,r['labels'],95,260,1190)
 dim(d,(620,790),(820,790),'Lights outside the crossing lines')

def signface(d,box,lines=(),color='emerald',shape='rect',n=31):
 """Schematic sign face; explanatory lettering is not a fabrication template."""
 x0,y0,x1,y1=box;cx=(x0+x1)/2;cy=(y0+y1)/2;col=P[color]
 if shape=='stop':
  rad=min(x1-x0,y1-y0)/2;pts=[(cx+rad*math.cos(math.radians(22.5+i*45)),cy+rad*math.sin(math.radians(22.5+i*45))) for i in range(8)];d.polygon(pts,fill=P['red']);inner=[(cx+(x-cx)*.94,cy+(y-cy)*.94) for x,y in pts];d.line(inner+[inner[0]],fill='white',width=max(2,int(rad*.015)));text(d,cx,cy,'STOP',int(rad*.42),'white',True,'mm');return pts
 if shape=='yield':
  d.polygon([(x0,y0),(x1,y0),(cx,y1)],fill=P['red']);m=(x1-x0)*.17;d.polygon([(x0+m,y0+m*.65),(x1-m,y0+m*.65),(cx,y1-m*1.5)],fill='white');text(d,cx,cy-12,'YIELD',n,'red',True,'mm');return
 if shape=='warning':d.polygon([(cx,y0),(x1,cy),(cx,y1),(x0,cy)],fill=P['yellow'],outline=P['ink'])
 else:
  d.rounded_rectangle(box,16,fill=col,outline=P['ink'],width=3)
  d.rounded_rectangle((x0+9,y0+9,x1-9,y1-9),11,outline=P['white' if color in ('emerald','ink') else 'ink'],width=3)
 tc='white' if color in ('emerald','ink') else 'ink'
 for i,line in enumerate(lines):
  yy=cy+(i-(len(lines)-1)/2)*(n+13)
  if line in ('→','←','↓','↑'):
   dr={'→':(1,0),'←':(-1,0),'↓':(0,1),'↑':(0,-1)}[line];arr(d,[(cx-28*dr[0],yy-28*dr[1]),(cx+28*dr[0],yy+28*dr[1])],tc,5,13);continue
  if '→' in line:
   text(d,cx-25,yy,line.replace('→','').strip(),n,tc,True,'mm');arr(d,[(cx+30,yy),(cx+65,yy)],tc,4,10);continue
  nn=n
  while font(nn,'SemiBold').getlength(line)>x1-x0-32 and nn>14:nn-=1
  text(d,cx,yy,line,nn,tc,True,'mm')

def signpost(d,x,y,lines=(),color='emerald',w=150,h=90,shape='rect'):
 d.line((x,y+h/2,x,y+h/2+80),fill=P['muted'],width=8);signface(d,(x-w/2,y-h/2,x+w/2,y+h/2),lines,color,shape,24)

def signs_typography(d,r):
 mode=r['mode']
 if mode=='horizontal':
  signface(d,(180,370,900,640),['READ LEFT TO RIGHT'],n=39);arr(d,[(220,720),(860,720)],'jade',9);text(d,540,760,'Horizontal reading direction',27,'emerald',True,'mm')
  d.line((1030,385,1030,640),fill=P['red'],width=5);text(d,1030,335,'No stacked words',24,'red',True,'mm')
  for i,word in enumerate(['R','E','A','D']):text(d,1085,400+i*58,word,38,'muted',True,'mm')
 elif mode=='case':
  baseline=645;cap=220;loop=165
  for x in (430,580):d.rectangle((x,baseline-cap,x+35,baseline),fill=P['ink'])
  d.rectangle((430,baseline-cap/2-18,615,baseline-cap/2+18),fill=P['ink'])
  glyph=Image.new('RGBA',(180,loop));gd=ImageDraw.Draw(glyph)
  gd.line((0,0,180,loop),fill=P['jade'],width=30);gd.line((180,0,0,loop),fill=P['jade'],width=30);d._image.paste(glyph,(775,baseline-loop),glyph)
  dash(d,(340,baseline-cap),(1050,baseline-cap),'muted',2);dash(d,(340,baseline-loop),(1050,baseline-loop),'muted',2);d.line((340,baseline,1050,baseline),fill=P['muted'],width=3)
  dim(d,(360,baseline-cap),(360,baseline),'H');dim(d,(1040,baseline-loop),(1040,baseline),'3/4 H');text(d,720,755,'Nominal loop height excludes ascenders and descenders.',26,'emerald',anchor='mm')
 elif mode=='stretch':
  for x,w in [(350,130),(900,230)]:
   d.rectangle((x,415,x+30,650),fill=P['ink']);d.rectangle((x+w-30,415,x+w,650),fill=P['ink']);d.rectangle((x,515,x+w,545),fill=P['ink'])
  dim(d,(350,710),(480,710),'Standard form');dim(d,(900,710),(1130,710),'Stretched width');d.line((865,390,1165,675),fill=P['red'],width=9);d.line((865,675,1165,390),fill=P['red'],width=9)
 elif mode=='fraction':
  for glyph,x,y in [('1',500,400),('2',780,490)]:
   ft=font(230,'SemiBold');bb=ft.getbbox(glyph);layer=Image.new('RGBA',(bb[2]-bb[0],bb[3]-bb[1]));ImageDraw.Draw(layer).text((-bb[0],-bb[1]),glyph,font=ft,fill=P['ink']);layer=layer.resize((round(layer.width*180/layer.height),180),Image.Resampling.LANCZOS);d._image.paste(layer,(x,y),layer)
  d.line((635,670,750,400),fill=P['ink'],width=16);dim(d,(990,400),(990,670),'Overall height = 1.5 H');dim(d,(420,400),(420,580),'H')
  text(d,720,760,'Numerator and denominator align with the ends of the solidus.',26,'emerald',anchor='mm')
 elif mode=='border':
  for x,clr in [(200,'white'),(800,'emerald')]:
   d.rectangle((x-18,352,x+398,678),fill=P['cream']);box=(x,370,x+380,660);d.rounded_rectangle(box,25,fill=P[clr],outline=P['muted'],width=2)
   ins=18 if clr=='white' else 0;d.rounded_rectangle((x+ins,370+ins,x+380-ins,660-ins),25-ins//2,outline=P['ink' if clr=='white' else 'white'],width=10)
   text(d,x+190,515,'LEGEND',39,'ink' if clr=='white' else 'white',True,'mm')
  text(d,390,725,'Dark border: inset from edge',26,'emerald',True,'mm');text(d,990,725,'Light border: extends to edge',26,'emerald',True,'mm')
 elif mode=='mirror':
  for x,sgn in [(350,1),(1000,-1)]:
   signface(d,(x-170,325,x+170,665),color='yellow',shape='warning');layer=Image.new('RGBA',(260,220));bike(ImageDraw.Draw(layer),130,140,'ink',2.1)
   if sgn<0:layer=layer.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
   d._image.paste(layer,(x-130,380),layer)
   arr(d,[(x-sgn*100,735),(x+sgn*100,735)],'jade',10)
  text(d,720,800,'Orientation can follow the movement being communicated.',26,'emerald',anchor='mm')
 bottom_notes(d,r.get('labels',[]))

def sign_leds(d,r):
 mode=r['mode']
 if mode=='pitch':
  d.rectangle((370,350,1010,660),fill=P['ink']);d.rectangle((425,405,955,605),fill=P['white'])
  for xx in range(445,951,50):
   for yy in (430,480,530,580):d.ellipse((xx-8,yy-8,xx+8,yy+8),fill=P['yellow'])
  dim(d,(445,725),(495,725),'Pitch ≤20 mm');dim(d,(1110,472),(1110,488),'LED diameter ≤1/4 in')
 elif mode=='outline':
  pts=signface(d,(480,285,960,765),shape='stop')
  for i,(x,y) in enumerate(pts):
   nxt=pts[(i+1)%8]
   for t in (0,.5):
    xx=720+((x+(nxt[0]-x)*t)-720)*.95;yy=525+((y+(nxt[1]-y)*t)-525)*.95;d.ellipse((xx-7,yy-7,xx+7,yy+7),fill='white')
 elif mode=='dimming':
  signface(d,(460,360,980,680),['LEGEND'],n=65);d.ellipse((1000,320,1040,360),fill=P['ink']);arr(d,[(1020,350),(1020,515),(970,515)],'blue',6)
  d.ellipse((210,320,275,385),fill=P['yellow']);d.ellipse((1170,320,1235,385),fill=P['ink']);d.ellipse((1190,305,1250,365),fill='white')
  for x,rad in [(260,12),(1180,6)]:
   for j in range(4):d.ellipse((x-rad,475+j*45-rad,x+rad,475+j*45+rad),fill=P['jade'])
  text(d,260,720,'Brighter ambient',24,'emerald',True,'mm');text(d,1180,720,'Lower ambient',24,'emerald',True,'mm');text(d,1020,285,'Automatic sensor',24,'blue',True,'mm')
 bottom_notes(d,r.get('labels',[]))

def sign_orientation(d,r):
 mode=r['mode']
 if mode=='grade':
  d.polygon([(120,700),(1260,440),(1260,760),(120,760)],fill=P['gray']);d.line((120,700,1260,440),fill=P['ink'],width=4)
  car(d,300,630,'blue',True);d.line((1060,484,1060,280),fill=P['muted'],width=9)
  d.line((1005,275,1065,425),fill=P['jade'],width=17);dash(d,(1060,245),(1060,440),'muted',3);arr(d,[(330,620),(1030,350)],'blue',5)
  text(d,1155,310,'Face may tilt',26,'emerald',True,'mm')
 elif mode=='far':
  d.rectangle((120,600,1320,770),fill=P['gray']);arr(d,[(200,690),(1250,690)],'jade',9);car(d,320,650,'blue',True)
  d.line((1035,300,1185,465),fill=P['emerald'],width=20);arr(d,[(350,650),(1105,385)],'blue',5);dim(d,(1230,440),(1230,600),'30 ft or more')
  text(d,900,280,'Face turned toward the road',26,'emerald',True,'mm')
 else:
  pts=[(120,730),(480,730),(760,600),(1050,350),(1300,350)];d.line(pts,fill=P['gray'],width=150,joint='curve');car(d,400,700,'blue',True);arr(d,[(250,730),(460,730),(720,610),(960,400)],'jade',9)
  d.line((955,460,1070,595),fill=P['emerald'],width=20);arr(d,[(430,690),(1010,520)],'blue',5);dash(d,(1010,520),(1240,520),'muted',2)
  text(d,1050,690,'Aim to the approaching driver',26,'emerald',True,'mm')
 bottom_notes(d,r['labels'])

def sign_support(d,r):
 mode=r['mode']
 if mode in ('overhead','bridge','median'):
  d.rectangle((130,590,1310,780),fill=P['gray'])
  if mode=='median':
   for xx in (410,1030):dash(d,(xx,595),(xx,780),'white',5)
   for xx in (270,550):arr(d,[(xx,620),(xx,745)],'jade',8)
   for xx in (890,1170):arr(d,[(xx,745),(xx,620)],'jade',8)
  else:
   for xx in (450,780,1110):dash(d,(xx,595),(xx,780),'white',5);arr(d,[(xx-160,745),(xx-160,620)],'jade',8)
  if mode=='median':
   d.rectangle((690,590,750,780),fill=P['cream']);dim(d,(690,755),(750,755),'Median ≤12 ft');d.line((145,590,145,290,1295,290,1295,590),fill=P['muted'],width=17)
   signface(d,(315,315,610,485),['Direction A']);signface(d,(825,315,1120,485),['Direction B'])
  elif mode=='bridge':
   d.rectangle((100,270,1340,350),fill=P['muted']);d.line((190,350,190,590),fill=P['muted'],width=38);d.line((1250,350,1250,590),fill=P['muted'],width=38);signface(d,(560,350,1000,530),['NEXT EXIT'])
  else:
   d.line((170,590,170,270,1270,270,1270,590),fill=P['muted'],width=17)
   for i,lab in enumerate(['Lane A','Lane B','Lane C']):signface(d,(290+i*330,320,560+i*330,495),[lab]);arr(d,[(425+i*330,505),(425+i*330,555)],'jade',7)
 elif mode=='solar':
  d.line((715,360,715,780),fill=P['muted'],width=15);signface(d,(525,400,905,780),shape='stop');d.polygon([(520,255),(870,255),(915,350),(565,350)],fill=P['blue'],outline=P['ink'])
  for i in range(1,5):d.line((520+i*70,255,565+i*70,350),fill='white',width=2)
  d.line((715,350,715,400),fill=P['muted'],width=15);dim(d,(1040,350),(1040,400),'Keep outline unobscured')
 elif mode=='offset':
  d.rectangle((120,650,750,760),fill=P['gray']);d.rectangle((750,650,950,760),fill=P['cream']);d.line((950,650,950,770),fill=P['ink'],width=4);d.line((1200,650,1200,330),fill=P['muted'],width=12);signface(d,(1060,320,1340,500),['GUIDE'])
  dim(d,(950,590),(1200,590),'6 ft minimum');dim(d,(750,765),(1200,765),'10 ft from lane where practicable');text(d,845,705,'Shoulder',24,'muted',True,'mm')
 elif mode=='gore':
  d.polygon([(120,750),(580,750),(1100,350),(900,260),(560,550),(120,550)],fill=P['gray']);d.polygon([(120,550),(1320,550),(1320,750),(120,750)],fill=P['gray']);d.polygon([(680,525),(1090,525),(1160,390)],fill=P['cream'])
  d.line((980,470,980,290),fill=P['ink'],width=18);signface(d,(850,260,1110,385),['GUIDE']);d.line((860,260,1120,510),fill=P['red'],width=10);d.line((860,510,1120,260),fill=P['red'],width=10)
  arr(d,[(200,655),(1250,655)],'jade',9);arr(d,[(450,630),(1000,350)],'blue',9)
 bottom_notes(d,r['labels'])

def sign_optics(d,r):
 mode=r['mode'];d.rectangle((100,690,1340,800),fill=P['gray']);car(d,260,705,'blue',True);signface(d,(990,345,1260,595),['SIGN'],n=56);d.line((1125,595,1125,690),fill=P['muted'],width=10)
 if mode=='retro':
  arr(d,[(295,690),(1020,520)],'yellow',7);arr(d,[(1010,490),(305,660)],'blue',7);text(d,690,470,'Light returns toward its source',26,'emerald',True,'mm')
 elif mode=='streetlight':
  d.line((650,690,650,280,790,280),fill=P['muted'],width=10);d.polygon([(775,300),(570,685),(1030,685)],fill=P['cream']);d.ellipse((750,275,820,300),fill=P['yellow']);arr(d,[(785,315),(840,650)],'yellow',6);text(d,660,755,'Road lighting',26,'muted',True,'mm');arr(d,[(1135,295),(1135,350)],'blue',8);text(d,1110,260,'Sign illumination is separate',25,'blue',True,'mm')
 elif mode=='legibility':
  arr(d,[(305,680),(1060,500)],'blue',5);dim(d,(300,765),(1125,765),'30 ft of legibility per 1 in of letter height');dim(d,(1270,440),(1270,500),'Letter height')
 bottom_notes(d,r['labels'])

def control_plan(d,r):
 mode=r['mode'];cx,cy=720,525;w=115
 d.rectangle((160,cy-w,1280,cy+w),fill=P['gray']);d.rectangle((cx-w,265,cx+w,780),fill=P['gray'])
 for a,b in [((160,cy),(cx-w,cy)),((cx+w,cy),(1280,cy)),((cx,265),(cx,cy-w)),((cx,cy+w),(cx,780))]:dash(d,a,b,'yellow',3)
 if mode=='speed':
  arr(d,[(205,580),(1250,580)],'jade',10);signpost(d,450,365,shape='stop',w=140,h=140);d.line((370,280,530,450),fill=P['red'],width=8);d.line((370,450,530,280),fill=P['red'],width=8);text(d,1100,330,'Use speed-management design',24,'emerald',True,'mm')
 elif mode=='channel':
  turn=[(785,770),(870,680),(1010,595),(1250,580)];d.line(turn,fill=P['gray'],width=110,joint='curve');d.polygon([(840,655),(1020,655),(840,475)],fill=P['cream'],outline=P['muted']);arr(d,turn,'jade',10);signpost(d,1050,730,shape='yield',w=130,h=120)
  signal(d,620,320,'GREEN',scale=.45);arr(d,[(745,765),(745,300)],'blue',8)
 elif mode=='mixed':
  signpost(d,900,715,shape='stop',w=130,h=130);signpost(d,540,330,shape='yield',w=130,h=120);arr(d,[(770,760),(770,285)],'jade',8);arr(d,[(665,280),(665,750)],'blue',8);d.line((570,390,870,650),fill=P['red'],width=12);d.line((570,650,870,390),fill=P['red'],width=12)
 elif mode in ('minor','sight','allway'):
  signpost(d,900,715,shape='stop',w=130,h=130);car(d,775,720);d.line((730,660,825,660),fill='white',width=8)
  if mode=='minor':
   for xx in range(610,835,35):d.rectangle((xx,635,xx+20,655),fill='white')
   arr(d,[(625,645),(820,645)],'blue',6);person(d,600,660,'blue',.65);text(d,1010,310,'School walking route',26,'blue',True,'mm')
  else:
   d.rectangle((350,645,605,780),fill=P['muted']);dash(d,(775,675),(250,580),'red',4);dash(d,(775,675),(1200,580),'blue',4);text(d,360,740,'Sight obstruction',23,'white',True,'mm')
   if mode=='allway':signpost(d,490,710,shape='stop',w=120,h=120);signpost(d,1030,330,shape='stop',w=120,h=120);signpost(d,550,330,shape='stop',w=120,h=120)
   else:arr(d,[(775,735),(775,680)],'red',8)
  if mode=='allway':arr(d,[(180,580),(555,580)],'red',8);arr(d,[(1240,470),(885,470)],'red',8)
  else:arr(d,[(180,580),(1240,580)],'jade',8)
 elif mode=='turnall':
  arr(d,[(775,765),(775,615),(840,580),(1250,580)],'jade',11);arr(d,[(665,765),(665,615),(750,550),(1250,550)],'jade',9);d.rectangle((605,265,835,410),fill='white')
  d.line((720,640,720,780),fill=P['gray'],width=7);dash(d,(720,640),(720,780),'white',3)
  signface(d,(1000,285,1320,405),['ALL TRAFFIC','→'],color='white',n=27)
 bottom_notes(d,r['labels'])

def markerface(d,x,y,mode='right',w=100,h=300):
 box=(x-w/2,y-h/2,x+w/2,y+h/2);d.rectangle(box,fill=P['yellow'])
 # Clip diagonal bars exactly to the rectangular marker.
 for offset in range(-int(w+h),int(w+h),76):
  if mode=='both':
   d.polygon([(x-w,y+offset+w),(x,y+offset),(x+w,y+offset+w),(x+w,y+offset+w+37),(x,y+offset+37),(x-w,y+offset+w+37)],fill=P['ink'])
  else:d.polygon([(x-w,y+offset-w),(x+w,y+offset+w),(x+w,y+offset+w+37),(x-w,y+offset-w+37)],fill=P['ink'])
 # Side masks restore the bounding box after diagonal strokes.

def object_marker(d,r):
 mode=r['mode']
 if mode in ('right','both'):
  d.rectangle((640,380,1320,765),fill=P['gray']);d.rectangle((900,520,1030,650),fill=P['muted'])
  layer=Image.new('RGB',(140,340),'white');g=ImageDraw.Draw(layer);markerface(g,70,170,mode,100,300);layer=layer.crop((20,20,120,320));layer=layer.resize((140,420));d._image.paste(layer,(290,280))
  arr(d,[(680,625),(830,625),(875,710),(1070,710),(1120,625),(1280,625)],'jade',11)
  if mode=='both':arr(d,[(680,625),(825,625),(875,455),(1070,455),(1120,625)],'blue',10)
  text(d,360,720,'Marker face',27,'emerald',True,'mm');text(d,990,330,'Traffic path in plan',27,'emerald',True,'mm')
 elif mode=='edge':
  d.rectangle((120,520,1320,770),fill=P['gray']);d.rectangle((730,290,1110,520),fill=P['muted']);d.rectangle((725,395,785,515),fill=P['yellow']);d.line((110,520,1320,520),fill=P['ink'],width=4)
  dash(d,(700,515),(1240,515),'blue',4);arr(d,[(200,680),(1240,680)],'jade',9);text(d,1010,380,'Obstruction',28,'white',True,'mm')
 elif mode=='terminal':
  d.rectangle((120,610,1320,770),fill=P['gray']);d.polygon([(400,490),(1220,380),(1230,440),(410,550)],fill=P['muted']);d.polygon([(330,480),(420,485),(430,560),(330,565)],fill=P['yellow'],outline=P['ink'])
  for y in (495,525):d.line((335,y,420,y+35),fill=P['ink'],width=13)
  arr(d,[(170,700),(1250,700)],'jade',10);text(d,850,500,'Marker conforms to the terminal face',26,'emerald',True,'mm')
 else:
  d.rectangle((100,705,1340,780),fill=P['gray']);d.line((730,710,730,340),fill=P['muted'],width=13);d.polygon([(730,340),(840,450),(730,560),(620,450)],fill=P['red']);dim(d,(975,560),(975,705),'4 ft minimum');text(d,405,735,'Near traveled-way edge',25,'ink',True,'mm')
 bottom_notes(d,r['labels'])

def sign_road_sequence(d,r):
 mode=r['mode'];d.rectangle((120,540,1320,745),fill=P['gray']);dash(d,(120,640),(1320,640),'white',4);arr(d,[(180,690),(1250,690)],'jade',9);car(d,210,595,'blue',True)
 if mode=='clutter':
  for x in (440,570,700):signpost(d,x,420,['MESSAGE'],w=150,h=100)
  for x in (1040,1240):signpost(d,x,420,['NEXT'],w=150,h=100)
  dim(d,(440,765),(700,765),'Competing reading tasks');dim(d,(1040,765),(1240,765),'Space messages')
 elif mode=='warning':
  signpost(d,450,380,['!'],color='yellow',shape='warning',w=180,h=180);d.polygon([(1100,540),(1200,540),(1250,745),(1150,745)],fill=P['cream']);arr(d,[(470,595),(1030,595),(1140,675)],'blue',8)
  for x,lab in [(420,'Detect'),(650,'Recognize'),(880,'Decide'),(1110,'Respond')]:text(d,x,765,lab,26,'emerald',True,'mm')
 elif mode in ('advance','confirm'):
  ix=920 if mode=='advance' else 550;d.rectangle((ix-70,300,ix+70,820),fill=P['gray']);d.rectangle((ix-70,640,ix+70,745),fill=P['gray'])
  if mode=='advance':
   signpost(d,620,390,['ROUTE','←'],w=170,h=160);arr(d,[(300,690),(870,690),(975,625),(975,320)],'blue',10);d.line((330,455,330,540),fill=P['muted'],width=70);dim(d,(620,765),(920,765),'No intervening intersection')
  else:signpost(d,1050,390,['NORTH','ROUTE'],w=175,h=160);dim(d,(620,765),(1050,765),'25–200 ft beyond far curb')
 elif mode=='diversion':
  d.polygon([(950,540),(1120,540),(1310,325),(1190,240)],fill=P['gray']);signpost(d,480,350,['CONGESTION','USE ALTERNATE'],color='ink',w=360,h=180);arr(d,[(480,690),(730,690),(880,595),(1030,595),(1240,330)],'blue',11);dim(d,(480,765),(1030,765),'Provide distance for lane choice')
 elif mode=='cmsmultiple':
  signpost(d,550,340,['ONE SIGN','MAY SEQUENCE'],color='ink',w=340,h=165);signpost(d,1120,340,['STATIC MESSAGE'],color='ink',w=310,h=165);arr(d,[(250,595),(550,425)],'blue',4);arr(d,[(250,595),(1120,425)],'blue',4);text(d,830,765,'Both visible: one sequential message at a time',26,'emerald',True,'mm')
 bottom_notes(d,r['labels'])

def guide_layout(d,r):
 mode=r['mode']
 if mode=='destinations':
  signface(d,(260,300,1160,760),[])
  for i,lab in enumerate(['City A','Route B','Street C']):text(d,710,370+i*85,lab,54,'white',True,'mm');text(d,190,370+i*85,str(i+1),31,'blue',True,'mm')
  arr(d,[(650,665),(775,665)],'white',12);text(d,1240,665,'Action',26,'emerald',True,'mm')
 elif mode=='spacing':
  caps=[];Hcap=80
  for lab in ('LINE A','LINE B'):
   ft=font(140,'SemiBold');bb=ft.getbbox(lab);im=Image.new('RGBA',(bb[2]-bb[0],bb[3]-bb[1]));ImageDraw.Draw(im).text((-bb[0],-bb[1]),lab,font=ft,fill='white');im=im.resize((round(im.width*Hcap/im.height),Hcap),Image.Resampling.LANCZOS);caps.append(im)
  longest=max(im.width for im in caps);left=440;right=left+longest+160;top=320
  signface(d,(left-15,top-15,right+15,top+395),[])
  for i,im in enumerate(caps):d._image.paste(im,(left+80+(longest-im.width)//2,top+80+i*140),im)
  dim(d,(right+55,top),(right+55,top+80),'Top margin ≈ H');dim(d,(right+55,top+160),(right+55,top+220),'Interline ≈ 3/4 H');dim(d,(left,755),(left+80,755),'H');text(d,left-20,755,'Side margin',24,'emerald',True,'ra')
 elif mode=='multisigns':
  d.line((150,760,150,300,1290,300,1290,760),fill=P['muted'],width=16)
  for i,lab in enumerate(['Street A','Street B','Street C']):signface(d,(200+i*365,350,515+i*365,610),[lab,'↓'],n=37)
  text(d,720,740,'One destination per sign; three in this display',28,'emerald',True,'mm')
 bottom_notes(d,r['labels'])

def cms_display(d,r):
 mode=r['mode']
 if mode=='distance':
  d.rectangle((100,610,1340,760),fill=P['gray']);car(d,220,650,'blue',True);signpost(d,1200,365,['MESSAGE'],color='ink',w=260,h=140)
  for x in (230,700,850):d.line((x,550,x,770),fill=P['blue'],width=3)
  dim(d,(230,765),(1200,765),'Visible from 1/2 mile');dim(d,(700,510),(1200,510),'800 ft daylight legibility');dim(d,(850,565),(1200,565),'600 ft nighttime legibility')
  text(d,430,350,'Guidance for speed limits ≥55 mph',28,'emerald',True,'mm')
 else:
  signface(d,(110,330,660,655),['CRASH AHEAD','LEFT LANE CLOSED'],color='ink',n=37);signface(d,(780,330,1330,655),['CRASH AHEAD','MERGE RIGHT'],color='ink',n=37)
  arr(d,[(585,730),(850,730)],'blue',7);arr(d,[(850,770),(585,770)],'jade',7);text(d,390,280,'Phase 1',28,'emerald',True,'mm');text(d,1060,280,'Phase 2',28,'emerald',True,'mm')
 bottom_notes(d,r['labels'])

def school_control(d,r):
 mode=r['mode']
 if mode=='paddle':
  for x,lab in [(410,'Face A'),(1040,'Face B')]:
   d.line((x,530,x,780),fill=P['muted'],width=14);signface(d,(x-170,300,x+170,640),shape='stop');text(d,x,270,lab,28,'emerald',True,'mm')
 else:
  d.rectangle((120,420,1320,710),fill=P['gray'])
  for yy in range(435,700,40):d.rectangle((680,yy,820,yy+22),fill='white')
  for y in (420,710):d.line((120,y,1320,y),fill=P['muted'],width=4)
  person(d,750,360,'blue',.8);person(d,790,350,'blue',.65)
  if mode=='sight':
   car(d,280,625,'blue',True);d.polygon([(320,620),(735,390),(800,390)],fill=P['pale']);dash(d,(320,620),(750,390),'blue',5);car(d,650,440,'muted',True);d.line((595,405,705,475),fill=P['red'],width=8);d.line((595,475,705,405),fill=P['red'],width=8)
   text(d,400,300,'Keep parked or waiting vehicles out of the sight line',24,'emerald',True,'mm')
  else:
   person(d,610,590,'ink',1.7);d.polygon([(585,560),(630,560),(637,607),(580,607)],fill=P['light']);d.line((587,575,631,575),fill='white',width=7);d.line((650,530,650,615),fill=P['muted'],width=6);signface(d,(604,455,696,547),shape='stop')
   car(d,360,625,'blue',True);car(d,1120,500,'blue',True);arr(d,[(350,625),(545,625)],'red',10);arr(d,[(1130,500),(940,500)],'red',10);arr(d,[(750,390),(750,760)],'jade',9)
 bottom_notes(d,r['labels'])

def render(r):
 im=Image.new('RGB',(W,H),'white');d=ImageDraw.Draw(im)
 text(d,66,38,'STREET DESIGN STUDIO',20,'emerald',True);text(d,1374,38,r['edition']+' • '+r['section'].upper()[:-2]+'.'+r['section'][-2:],20,'emerald',True,'ra')
 title=r['title'];n=44
 while font(n,'SemiBold').getlength(title)>1308:n-=1
 assert n>=29,(title,n)
 text(d,66,87,title,n,'ink',True);end=wrap(d,68,151,r['description'],1300,25)
 assert end<=230,(title,end)
 {'intersection':intersection,'sequence':sequence,'timing':timeline,'elevation':elevation,'aps':aps,'wave':wave,'lanes':lanes,'rail':rail,'bottleneck':bottleneck,'ramp':ramp,'visibility':visibility,'beacon':beacon,'bicycle_placement':bicycle_placement,'bicycle_sign':bicycle_sign,'inroad':inroad,'signs_typography':signs_typography,'sign_leds':sign_leds,'sign_orientation':sign_orientation,'sign_support':sign_support,'sign_optics':sign_optics,'control_plan':control_plan,'object_marker':object_marker,'sign_road_sequence':sign_road_sequence,'guide_layout':guide_layout,'cms_display':cms_display,'school_control':school_control}[r['type']](d,r)
 d.line((65,895,1375,895),fill=P['gray'],width=2);text(d,66,918,'Explanatory schematic • Read the linked provision for requirements and exceptions',20,'muted');text(d,1374,918,r['section'].upper()[:-2]+'.'+r['section'][-2:],20,'emerald',True,'ra')
 return im

@lru_cache(None)
def section_text(agency,anchor):
 page=anchor[:-2];s=prepared_manual(ROOT,agency,page)
 start=re.search(r'<span id="'+anchor+r'" class="anchor"></span>',s);assert start,(agency,anchor)
 tail=s[start.end():];end=re.search(r'<span id="\d+[a-z]\d+" class="anchor"></span>|<h2 id="figures-tables"',tail);raw=tail[:end.start()] if end else tail
 assert not re.search(r'<img|<figure|\bFigures?\b',raw,re.I),(agency,anchor,'has source figure')
 clean=html.unescape(re.sub('<[^>]+>',' ',raw));clean=re.sub(r'\s+',' ',clean).strip();return raw,clean
RECIPES=[]
def add(sec,key,title,typ,desc,agency='mutcd',**options):
 raw,clean=section_text(agency,sec);pos=clean.lower().find(key.lower());assert pos>=0,(sec,key)
 key=clean[pos:pos+len(key)]
 placements=[{'page':f'/{agency}/{sec[:-2]}/','anchor':sec,'match':key}]
 # Same-as-California clauses may share a drawing; amended clauses do not.
 if agency=='mutcd' and 'ca-same' in raw:
  try:
   ca_raw,ca_clean=section_text('ca-mutcd',sec)
   if key in ca_clean:placements.append({'page':f'/ca-mutcd/{sec[:-2]}/','anchor':sec,'match':key})
  except (AssertionError,FileNotFoundError):pass
 id='guidance-signal-'+re.sub('[^a-z0-9]+','-',title.lower()).strip('-')
 RECIPES.append(dict(id=id,section=sec,edition='CA MUTCD' if agency=='ca-mutcd' else 'FHWA MUTCD',agency=agency,title=title,type=typ,description=desc,source_placements=placements,**options))

def recipes():
 RECIPES.clear()

 add('4a03','including vehicles turning right or left','Circular green: turning across a crosswalk','intersection','A circular green permits the turn, but the turning driver yields to pedestrians lawfully in the crosswalk.',mode='right',conflict='ped',state='GREEN',labels=['Green permits the movement','The crossing pedestrian still has priority.'])
 add('4a03','vehicles approaching from the opposite direction','Permissive left turn: yield to oncoming traffic','intersection','A left turn on circular green yields to opposing traffic close enough to create an immediate hazard.',mode='left',conflict='oncoming',state='GREEN',labels=['Permissive left turn','Oncoming traffic can continue.'])
 add('4a03','making a U-turn movement to the left','U-turn on circular green: opposing traffic remains','intersection','Where the U-turn is otherwise allowed, the circular green does not remove the duty to yield to opposing traffic.',mode='uturn',conflict='oncoming',state='GREEN',labels=['U-turn only where allowed','Yield before crossing opposing travel.'])
 add('4a03','facing a GREEN ARROW signal indication','Green arrow: users already in the intersection','intersection','An arrow permits its indicated movement, with yielding to pedestrians and vehicles already lawfully present.',mode='left',conflict='ped',state='GREEN ARROW',labels=['Only the indicated movement','Yield to lawful users already present.'])
 add('4a03','shall stop at a clearly marked stop line','Red indication: stop at the stop line','intersection','Where a stop line is marked, it defines the stopping position before the intersection.',mode='through',state='RED',stop=True,labels=['Stop behind the marked line','Keep the crosswalk available.'])
 add('4a03','if there is no stop line','Red indication: no marked stop line','intersection','Without a marked stop line, stop before entering the near-side crosswalk.',mode='through',state='RED',stop=True,stopline=False,labels=['No stop line is present','Stop before the near crosswalk.'])
 add('4a03','if there is no crosswalk','Red indication: neither line nor crosswalk','intersection','If neither a stop line nor a crosswalk is present, stop before entering the intersection.',mode='through',state='RED',stop=True,stopline=False,crosswalks=False,labels=['No line or crosswalk','Stop outside the intersection.'])
 add('4a03','permitted to enter the intersection to turn right','Right turn on circular red: stop, then yield','intersection','The federal rule permits this turn after stopping unless prohibited; yielding and local restrictions still apply.',mode='right',conflict='ped',state='RED',labels=['First make the required stop','Turn only after yielding, where allowed.'])
 add('4a03','pedestrians facing a steady CIRCULAR RED','Pedestrian entry at a red vehicle signal','intersection','Without a separate pedestrian indication or other direction, a pedestrian facing red does not enter.',mode='ped',state='RED',stop=True,labels=['No separate pedestrian indication','Do not start across on vehicle red.'])
 add('4a04','A flashing green signal indication has no meaning','Flashing green is not a traffic-signal message','sequence','The federal MUTCD assigns no meaning to a flashing green indication and prohibits its use.',states=[('GREEN','Steady green: defined'),('FLASH GREEN','Flashing green: prohibited')],prohibited=[1],comparison=True,note='Flashing is not a countdown or a warning that green is ending.')
 add('4a04','facing a flashing CIRCULAR YELLOW','Flashing yellow: proceed cautiously','intersection','A flashing circular yellow permits cautious movement, with the applicable yielding duties.',mode='through',state='FLASH YELLOW',labels=['Caution, not an exclusive right of way','Observe users lawfully in the intersection.'])
 add('4a04','facing a flashing YELLOW ARROW','Flashing yellow arrow: turn with a gap','intersection','The flashing yellow arrow permits its indicated turn while opposing traffic and pedestrians can conflict.',mode='left',state='FLASH YELLOW ARROW',conflict='oncoming',labels=['Permissive arrow movement','Find an acceptable gap before turning.'])
 add('4a04','facing a flashing CIRCULAR RED','Flashing red: stop-sign rules after stopping','intersection','Stop at the proper stopping point, then proceed under the rules applicable after a STOP sign.',mode='through',state='FLASH RED',stop=True,labels=['A complete stop is required','Proceed under stop-sign right-of-way rules.'])
 add('4a04','facing a flashing RED ARROW','Flashing red arrow: stop before the turn','intersection','The flashing red arrow applies stop-sign rules to the indicated turning movement.',mode='left',state='FLASH RED ARROW',stop=True,labels=['Stop for the indicated turn','Proceed only after applying stop-sign rules.'])
 add('4a04','to supplement another traffic control device','Yellow beacon: emphasize the accompanying device','beacon','The flashing yellow beacon calls attention to the warning or regulation on the accompanying device.',mode='warning',horizontal=True,labels=['Beacon + warning sign','The sign supplies the message.'],note='The beacon does not independently grant right of way.')


 add('4a05','the lane-use arrow(s) displayed on the Bicycle Signal sign','Green bicycle: follow the signed movement','intersection','The federal bicycle indication authorizes the movements shown on its adjacent Bicycle Signal sign.',mode='bike',kind='bike',state='GREEN',labels=['Bicycle symbol applies to riders','Follow the adjacent movement arrows.'])
 add('4a05','a steady YELLOW BICYCLE signal indication','Bicycle yellow: permission is ending','sequence','The yellow bicycle indication warns that the bicycle green movement is ending before red.',kind='bike',states=[('GREEN','Movement permitted'),('YELLOW','Permission ending'),('RED','Entry prohibited')])
 add('4a05','if there are no approach lanes for motor vehicle traffic to their right','Bicycle turn on red: check the right-side lanes','intersection','The federal exception permits a right turn after stopping only if no motor-vehicle approach lane lies to the rider’s right and no device prohibits it.',mode='bike',state='RED',kind='bike',stop=True,labels=['Federal exception is conditional','No motor approach lane to the right; stop and yield.'])
 add('4a05','facing a flashing RED BICYCLE','Flashing red bicycle: stop before proceeding','intersection','A flashing red bicycle indication requires the applicable stop, followed by stop-sign right-of-way rules.',mode='bike',state='FLASH RED',kind='bike',stop=True,labels=['Stop for the bicycle indication','Proceed in the signed direction under stop-sign rules.'])
 add('4a06','facing a steady WALKING PERSON','WALK: start with turning conflicts in mind','intersection','WALK permits pedestrian entry, while turning vehicles can still be present and must be observed.',mode='ped',kind='ped',state='WALK',labels=['Entry is permitted','A WALK display does not mean every turn is stopped.'])
 add('4a06','Any pedestrian who has already started','Federal flashing hand: finish an existing crossing','sequence','Under the federal provision, do not start on the flashing hand; a pedestrian already crossing continues to the permitted far side or refuge.',kind='ped',states=[('WALK','Start during WALK'),('FLASH HAND','Already crossing: continue'),('HAND','Do not enter')])
 add('4a06','facing a steady UPRAISED HAND','Steady hand: do not enter the roadway','intersection','A steady upraised hand prohibits starting the crossing in the direction controlled by that display.',mode='ped',kind='ped',state='HAND',stop=True,labels=['Steady hand','Remain out of the roadway.'])
 add('4a06','with a “countdown” signal indicating the time remaining','California flashing hand with countdown','sequence','California permits starting during the flashing hand with countdown, but the crossing must be completed before the countdown ends.',agency='ca-mutcd',kind='ped',states=[('FLASH HAND COUNT','May start if you finish before zero'),('HAND','Countdown ended: do not start')],note='This California rule differs from the federal flashing-hand provision. The letter n represents remaining seconds.')
 add('4a07','should not obstruct the sidewalk','Keep the signal cabinet out of the walking route','elevation','Supports and cabinets should preserve the sidewalk route and access to the crosswalk.',mode='cabinet',labels=['Clear walking route','Keep cabinet space outside the pedestrian connection.'])
 add('4a07','extend more than 4 inches above the ground level','Signal-support foundation projection','elevation','The guidance limits a non-rigid-support concrete foundation to 4 inches above ground; rigid-support foundations are excepted.',mode='foundation',kind='vehicle',labels=['4-inch maximum projection','Guidance; the rigid-support exception remains in the source.'])
 add('4a07','without adversely affecting the visibility','Support setback and signal visibility work together','visibility','Place supports as far from the traveled way as practicable while preserving visibility of the signal indication.',mode='setback',labels=['Setback and visibility are linked','Move the support without hiding the indication.'])
 add('4a08','dominant position and brightness','The traffic signal dominates nearby illuminated signs','elevation','Illuminated signs should avoid glare or reflection that detracts from the signal face.',mode='backplate',labels=['The signal is the primary display','Avoid competing glare and reflections.'])
 add('4a08','a minor street or driveway is located','Minor driveway within a signalized area','intersection','The limited STOP-sign exception applies to a minor driveway that does not need separate signal control because conflict potential is extremely low.',mode='right',state='RED',stop=True,stopline=False,labels=['Limited exception in 4A.08','Do not generalize STOP signs to ordinary signal-controlled approaches.'])
 add('4a09','designating the number of lanes','Lane markings express the signal operating plan','intersection','Marked lanes, crosswalks and stopping points help users understand the movements controlled by the signal.',mode='through',state='GREEN',opposing_stop=True,labels=['Movement and stopping point agree','Lane use and signal operation are designed together.'])
 add('4d02','leading pedestrian interval (LPI)','Leading pedestrian interval: WALK starts first','timing','Pedestrian heads are required where an LPI is provided with conflicting vehicle movements stopped.',rows=[('Pedestrian',[('WALK',3,'jade'),('Change',3,'yellow'),('Hand',2,'red')]),('Conflicting turn',[('RED',3,'red'),('May release',3,'blue'),('RED',2,'red')])],note='The lengths are schematic. The LPI gives pedestrians a head start before conflicting turns may be released.')
 add('4d02','sufficient crossing time every cycle','Pedestrian service every cycle','timing','Where pedestrians regularly occur, timing can provide crossing time every cycle instead of requiring a separate call.',rows=[('Cycle 1',[('WALK',2,'jade'),('Change',3,'yellow'),('Hand',3,'red')]),('Cycle 2',[('WALK',2,'jade'),('Change',3,'yellow'),('Hand',3,'red')])],note='Schematic repeat of pedestrian service; no project-specific cycle length is implied.')
 add('4d02','or by providing pedestrian detectors','Pedestrian detection requests crossing time','timing','Pedestrian detection is an alternative way to call the needed walking and clearance intervals.',rows=[('Detection',[('Call',1,'blue'),('Call held',3,'pale'),('Served',4,'cream')]),('Pedestrian',[('Hand',4,'red'),('WALK',1,'jade'),('Change',3,'yellow')])],note='A detected demand is served with the required pedestrian timing.')
 add('4d03','adjusted so bicyclists','Aimed signals must remain visible to bicyclists','visibility','Visibility-limited faces must be aimed so the bicyclists they control can see the indication.',mode='shield',target='bicycle',labels=['Include the bicycle eye position','Selective visibility cannot conceal the signal from its intended riders.'])
 add('4d03','then separate signal faces','A separate bicycle face when aiming cannot serve riders','elevation','When visibility-limited vehicle faces cannot be aimed to serve bicyclists, provide separate bicycle faces.',mode='separation',dimension='Separate bicycle indication',labels=['Vehicle face + bicycle face','Both controlled user groups receive a visible indication.'])
 add('4d06','two primary signal faces','Two primary faces visible on the approach','visibility','The guidance calls for continuous visibility of both primary faces over the applicable sight-distance range.',mode='clear',labels=['Both primary faces remain visible','Use the applicable source table for the approach sight distance.'])
 add('4d06','a sign (see','Warn when continuous signal visibility is unavailable','visibility','An advance warning sign should address an approach that lacks the required continuous view of two faces.',mode='obstruction',labels=['Obstruction limits the view','Provide the advance traffic-signal warning described in the source.'])
 add('4d06','supplemental signal faces aimed at a point','Supplemental face for a constrained approach','visibility','A supplemental face may target the point where signal visibility first becomes available on a curve or grade.',mode='supplement',labels=['Supplement the restricted approach','Aim the added face at the relevant approach point.'])
 add('4d06','comparatively small angle','Shield signals for closely aligned approaches','visibility','Visors, louvers or visibility-limited faces can reduce confusion when nearby approaches see each other’s indications.',mode='shield',labels=['Show each approach its own indication','Reduce viewing of the other approach’s signal.'],target='driver')
 add('4d06','45 mph or higher','Backplates on higher-speed approaches','elevation','Backplates should be used where the posted, statutory or 85th-percentile approach speed is at least 45 mph.',mode='backplate',border=False,labels=['45 mph or higher','Guidance applies to all faces serving that approach.'])
 add('4d06','minimum width of 1 inch and a maximum width of 3 inches','Retroreflective signal-backplate perimeter','elevation','A yellow retroreflective perimeter strip may be 1 to 3 inches wide to give the face a rectangular night-time target.',mode='backplate',border=True,dimension='1–3 in',labels=['Optional perimeter treatment','Dull black remains behind the signal face.'])
 add('4d10','not less than 2 feet from the face of a vertical curb','Low side-mounted signal lateral clearance','elevation','For the stated low-mounted condition, the face should be at least 2 feet from curb face or shoulder edge.',mode='offset',kind='vehicle',dimension='2 ft minimum',labels=['Below 15 ft mounting condition','Guidance measures from curb face or shoulder edge.'])
 add('4e02','Twelve-inch signal indications shall be used for all arrow','Arrow signal indications use 12-inch lenses','elevation','All vehicular arrow signal indications use the 12-inch nominal diameter.',mode='diameter',sizes=[12],symbol='arrow',labels=['12-inch arrow indication','The size requirement applies to all vehicular arrows.'])
 add('4e02','Four-inch signal indications shall only be used','Four-inch lenses belong to the bicycle exception','elevation','The smallest nominal indication is limited to the bicycle-signal application described in 4H.07.',mode='diameter',sizes=[4,8,12],labels=['Nominal indication sizes','Four-inch use is restricted; it is not a general vehicle-lens option.'])
 add('4e05','red signal indications shall be located to the left','Horizontal signal: red indications stay left','elevation','In a horizontal face, red indications are located to the left of yellow and green indications.',mode='horizontal',colors=['red','yellow','green'],labels=['Red before yellow and green','This graphic shows a basic three-section arrangement.'])
 add('4e05','to the right of the signal section that displays a steady yellow','Horizontal flashing-yellow arrow position','elevation','Except for the stated three-section exceptions, the flashing-yellow section lies right of the steady-yellow section.',mode='horizontal',colors=['red','yellow','yellow','green'],arrows=True,flash_index=2,labels=['Separate steady and flashing yellow positions','Positions shown together for comparison; indications do not illuminate together.'])
 add('4f17','exclusive function of the yellow change interval','Yellow warns; red clearance provides separation','timing','Yellow terminates the movement. A red clearance interval, when used, adds time before conflicting users are released.',rows=[('Ending movement',[('Green',4,'jade'),('Yellow',2,'yellow'),('Red',2,'red')]),('Conflicting users',[('Red',4,'red'),('Red',2,'red'),('Red clearance',2,'red')])],note='Conflicting release follows the required clearance; this is not a timing calculation.')
 add('4f17','shall not vary on a cycle-by-cycle basis','Keep yellow constant within a timing plan','timing','Yellow duration does not vary cycle by cycle within the same timing plan.',rows=[('Cycle A',[('Green',4,'jade'),('Same yellow',2,'yellow'),('Red',2,'red')]),('Cycle B',[('Green',4,'jade'),('Same yellow',2,'yellow'),('Red',2,'red')])])
 add('4f17','predicted to violate the red signal indication','Detection may extend red clearance','timing','The source permits extending red clearance for a detected vehicle predicted to violate red.',rows=[('Normal clearance',[('Yellow',2,'yellow'),('Red',2,'red'),('Next green',4,'jade')]),('Predicted violator',[('Yellow',2,'yellow'),('Red + extension',4,'red'),('Next green',2,'jade')])],note='The additional interval delays conflicting release; it does not shorten the yellow interval.')
 add('4f17','pre-yellow warning','No vehicle countdown before yellow','sequence','Pre-yellow displays such as flashing green or vehicle countdowns are prohibited, apart from the stated advance-warning-beacon exception.',states=[('GREEN','Ordinary green'),('YELLOW','Yellow change'),('RED','Red')],note='Do not add a flashing-green or countdown stage before the yellow interval.')
 add('4f19','During the transition into preemption control','Preemption entry preserves yellow and red clearance','timing','When entering preemption, the yellow interval and following red clearance are not shortened or omitted.',rows=[('Existing movement',[('Green',3,'jade'),('Full yellow',2,'yellow'),('Red clearance',3,'red')]),('Preemption',[('Request',3,'blue'),('Wait',2,'cream'),('Wait',3,'cream')])],note='Priority of the request does not erase the required vehicle clearance intervals.')
 add('4f19','vehicles to clear the tracks','Rail preemption creates a track-clearance opportunity','rail','The preemption sequence can provide green to clear vehicles from tracks before rail traffic arrives.',zone='clear',cars=[560,800],train=True,labels=['Clear the track area first','The downstream signal releases queued traffic from the crossing.'])
 add('4f19','During preemption control and during the transition out','Preemption exit does not jump from yellow to green','sequence','During preemption and its exit, yellow-to-green sequencing is not permitted.',states=[('YELLOW','Yellow change'),('RED','Required red stage'),('GREEN','Permitted later release')],note='Preserve the required change and clearance intervals during the transition.')
 add('4f20','early or extended green','Transit priority: an early green','timing','Priority control can bring a transit-serving green earlier while preserving the required change and clearance intervals.',rows=[('Ordinary order',[('Conflicting phase',4,'blue'),('Clearance',2,'yellow'),('Transit green',2,'jade')]),('Early green',[('Conflicting phase',2,'blue'),('Clearance',2,'yellow'),('Transit green',4,'jade')])])
 add('4f20','extended green signal indications','Transit priority: hold the green longer','timing','A transit-priority action can extend the green serving the approaching transit vehicle.',rows=[('Ordinary order',[('Transit green',3,'jade'),('Clearance',2,'yellow'),('Other phase',3,'blue')]),('Extended green',[('Transit green + extension',5,'jade'),('Clearance',2,'yellow'),('Other',1,'blue')])],note='The example changes green allocation, not the required yellow or red clearance duration.')
 add('4f20','any pedestrian change interval','Transit priority preserves pedestrian clearance','timing','Priority control cannot shorten or omit a pedestrian change interval.',rows=[('Pedestrians',[('WALK',2,'jade'),('Full change interval',4,'yellow'),('Hand',2,'red')]),('Transit request',[('Request',2,'blue'),('Wait for clearance',4,'cream'),('Release',2,'jade')])])
 add('4g01','50 or more than 60 times per minute','Traffic-signal flashing rate','wave','A flashing traffic-signal indication repeats 50 to 60 times per minute.',waves=[('One lamp',[(1,1),(0,1),(1,1),(0,1),(1,1),(0,1)])],dimension='50–60 flashes per minute',note='The plot shows repetition; the duty-cycle requirement is a separate condition.')
 add('4g01','minimum of ½ and a maximum of ²⁄³','Flash illuminated fraction','wave','The illuminated portion of each flash is one-half to two-thirds of its complete cycle.',waves=[('Minimum ON',[(1,1),(0,1)]),('Maximum ON',[(1,2),(0,1)])],dimension='One complete flash cycle',note='ON occupies 1/2 to 2/3 of the cycle, with the remainder dark.')
 add('4g02','Directly from a CIRCULAR GREEN','Programmed entry to yellow-red flashing','sequence','A programmed transition may proceed directly from circular green to flashing circular yellow.',states=[('GREEN','Steady operation'),('FLASH YELLOW','Flashing operation')],note='This permitted transition is different from ending green directly into red.')
 add('4g02','initiated by a conflict monitor','Fault-initiated flashing can begin at any time','timing','A conflict-monitor or manual-switch transition to flashing may be initiated at any time.',rows=[('Normal operation',[('Active phase',3,'jade'),('Interrupted',2,'cream'),('Flashing',3,'yellow')]),('Fault / switch',[('No call',3,'gray'),('Trigger',2,'blue'),('Flashing mode',3,'yellow')])])
 add('4g03','those approaches do not conflict with each other','Flashing yellow approaches cannot conflict','intersection','Yellow flashing can serve multiple approaches only when those approaches do not conflict with each other.',mode='through',state='FLASH YELLOW',conflict='oncoming',labels=['Opposing through movements may share yellow','Conflicting cross-street approaches do not.'])
 add('4g03','one and only one signal indication','One flashing indication in each signal face','sequence','Flashing operation ordinarily displays one flashing indication per face; the identical-red exception remains in the source.',states=[('FLASH RED','One flashing red face'),('FLASH YELLOW','One flashing yellow face')],comparison=True,note='Dark indications remain unlit; these are alternative faces, not a red-to-yellow operating sequence.')
 add('4g03','separate turn signal faces','A separate turn face may flash red beside yellow','timing','A separate turn signal may flash red while adjacent through faces flash yellow.',rows=[('Through movement',[('Flash yellow',6,'yellow')]),('Separate turn',[('Flash red',6,'red')])],note='This exception does not permit a shared circular-red turn face beside yellow through indications.')
 add('4g04','Red-red flashing mode','Returning from all-red flash','sequence','An all-red flashing signal changes first to steady red, then to the appropriate major-street green.',states=[('FLASH RED','Red-red flash'),('RED','Steady red clearance'),('GREEN','Major-street release')],note='The source recommends at least 6 seconds of steady red clearance in this transition.')
 add('4g04','Yellow-red flashing mode','Yellow-red flash returns at the major-street green','timing','The normal cycle resumes at the common major-street green or the major movement’s green interval.',rows=[('Major street',[('Flashing yellow',4,'yellow'),('Green',4,'jade')]),('Minor street',[('Flashing red',4,'red'),('Steady red',4,'red')])])
 add('4g04','no flashing yellow signal indication shall be terminated','Leaving programmed flash: show yellow before red','sequence','A programmed exit cannot jump from flashing yellow directly to steady or flashing red.',states=[('FLASH YELLOW','Flashing operation'),('YELLOW','Steady yellow change'),('RED','Red may follow')])


 add('4h01','protected bicycle signal phase','Protected bicycle phase: conflicting vehicles wait','intersection','A bicycle face can provide a protected phase in which simultaneous motor-vehicle movements do not conflict with the bicycle movement.',mode='bike',kind='bike',state='GREEN',opposing_stop=True,labels=['Bicycle phase is active','Conflicting turns, including turns on red, are controlled.'])
 add('4h01','leading or lagging bicycle interval','Leading bicycle interval: separate release time','timing','Separate bicycle control can release riders before the parallel motor-vehicle movement.',rows=[('Bicycles',[('Green',4,'jade'),('Yellow',2,'yellow'),('Red',2,'red')]),('Motor vehicles',[('Red',2,'red'),('Green',2,'jade'),('Yellow',2,'yellow'),('Red',2,'red')])],note='The specific movement conflicts must be resolved; this schematic shows only the relative release.')
 add('4h01','counter-flow bicycle facility','Counter-flow bicycle movement with its own signal','intersection','A separate bicycle interval can serve a bicycle facility running against the motor-vehicle direction.',mode='counter',kind='bike',state='GREEN',opposing_stop=True,labels=['Counter-flow bicycle route','Use separate control for the unusual movement.'])
 add('4h01','right-hand side of a mandatory right-turn lane','Through bicycles outside a mandatory turn lane','intersection','A bicycle face can separately control a through bicycle lane lying to the right of a mandatory right-turn lane.',mode='bike',kind='bike',state='GREEN',conflict='ped',opposing_stop=True,labels=['Through bicycle movement','The crossing motor turn must be held during bicycle green.'])
 add('4h02','perpendicular or nearly perpendicular directions','Do not release crossing bicycle movements together','intersection','Bicycle faces do not authorize conflicting perpendicular bicycle movements to enter at the same time.',mode='bike',kind='bike',state='RED',stop=True,conflict='crossbike',labels=['Crossing bicycle movement is active','Hold the conflicting bicycle approach.'])
 add('4h02','sharing an approach lane with motor vehicle traffic','A shared approach lane does not use a bicycle face','bicycle_placement','Bicycle signal faces are not used to control riders who share their approach lane with motor vehicles.',near=False,dimension='Separate bicycle facility required',labels=['Shared-lane application is prohibited','The separate lane shown is the eligible kind of approach.'])
 add('4h03','immediately adjacent to','Bicycle signal sign beside its face','bicycle_sign','The Bicycle Signal sign identifies the intended users and movement immediately beside the face, subject to the source exception.',width='Adjacent sign',labels=['Face and sign form one message','Above or below is also immediately adjacent.'])
 add('4h03','minimum size of 24 inches x 36 inches','Overhead bicycle-signal sign size','bicycle_sign','The minimum adjacent sign size is 24 by 36 inches for an overhead bicycle face.',width='24 in minimum',height='36 in minimum',labels=['Overhead face application','A post-mounted sign has a separate 12 by 21 inch minimum.'])
 add('4h03','minimum size of 12 inches x 21 inches','Post-mounted bicycle-signal sign size','bicycle_sign','The minimum adjacent sign size is 12 by 21 inches for a post-mounted bicycle face.',width='12 in minimum',height='21 in minimum',labels=['Post-mounted face application','The four-inch supplemental near-side exception is stated in the source.'])
 add('4h04','shall not be displayed in conjunction with the change','Bicycle signal: red goes directly to green','sequence','Yellow follows green and precedes red; it is not inserted between bicycle red and green.',kind='bike',states=[('RED','Stop'),('GREEN','Release'),('YELLOW','Change'),('RED','Stop again')])
 add('4h05','shall not be placed in a dark mode','Bicycle faces remain active in flashing mode','timing','Bicycle faces follow the location’s operating mode and are not darkened while the other vehicle faces flash.',rows=[('Location mode',[('Steady',4,'jade'),('Flashing',4,'yellow')]),('Bicycle face',[('Steady',4,'jade'),('Flashing, not dark',4,'blue')])],note='The applicable flashing indication must follow the governing jurisdiction and edition.')
 add('4h07','shall be of the same size','Equal indication sizes within a bicycle face','sequence','All bicycle symbol indications within an individual face have the same nominal diameter.',kind='bike',states=[('RED','Same size red'),('YELLOW','Same size yellow'),('GREEN','Same size green')],comparison=True,note='The three states are shown separately for legibility; they are not simultaneously illuminated.')
 add('4h07','supplemental, post-mounted, near-side','Four-inch bicycle face: supplemental near side only','bicycle_placement','The four-inch indication is confined to a supplemental, post-mounted, near-side bicycle face.',near=True,dimension='Supplemental near-side face',labels=['Small near-side face supplements the primary','It does not replace the required primary face.'])
 add('4h08','minimum of one primary bicycle signal face','One primary bicycle face is the minimum','bicycle_placement','At least one primary bicycle signal face controls the bicycle movement, including a through movement.',near=False,dimension='Primary face: 8 or 12 in indications',labels=['At least one primary face','Primary lenses are 8 or 12 inches.'])
 add('4h08','more than 120 feet beyond the stop line','Beyond 120 feet: near-side bicycle face required','bicycle_placement','When the primary bicycle face is more than 120 feet beyond the stop line, a supplemental near-side face is required.',near=True,dimension='Primary face more than 120 ft away',labels=['Standard: add the near-side face','Measure from the bicycle stop line.'])
 add('4h08','more than 80 feet and up to 120 feet','80 to 120 feet: near-side face recommended','bicycle_placement','For a primary face more than 80 and up to 120 feet beyond the stop line, a supplemental near-side face is recommended.',near=True,dimension='More than 80 ft; up to 120 ft',labels=['Guidance: add the near-side face','This recommendation differs from the requirement beyond 120 feet.'])
 add('4h08','at least 3 feet measured either horizontally','Separate the bicycle and vehicle signal faces','elevation','The source recommends at least 3 feet of horizontal or vertical separation between adjacent bicycle and vehicle faces.',mode='separation',dimension='3 ft minimum (guidance)',labels=['Distinct faces for distinct users','Use the source measurement points for horizontal or vertical arrangements.'])
 add('4h09','minimum of 7 feet','Bicycle face away from the roadway: mounting height','elevation','For a bicycle face not over roadway or shoulder, the bottom of the housing and brackets is at least 7 feet above ground.',mode='height',kind='bike',dimension='7 ft minimum',labels=['Bottom of housing and brackets','The four-inch supplemental face has its own exception.'])
 add('4h09','minimum of 4 feet and a maximum of 8 feet','Four-inch near-side face: mounting range','elevation','The bottom of a supplemental four-inch bicycle face is 4 to 8 feet above the sidewalk or ground.',mode='height',kind='bike',dimension='4–8 ft',labels=['Four-inch supplemental near-side face','A face over a pedestrian facility also has the stated four-inch projection limit.'])
 add('4h11','purpose of the red clearance interval','Bicycle yellow and clearance serve different functions','timing','Yellow warns approaching riders; red clearance, when used, provides time for a rider to clear the conflict area.',rows=[('Bicycle face',[('Green',3,'jade'),('Yellow',2,'yellow'),('Red clearance',3,'red')]),('Conflicting traffic',[('Red',3,'red'),('Red',2,'red'),('Still held',3,'red')])],note='The source recommends a minimum bicycle yellow of 3 seconds; project clearance is separately determined.')
 add('4h12','without requiring most bicyclists to dismount','Bicycle button within a mounted rider’s reach','bicycle_placement','Button placement considers reasonable reach so most riders do not need to dismount.',near=True,dimension='Reach from the stopped bicycle position',labels=['Detector beside the bicycle stopping area','A bicycle-only button needs its operating sign.'])
 add('4h12','both pedestrians and bicyclists','A shared bicycle-pedestrian button remains accessible','aps','A button serving both riders and pedestrians follows all applicable accessibility requirements.',mode='channels',labels=['One shared actuator','Accessible placement and operation apply to the pedestrian use.'])
 add('4i03','not less than 7 feet or more than 10 feet','Pedestrian head mounting height','elevation','The bottom of the pedestrian housing, including brackets, is 7 to 10 feet above the sidewalk.',mode='height',kind='ped',state='WALK',dimension='7–10 ft',labels=['Measure the complete housing and brackets','Aim for visibility from the beginning of the controlled crossing.'])
 add('4k01','both the walk interval and the accessible pedestrian signals','One press calls timing and accessible information','timing','Where the button is needed to call WALK, that press activates both the walk interval and the accessible pedestrian signals.',rows=[('Button',[('Press',1,'blue'),('Request registered',3,'pale'),('Served',4,'cream')]),('Pedestrian',[('Wait',4,'red'),('WALK',2,'jade'),('Change',2,'yellow')]),('Accessible signal',[('Locator',4,'blue'),('Walk audio + vibration',2,'jade'),('Locator',2,'blue')])])
 add('4k01','which pedestrian crossing is served by each device','Each APS device identifies its own crossing','aps','Accessible information identifies which crossing a particular device serves.',mode='arrow',labels=['Button, tactile arrow and crossing agree','The indicated crossing runs parallel to the arrow.'])
 add('4k01','shall not be limited in operation by the time of day','Accessible operation is not limited to business hours','timing','During steady stop-and-go operation, APS availability is not limited by time of day or day of week.',rows=[('Steady operation',[('Day',3,'cream'),('Evening',3,'blue'),('Night',3,'ink')]),('APS available',[('Active',3,'jade'),('Active',3,'jade'),('Active',3,'jade')])],axis='Conceptual availability across time, not a signal cycle')
 add('4k02','crosswalk line furthest from the center','APS button near the outer crosswalk line','aps','The button should be close to the curb ramp and the crosswalk line farthest from the intersection center.',mode='placement',labels=['Locate beside the intended crossing','Keep the button close to the curb ramp and outer crosswalk line.'])
 add('4k02','less than 10 feet apart or on the same pole','Closely spaced APS buttons need speech identification','aps','Except for simultaneous WALK to all crossings, buttons less than 10 feet apart or on one pole require the listed speech and tactile features.',mode='close',labels=['Closely spaced devices','Locator tone, vibrotactile WALK and both speech messages identify the correct crossing.'])
 add('4k02','additional accessible pedestrian signal detector','Two-stage clearance needs a median APS actuator','aps','If the timing clears only to a suitable median and APS detectors are used, provide an additional detector in the median.',mode='median',labels=['First stage ends at the refuge','The median actuator serves the next crossing stage.'])
 add('4k03','both audible and vibrotactile walk indications','WALK information uses both sound and vibration','timing','Accessible signals provide audible and vibrotactile WALK indications during the walk interval.',rows=[('Pedestrian display',[('Hand',2,'red'),('WALK',3,'jade'),('Change',3,'yellow')]),('Audible WALK',[('Off',2,'gray'),('On',3,'blue'),('Off',3,'gray')]),('Arrow vibration',[('Off',2,'gray'),('On',3,'jade'),('Off',3,'gray')])])
 add('4k03','first 7 seconds of the walk interval','When a signal rests in WALK','timing','If the signal rests in WALK, the guidance limits the accessible walk indication to its first 7 seconds, with the stated button-recall condition.',rows=[('Visual WALK',[('WALK continues',7,'jade'),('Rest in WALK',7,'jade')]),('Accessible WALK',[('First 7 s',7,'blue'),('Recall condition',7,'cream')])],note='Recall requires enough crossing time remaining; the second segment is schematic, not a seven-second limit.')
 add('4k03','eight to ten ticks per second','Percussive WALK rhythm','wave','The audible tone walk indication repeats eight to ten ticks per second.',waves=[('WALK tone',[(1,1),(0,4)]*9)],dimension='8–10 ticks each second',note='Schematic nine-tick example within the source range; this is different from the slower locator tone.')
 add('4k03','maximum of 5 dBA louder than ambient sound','Accessible sound follows ambient conditions','timing','The guidance limits ordinary audible WALK and locator tones to 5 dBA above ambient, except for requested audible beaconing.',rows=[('Ambient sound',[('Lower ambient',3,'gray'),('Higher ambient',3,'muted')]),('APS level',[('Ambient + ≤5 dBA',3,'blue'),('Ambient + ≤5 dBA',3,'blue')])],axis='Sound-level relationship; not a timing chart',note='Automatic response and the 100 dBA maximum remain governed by the full provision.')
 add('4k03','shall begin with the term','Speech while WALK is not timing begins with WAIT','sequence','If speech is provided while WALK is not timing, it begins with WAIT rather than instructing the pedestrian to cross.',kind='ped',states=[('HAND','WAIT message, if provided'),('WALK','Crossing-specific WALK message')],note='A message reports signal status; it must not claim that crossing is safe or command a person to cross.')
 add('4k04','aligned parallel to the direction of travel','Tactile arrow parallels the crosswalk','aps','The vibrotactile arrow is on the push button and aligned with travel along its associated crosswalk.',mode='contrast',labels=['Direction can be felt and seen','Use high visual contrast and parallel alignment.'])
 add('4k04','duration of 0.15 seconds or less','Locator tone is a short pulse each second','wave','Ordinary locator pulses last no more than 0.15 seconds and repeat at one-second intervals when the audible WALK is inactive.',waves=[('Locator tone',[(1,.15),(0,.85),(1,.15),(0,.85),(1,.15),(0,.85)])],dimension='Each repeat interval = 1 second',note='This figure shows the maximum 0.15-second pulse; the permitted detection-based exception is in the source.')
 add('4k04','audible 6 to 12 feet from the push button','Locator-tone reach','aps','Locator tones should be audible 6 to 12 feet from the button, or to the building line if that is closer.',mode='locator',labels=['Near the waiting pedestrian','Do not project the locator tone across the intersection.'])
 add('4k04','shall be deactivated when the traffic control signal','Locator tone during flashing operation','timing','Locator tones are off during flashing operation, except for systems activated from flashing or dark by a pedestrian call.',rows=[('Operating mode',[('Steady',4,'jade'),('Flashing',4,'yellow')]),('Locator tone',[('Normal locator',4,'blue'),('Off',4,'gray')])],note='The pedestrian-actuated exception is retained in the linked provision.')
 add('4k05','a push button press of less than one second','Short press and extended press','timing','For an extended-press feature, a press under one second calls basic service; a press of at least one second also calls the added features.',rows=[('Short press',[('<1 s',1,'blue'),('Basic timing + APS',6,'jade')]),('Extended press',[('≥1 s',2,'blue'),('Basic + added feature',5,'jade')])],axis='Actuation categories; bar lengths beyond the thresholds are schematic')
 add('4k05','mounted at the far end of the crosswalk','Audible beaconing comes from the far end','aps','Requested audible beaconing uses a far-end loudspeaker 7 to 10 feet above pavement, with the source timing and volume provisions.',mode='beacon',labels=['Far-end cue during crossing','The local button stays at its normal quiet locator level.'])
 add('4k05','only be actuated when the walk interval is not timing','Information message outside WALK','timing','A requested speech information message is actuated only when WALK is not timing and begins with WAIT.',rows=[('Pedestrian',[('Hand',3,'red'),('WALK',2,'jade'),('Change',3,'yellow')]),('Information message',[('May request',3,'blue'),('Not here',2,'gray'),('May request',3,'blue')])],note='Crossing identity and unusual geometry follow WAIT; this is different from the WALK indication.')
 add('4l01','marked crosswalks across uncontrolled approaches','RRFB serves an uncontrolled marked crossing','beacon','An RRFB adds emphasis to the specified crossing warning signs at eligible uncontrolled marked crosswalks.',mode='rrfb',horizontal=True,alternate=True,labels=['Crossing warning, not a traffic signal','Apply the approach-control restrictions and exceptions in 4L.01.'],note='The rapid rectangular unit is distinct from an ordinary circular beacon.')
 add('4l01','not a replacement for the RRFB at the crosswalk itself','An advance RRFB supplements the crossing unit','timing','If an RRFB is used in advance, it supplements the RRFB at the crossing rather than replacing it.',rows=[('Advance unit',[('Active together',5,'yellow')]),('Crosswalk unit',[('Still required',5,'yellow')])],axis='Linked device coverage, not a timing scale')
 add('4l03','shall be normally dark','RRFB: dark, actuated, then off','timing','The RRFB is normally dark and operates following actuation, then ends after the configured duration or pedestrian clearance.',rows=[('Pedestrian demand',[('None',2,'gray'),('Actuation',1,'blue'),('Crossing',4,'pale'),('Cleared',1,'cream')]),('RRFB',[('Dark',2,'ink'),('Flash',1,'yellow'),('Flash',4,'yellow'),('Dark',1,'ink')])])
 add('4l03','each and every time that a pedestrian is detected','A new RRFB actuation restarts the flash period','timing','Every new pedestrian detection immediately initiates the predetermined period, including during an existing flash period.',rows=[('Detection',[('First call',1,'blue'),('No new call',2,'gray'),('New call',1,'blue'),('Crossing',4,'pale')]),('Flash period',[('Initial period',3,'yellow'),('Period restarts',5,'yellow')])])
 add('4l03','simultaneously commence operation','All units for a crossing start and stop together','timing','Crosswalk and advance RRFB units associated with the same crossing simultaneously begin and end operation.',rows=[('Near-side unit',[('Dark',2,'ink'),('Flashing',4,'yellow'),('Dark',2,'ink')]),('Far-side unit',[('Dark',2,'ink'),('Flashing',4,'yellow'),('Dark',2,'ink')]),('Advance unit, if used',[('Dark',2,'ink'),('Flashing',4,'yellow'),('Dark',2,'ink')])])
 add('4l03','800-millisecond flashing sequence','RRFB left-right flash pattern','wave','The prescribed 800-millisecond sequence has alternating flashes, paired flashes and a final dark period.',waves=[('Left',[(1,50),(0,150),(1,50),(0,150),(1,50),(0,50),(1,50),(0,250)]),('Right',[(0,100),(1,50),(0,150),(1,50),(0,50),(1,50),(0,50),(1,50),(0,250)])],dimension='800 milliseconds per sequence',note='75 sequences per minute. Each flash event is 50 milliseconds; the final dark interval is 250 milliseconds.')


 add('4o01','alternates which direction of travel','One-lane facility: alternate the permitted direction','bottleneck','A narrow two-way facility can admit one direction at a time when opposing vehicles cannot pass.',a='GREEN',b='RED',labels=['One direction enters','The opposing approach remains stopped.'])
 add('4o02','adequate to clear the one-lane section','Clear the complete one-lane section before release','bottleneck','Red clearance must be long enough to clear conflicting vehicles from the whole narrow section.',a='RED',b='RED',dimension='Clear the complete narrow section',labels=['Both entrances are held','Release the next direction after conflicting vehicles clear.'])
 add('4o02','prevent conflicting signal indications','Interconnect the two ends of an alternating facility','timing','Adequate interconnection or another means prevents conflicting green indications at opposite ends.',rows=[('End A',[('Green',3,'jade'),('Clearance',2,'red'),('Red',3,'red')]),('End B',[('Red',3,'red'),('Clearance',2,'red'),('Green',3,'jade')])],note='The shared clearance interval separates the opposing releases.')
 add('4o03','signal indications shall flash red','One-lane facility in flashing mode','bottleneck','When this one-lane, two-way control operates in flashing mode, its indications flash red.',a='FLASH RED',b='FLASH RED',dimension='Flashing red at both ends',labels=['Both approaches use flashing red','The narrow opposing-traffic condition still exists.'])
 add('4p02','two-section signal face containing red and green','Two-section ramp-meter face','sequence','A ramp-meter face may use the specified two-section red/green arrangement.',kind='meter',states=[('RED','Stop at the meter'),('GREEN','Release under the posted rule')],note='The permitted vehicles per green come from the accompanying regulatory sign.')
 add('4p02','approximate center of each separately-controlled lane','Independent ramp lanes get centered signal faces','ramp','Where two controlled ramp lanes do not always receive green together, provide one face over each lane’s approximate center.',two=True,state='RED',kind='meter',labels=['Separate release by lane','Each controlled lane has its own centered face.'])
 add('4p02','non-metered HOV bypass lanes','An unmetered ramp bypass remains separate','ramp','A ramp may meter selected lanes while leaving a permitted bypass lane unmetered.',bypass=True,state='RED',kind='meter',labels=['Metered lane holds at red','The separate bypass follows its own lane rules.'])
 add('4p03','flashes when the ramp control signal is in operation','Ramp warning beacon follows meter operation','timing','The RAMP METERED WHEN FLASHING sign’s beacon flashes when the meter is controlling entry.',rows=[('Ramp meter',[('Not operating',3,'gray'),('Controlling entry',5,'jade')]),('Warning beacon',[('Dark',3,'ink'),('Flashing',5,'yellow')])],note='The linked beacon belongs to the advance warning sign, not its legend or border.')
 add('4m01','directs all conflicting traffic to stop','Emergency access holds conflicting traffic','intersection','An emergency-vehicle signal stops conflicting traffic so the authorized emergency vehicle can enter or cross.',mode='left',state='GREEN ARROW',opposing_stop=True,cross_stop=True,labels=['Emergency access is served','All conflicting traffic is stopped.'])
 add('4m03','steady yellow change interval followed by a steady red','Emergency actuation: yellow then red for the street','sequence','At the stated midblock emergency signal, actuation gives the major street a steady yellow change interval followed by red.',states=[('GREEN','Between actuations'),('YELLOW','Emergency call: change'),('RED','Major street stopped')],note='The alternate between-actuation flashing-yellow operation is described in the source.')
 add('4m03','on-site test- run time studies','Emergency red interval follows a tested clearance time','timing','The recommended red duration is based on on-site test runs and should not exceed 1.5 times the emergency vehicle’s conflict-clearance time.',rows=[('Emergency vehicle',[('Entry',1,'blue'),('Clear conflicting path',3,'jade')]),('Major street',[('Red during clearance',4,'red')])],note='Use observed test-run time; no universal emergency interval is supplied here.')
 add('4s01','shall not be included within the border of a sign','Keep the beacon outside the sign border','beacon','Ordinary flashing beacons remain outside sign borders, subject to the stated interchange-exit exception.',mode='warning',horizontal=False,labels=['A separate device outside the sign','The normal guidance is at least 12 inches from the housing to the nearest sign edge.'],note='Do not insert a beacon into an ordinary warning sign’s legend or border.')
 add('4s02','Yellow on one route','Intersection beacon: yellow route, red cross street','intersection','An intersection beacon may show yellow to one route and red to the STOP-controlled remaining approaches.',mode='through',state='FLASH YELLOW',cross_stop=True,labels=['Only the nonconflicting route receives yellow','The red approaches retain their STOP signs.'])
 add('4s04','they shall be alternately flashed','Speed-limit beacon pair alternates','beacon','A Speed Limit Sign Beacon uses flashing yellow; when two or more indications are used, they alternate.',mode='speed',horizontal=True,alternate=True,labels=['Alternating yellow emphasis','The beacon supplements the posted speed limit.'],note='XX stands for the actual posted value; no example speed is prescribed.')
 add('4s05','horizontally-aligned signal indications','Horizontal stop-beacon pair flashes together','beacon','Two horizontally aligned red indications on a Stop Beacon flash simultaneously to avoid resembling railroad warning lights.',mode='stop',horizontal=True,alternate=False,labels=['Both red indications flash together','The STOP sign supplies the stopping requirement.'],note='Horizontal pair: simultaneous flashing.')
 add('4s05','vertically-aligned signal indications','Vertical stop-beacon pair alternates','beacon','Two vertically aligned red indications on a Stop Beacon flash alternately.',mode='stop',horizontal=False,alternate=True,labels=['Top and bottom alternate','The pair supplements the STOP sign.'],note='Vertical pair: alternating flashing.')
 add('4t03','minimum of 15 feet and a maximum of 19 feet','Lane-control face mounting range','lanes','The ordinary lane-control housing is 15 to 19 feet above pavement, with the source’s canopy exception.',states=['GREEN','RED','GREEN'],height='15–19 ft',note='A display sits approximately over the center of the controlled lane.')
 add('4t03','intermediate lane-use control signal faces','Repeat lane-control faces along long or curved sections','lanes','Intermediate faces should keep at least one indication, and preferably two, visible along the controlled roadway.',longitudinal=True,note='Repeated displays identify the lane’s continuing status along the route.')
 add('4t04','allow traffic time to vacate the lane','Reversing a lane includes a vacancy interval','timing','Before admitting opposing traffic, the red-X interval lasts long enough for vehicles to vacate the reversible lane.',rows=[('Direction A',[('Green arrow',3,'jade'),('Red X: vacate',2,'red'),('Red X',3,'red')]),('Direction B',[('Red X',3,'red'),('Red X: wait',2,'red'),('Green arrow',3,'jade')])],note='Determine the vacancy interval for the actual controlled lane and operating conditions.')
 add('4t04','DOWNWARD GREEN ARROW in both directions','Never open the same reversible lane both ways','bottleneck','The same reversible lane must not simultaneously display a downward green arrow to both directions.',a='GREEN',b='GREEN',kind='lane',prohibited=True,dimension='Prohibited simultaneous release',labels=['One shared reversible lane','Green arrows at both opposing ends are prohibited.'])
 add('8a07','upstream point of the minimum track clearance distance','The track-clearance zone has defined endpoints','rail','The upstream gate or stop-line point and the applicable downstream clearance point define the area that must be clear.',zone='track',cars=[880,960],labels=['Minimum track clearance distance','Use the exact endpoint rules, including exit-gate and downstream-intersection conditions.'])
 add('8a07','clear storage distance defines on a lane-by-lane basis','Storage between the tracks and intersection','rail','Clear storage is measured lane by lane from the downstream track-clearance point to the intersection’s stopping point.',zone='storage',cars=[860,960],labels=['Clear storage distance','Only the space beyond the track-clearance area is available for queued vehicles.'])
 add('8d09','Simultaneous preemption is the notification','Simultaneous rail preemption','timing','The highway controller and crossing warning system receive the approaching-train notification at the same time.',rows=[('Highway preemption',[('Normal',2,'gray'),('Preemption starts',6,'blue')]),('Crossing warning',[('Normal',2,'gray'),('Warning starts',6,'red')])],note='The required transfer, queue-clearance and separation times still need to fit the available warning time.')
 add('8d09','Advance preemption is the notification','Advance rail preemption','timing','The approaching-train notification reaches the highway controller before the crossing warning system activates.',rows=[('Highway preemption',[('Normal',2,'gray'),('Advance request',2,'blue'),('Preemption active',4,'blue')]),('Crossing warning',[('Normal',4,'gray'),('Warning active',4,'red')])],note='The amount of advance time follows the system design; the schematic does not prescribe a duration.')
 add('8d09','right-of-way transfer time, queue clearance time, and separation time','Three components of maximum preemption time','timing','Maximum preemption time includes right-of-way transfer, queue clearance and separation before the train arrives.',rows=[('Preemption time',[('Transfer',2,'yellow'),('Queue clearance',3,'jade'),('Separation',2,'blue')]),('Track condition',[('Traffic clearing',2,'gray'),('Vehicles leave',3,'pale'),('Clear for rail',2,'cream')])],note='All three components are checked against the crossing warning system’s actual operation.')
 add('8d09','queue detection and queue cutter signals','Queues can matter beyond the 200-foot screening distance','rail','For farther signals, the guidance still considers queues, detection and other measures where a queue could extend into the track-clearance area.',zone='detector',cars=[740,830,920],train=False,labels=['Downstream queue detection','Distance alone does not resolve the risk of a queue reaching the tracks.'])
 add('8d09','a protected left-turn movement should be provided','Clear an obstructed downstream left turn','rail','Where a delayed downstream left turn could trap vehicles on the tracks, the source recommends a protected left turn during track clearance.',zone='clear',cars=[560,800],left_turn=True,train=True,labels=['Downstream left turn can hold the queue','The clearance phase may need to serve that turn.'])
 add('8d09','fully lowered','Track-clearance green holds until the entry gate is down','timing','With the stated gate and downstream-green arrangement, track-clearance green does not end until the access gate is fully lowered.',rows=[('Entry gate',[('Descending',3,'yellow'),('Fully down',4,'red')]),('Track-clearance green',[('Hold green',3,'jade'),('May terminate',4,'cream')])],note='The full gate-down and preemption-variability provisions govern the implementation.')
 add('8d09','immediate re-service of successive requests','A second train call can restart track clearance','timing','The controller should support immediate re-service of successive rail preemption requests, including during an incomplete sequence.',rows=[('Rail demand',[('Call',2,'blue'),('Cancelled',1,'gray'),('New call',1,'blue'),('Held',3,'blue')]),('Highway response',[('Clearance',2,'jade'),('Transition',1,'cream'),('Re-service',4,'jade')])],note='The request can return the controller to the start of track clearance when appropriate.')
 add('8d09','de-energize the interconnection','Rail preemption interconnection uses fail-safe logic','timing','The approaching train de-energizes the supervised circuit or sends a fail-safe message that activates highway preemption.',rows=[('Circuit state',[('Normal energized',3,'blue'),('De-energized / message',4,'red')]),('Highway controller',[('Normal sequence',3,'gray'),('Preemption active',4,'jade')])],note='The supervised or permitted double-break design is a system requirement, not a simple unsupervised contact.')
 add('8d07','at least 20 seconds before the arrival','Rail warning precedes train arrival','timing','The general requirement is at least 20 seconds of flashing-light operation before rail arrival, subject to the expressly limited low-speed attended exception.',rows=[('Flashing lights',[('Warning active: ≥20 s',5,'red'),('Train arrives',1,'ink')]),('Grade crossing',[('Keep crossing clear',5,'cream'),('Rail occupies crossing',1,'blue')])],axis='The labeled minimum is a source requirement; remaining diagram lengths are schematic')
 add('8d07','station stops and switching operations','Account for station stops and switching in detection','timing','Special control features should prevent excessive warning activation from trains stopped or switching in the approach circuits.',rows=[('Rail activity',[('Approach',2,'blue'),('Station stop / switching',3,'gray'),('Approach resumes',2,'blue')]),('Control review',[('Detect arrival',2,'jade'),('Avoid excessive activation',3,'cream'),('Maintain needed warning',2,'red')])],axis='Engineering control objective; this chart does not prescribe when warning lights may turn off')
 add('8d14','do not conflict with LRT movements','Nonconflicting traffic may operate during an LRT phase','rail','The source permits indications for movements that do not conflict with the active light-rail movement.',zone='parallel',cars=[],train=True,labels=['LRT crossing is occupied','Only movements without an LRT conflict can be released.'])
 add('8d14','shall display a steady red indication','Hold turns toward approaching light rail','rail','Separate turn faces controlling movements toward the crossing display steady red during the approach or passage of LRT.',zone='turn',cars=[960],train=True,labels=['The turn leads toward the track','Hold that turn while LRT approaches or passes.'])
 add('4u01','height of ¾ inch','In-roadway warning-light projection','elevation','The guidance limits an in-roadway warning light to three-quarters of an inch above the roadway surface.',mode='roadlight',labels=['Low-profile roadway device','The detail exaggerates height for legibility; it is not a scaled product drawing.'])
 add('4u02','along both sides of the crosswalk','In-roadway lights outline the marked crossing','inroad','The general arrangement places lights along both sides of an eligible marked crosswalk, facing approaching traffic.',labels=['Light rows outside the crossing lines','The source specifies lane-count minima, positions and the one-way / median exceptions.'])
 add('4r01','shall not be used at toll plazas to indicate','Toll-lane status does not use circular traffic signals','lanes','Circular red/green traffic-signal indications are not used to communicate whether a toll lane is open or closed.',states=['GREEN','RED','GREEN'],circular=True,canopy=True,note='Use the specified lane-control indications for lane availability.')
 add('4r02','above the center of each toll plaza lane','Toll lanes use centered lane-control displays','lanes','Where toll lanes sometimes close, a lane-use control display above each lane communicates its open or closed status.',states=['GREEN','RED','GREEN'],canopy=True,note='A canopy-mounted display also follows the canopy-clearance exception.')

 # RECIPES_INSERT
 # Additional sign placement and school-control clauses without source figures.
 add('2a08','all word messages shall be aligned horizontally','Word messages follow a horizontal reading path','signs_typography','Except for the stated exceptions, sign words read horizontally from left to right.',mode='horizontal',labels=['A single horizontal reading direction','Lettering here is schematic; use the Standard Alphabets for actual signs.'])
 add('2a08','nominal loop height of the lower-case letters shall be','Mixed-case names: the nominal loop-height ratio','signs_typography','Outside the Chapter 2E exception, the lower-case nominal loop height is three-quarters of the initial upper-case height.',mode='case',labels=['H is the initial upper-case letter height','The geometric example illustrates the ratio, not a fabrication alphabet.'])
 add('2a08','shall not be stretched, compressed, warped','Preserve the standard letter form','signs_typography','Standard Alphabet letter forms are not stretched, compressed, warped, or otherwise manipulated to fit a sign.',mode='stretch',labels=['Changing width distorts the letter form','Use the permitted layout methods instead of horizontal scaling.'])
 add('2a08','1 inch of letter height per 30 feet','Letter height and legibility distance','sign_optics','The guidance uses at least one inch of letter height per 30 feet of required legibility distance.',mode='legibility',labels=['A minimum design ratio, not a promise of visibility','Actual sign design and the approaching driver still affect legibility.'])
 add('2a08','1.5 times the height of an individual numeral','A fraction has its own measured overall height','signs_typography','The diagonal numerator, denominator, and solidus produce an overall fraction height of 1.5 times an individual numeral height.',mode='fraction',labels=['Measure the complete fraction from top to bottom','The numerator and denominator each have height H.'])
 add('2a09','mirror images of these symbols may be used','Mirror a symbol when it clarifies movement','signs_typography','A mirror image of a standard symbol may be used when the reverse orientation better communicates the direction of movement.',mode='mirror',labels=['The movement direction can justify a mirrored symbol','Preserve the recognizable standard symbol design.'])
 add('2a10','A dark border on a light background','Light and dark sign borders meet the edge differently','signs_typography','Guidance sets a dark border in from a light sign edge, while a light border extends to the edge of a dark sign.',mode='border',labels=['The border reinforces the sign shape','Use the source dimensions and the applicable standard sign layout.'])
 add('2a12','maximum pitch of 20 millimeters','LED legend detail: pitch and diameter','sign_leds','LEDs used for a legend or symbol have a maximum 20-millimeter pitch and maximum one-quarter-inch diameter.',mode='pitch',labels=['Keep the points within the legend or symbol stroke','This enlarged detail separates LED pitch from individual LED diameter.'])
 add('2a12','all LED units shall flash simultaneously','Sign LEDs flash as one outline','wave','When sign LEDs flash, all units flash simultaneously at a steady 50 to 60 times per minute; chasing patterns are prohibited.',waves=[('Top edge',[(1,1),(0,1)]*3),('Side edges',[(1,1),(0,1)]*3),('Bottom edge',[(1,1),(0,1)]*3)],dimension='50–60 flashes per minute; all edges synchronized',note='The ON fraction is schematic here; this provision establishes synchronization and repetition rate.')
 add('2a12','flashing LED units shall operate continuously','STOP and YIELD LEDs are continuously operating','timing','When flashing LEDs are used in STOP or YIELD signs, they operate continuously and are not actuated by an arriving user.',rows=[('Traffic present',[('No arrival',3,'gray'),('Arrival',2,'blue'),('After arrival',3,'gray')]),('Sign LED flash',[('Operating',3,'jade'),('Operating',2,'jade'),('Operating',3,'jade')])],axis='Continuous operation across demand conditions; not a flash-duty diagram')
 add('2a12','at least one LED unit shall be placed along each edge','LEDs preserve every corner and edge of the sign','sign_leds','An edge-enhanced sign includes an LED at every corner and at least one on each edge, with approximately equal spacing along each side.',mode='outline',labels=['Each corner and each side remain recognizable','The geometric pattern shows the minimum outline principle.'])
 add('2a12','capability to be dimmed automatically','Automatic LED dimming preserves the legend','sign_leds','Sign LEDs must be capable of automatic dimming so their brightness does not reduce visibility of the sign legend.',mode='dimming',labels=['Ambient-light or timing control can adjust LED output','No universal brightness value is implied by these symbolic dot sizes.'])
 add('2a14','some degree of lane-use control is desirable','Overhead signs connect guidance to approach lanes','sign_support','Overhead signs are recommended where lane-use guidance is desirable or roadside space is unavailable, as well as on freeways and expressways.',mode='overhead',labels=['Place the message over the movement it explains','Generic lane labels illustrate the relationship, not a standard sign face.'])
 add('2a14','Over-crossing structures may be used to support overhead signs','An overcrossing can carry the sign','sign_support','The source permits using an overcrossing to support overhead signs where the structure provides a suitable viewing position.',mode='bridge',labels=['The existing crossing structure can provide the support','Structural design and sign visibility remain project-specific.'])
 add('2a17','direction of approaching traffic rather than by the roadway edge','Aim a curve-side sign toward approaching traffic','sign_orientation','On a curve, the approach direction determines the sign orientation rather than the road edge at the sign itself.',mode='curve',labels=['Use the approaching driver’s view','The road-edge tangent at the sign can point in a different direction.'])
 add('2a17','sign faces may be tilted forward or back','A grade can justify tilting the sign face','sign_orientation','On a grade, the sign face may tilt forward or backward from vertical to improve its viewing angle.',mode='grade',labels=['Tilt follows the viewing geometry on the grade','This schematic does not prescribe a universal installation angle.'])
 add('2a17','30 feet or more from the pavement edge','A sign far from the road turns toward the approach','sign_orientation','The guidance turns a sign toward the road when it is 30 feet or more from the pavement edge.',mode='far',labels=['Large lateral separation changes the viewing angle','The dimension identifies the source condition, not a preferred setback.'])
 add('2a18','not to obscure the shape of the sign','Solar equipment leaves the sign outline visible','sign_support','Equipment on a sign support, including solar panels, must preserve sign-shape visibility and the installation’s crashworthy performance.',mode='solar',labels=['Keep the distinctive sign shape unobscured','Crashworthiness covers the entire mounted assembly, including equipment.'])
 add('2a20','adequate spacing between installations','Sign spacing lets drivers process successive messages','sign_road_sequence','Sign clutter occurs when installations do not leave enough spacing for orderly processing of their messages.',mode='clutter',labels=['Review the existing sequence when adding a sign','Spacing and message load are evaluated together; no universal spacing is shown.'])
 add('2a21','shall be retroreflective or illuminated','Retroreflection returns headlamp light toward the driver','sign_optics','Unless a specific exception applies, regulatory, warning, guide signs, and object markers are retroreflective or illuminated for nighttime recognition.',mode='retro',labels=['Incoming headlamp light and returned light are separate paths','Maintain the required shape and similar color in daytime and nighttime viewing.'])
 add('2a21','shall not be considered to be satisfied by street or highway lighting','Road lighting does not satisfy sign illumination','sign_optics','Street or highway lighting by itself does not satisfy the source requirement for sign illumination.',mode='streetlight',labels=['Lighting the pavement and lighting the sign are different tasks','A sign can meet the requirement by suitable retroreflection or illumination.'])
 add('2b06','YIELD or STOP signs shall not be used for speed control','STOP and YIELD control right of way, not speed','control_plan','STOP and YIELD signs are not used as speed-control devices; their role is to assign right of way.',mode='speed',labels=['Do not add a stop simply to interrupt a straight route','Choose appropriate speed-management treatments for a speed problem.'])
 add('2b06','channelized turn lane is separated from the adjacent travel lanes','A separated unsignalized turn can use its own control','control_plan','The stated exception permits STOP or YIELD control for an island-separated turn lane that is not itself signal controlled.',mode='channel',labels=['The island separates the turn from signal-controlled lanes','The exception applies to the turn lane’s actual control, not every channelized turn.'])
 add('2b06','shall not be installed on different approaches to the same unsignalized intersection','Do not mix STOP and YIELD on conflicting approaches','control_plan','STOP and YIELD signs are not mixed on conflicting or opposing approaches of one unsignalized intersection, apart from the stated exceptions.',mode='mixed',labels=['Conflicting or opposing approaches receive consistent control','The limited exceptions remain in the linked provision.'])
 add('2b06','upon restoration of power is a flashing red signal indication','A temporary outage STOP needs a controlled return','sequence','A manually placed outage STOP requires restoration first to flashing red and removal of the sign before normal stop-and-go signal operation resumes.',states=[('DARK','Outage: portable STOP'),('FLASH RED','Power restored: flash red'),('RED','Remove STOP; restore cycle'),('GREEN','Normal operation resumes')],note='Apply the required signal-transition clearance; the diagram does not set a transition duration.')
 add('2b07','established pedestrian crossing activity or school walking routes','Crossing activity helps identify the minor approach','control_plan','When otherwise comparable roads intersect, guidance considers controlling the direction that conflicts most with established walking routes.',mode='minor',labels=['Pedestrian activity is part of the control decision','This is one source factor, not an automatic warrant for the illustrated stop.'])
 add('2b11','requires road users to stop in order to adequately observe','A stop can create a usable observation position','control_plan','Restricted visibility that requires stopping to observe through traffic is a condition for considering minor-road stop control.',mode='sight',labels=['Check the view from the actual stopped position','The source calls for engineering judgment; no sight-distance value is invented.'])
 add('2b14','after stopping, cannot see conflicting traffic','All-way control can address a view still blocked after stopping','control_plan','An engineering study may support all-way stop control when the stopped minor-road driver still cannot see enough to turn or cross the uncontrolled major road.',mode='allway',labels=['The stopped position alone does not resolve the sight restriction','The source identifies a study-based option, not an automatic installation rule.'])
 add('2b44','all traffic on the approach to the intersection must turn','An ALL TRAFFIC instruction applies to the approach','control_plan','The ALL TRAFFIC sign may communicate an approach-wide turn when other stated signs do not adequately convey the permitted direction.',mode='turnall',labels=['Every lane on this approach makes the indicated turn','The sign is not a substitute for Keep Right or Keep Left.'])
 add('2c04','detection, recognition, decision, and reaction','A warning sign needs distance for perception and response','sign_road_sequence','Warning placement gives road users time to detect the sign, recognize it, decide, and respond to the condition.',mode='warning',labels=['The response must fit before the condition','Use the source placement table with engineering judgment and actual visibility.'])
 add('2c71','sloped down at an angle of 45 degrees toward the side','Type 3 stripes slope down toward the passing side','object_marker','For a one-side passage, the alternating Type 3 stripes slope down at 45 degrees toward the side on which traffic passes.',mode='right',labels=['The enlarged marker slopes down toward the right','The adjacent plan shows a route to the obstruction’s right.'])
 add('2c71','shall form chevrons that point upwards','An obstruction passable on either side uses upward chevrons','object_marker','Where traffic may pass on either side, the Type 3 marker stripes form upward-pointing chevrons.',mode='both',labels=['Both paths remain available around the obstruction','The chevron apex points upward on the marker face.'])
 add('2c72','installed in line with the closest edge of the obstruction','Align the marker with the near edge of the obstruction','object_marker','For an adjacent-road obstruction, guidance aligns the marker edge nearest the road user with the nearest edge of the obstruction.',mode='edge',labels=['The marker does not suggest more lateral clearance than exists','Type 2 or Type 3 applies here; Type 1 and Type 4 do not.'])
 add('2c72','directly affixed, without a substrate','A terminal marker conforms to the terminal face','object_marker','At a guardrail or crash-cushion approach end, the marker should resemble Type 3 and be affixed directly without a separate substrate.',mode='terminal',labels=['Mark the approach face that the driver encounters','The marker generally follows the size and shape of that face.'])
 add('2c73','minimum mounting height','End-of-road Type 4 marker mounting height','object_marker','The bottom of an end-of-road Type 4 marker is at least four feet above the elevation of the near edge of the traveled way.',mode='end',labels=['Measure to the bottom of the marker','Use the near traveled-way elevation as the vertical reference.'])
 add('2d06','no more than three lines of destinations','Keep conventional-road destination legends compact','guide_layout','Guidance generally limits a conventional-road guide sign to three destination lines, with action or distance information added as appropriate.',mode='destinations',labels=['Count place, route, street, and cardinal-direction destination lines','Generic names illustrate the count; the arrow conveys the action.'])
 add('2d31','shall not be placed where there is an intersection between it','No intervening intersection after an advance-turn assembly','sign_road_sequence','An assembly using an Advance Turn Arrow plaque is not placed with another intersection between it and the designated turn.',mode='advance',labels=['The indicated turn must be the next relevant intersection','Allow space beyond a preceding intersection that could be mistaken for the turn.'])
 add('2d33','25 to 200 feet beyond the far shoulder or curb line','Confirm the route beyond the intersected road','sign_road_sequence','Guidance locates a confirming route assembly 25 to 200 feet beyond the far shoulder or curb of the intersected highway.',mode='confirm',labels=['Measure beyond the far edge of the crossing road','The confirming assembly identifies the route after the decision.'])
 add('2e13','Interline spacing of upper-case letters','Guide-sign spaces are related to letter height','guide_layout','Guidance relates interline spacing to three-quarters of adjacent upper-case heights and the edge margins to the adjacent or largest letter height.',mode='spacing',labels=['H refers to the applicable upper-case letter height','This proportion diagram does not replace Standard Highway Signs layout details.'])
 add('2e15','to a total of three in the display','Limit destinations across a shared overhead display','guide_layout','For two or three guide signs on the same supports, guidance limits destinations or street names to one per sign or three in the display.',mode='multisigns',labels=['Consider the combined display, not each panel in isolation','The generic three-panel example shows one destination per panel.'])
 add('2e20','minimum lateral offset outside the usable roadway shoulder','Freeway-sign offset starts outside the usable shoulder','sign_support','Unless shielded by a rigid barrier, the minimum lateral offset is six feet outside the usable shoulder; guidance also addresses distance from the nearest lane.',mode='offset',labels=['The six-foot shoulder clearance is a standard','Ten feet from the nearest lane is guidance where practicable; clear-zone provisions also apply.'])
 add('2e20','median is 12 feet or less in width','A narrow median can favor a full-span sign support','sign_support','Where an expressway median is twelve feet or less, guidance calls for considering a span across both roadways without a center support.',mode='median',labels=['The narrow median changes the support arrangement','The source asks for consideration; the schematic is not a structural design.'])
 add('2e20','shall not be installed in gores','Keep non-crashworthy overhead supports out of unshielded gores','sign_support','Butterfly and other non-crashworthy overhead supports are prohibited in gores or other unshielded clear-zone locations.',mode='gore',labels=['The gore is not an available unprotected foundation location','Place or protect the complete support under the applicable roadside criteria.'])
 add('2l03','visible from ½ mile','CMS visibility and message legibility are different distances','cms_display','For speed limits of 55 mph or higher, guidance calls for half-mile visibility and message legibility of at least 800 feet by day and 600 feet at night.',mode='distance',labels=['Seeing the device occurs before reading its message','Adverse conditions call for less information and consideration of one phase.'])
 add('2l05','Each phase shall be understood by itself','Two CMS phases each make sense on their own','cms_display','A CMS message has no more than two phases, each understandable alone; the message keeps its meaning regardless of reading order.',mode='phases',labels=['Each illustrative phase names the condition and useful instruction','The example is a layout explanation, not a prescribed incident message.'])
 add('2l05','only one sign shall display a sequential message','Only one visible CMS sequences at a time','sign_road_sequence','When more than one CMS is visible, only one displays a sequential message at a time, apart from the stated booth-lane exception.',mode='cmsmultiple',labels=['Two visible devices create one combined reading task','Static information can remain on the other visible sign.'])
 add('2l08','sufficiently upstream of major diversion decision points','Place a diversion message before the lane-choice decision','sign_road_sequence','A permanent CMS should precede a major diversion point by enough distance for road users to change lanes toward the selected destination.',mode='diversion',labels=['The message precedes the lane-choice maneuver','Avoid already demanding merge, weave, and guide-sign locations.'])
 add('7b07','blocking pedestrians’ views, and drivers’ views of pedestrians','School parking controls preserve the crossing sight line','school_control','School parking and stopping signs may prevent parked or waiting vehicles from blocking the mutual view between pedestrians and drivers.',mode='sight',labels=['The waiting vehicle can hide a smaller child','Use the actual school traffic plan and local curb regulations.'])
 add('7d02','all vehicular traffic must stop','The crossing guard creates a stopped-traffic gap','school_control','At an opportune time, the adult crossing guard stands in the roadway with a STOP paddle to indicate that pedestrians are about to use or are using the crossing.',mode='guard',labels=['Both approaching vehicle directions stop for the crossing','The guard creates a sufficient gap rather than directing traffic as an officer.'])
 add('7d02','both sides shall be a STOP face','A school crossing paddle says STOP on both sides','school_control','The adult crossing guard’s paddle follows the referenced paddle provisions except that both faces display STOP.',mode='paddle',labels=['Both approaching directions see a STOP face','During darkness the paddle is retroreflective or illuminated.'])
 return RECIPES

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--limit',type=int);args=ap.parse_args();OUT.mkdir(parents=True,exist_ok=True);(OUT/'thumbs').mkdir(exist_ok=True);ART.mkdir(parents=True,exist_ok=True)
 specs=recipes();chosen=specs[:args.limit] if args.limit else specs;rows=[];signatures=set()
 for r in chosen:
  # A distinct drawing mechanism is required independently of labels and titles.
  signature=json.dumps({k:v for k,v in r.items() if k not in ('id','title','description','source_placements','edition','agency','section','labels','note','axis')},sort_keys=True)
  if signature in signatures:raise AssertionError(('Duplicate visual mechanism',r['id']))
  signatures.add(signature);im=render(r);filename=r['id']+'.webp';im.save(OUT/filename,'WEBP',quality=88,method=5);thumb=im.copy();thumb.thumbnail((480,480));thumb.save(OUT/'thumbs'/filename,'WEBP',quality=84,method=5)
  topics=['signals'];
  if r['section'].startswith('2'):topics=['street-name-and-guide-signs']
  if r['section'].startswith('2b'):topics+=['striping-intersections']
  if r['section'].startswith('7'):topics=['school-zones','crosswalks']
  if r['section'].startswith(('4h','4a05')):topics+=['bikeways']
  if r['section'].startswith(('4k','4i','4a06')):topics+=['accessibility','crosswalks']
  if r['section'].startswith('8'):topics+=['rail-crossings']
  category='Signs and school control' if r['section'].startswith(('2','7')) else 'Signal operation'
  view='plan' if r['type'] in ('intersection','rail','bottleneck','ramp','aps','inroad','control_plan','sign_road_sequence','school_control') and r.get('mode')!='paddle' else 'detail'
  rows.append(dict(id=r['id'],title=r['title'],description=r['description'],alt=r['description'],category=category,view=view,src='/illustrations/guidance-signals/'+filename,thumb='/illustrations/guidance-signals/thumbs/'+filename,width=W,height=H,topics=topics,keywords=[r['section'],r['title']],related=[p['page']+'#'+p['anchor'] for p in r['source_placements']],source_urls=['https://dot.ca.gov/programs/safety-programs/camutcd' if r['agency']=='ca-mutcd' else 'https://mutcd.fhwa.dot.gov/kno_11th_Edition.htm'],concept=True,source_placements=r['source_placements']))
 (ROOT/'data/illustrations/guidance-signals.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
 for off in range(0,len(rows),20):
  sheet=Image.new('RGB',(1920,5*330+65),P['cream']);d=ImageDraw.Draw(sheet);text(d,20,20,f'Signals and signing: explanatory diagrams {off+1}–{min(off+20,len(rows))}',26,'ink',True)
  for i,row in enumerate(rows[off:off+20]):
   x=i%4*480;y=65+i//4*330;im=Image.open(ROOT/'public'/row['src'].lstrip('/'));im.thumbnail((472,315));sheet.paste(im,(x+4,y))
  sheet.save(ART/f'guidance-signals-contact-{off//20+1:02d}.jpg',quality=91)
 print(json.dumps({'count':len(rows),'unique_visual_mechanisms':len(signatures),'placements':sum(len(r['source_placements']) for r in rows)}))
if __name__=='__main__':main()
