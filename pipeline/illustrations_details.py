#!/usr/bin/env python3
"""Original explanatory Street Design Studio artwork using the supplied F&P assets.
All geometries are educational concepts. Labels are intentionally not design minima.
Run with the primary runtime Python. No network or external packages beyond Pillow.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, math, re, hashlib, argparse
from functools import lru_cache
ROOT=Path(__file__).resolve().parents[1]
AS=ROOT/'data/illustrations/source-assets'
OUT=ROOT/'public/illustrations/details'
THUMB=OUT/'thumbs'
ART=ROOT/'artifacts/illustrations'
W,H=1600,1000
C={'paper':'#FCFBF7','ink':'#183A45','muted':'#557078','green':'#167A63','jade':'#42A486','mint':'#DCEDE3','blue':'#418AB3','bluepale':'#DFEDF3','road':'#D8DCDA','darkroad':'#AAB4B4','walk':'#EBE7DC','sand':'#D9C69E','yellow':'#E7B645','orange':'#DE8655','line':'#B9C5C3','red':'#B6534B','white':'#FFFFFF','gray':'#F0F2EE'}
URL={
 'walk':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/sidewalks/sidewalk-zones/',
 'bike':'https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/protected-bike-lanes/designing-protected-bike-lanes/',
 'separate':'https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/protected-bike-lanes/separating-protected-bike-lanes/',
 'curb':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/curb-extensions/',
 'refuge':'https://nacto.org/publication/urban-street-design-guide/intersection-design-elements/crosswalks-and-crossings/pedestrian-safety-islands/',
 'board':'https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/transit-stops/boarding-islands/',
 'stop':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/transit-streets/bus-stops/',
 'cross':'https://nacto.org/publication/urban-street-design-guide/intersection-design-elements/crosswalks-and-crossings/crosswalks/',
 'hump':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-hump/',
 'table':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-table/',
 'cushion':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/vertical-speed-control-elements/speed-cushion/',
 'lane':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/lane-width/',
 'signal':'https://nacto.org/publication/urban-bikeway-design-guide/designing-safe-intersections/design-strategies-for-signalized-intersections/',
 'parking':'https://nacto.org/publication/urban-bikeway-design-guide/maintenance-and-operations/bike-and-scooter-parking/',
 'visibility':'https://nacto.org/publication/urban-street-design-guide/intersection-design-elements/visibility-sight-distance/',
 'drain':'https://nacto.org/publication/urban-street-design-guide/street-design-elements/stormwater-management/bioswales/',
}
CAT={'walk':'Walking and accessibility','bike':'Bikeways','curb':'Curb and parking','transit':'Transit','cross':'Intersections and crossings','calm':'Traffic calming','operations':'Markings and operations','context':'Street context'}
FP={p.stem.split('_')[0]:p for p in (AS/'fp').glob('**/*.png')}
@lru_cache(maxsize=300)
def font(n,b=False):return ImageFont.truetype(str(AS/'fonts'/('AlbertSans-SemiBold.ttf' if b else 'AlbertSans-Regular.ttf')),n)
@lru_cache(maxsize=500)
def rawasset(key,view='front34'):
 p=FP.get(key) if key.startswith('FP-') else AS/'multiview'/f'{key}__{view}.png'
 if not p or not p.exists():raise FileNotFoundError(str(p))
 a=Image.open(p).convert('RGBA');bb=a.getbbox();return a.crop(bb) if bb else a

def wrap(s,ft,width):
 lines=[]
 for para in s.split('\n'):
  out=''
  for word in para.split():
   test=(out+' '+word).strip()
   if ft.getlength(test)>width and out:lines.append(out);out=word
   else:out=test
  lines.append(out)
 return lines

class Canvas:
 def __init__(self,r):
  self.r=r;self.im=Image.new('RGB',(W,H),C['paper']);self.d=ImageDraw.Draw(self.im);self.bounds=[];self.uses=[];self.asset_boxes=[]
  self.text(64,41,'STREET DESIGN STUDIO  /  '+('AXONOMETRIC STUDY' if r['view']=='axonometric' else 'DESIGN DETAIL'),19,C['green'],True,width=1450)
  sz=50
  while font(sz,True).getlength(r['title'])>1450:sz-=1
  self.text(64,79,r['title'],sz,C['ink'],True,width=1460)
  self.text(66,146,r['description'],25,C['muted'],False,width=1450,maxlines=2)
  self.d.line((1170,246,1170,869),fill=C['line'],width=2)
  self.text(1210,246,'WHAT TO NOTICE',18,C['green'],True,width=320)
  yy=293
  for k,(a,b) in enumerate(r['notes']):
   self.d.ellipse((1210,yy,1242,yy+32),fill=C['green'])
   self.text(1226,yy+3,str(k+1),20,C['white'],True,anchor='mt')
   self.text(1258,yy-1,a,23,C['ink'],True,width=278,maxlines=2)
   self.text(1258,yy+63,b,21,C['muted'],False,width=278,maxlines=3)
   yy+=180
  self.d.line((64,936,1536,936),fill=C['line'],width=1)
  self.text(64,954,'CONCEPT EXAMPLE  •  Geometry and placements are illustrative.',18,C['muted'],width=1050)
  self.text(1536,954,r['family_label'],18,C['green'],True,anchor='rt')
 def text(self,x,y,s,n=25,col=None,b=False,width=None,maxlines=None,anchor='lt'):
  ft=font(n,b); lines=wrap(str(s),ft,width) if width else str(s).split('\n')
  if maxlines and len(lines)>maxlines:
   if n<=15:raise ValueError(f'text too long {s}')
   return self.text(x,y,s,n-1,col,b,width,maxlines,anchor)
  yy=y
  for a in lines:
   bbox=self.d.textbbox((x,yy),a,font=ft,anchor=anchor)
   self.bounds.append((s,bbox))
   self.d.text((x,yy),a,font=ft,fill=col or C['ink'],anchor=anchor)
   yy+=round(n*1.28)
  return yy
 def label(self,x,y,s,n=23,col=None):return self.text(x,y,s,n,col or C['ink'],True,width=1000 if len(s)>32 else 300,anchor='mt')
 def rect(self,box,fill,outline=None,r=0,width=2):
  if r:self.d.rounded_rectangle(box,radius=r,fill=fill,outline=outline,width=width)
  else:self.d.rectangle(box,fill=fill,outline=outline,width=width)
 def line(self,p,fill=None,width=3):self.d.line(p,fill=fill or C['ink'],width=width)
 def arrow(self,a,b,col=None,width=5,double=False):
  col=col or C['blue'];self.line([a,b],col,width)
  ang=math.atan2(b[1]-a[1],b[0]-a[0]);l=17
  def head(pt,ang):self.d.polygon([pt,(pt[0]-l*math.cos(ang-.5),pt[1]-l*math.sin(ang-.5)),(pt[0]-l*math.cos(ang+.5),pt[1]-l*math.sin(ang+.5))],fill=col)
  head(b,ang)
  if double:head(a,ang+math.pi)
 def dash(self,a,b,col=None,width=3,dash=15,gap=12):
  dx,dy=b[0]-a[0],b[1]-a[1];dist=math.hypot(dx,dy)
  if not dist:return
  for st in range(0,int(dist),dash+gap):
   en=min(st+dash,dist);self.line([(a[0]+dx*st/dist,a[1]+dy*st/dist),(a[0]+dx*en/dist,a[1]+dy*en/dist)],col or C['line'],width)
 def dim(self,x1,x2,y,s,col=None):
  col=col or C['ink'];self.line((x1,y-12,x1,y+12),col,2);self.line((x2,y-12,x2,y+12),col,2);self.arrow((x1,y),(x2,y),col,2,True)
  tw=font(23,True).getlength(s)+26;self.rect(((x1+x2-tw)/2,y-16,(x1+x2+tw)/2,y+18),C['paper']);self.label((x1+x2)/2,y-14,s,23,col)
 def dot(self,x,y,n):
  self.d.ellipse((x-20,y-20,x+20,y+20),fill=C['green'],outline=C['white'],width=3);self.text(x,y-13,str(n),23,C['white'],True,anchor='mt')
 def asset(self,key,x,y,h=None,w=None,view='front34',flip=False,rotate=0):
  a=rawasset(key,view).copy()
  if rotate:a=a.rotate(rotate,expand=True)
  if h: ww=round(a.width*h/a.height);hh=round(h)
  else:ww=round(w);hh=round(a.height*w/a.width)
  a=a.resize((ww,hh),Image.Resampling.LANCZOS)
  if flip:a=a.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
  self.im.paste(a,(round(x-ww/2),round(y-hh)),a);self.uses.append(key);self.asset_boxes.append((key,(x-ww/2,y-hh,x+ww/2,y)))
  return (x-ww/2,y-hh,x+ww/2,y)
 def pill(self,x,y,s,color=None):
  color=color or C['green'];ww=font(21,True).getlength(s)+28
  self.rect((x-ww/2,y,x+ww/2,y+39),C['white'],C['line'],r=9,width=1);self.text(x,y+6,s,21,color,True,anchor='mt')
 def save(self):
  bad=[(s,b) for s,b in self.bounds if b[0]<20 or b[1]<15 or b[2]>1580 or b[3]>989]
  if bad:raise ValueError(f'Out of image text in {self.r["id"]}: {bad}')
  self.im.save(OUT/(self.r['id']+'.webp'),'WEBP',quality=86,method=6)
  self.im.resize((480,300),Image.Resampling.LANCZOS).save(THUMB/(self.r['id']+'.webp'),'WEBP',quality=81,method=6)
  return {'text_boxes':len(self.bounds),'assets':sorted(set(self.uses)),'asset_bounds_issues':[(k,b) for k,b in self.asset_boxes if b[0]<45 or b[1]<215 or b[2]>1150 or b[3]>905]}

REC=[]
def family(key,label,cat,topic,source,view,items):
 for i,it in enumerate(items):
  title,desc,notes,param=it
  slug=re.sub(r'[^a-z0-9]+','-',title.lower()).strip('-')
  REC.append(dict(id='detail-'+slug,title=title,description=desc,alt=title+'. '+desc,category=CAT[cat],view=view,src='/illustrations/details/detail-'+slug+'.webp',thumb='/illustrations/details/thumbs/detail-'+slug+'.webp',width=W,height=H,topics=[topic],keywords=[label.lower(),*param.get('keywords',[])],related=['/topics/'+topic+'/'],source_urls=[URL[source]],concept=True,family=key,family_label=label,notes=notes,variant=i,params=param))

def n(a,b,c,d,e,f):return [(a,b),(c,d),(e,f)]

# Eight axonometric families: actual scene content changes for every view.
family('axo-separation','Bikeway separation','bike','bikeways','separate','axonometric',[
('Delineators keep the bike path legible','A flexible-post buffer makes the edge visible while keeping the riding space continuous.',n('Visible edge','Place vertical elements within the buffer.','Clear riding line','Keep posts outside the usable path.','Regular attention','Inspect displaced posts and markings.'),{'mode':'posts','asset':'qb-flex-post'}),
('Low curbs define a protected edge','Segmented low barriers give the bikeway a physical edge with openings for drainage.',n('Low barrier','Contain the curb within the buffer.','Drainage openings','Leave a deliberate route for water.','Visible ends','Make the first separator easy to see.'),{'mode':'curbs','asset':'qb-modular-curb'}),
('Planters need their own footprint','Planted separators occupy real space; the bike path must remain clear beside them.',n('Planter footprint','Account for the container and foliage.','Riding clearance','Keep the usable lane beside the edge.','Maintain access','Reach plants without blocking the path.'),{'mode':'planters','asset':'qb-planter-concrete'}),
('A continuous median changes access','A constructed separator creates a continuous edge that also changes drainage and maintenance.',n('Continuous edge','Plan access before closing the edge.','Water route','Direct runoff to a deliberate inlet.','Turning breaks','Locate openings where connections occur.'),{'mode':'median','asset':'qb-separator-curb'}),
('Parking is part of the separator','Parked vehicles provide separation only when a separate door buffer protects the riding line.',n('Door zone','Keep a buffer beside passenger doors.','Bike continuity','Maintain a clear path past each space.','Open ends','Preserve visibility near crossings.'),{'mode':'parking','asset':'sedan-blue'})])
family('axo-furniture','Sidewalk organization','walk','accessibility','walk','axonometric',[
('Street trees belong beside the clear path','A furnishing strip keeps tree trunks and planting outside the continuous walking route.',n('Through route','Reserve a direct, unobstructed path.','Tree zone','Group trunks and grates together.','Room to mature','Account for growth above and below grade.'),{'mode':'tree','asset':'tree-street'}),
('A bench needs approach space','Place seating beside the through route with room to approach, stop, and leave.',n('Clear approach','Connect the bench to the walking route.','Companion space','Leave usable space beside the seat.','Through movement','Keep moving pedestrians outside the seat zone.'),{'mode':'bench','asset':'bench'}),
('Lighting can share the furnishing strip','Coordinate poles with trees and furniture so the pedestrian path stays legible.',n('Aligned objects','Use a consistent furniture band.','Useful light','Support the walking and waiting spaces.','Service access','Keep equipment reachable.'),{'mode':'light','asset':'ped-light'}),
('Trash collection needs a stopping place','A receptacle should be easy to reach without narrowing the sidewalk through route.',n('Reachable bin','Face the opening toward an approach space.','Collection access','Plan where workers stand.','Clear route','Keep the main path open.'),{'mode':'bin','asset':'trash-can'}),
('Hydrants need an open working area','Treat the hydrant as an operational object with space around it, not leftover sidewalk furniture.',n('Open working area','Coordinate the locally required clearance.','Visible location','Avoid screening the hydrant with planting.','Walkway continuity','Route the through path beside the work area.'),{'mode':'hydrant','asset':'fire-hydrant'})])
family('axo-bikeparking','Bicycle parking placement','bike','bikeways','parking','axonometric',[
('Parallel racks beside a storefront','A parallel arrangement keeps the bicycle footprint within a defined furniture strip.',n('Full bicycle','Account for more than the rack itself.','Walking route','Keep handlebars out of through movement.','Building access','Leave door approaches open.'),{'mode':'parallel','asset':'bike-rack'}),
('A bike corral at the curb','An on-street corral can group bicycle parking while preserving a clear sidewalk.',n('Protected footprint','Define the corral edge.','Walk-in access','Connect the corral to the sidewalk.','Corner visibility','Keep the installation clear of crossing sightlines.'),{'mode':'corral','asset':'bike-rack'}),
('Perpendicular racks need aisle space','A bank of racks uses depth efficiently only when users can roll bicycles into position.',n('Roll-in aisle','Keep an approach outside occupied racks.','Handlebar space','Check adjacent bicycle overlap.','Clear edge','Do not borrow from the walking route.'),{'mode':'perpendicular','asset':'bike-rack'}),
('Cargo bicycles need a different bay','A long bicycle may need an open-ended parking position and more maneuvering space.',n('Long footprint','Show the complete cycle envelope.','Open approach','Avoid a narrow turn between racks.','Ordinary cycles','Retain adjacent conventional parking.'),{'mode':'cargo','asset':'bike-rack'}),
('Bicycle parking can support a bus stop','Place racks near the stop while protecting the boarding and waiting spaces.',n('Transfer access','Connect parking to the stop.','Boarding area','Keep the door approach unobstructed.','Waiting space','Separate stopped users from the through route.'),{'mode':'transit','asset':'bike-rack'})])
family('axo-boarding','Transit boarding islands','transit','transit','board','axonometric',[
('A boarding island separates bus and bike paths','People cross the bikeway to an island where the bus serves the curb.',n('Bus edge','Align the stopping position with the island.','Bike path','Keep a continuous route behind the island.','Pedestrian crossing','Make the crossing point clear and direct.'),{'mode':'plain'}),
('A shelter belongs outside the boarding path','Shelter placement must leave an open path between the island entrance and bus doors.',n('Open platform','Keep the boarding area usable.','Shelter edge','Check the complete shelter footprint.','Clear connection','Link the crossing to the waiting space.'),{'mode':'shelter'}),
('An island entrance is a crossing','Treat the access to a boarding island as a pedestrian crossing of the bikeway.',n('Visible approach','Let riders see people approaching.','Direct crossing','Avoid an unnecessary diagonal route.','Waiting room','Keep queues out of the bike path.'),{'mode':'crossing'}),
('Modular platforms still need usable connections','A modular platform is part of a continuous pedestrian route, not an isolated object.',n('Access connection','Join the platform to the sidewalk route.','Level changes','Resolve each transition deliberately.','Operational edge','Verify the bus stopping relationship.'),{'mode':'modular'}),
('A long island can serve more than one door','The platform layout should follow how passengers use the doors, shelter, and exits.',n('Door locations','Coordinate with the actual fleet.','Distributed waiting','Avoid concentrating everyone at one point.','Clear exits','Maintain paths off the island.'),{'mode':'long'})])
family('axo-frontage','Frontage and street life','context','accessibility','walk','axonometric',[
('Outdoor dining needs a clear edge','A dining area works best when its chairs and service zone stay outside the walking route.',n('Occupied footprint','Count chairs when in use.','Through route','Keep a direct path along the frontage.','Entries','Preserve clear access to doors.'),{'mode':'cafe','asset':'cafe-set'}),
('A vendor cart needs a customer zone','Plan for customers standing at the cart as well as the cart itself.',n('Cart footprint','Locate the physical equipment.','Queue space','Provide somewhere to order and wait.','Walking route','Keep queues out of through movement.'),{'mode':'vendor','asset':'vendor-cart'}),
('Storefront doors need landing space','A clear entry zone lets people enter a building without colliding with sidewalk activity.',n('Door movement','Consider swing and circulation.','Entry zone','Keep furniture away from the landing.','Continuous path','Maintain movement past the entrance.'),{'mode':'entry','asset':'bldg-storefronts'}),
('A neighborhood bench can face the street','Small seating areas create places to pause while keeping everyday circulation clear.',n('Street-facing seat','Give the pause space a clear orientation.','Approach','Connect seating to the sidewalk.','Companion position','Allow people to gather beside the seat.'),{'mode':'seat','asset':'bench'}),
('A school frontage needs waiting space','A pickup frontage should distinguish waiting groups from the continuous pedestrian route.',n('Group waiting','Provide space outside the travel path.','Gate approach','Keep the school entrance clear.','Crossing access','Connect waiting space to the crossing.'),{'mode':'school','asset':'school-bus'})])
family('axo-loading','Curb loading functions','curb','curb-parking-loading','lane','axonometric',[
('Delivery loading needs a goods route','A loading space includes the vehicle, unloading area, and path to the receiving door.',n('Vehicle space','Fit the vehicle to the designated bay.','Goods movement','Plan the route off the curb.','Clear sidewalk','Keep deliveries out of through movement.'),{'mode':'delivery','asset':'delivery-van'}),
('Passenger pickup needs a waiting edge','Separate the passenger waiting space from both the travel lane and the sidewalk path.',n('Waiting position','Make the pickup point easy to identify.','Door access','Provide room to reach the vehicle.','Walking route','Keep waiting users beside the through path.'),{'mode':'pickup','asset':'sedan-white'}),
('A truck lift gate occupies extra space','The working area behind a delivery truck can be as important as the parking rectangle.',n('Rear work zone','Account for equipment and handling.','Goods route','Connect the rear zone to the sidewalk.','Conflict check','Avoid blocking a crossing or bikeway.'),{'mode':'liftgate','asset':'box-truck'}),
('A service stop needs room to work','Maintenance vehicles often need a work area beside the vehicle, not just a place to park.',n('Service vehicle','Locate the stopping position.','Working side','Show where equipment is accessed.','Public movement','Keep a clear route around the operation.'),{'mode':'service','asset':'pickup'}),
('A food truck creates a sidewalk queue','A curbside food truck also creates ordering, collection, and waiting spaces.',n('Service window','Face customers toward a usable area.','Queue space','Provide room beside the walking route.','Waste handling','Keep receptacles clear of the pickup path.'),{'mode':'food','asset':'taco-truck'})])
family('axo-planting','Planting and street edges','context','accessibility','walk','axonometric',[
('Tree wells work as a connected strip','A coordinated planting strip keeps repeated tree openings out of the pedestrian route.',n('Planting band','Align openings along a consistent edge.','Walkway continuity','Maintain one legible through path.','Root space','Coordinate below-ground growing conditions.'),{'mode':'wells','asset':'tree-street'}),
('Low planting can preserve crossing views','Choose and maintain planting so approaching users can see through the corner.',n('Low vegetation','Consider mature height.','Sightline','Keep the approach visible.','Crossing route','Keep plants out of walking space.'),{'mode':'low','asset':'grasses'}),
('Large planters need a maintenance approach','Treat a planter as an object with a service side and a growing envelope.',n('Container','Count the full footprint.','Growth envelope','Allow for foliage beyond the container.','Maintenance','Keep a usable approach for care.'),{'mode':'large','asset':'qb-planter-wood'}),
('Shade trees support waiting places','Locate shade near where people actually wait while maintaining access to the seat.',n('Waiting area','Connect canopy to the occupied space.','Clear trunk zone','Keep the trunk outside circulation.','Seasonal change','Consider the future canopy.'),{'mode':'shade','asset':'tree-jacaranda'}),
('A planting edge should not hide an entrance','Break the planting band where people need a clear connection to a building or crossing.',n('Deliberate opening','Align the break with the destination.','Visible route','Make the path apparent.','Edge protection','Keep planting within its zone.'),{'mode':'opening','asset':'hedge'})])
family('axo-maintenance','Design for maintenance','operations','bikeways','separate','axonometric',[
('A sweeper needs a continuous route','A protected bikeway must admit the intended cleaning equipment along the full corridor.',n('Clear width','Check the actual equipment envelope.','Entry and exit','Plan where the machine reaches the lane.','Fixed objects','Keep separators outside the route.'),{'mode':'sweeper','asset':'qb-flex-post'}),
('Separator gaps can preserve drainage','Openings between barriers should connect the pavement flow path to the drainage system.',n('Water path','Keep the opening where water travels.','Barrier continuity','Retain a legible protected edge.','Debris access','Allow cleaning around the gap.'),{'mode':'drainage','asset':'qb-modular-curb'}),
('Removable posts create a managed opening','An access opening needs a deliberate operating plan and a clear physical boundary.',n('Controlled opening','Identify the removable elements.','Usual condition','Show the protected everyday layout.','Maintenance access','Connect the opening to a usable route.'),{'mode':'removable','asset':'qb-bollard'}),
('Replacement access matters for planters','Plan how a heavy separator can be repaired without dismantling the whole street edge.',n('Service side','Provide an approach to the planter.','Replaceable unit','Keep the assembly understandable.','Public path','Maintain an alternative route during work.'),{'mode':'replace','asset':'qb-planter-concrete'}),
('Markings need room for renewal','A maintenance layout should let crews reach the edge without trapping equipment in the bikeway.',n('Work area','Plan access to the pavement.','Temporary separation','Maintain a clear work boundary.','Reopened route','Restore the continuous riding path.'),{'mode':'renewal','asset':'qb-cone'})])

# Sixteen five-image detail families.
family('sidewalk-zones','Sidewalk zones','walk','accessibility','walk','detail',[
('The sidewalk is more than a walking strip','Frontage, through movement, and street furniture each need an intentional place.',n('Frontage','Allow for building entries and activity.','Through zone','Keep the walking route continuous.','Furnishing zone','Locate trees and fixed objects together.'),{'scene':'basic','zones':[('Frontage',180),('Clear walking',460),('Furnishings',280)]}),
('A cafe changes the occupied frontage','Count chairs and people when testing the width left for walking.',n('Occupied chairs','Show the space used during service.','Clear walking','Measure outside occupied furniture.','Street edge','Keep fixed objects in a separate strip.'),{'scene':'cafe','zones':[('Dining',280),('Clear walking',390),('Furnishings',250)]}),
('A transit stop adds a waiting zone','People waiting for the bus need space alongside the sidewalk through route.',n('Waiting users','Show the queue at the stop.','Through movement','Keep a path past the waiting area.','Boarding link','Connect waiting to the bus doors.'),{'scene':'stop','zones':[('Frontage',140),('Clear walking',380),('Waiting',400)]}),
('A school sidewalk needs group space','Waiting families, a continuous walking route, and planted space occupy three separate zones at arrival and dismissal.',n('Gathering','Keep waiting groups beside the walking route.','Clear walking','Preserve movement past the school.','Trees','Place trunks within the planted band.'),{'scene':'school','zones':[('Gathering',310),('Clear walking',390),('Trees',220)]}),
('A planted sidewalk still needs a direct route','Arrange planting so people do not have to weave around each tree opening.',n('Aligned planting','Keep openings in a consistent band.','Clear path','Avoid repeated pinch points.','Building access','Leave deliberate breaks at entries.'),{'scene':'plant','zones':[('Frontage',160),('Clear walking',430),('Planting',330)]})])
family('pinchpoints','Clear sidewalk routes','walk','accessibility','walk','detail',[
('A pole can create a sidewalk pinch point','Measure clear space beside the pole, not to its centerline.',n('Object edge','Start clearance at the physical obstruction.','Usable passage','Check the remaining clear route.','Relocation option','Move equipment into the furniture band.'),{'obstacle':'FP-160','kind':'pole'}),
('A tree opening is part of the obstruction','A tree grate or open soil area changes the usable walking width.',n('Opening edge','Include the complete tree opening.','Clear route','Keep an even path beside it.','Growth','Review the mature trunk and roots.'),{'obstacle':'FP-004','kind':'tree'}),
('A shelter has walls as well as a roof','Check the route around the shelter panels, seating, and waiting passengers.',n('Physical panels','Measure around the occupied footprint.','Waiting users','Allow for people at the stop.','Continuous route','Connect both ends of the shelter.'),{'obstacle':'FP-176','kind':'shelter'}),
('An open door can borrow sidewalk space','A route that is clear when a door is closed may narrow during use.',n('Door swing','Include the moving door envelope.','Landing','Keep an arrival and departure space.','Through route','Maintain a clear passing line.'),{'obstacle':'FP-072','kind':'door'}),
('A temporary queue can become a fixed obstacle','Show the people waiting at a storefront when checking sidewalk operations.',n('Queue footprint','Consider normal busy conditions.','Entry access','Avoid blocking adjacent doors.','Walking route','Guide the queue away from through movement.'),{'obstacle':'FP-096','kind':'queue'})])
family('rideable','Rideable width','bike','bikeways','bike','detail',[
('Painted width is not always rideable width','Separate the bike zone from gutters, edge effects, and vertical objects.',n('Physical allocation','Show the full curbside zone.','Unrideable edge','Identify gutter or rough pavement.','Rideable path','Count only usable operating space.'),{'kind':'gutter'}),
('A curb creates an edge condition','The usable riding line depends on the curb face and adjacent pavement.',n('Curb face','Identify the actual vertical edge.','Edge allowance','Account for shy distance.','Riding line','Keep usable width beyond the allowance.'),{'kind':'curb'}),
('Posts belong outside the usable bike path','The separator and its clearance consume buffer space, not riding space.',n('Separator','Show the physical post.','Buffer','Include the object and its edge allowance.','Rideable width','Keep a continuous usable lane.'),{'kind':'post'}),
('A parked door changes the usable edge','The parking-side buffer protects the riding line from opening doors.',n('Door envelope','Show the full door movement.','Buffer','Keep it outside usable riding space.','Riding line','Maintain space beside the buffer.'),{'kind':'door'}),
('A rough pavement seam can reduce usable space','The design width should acknowledge real surface conditions.',n('Surface defect','Locate seams or uneven material.','Usable path','Exclude unrideable strips.','Maintenance','Repair the surface to recover space.'),{'kind':'seam'})])
family('passing','Bikeway operating space','bike','bikeways','bike','detail',[
('Passing needs more than one bicycle footprint','A rider moving past another needs room for both users and a comfortable gap.',n('First rider','Show the occupied operating space.','Passing rider','Allow a separate path alongside.','Edges','Keep the maneuver away from fixed objects.'),{'kind':'pass'}),
('Side-by-side riding is a design use','A comfortable bikeway can let people ride together without occupying the buffer.',n('Two users','Show both operating envelopes.','Shared pace','Allow normal side-by-side movement.','Usable width','Keep the whole pair within the clear path.'),{'kind':'pair'}),
('A child and adult use the lane together','Family riding adds a meaningful side-by-side operating case.',n('Different users','Consider small and large cycles.','Supervision','Allow an adult to stay beside a child.','Continuous space','Avoid squeezing the pair at each obstacle.'),{'kind':'family'}),
('A cargo cycle changes the passing case','A wider or longer cycle can govern the space needed to overtake.',n('Cargo footprint','Account for the complete cycle.','Passing path','Keep another usable route beside it.','Pinch points','Check separator openings and turns.'),{'kind':'cargo'}),
('Opposing riders need a clear meeting space','A two-way bikeway must handle two users meeting while keeping away from its edges.',n('Opposing movement','Show one user in each direction.','Meeting space','Avoid overlapping operating envelopes.','Edge clearance','Retain usable space near both boundaries.'),{'kind':'opposed'})])
family('doors','Parking door envelopes','curb','curb-parking-loading','separate','detail',[
('The passenger door faces a protected bikeway','A parking-protected lane needs a clear buffer between doors and riders.',n('Passenger side','Identify the side next to the bike lane.','Door swing','Show the opened-door envelope.','Buffer','Keep riding space outside that envelope.'),{'kind':'bike'}),
('The driver door faces moving traffic','A parking layout also needs to acknowledge people entering from the traffic side.',n('Driver side','Locate entry beside the travel lane.','Vehicle edge','Show the parked vehicle accurately.','Movement','Consider conflicts during entry and exit.'),{'kind':'traffic'}),
('A loading door creates a working space','A sliding or rear door may generate a loading operation beyond the vehicle body.',n('Door opening','Identify how the vehicle is accessed.','Handling space','Show the person or goods beside it.','Clear path','Preserve movement outside the work area.'),{'kind':'loading'}),
('A passenger needs space after the door opens','Door clearance is only one part of the route between a parked car and sidewalk.',n('Door movement','Keep the swing clear.','Passenger route','Connect the door to a walking surface.','Through movement','Avoid stepping directly into a moving path.'),{'kind':'passenger'}),
('Parking stalls do not define the whole curb operation','The useful footprint includes the car, doors, and people moving around it.',n('Car footprint','Show the parked position.','Activity envelope','Include entry and exit.','Adjacent use','Keep the envelope clear of the next function.'),{'kind':'whole'})])
family('curb-extensions','Curb extension details','cross','crosswalks','curb','detail',[
('A curb extension shortens the exposed crossing','Extending the walking edge moves the waiting point past parked vehicles.',n('Waiting point','Bring the pedestrian to a visible position.','Crossing length','Reduce the distance in moving lanes.','Vehicle path','Check the remaining turning geometry.'),{'kind':'distance'}),
('The waiting area should lead into the crosswalk','Make the route from sidewalk to crossing direct and understandable.',n('Approach','Connect the sidewalk through zone.','Waiting area','Provide space before entering the street.','Alignment','Aim the route toward the marked crossing.'),{'kind':'alignment'}),
('A curb extension needs a drainage route','The new edge must work with water moving along the original gutter.',n('Existing gutter','Understand the current flow line.','New edge','Identify where the extension interrupts it.','Drainage solution','Provide an intentional route around or through.'),{'kind':'drainage'}),
('Planting should support the corner sightline','Use the extension without hiding the users who need to see each other.',n('Visibility area','Keep the crossing approach open.','Low planting','Consider mature height and maintenance.','Waiting space','Do not fill the pedestrian route with planting.'),{'kind':'planting'}),
('A paint-and-post extension still needs a clear path','A quick-build edge should make the waiting area and crossing route easy to read.',n('Defined edge','Keep posts outside walking space.','Clear access','Leave a direct route into the extension.','Visible crossing','Maintain a recognizable street crossing.'),{'kind':'quick'})])
family('refuges','Crossing refuge details','cross','crosswalks','refuge','detail',[
('A refuge provides a place between traffic streams','The island separates a long crossing into distinct crossing movements.',n('Protected waiting','Keep users clear of moving vehicles.','Crossing route','Connect both sides of the island.','Visibility','Keep the waiting person visible.'),{'kind':'straight'}),
('A staggered refuge changes the walking route','An offset passage can orient people toward the next traffic approach.',n('Offset route','Make the intended path obvious.','Waiting area','Avoid a narrow turning pinch point.','Next approach','Consider where a waiting person looks.'),{'kind':'staggered'}),
('A refuge must fit more than one person','Group arrivals change the waiting-space demand in the middle of a crossing.',n('Group footprint','Show people waiting together.','Through path','Keep room to enter and leave.','Protected edge','Keep users within the island.'),{'kind':'group'}),
('A bicycle needs a complete waiting footprint','A refuge used by riders must hold the bicycle without projecting into traffic.',n('Cycle length','Include wheels and attachments.','Standing position','Show how the rider waits.','Traffic edge','Keep the full cycle inside the refuge.'),{'kind':'bike'}),
('A refuge opening is part of the accessible route','The passage through an island needs continuity, clear space, and deliberate level changes.',n('Continuous route','Link the two crossing segments.','Level transition','Resolve grade changes explicitly.','Clear opening','Keep signs and posts out of the passage.'),{'kind':'access'})])
family('boarding-access','Bus boarding access','transit','transit','board','detail',[
('A deployed bus ramp needs a clear landing','The bus door, ramp, and platform space form one boarding movement.',n('Door position','Coordinate with the actual bus.','Ramp landing','Keep the deployment area clear.','Approach route','Connect the landing to the sidewalk route.'),{'kind':'ramp'}),
('A front-door queue needs an exit path','Waiting passengers should not block those leaving the bus.',n('Boarding queue','Give waiting users a place to line up.','Alighting path','Leave a route off the vehicle.','Through route','Keep sidewalk movement beside the queue.'),{'kind':'queue'}),
('Rear-door alighting needs usable platform space','Passengers leaving a rear door need a landing and a clear path onward.',n('Rear door','Locate the expected alighting point.','Landing','Keep the immediate platform clear.','Exit route','Connect to the island or sidewalk exit.'),{'kind':'rear'}),
('A shelter should not block bus-door access','Coordinate the shelter panels and seating with the actual boarding path.',n('Shelter footprint','Count walls and seating.','Door access','Leave a direct route to the bus.','Waiting users','Check occupied conditions.'),{'kind':'shelter'}),
('A boarding connection crosses the bikeway','Make the pedestrian route to an island evident to riders and passengers.',n('Pedestrian route','Align the island entrance.','Bike approach','Make the conflict visible.','Waiting space','Keep queues off the crossing.'),{'kind':'island'})])
family('stop-amenities','Bus stop elements','transit','transit','stop','detail',[
('A shelter provides weather protection','Locate cover where people can wait without losing a clear boarding path.',n('Sheltered area','Place seating and standing room under cover.','Boarding path','Keep the route to the door open.','Visibility','Let riders see approaching service.'),{'kind':'shelter'}),
('A stop sign identifies the boarding place','The stop marker should connect the service identity to a usable waiting location.',n('Recognizable marker','Keep the sign visible.','Waiting location','Provide a clear place to stand.','Information','Put service information within reach and view.'),{'kind':'sign'}),
('Seating supports a range of waiting users','A bench is useful when people can approach it and wait beside it.',n('Seated waiting','Provide a usable seat.','Adjacent space','Keep room for companions and mobility devices.','Boarding access','Connect the seat to the bus door.'),{'kind':'seat'}),
('Lighting belongs where passengers wait','Coordinate illumination with the stop, approach route, and information display.',n('Waiting space','Light the occupied area.','Approach','Support movement toward the stop.','Information','Make the stop easy to find.'),{'kind':'light'}),
('A bus stop needs an uncluttered information zone','Group the stop sign and service information while protecting the waiting path.',n('Information point','Make essential information easy to locate.','Reading space','Give people a place to pause.','Clear circulation','Keep the reading position outside through movement.'),{'kind':'info'})])
family('ramps','Curb ramp components','walk','accessibility','cross','detail',[
('A perpendicular ramp joins the crossing route','Read the ramp as an approach, sloped transition, and street crossing connection.',n('Approach landing','Connect the sidewalk route.','Ramp run','Identify the sloped transition.','Crossing connection','Align the exit with the intended crossing.'),{'kind':'perpendicular'}),
('A parallel ramp lowers the sidewalk route','A parallel arrangement brings the route down to a lower landing at the street edge.',n('Sidewalk approach','Follow the path along the curb.','Lower landing','Provide a place to turn toward the crossing.','Crossing connection','Keep the landing aligned with the route.'),{'kind':'parallel'}),
('A blended transition changes the entire corner','A broad transition needs clear cues for the edge between walking and vehicle space.',n('Broad transition','Recognize the larger shared slope area.','Edge cue','Make the street boundary apparent.','Route alignment','Maintain a clear path toward the crossing.'),{'kind':'blended'}),
('Detectable warnings mark a boundary','The warning surface should communicate the street edge within a coherent crossing route.',n('Street boundary','Identify the transition to vehicle space.','Warning surface','Coordinate placement with the ramp geometry.','Clear path','Keep the route through the warning area open.'),{'kind':'warning'}),
('A ramp landing is usable space','The top or bottom of a ramp needs room to change direction and continue.',n('Landing','Show the area separately from the slope.','Turn','Consider how a user changes direction.','Obstructions','Keep poles and furniture outside the route.'),{'kind':'landing'})])
family('daylighting','Crossing visibility','cross','crosswalks','visibility','detail',[
('A parked vehicle can hide a waiting pedestrian','The approach sightline depends on objects between the driver and crossing.',n('Waiting person','Locate the actual crossing position.','Obstruction','Identify the parked vehicle edge.','Sightline','Open the approach before the crossing.'),{'kind':'parking'}),
('Low planting helps keep the corner visible','The planting selection should support the view between approaching users.',n('Mature planting','Review the future height.','User positions','Check both pedestrian and driver.','Open corner','Keep the view through the crossing approach.'),{'kind':'plants'}),
('A clear corner helps riders see pedestrians','People crossing a bikeway need to be visible before they enter the riding path.',n('Bike approach','Identify the rider sightline.','Waiting space','Keep people visible beside the bikeway.','Obstructions','Move tall objects away from the conflict.'),{'kind':'bike'}),
('A curb extension moves the waiting point forward','A visible waiting position can improve the relationship between people crossing and drivers.',n('Forward edge','Locate the waiting point near the travel edge.','Parking line','Keep parked vehicles behind the view.','Crossing route','Maintain a direct walking connection.'),{'kind':'extension'}),
('Street furniture can block a useful sightline','Signs, shelters, and cabinets need a visibility check as well as a space check.',n('Object footprint','Identify the complete obstruction.','Sightline','Check the approach to the crossing.','Placement','Locate the object outside the view corridor.'),{'kind':'furniture'})])
family('profiles','Traffic calming profiles','calm','speed-and-calming','table','detail',[
('A speed hump uses a continuous rounded profile','The roadway rises and falls over a rounded vertical change.',n('Approach','Give users a legible entry.','Rounded profile','Shape the vertical deflection deliberately.','Vehicle response','Consider the intended design and operating vehicles.'),{'kind':'hump','profile':[0,0,10,28,42,50,50,42,28,10,0,0]}),
('A speed table has a raised flat top','Two ramps connect a flat raised portion to the surrounding pavement.',n('Entry ramp','Define the transition onto the table.','Flat top','Provide a distinct raised portion.','Exit ramp','Resolve the return to the roadway.'),{'kind':'table','profile':[0,0,0,50,50,50,50,50,50,0,0,0]}),
('A raised crossing combines a table and walking route','The raised surface carries a crossing through the roadway.',n('Walking route','Align the raised area with the crossing.','Vehicle ramps','Define the approaches from each side.','Drainage','Resolve runoff at the raised edge.'),{'kind':'crossing','profile':[0,0,0,50,50,50,50,50,50,0,0,0]}),
('A speed cushion leaves wheel-path openings','Separated raised elements create gaps that some wider vehicles can use.',n('Raised elements','Show each cushion separately.','Openings','Coordinate with the intended vehicle track.','Vehicle check','Verify how actual vehicles pass through.'),{'kind':'cushion','profile':[0,0,40,40,0,0,40,40,0,0]}),
('A raised driveway can preserve the sidewalk line','The pedestrian route continues while vehicles climb across the sidewalk edge.',n('Sidewalk line','Maintain a coherent walking route.','Vehicle transition','Place the grade change deliberately.','Crossing view','Keep users visible at the driveway.'),{'kind':'driveway','profile':[0,0,0,55,55,55,55,55,55,0,0,0]})])
family('marking-meaning','Reading pavement markings','operations','striping-intersections','bike','detail',[
('A bike-lane line separates adjacent functions','A lane line defines a boundary; it is not a physical separator.',n('Line','Show the marked edge.','Bike space','Identify the intended operating area.','Adjacent use','Make the neighboring function legible.'),{'kind':'line'}),
('A buffer is space with its own purpose','The area between lane edges can separate uses and hold vertical elements.',n('Buffer edges','Show the complete separated area.','Internal markings','Make the buffer recognizable.','Usable lane','Keep riding space outside the buffer.'),{'kind':'buffer'}),
('Green pavement highlights the bicycling space','Color can draw attention to where bicyclists travel or cross a conflict.',n('Highlighted area','Keep the color tied to the bicycle movement.','Conflict location','Use the illustration to explain the interaction.','Other controls','Coordinate color with the full design.'),{'kind':'green'}),
('A directional arrow explains the intended movement','A clear arrow supports the lane assignment shown by the street geometry.',n('Movement','Show the direction clearly.','Lane context','Keep the arrow inside the relevant lane.','Decision point','Place information before the choice.'),{'kind':'arrow'}),
('A crosswalk connects two walking routes','The marked crossing works as part of a continuous pedestrian route.',n('Approach','Connect the sidewalk to the marked area.','Crossing','Keep the route legible through the street.','Landing','Provide a clear destination on the far side.'),{'kind':'crosswalk'})])
family('transit-conflicts','Bikes at transit stops','transit','transit','board','detail',[
('The island entrance is the main crossing point','Concentrate the explanation on where passengers cross the bicycle route.',n('Passengers','Show the desire line to the island.','Riders','Show the continuous bicycle movement.','Crossing point','Make the interaction easy to understand.'),{'kind':'entrance'}),
('A waiting queue should stay off the bikeway','The passenger queue needs room beside the bicycle path.',n('Waiting space','Provide a place for the queue.','Bike path','Keep it continuous through the stop.','Boarding route','Link waiting users to the bus.'),{'kind':'queue'}),
('Alighting passengers need time to orient','A platform gives people a place to step off before crossing the bikeway.',n('Alight','Provide usable space at the bus door.','Orient','Let passengers see the next movement.','Cross','Connect to a clear pedestrian route.'),{'kind':'alight'}),
('The bikeway should remain obvious behind the stop','A coherent edge helps riders and passengers understand where bicycling continues.',n('Lane continuity','Keep the bike path visually connected.','Waiting edge','Separate waiting from riding.','Entrance','Highlight the pedestrian crossing.'),{'kind':'continuity'}),
('A shared stop area needs an explicit operating story','Where users share space, the illustration should make the expected movement clear.',n('Shared area','Identify the overlap openly.','Passenger priority','Explain the stopping and crossing relationship.','Approach cues','Make the change in context evident.'),{'kind':'shared'})])
family('rack-access','Bicycle rack access','bike','bikeways','parking','detail',[
('The parked bicycle is larger than its rack','Test the full bicycle footprint when locating a rack.',n('Rack','Identify the support object.','Bicycle','Show the occupied space.','Surroundings','Keep adjacent routes clear.'),{'kind':'footprint'}),
('A rack bank needs an approach aisle','Users need room to walk a bicycle into and out of parking.',n('Rack bank','Show the occupied positions.','Approach aisle','Leave a usable access strip.','Connection','Link the aisle to the walking route.'),{'kind':'aisle'}),
('A cargo-bike bay needs an open end','A long cycle benefits from a straightforward roll-in and roll-out path.',n('Long cycle','Show its complete length.','Open end','Avoid a tight turn around fixed objects.','Locking point','Place support within reach.'),{'kind':'cargo'}),
('Bike parking should preserve storefront access','Rack positions should respect doorways and the people entering them.',n('Door approach','Keep the entry clear.','Parked cycles','Include handlebars and wheels.','Through route','Preserve movement past the rack.'),{'kind':'door'}),
('A curbside rack needs a safe approach','The route to a bike corral matters as much as the parking arrangement.',n('Approach','Connect the parking to the sidewalk.','Corral edge','Make the protected area clear.','Traffic side','Avoid requiring access from moving traffic.'),{'kind':'curb'})])
family('crossing-path','Continuous crossing routes','cross','crosswalks','cross','detail',[
('A crossing begins before the curb','The sidewalk approach should lead naturally to the crossing location.',n('Approach route','Start with the sidewalk through zone.','Waiting position','Provide a clear place to pause.','Street crossing','Continue the same legible route.'),{'kind':'approach'}),
('A wide crossing serves group movement','Busy pedestrian arrivals need space through the whole crossing route.',n('Group arrival','Show more than a single user.','Crossing space','Avoid a narrow pinch in the middle.','Landing','Provide room on the far side.'),{'kind':'group'}),
('A diagonal desire line can expose a layout mismatch','If the direct route differs from the designed route, show both during concept review.',n('Direct destination','Identify where people want to go.','Designed route','Show the intended crossing path.','Review','Resolve unnecessary detours early.'),{'kind':'desire'}),
('A far-side landing should stay clear','The crossing destination needs room for people to leave the roadway.',n('Landing','Keep the immediate arrival space open.','Furniture','Place fixed objects beside the route.','Continuation','Connect to the next sidewalk segment.'),{'kind':'landing'}),
('An island creates a two-stage crossing route','Each crossing segment needs its own clear approach and arrival space.',n('First stage','Connect the near curb to the island.','Middle space','Provide a usable pause between movements.','Second stage','Align the route to the far curb.'),{'kind':'island'})])

# Six three-image families add specific component mechanisms rather than cosmetic variants.
family('transitions','Raised bikeway transitions','bike','bikeways','separate','detail',[
('A raised bikeway needs a clear entry transition','The change in level should preserve a smooth and legible bicycling route.',n('Approach','Keep the line of travel clear.','Grade transition','Resolve the level change deliberately.','Raised segment','Maintain usable width after the transition.'),{'kind':'entry'}),
('A driveway crossing changes the bikeway edge','A bikeway across a driveway needs a continuous path and a clear vehicle crossing.',n('Bikeway','Preserve the through movement.','Driveway','Show where vehicles cross.','Surface','Maintain a deliberate level and material transition.'),{'kind':'driveway'}),
('A return to street level needs a smooth connection','The raised facility should rejoin the street without a sudden pinch or ambiguous merge.',n('Raised end','Make the transition visible.','Connection','Maintain a clear riding line.','Street-level route','Continue protection or define the next facility.'),{'kind':'exit'})])
family('side-streets','Side-street crossings','walk','crosswalks','cross','detail',[
('A continuous sidewalk carries the walking line','The visual and physical sidewalk route continues across a minor entrance.',n('Walking line','Maintain the route across the opening.','Vehicle crossing','Identify where drivers cross the sidewalk.','Visibility','Keep the approach open.'),{'kind':'sidewalk'}),
('A raised side-street crossing changes vehicle entry','The crossing surface marks a transition into the side street.',n('Main sidewalk','Connect both sides of the entrance.','Raised crossing','Make the crossing surface legible.','Vehicle approach','Resolve the entry and exit ramps.'),{'kind':'raised'}),
('A tight entrance can reduce the crossing span','Corner geometry determines how much roadway a person must cross.',n('Entrance width','Review the exposed crossing distance.','Turning path','Check the required vehicle movement.','Walking alignment','Maintain a direct crossing route.'),{'kind':'tight'})])
family('drainage','Bikeway drainage details','bike','bikeways','separate','detail',[
('A separator must leave a route for water','A barrier that blocks the gutter can move ponding into the riding space.',n('Pavement flow','Show where runoff travels.','Separator gap','Provide an intentional drainage opening.','Riding surface','Keep water out of the usable path.'),{'kind':'gap'}),
('An inlet should not become the riding line','Locate and detail drainage so the normal bicycle path remains smooth.',n('Inlet','Show the physical drainage feature.','Riding line','Maintain a usable path beside it.','Maintenance','Keep access for cleaning the inlet.'),{'kind':'inlet'}),
('A planted buffer needs a deliberate inlet opening','Stormwater planting works through a planned connection from the roadway.',n('Road runoff','Identify the approaching flow.','Curb opening','Control where water enters.','Planting area','Keep the pedestrian and bicycle routes separate.'),{'kind':'planting'})])
family('vehicles','Vehicle operating envelopes','operations','striping-intersections','lane','detail',[
('A bus is wider in operation than its body','The illustration distinguishes the body, mirrors, and operating envelope.',n('Vehicle body','Start with the physical bus.','Mirrors','Include projecting equipment.','Operating space','Check actual fleet and movement needs.'),{'kind':'bus','asset':'FP-140'}),
('A delivery vehicle needs space for its equipment','Doors and mirrors change the space used by a working vehicle.',n('Vehicle body','Show the intended vehicle class.','Equipment','Account for doors and mirrors.','Operating case','Check both moving and stopped conditions.'),{'kind':'truck','asset':'FP-126'}),
('A general lane is an allocation of street space','The lane boundary and vehicle footprint are different dimensions.',n('Lane allocation','Show the marked space.','Vehicle body','Keep the body separate from the lane width.','Context','Choose dimensions for the actual street.'),{'kind':'car','asset':'FP-132'})])
family('waiting','Signalized waiting spaces','cross','signals','signal','detail',[
('A bicycle queue needs space before the crossing','A waiting area should keep stopped riders clear of the pedestrian route.',n('Bike queue','Show the expected stopped users.','Pedestrian route','Keep the crosswalk connected.','Departure','Align the queue with the next movement.'),{'kind':'bike'}),
('A pedestrian corner holds people between cycles','Signal timing and arrivals affect how many people occupy the waiting area.',n('Arrivals','Consider busy-period groups.','Waiting area','Keep users outside the roadway.','Through route','Preserve movement past the corner.'),{'kind':'ped'}),
('A refuge queue needs a clear exit','A middle waiting space should accommodate arrivals while keeping the next crossing reachable.',n('Queue','Show a realistic waiting footprint.','Protected space','Keep users within the refuge.','Exit path','Maintain a direct route onward.'),{'kind':'refuge'})])
family('public-realm','Public-realm circulation','context','accessibility','walk','detail',[
('A dining edge should contain occupied chairs','Check the active dining footprint when assigning sidewalk space.',n('Occupied furniture','Show chairs pulled out.','Service route','Allow staff to reach tables.','Public route','Keep a continuous walking path.'),{'kind':'dining'}),
('A market stall needs a browsing zone','People looking at goods require space alongside the stall and walking route.',n('Stall','Identify the full display footprint.','Browsing','Show where shoppers pause.','Walking','Maintain a route through the market.'),{'kind':'market'}),
('A doorway queue should be guided into a waiting zone','A clear queue location can preserve the route past a busy entrance.',n('Entry','Keep access to the door legible.','Queue','Provide a deliberate waiting direction.','Through path','Avoid a line across the sidewalk.'),{'kind':'queue'})])

for _r in REC:
 if _r['family']=='profiles':
  _k=_r['params']['kind']
  _r['source_urls']=[URL['hump' if _k=='hump' else 'cushion' if _k=='cushion' else 'table']]

# Diagram building blocks.
def sectionbase(c,parts,y=650,x=110,total=990,depth=45):
 sm=sum(p[1] for p in parts);xx=x
 for label,width,color in parts:
  ww=total*width/sm;c.rect((xx,y,xx+ww,y+depth),color);c.line((xx,y,xx+ww,y),C['ink'],3)
  c.label(xx+ww/2,y+depth+20,label,22);xx+=ww
 return sm

def planroad(c,x=140,y=345,w=900,h=355):
 c.rect((x,y,x+w,y+h),C['road'],r=6);c.rect((x,y-90,x+w,y),C['walk']);c.line((x,y,x+w,y),C['ink'],4)
 c.dash((x,y+h/2),(x+w,y+h/2),C['white'],5,38,28)

def crossing(c,x,y,w=180,h=250,travel='horizontal'):
 # Continental bars run parallel to approaching traffic (MUTCD 3C.03).
 # The default walking route crosses a horizontally oriented roadway.
 if travel=='horizontal':
  for yy in range(int(y)+4,int(y+h)-14,35):c.rect((x,yy,x+w,min(yy+19,y+h)),C['white'])
 else:
  for xx in range(int(x)+4,int(x+w)-14,35):c.rect((xx,y,min(xx+19,x+w),y+h),C['white'])

def people(c,xs,y,h=150,ids=None):
 ids=ids or ['FP-046','FP-050','FP-056','FP-075']
 for i,x in enumerate(xs):c.asset(ids[i%len(ids)],x,y,h=h)

def draw_sidewalk(c,p,i):
 zones=p['zones'];x=120;y=650;scale=980/sum(z[1] for z in zones);xx=x
 for k,(lab,w) in enumerate(zones):
  ww=w*scale;c.rect((xx,580,xx+ww,700),[C['sand'],C['mint'],C['bluepale']][k]);c.line((xx,580,xx,708),C['white'],4);c.label(xx+ww/2,726,lab,25);c.dim(xx+10,xx+ww-10,810,['Building activity','Through movement','Street-side functions'][k]);xx+=ww
 positions=[x+zones[0][1]*scale/2,x+(zones[0][1]+zones[1][1]/2)*scale,x+(sum(z[1] for z in zones[:2])+zones[2][1]/2)*scale]
 scene=p['scene'];c.asset('FP-056' if scene=='basic' else 'FP-075',positions[1]-55,580,h=180);c.asset('FP-046',positions[1]+85,580,h=215)
 if scene=='cafe':c.asset('cafe-set',positions[0],580,w=180,view='front')
 elif scene=='stop':c.asset('FP-176',positions[2],580,h=265)
 elif scene=='school':
  people(c,[positions[0]-40,positions[0]+50],580,180,['FP-076','FP-065'])
  c.asset('FP-004',positions[2],580,h=310)
 elif scene=='plant':c.asset('FP-005',positions[2],580,h=340)
 else:c.asset('FP-004',positions[2],580,h=340)
 c.line((120,274,120,580),C['sand'],12);c.pill(260,266,'BUILDING EDGE');c.pill(970,266,'CURB EDGE')
 c.dot(positions[0],650,1);c.dot(positions[1],650,2);c.dot(positions[2],650,3)

def draw_pinch(c,p,i):
 # Two related layouts give a precise obstruction/clearance explanation.
 c.text(115,258,'OCCUPIED FOOTPRINT',22,C['muted'],True);c.text(650,258,'KEEP THE ROUTE CLEAR',22,C['green'],True)
 for x in [115,650]:
  c.rect((x,595,x+425,695),C['walk']);c.line((x,595,x+425,595),C['ink'],3);c.arrow((x+35,745),(x+385,745),C['blue'],5)
 ob=p['kind'];h={'pole':300,'tree':330,'shelter':280,'door':195,'queue':210}[ob]
 c.asset(p['obstacle'],320,595,h=h);c.asset('FP-056',450,595,h=145)
 c.asset(p['obstacle'],735,595,h=h);c.asset('FP-056',950,595,h=145)
 c.rect((238,610,395,674),C['sand']);c.dim(395,532,660,'Clear');c.rect((665,610,805,674),C['sand']);c.dim(815,1060,660,'Clear route')
 c.label(327,820,'Check the actual obstruction',23);c.label(860,820,'Concentrate objects beside the path',23)
 if ob=='door':
  c.d.arc((160,410,440,690),270,360,fill=C['orange'],width=4);c.d.arc((620,410,900,690),270,360,fill=C['orange'],width=4)
 c.dot(320,650,1);c.dot(980,655,2);c.dot(725,520,3)

def draw_rideable(c,p,i):
 kind=p['kind'];x=120;y=620
 c.rect((x,y,x+190,y+70),C['walk']);c.rect((x+190,y+25,x+275,y+70),C['darkroad']);c.rect((x+275,y+25,x+730,y+70),C['green']);c.rect((x+730,y+25,x+985,y+70),C['road']);c.line((x+190,y,x+190,y+25,x+985,y+25),C['ink'],3)
 c.asset('FP-097',590,645,h=270)
 c.dim(310,1095,775,'Full curbside allocation');c.dim(395,840,720,'Rideable space',C['green'])
 c.label(210,710,'Sidewalk',22);c.label(353,710,'Edge',22);c.label(980,710,'Buffer',22)
 if kind=='post':
  c.asset('qb-flex-post',980,645,h=200,view='front');c.rect((870,605,1080,690),C['bluepale']);c.asset('qb-flex-post',980,645,h=200,view='front');c.pill(960,343,'Separator + clearance')
 elif kind=='door':
  c.asset('FP-132',1020,645,w=220);c.line((935,565,860,510),C['orange'],12);c.d.arc((770,470,980,680),240,315,fill=C['orange'],width=4);c.pill(952,343,'Door envelope')
 elif kind=='seam':
  c.line([(383,645),(400,652),(388,658),(403,665),(391,675)],C['orange'],7);c.pill(325,343,'Surface condition')
 elif kind=='curb':c.pill(290,343,'Curb face + edge allowance')
 else:
  for xx in range(318,385,15):c.line((xx,651,xx+3,680),C['muted'],2)
  c.pill(330,343,'Gutter is outside rideable width')
 c.dot(1110,775,1);c.dot(350,655,2);c.dot(640,655,3)
 c.text(140,849,'A physical bike zone and its usable riding width are different measurements.',23,C['muted'],width=960)

def draw_passing(c,p,i):
 if p['kind']=='pass':
  c.rect((140,320,1080,720),C['green']);c.line((140,320,1080,320),C['ink'],3);c.line((140,720,1080,720),C['ink'],3)
  c.rect((325,570,535,645),C['mint'],r=20);c.rect((730,395,940,470),C['mint'],r=20)
  c.asset('cyclist',430,635,w=175,view='top');c.asset('cyclist',835,460,w=175,view='top')
  c.arrow((170,610),(290,610),C['white']);c.line([(555,610),(630,610),(705,435)],C['white'],5);c.arrow((705,435),(1040,435),C['white'])
  c.dot(425,570,1);c.dot(835,390,2);c.dot(1035,695,3);c.dim(145,1075,805,'Keep the complete passing maneuver in usable space');c.text(180,865,'A second operating path lets a faster rider move past a slower user.',22,C['muted'],width=940)
  return
 c.rect((140,600,1080,690),C['green']);c.rect((140,690,1080,712),C['darkroad']);c.line((140,600,1080,600),C['ink'],3)
 kind=p['kind'];ids=['FP-097','FP-101'];xs=[430,760];heights=[310,315]
 if kind=='family':ids=['FP-099','FP-101'];heights=[245,315]
 if kind=='cargo':ids=['FP-105','FP-101'];xs=[410,785]
 if kind=='opposed':ids=['FP-097','FP-110']
 for k,(a,x,h) in enumerate(zip(ids,xs,heights)):
  c.rect((x-140,337 if h>270 else 400,x+140,600),C['mint'],r=30);c.asset(a,x,600,h=h);c.dim(x-140,x+140,745,'Operating space',C['green'])
 c.dim(145,1075,820,'Clear space for the complete movement')
 if kind=='opposed':c.arrow((305,660),(540,660),C['white']);c.arrow((880,660),(650,660),C['white'])
 elif kind=='pass':c.arrow((320,660),(560,660),C['white']);c.arrow((680,660),(1010,660),C['white']);c.text(920,282,'Passing',24,C['green'],True)
 else:
  c.arrow((305,660),(540,660),C['white']);c.arrow((650,660),(885,660),C['white'])
 c.dot(295,570,1);c.dot(900,570,2);c.dot(155,665,3)

def draw_doors(c,p,i):
 c.rect((120,565,1120,700),C['road']);c.rect((120,565,340,700),C['green']);c.rect((340,565,505,700),C['bluepale']);c.rect((505,565,850,700),C['road']);c.line((120,565,1120,565),C['ink'],3)
 kind=p['kind'];car='FP-126' if kind=='loading' else 'FP-132';c.asset(car,670,565,h=270 if kind=='loading' else 220)
 c.d.arc((390,410,650,670),180,270,fill=C['orange'],width=6);c.line((550,495,425,430),C['orange'],14)
 if kind in ['bike','whole']:c.asset('FP-097',230,565,h=245)
 else:c.asset('FP-046',270,565,h=235)
 if kind in ['passenger','whole']:c.asset('FP-050',450,565,h=215)
 if kind=='traffic':c.asset('FP-134',1020,565,w=200);c.arrow((940,625),(1080,625),C['white'])
 if kind=='loading':c.rect((390,480,455,555),C['sand'],C['ink'],width=2)
 c.label(225,730,'Adjacent route',24);c.label(422,730,'Activity buffer',24);c.label(670,730,'Parked vehicle',24);c.dim(340,505,825,'Door / access zone',C['orange'])
 c.dot(550,495,1);c.dot(420,620,2);c.dot(225,650,3)

def draw_curb(c,p,i):
 planroad(c,150,350,910,390)
 # left and right curb lines with an unmistakable extension around crosswalk.
 c.rect((150,260,430,350),C['walk']);c.rect((390,260,660,450),C['walk'],r=30);c.line((390,350,390,425,415,450,635,450,660,425,660,350),C['ink'],4)
 crossing(c,445,450,160,290);c.asset('sedan-blue',275,350,w=165,view='top');c.asset('person',525,425,h=70,view='top');c.arrow((525,280),(525,640),C['blue'],5)
 kind=p['kind']
 if kind=='drainage':
  c.arrow((165,370),(365,370),C['blue'],5);c.arrow((365,370),(375,480),C['blue'],5);c.arrow((375,480),(650,480),C['blue'],5);c.pill(820,294,'Continuous water route')
 elif kind=='planting':
  c.asset('grasses',420,385,w=110,view='top');c.asset('grasses',635,385,w=110,view='top');c.pill(820,294,'Low planting at the edge')
 elif kind=='quick':
  for xx in [410,450,600,640]:c.asset('qb-flex-post',xx,445,h=38,view='front')
  c.pill(820,294,'Defined quick-build edge')
 elif kind=='alignment':c.pill(820,294,'Direct sidewalk connection');c.arrow((170,300),(525,300),C['blue'],5)
 else:c.pill(625,800,'Shorter route through moving lanes');c.pill(820,294,'Waiting beyond parked cars')
 c.dot(525,420,1);c.dot(590,575,2);c.dot(715,438,3);c.text(170,850,'Corner treatment shown schematically; turning and drainage details need project design.',22,C['muted'],width=930)

def draw_refuge(c,p,i):
 c.rect((140,300,1100,750),C['road']);c.rect((140,300,1100,330),C['walk']);c.rect((140,720,1100,750),C['walk'])
 c.rect((310,455,930,585),C['walk'],C['ink'],r=64,width=3)
 kind=p['kind'];cx=590
 crossing(c,520,330,150,125);crossing(c,520 if kind!='staggered' else 710,585,150,135)
 if kind=='staggered':
  c.rect((505,455,680,535),C['mint']);c.rect((650,505,875,585),C['mint']);c.arrow((590,345),(590,515));c.arrow((590,515),(785,535));c.arrow((785,535),(785,705))
 else:c.rect((505,455,690,585),C['mint']);c.arrow((590,345),(590,705))
 if kind=='group':people(c,[550,605,660],560,70,['FP-046','FP-065','FP-050'])
 elif kind=='bike':c.asset('FP-116',605,565,h=100)
 elif kind=='access':c.asset('FP-056',595,565,h=95)
 else:c.asset('FP-046',635,560,h=105)
 c.arrow((200,390),(390,390),C['white'],6);c.arrow((990,660),(800,660),C['white'],6)
 c.pill(855,265,'PROTECTED WAITING SPACE');c.dot(470,520,1);c.dot(720,610,2);c.dot(335,455,3)
 c.dim(310,930,830,'Island footprint');c.text(160,878,'The useful passage and waiting area are measured inside the island edges.',21,C['muted'],width=920)

def draw_boarding(c,p,i):
 kind=p['kind'];c.rect((125,655,1110,720),C['walk']);c.rect((125,720,1110,740),C['darkroad']);c.line((125,655,1110,655),C['ink'],4)
 c.asset('bus-40',430,650,w=570,view='left');c.asset('FP-056' if kind=='ramp' else 'FP-046',890,655,h=85 if kind=='ramp' else 105)
 if kind=='ramp':
  c.d.polygon([(630,630),(650,625),(810,655),(790,662)],fill=C['blue']);c.arrow((990,590),(805,620),C['green']);c.dim(800,1080,800,'Clear landing')
 elif kind=='shelter':c.asset('FP-176',945,650,h=150);c.asset('FP-046',790,650,h=100)
 elif kind=='queue':people(c,[800,920,1030],655,100,['FP-046','FP-050','FP-072']);c.arrow((1010,770),(700,770),C['green'])
 elif kind=='rear':c.arrow((430,740),(430,815),C['blue']);c.arrow((430,815),(950,815),C['blue']);c.pill(565,302,'Rear-door landing')
 else:c.rect((710,735,1080,795),C['green']);c.arrow((875,865),(875,695),C['blue']);c.pill(885,285,'Island connection')
 c.dot(650,625,1);c.dot(820,680,2);c.dot(1040,800,3)
 c.text(160,855,'Coordinate the door, ramp, platform, and approach as one connected boarding route.',22,C['muted'],width=960)

def draw_stop(c,p,i):
 kind=p['kind'];c.rect((135,660,1100,725),C['walk']);c.line((135,660,1100,660),C['ink'],3)
 if kind=='shelter':c.asset('FP-176',510,660,h=385);people(c,[740,950],660,240,['FP-056','FP-046'])
 elif kind=='sign':c.asset('FP-222',445,660,h=350);people(c,[700,920],660,240,['FP-046','FP-072'])
 elif kind=='seat':c.asset('bench',470,660,w=330,view='left');c.asset('FP-056',805,660,h=215);c.asset('FP-046',1030,660,h=265)
 elif kind=='light':c.asset('FP-167',420,660,h=395);c.d.polygon([(410,320),(200,660),(760,660)],fill=C['bluepale']);c.asset('FP-167',420,660,h=395);people(c,[670,920],660,230,['FP-056','FP-050'])
 else:c.asset('FP-221',460,660,h=325);c.asset('FP-050',690,660,h=260);c.asset('FP-046',950,660,h=260)
 c.arrow((220,795),(1010,795),C['blue'],5);c.label(615,829,'Keep the connected boarding route open',25);c.dot(450,650,1);c.dot(770,685,2);c.dot(1020,795,3)

def draw_ramps(c,p,i):
 # Oblique component schematic, kept as a detail rather than claiming a calibrated 3D view.
 c.rect((170,280,1070,790),C['walk']);c.rect((170,650,1070,790),C['road']);c.line((170,650,1070,650),C['ink'],4)
 kind=p['kind'];c.rect((475,390,765,510),C['mint'],C['green']);c.d.polygon([(475,510),(765,510),(835,650),(405,650)],fill=C['bluepale'],outline=C['ink'])
 for xx in range(425,825,20):
  for yy in range(607,646,18):c.d.ellipse((xx,yy,xx+6,yy+6),fill=C['yellow'])
 c.arrow((620,310),(620,730),C['blue']);c.label(620,414,'Landing',26);
 if kind!='warning':c.label(620,540,'Sloped transition',25)
 c.label(620,690,'Crossing connection',23)
 if kind=='parallel':
  c.rect((475,390,765,510),C['walk']);c.d.polygon([(255,420),(475,420),(475,630),(255,530)],fill=C['bluepale'],outline=C['ink']);c.rect((475,510,765,650),C['mint']);c.arrow((280,470),(610,590));c.label(620,548,'Lower landing',24)
 elif kind=='blended':
  c.d.polygon([(280,440),(960,440),(1060,650),(180,650)],fill=C['bluepale'],outline=C['ink']);c.label(620,525,'Broad transition',26);c.arrow((620,310),(620,740))
 elif kind=='warning':
  c.rect((405,598,835,650),C['yellow'])
  for xx in range(420,825,20):
   for yy in range(607,646,18):c.d.ellipse((xx,yy,xx+6,yy+6),fill=C['orange'])
  c.label(620,547,'Boundary warning surface',25)
 elif kind=='landing':c.asset('person',620,485,h=70,view='top');c.arrow((520,450),(700,450),C['green'],3,True)
 c.dot(465,432,1);c.dot(395,555,2);c.dot(830,645,3);c.text(190,838,'Component relationship only. Slopes, dimensions, and accessibility details require project criteria.',21,C['muted'],width=890,maxlines=2)

def draw_visibility(c,p,i):
 c.rect((150,355,1100,750),C['road']);c.rect((150,265,1100,355),C['walk']);crossing(c,755,355,150,395)
 kind=p['kind'];eye=(280,625);target=(835,330)
 c.d.polygon([eye,(750,340),(915,340)],fill=C['bluepale']);c.dash(eye,target,C['blue'],4)
 c.asset('sedan-blue',280,680,w=195,view='top');c.asset('person',835,330,h=68,view='top')
 if kind=='parking':c.asset('sedan-white',530,435,w=210,view='top');c.pill(450,274,'Move the obstruction back')
 elif kind=='plants':c.asset('grasses',625,350,h=120,view='top');c.pill(440,274,'Keep planting low near the view')
 elif kind=='bike':c.rect((150,360,1100,440),C['green']);c.asset('cyclist',400,415,w=95,view='top');c.dash((400,415),target,C['yellow'],4)
 elif kind=='extension':c.rect((720,300,935,460),C['walk'],r=30);c.asset('person',835,440,h=68,view='top');c.dash(eye,(835,440),C['blue'],4)
 else:c.asset('bus-shelter',590,350,w=210,view='top');c.pill(435,274,'Locate furniture outside the view')
 c.dot(835,320,1);c.dot(580,425,2);c.dot(615,520,3);c.label(585,820,'Check the view between real user positions',25);c.text(175,866,'Sightline shown schematically; required distances depend on the project context.',21,C['muted'],width=920)

def draw_profiles(c,p,i):
 kind=p['kind'];vals=p['profile'];x0=150;x1=1090;base=650
 pts=[(x0+(x1-x0)*k/(len(vals)-1),base-v*2) for k,v in enumerate(vals)]
 if kind=='cushion':pts=[(150,650),(250,650),(290,625),(430,625),(470,650),(550,650),(590,625),(650,625),(690,650),(770,650),(810,625),(950,625),(990,650),(1090,650)]
 c.d.polygon(pts+[(x1,710),(x0,710)],fill=C['road']);c.line(pts,C['ink'],5);c.dash((x0,650),(x1,650),C['line'],2)
 if kind=='cushion':
  c.asset('FP-140',620,650,h=285);c.label(620,292,'Across the street',22);c.dim(470,550,785,'Wheel-path opening');c.pill(310,809,'Raised element');c.pill(910,809,'Raised element')
 elif kind=='crossing':c.asset('FP-056',575,550,h=205);c.asset('FP-046',755,550,h=245);c.dim(405,835,790,'Raised crossing surface')
 elif kind=='driveway':c.asset('FP-075',520,540,h=140);c.asset('sedan-blue',900,646,w=350,view='left');c.dim(405,835,790,'Continuous sidewalk')
 else:c.asset('sedan-blue',640,550,w=320,view='left');c.dim(405,835,790,'Vertical-deflection area')
 c.dot(350,650,1)
 if kind=='cushion':c.dot(510,650,2);c.dot(620,480,3)
 else:c.dot(615,600,2);c.dot(950,650,3)
 c.text(175,863,'Profile proportions are schematic. Heights, lengths, slopes, and vehicle checks are project-specific.',21,C['muted'],width=920,maxlines=2)

def draw_markings(c,p,i):
 kind=p['kind'];c.rect((160,300,1090,765),C['road']);c.rect((160,300,1090,345),C['walk'])
 if kind=='crosswalk':crossing(c,475,345,250,420);c.asset('person',605,320,h=65,view='top');c.arrow((605,280),(605,790),C['blue'])
 elif kind=='arrow':c.asset('FP-213',620,700,h=300);c.dash((350,300),(350,765),C['white'],5);c.dash((890,300),(890,765),C['white'],5)
 else:
  c.rect((160,345,1090,485),C['green']);c.line((160,490,1090,490),C['white'],8);c.asset('cyclist',430,445,w=135,view='top');c.arrow((760,415),(1010,415),C['white'])
  if kind=='buffer':
   c.line((160,585,1090,585),C['white'],8)
   for xx in range(190,1070,95):c.line((xx,495,xx+60,580),C['white'],5)
  elif kind=='green':c.rect((605,345,815,765),C['mint']);c.rect((605,345,815,485),C['green']);c.arrow((700,700),(700,520),C['blue'])
 c.dot(320,495,1);c.dot(620,395,2);c.dot(950,660,3);c.text(185,830,'Use markings to explain the space and movement; coordinate the final device with applicable guidance.',22,C['muted'],width=900,maxlines=2)

def draw_transitplan(c,p,i):
 c.rect((130,280,1100,420),C['walk']);c.rect((130,420,1100,540),C['green']);c.rect((280,540,960,650),C['walk'],r=22);c.rect((130,650,1100,790),C['road']);c.asset('bus-40',620,770,w=500,view='top')
 c.arrow((175,480),(1040,480),C['white']);crossing(c,440,420,130,120);c.arrow((500,320),(500,610),C['blue'])
 kind=p['kind']
 if kind=='queue':
  for x in [590,660,730,800]:c.asset('person',x,620,h=52,view='top')
 elif kind=='alight':c.arrow((740,690),(740,600),C['blue']);c.arrow((740,600),(505,600),C['blue']);c.asset('person',740,625,h=60,view='top')
 elif kind=='continuity':
  for x in [180,340,760,950]:c.arrow((x,480),(x+90,480),C['white'])
  for x in [180,300,680,820,1020]:c.asset('qb-flex-post',x,540,h=45,view='top')
 elif kind=='shared':c.rect((300,420,950,650),C['mint']);c.arrow((175,480),(1040,480),C['green']);c.arrow((500,320),(500,610),C['blue']);c.pill(770,565,'Shared operating area')
 else:c.asset('person',500,385,h=60,view='top')
 c.dot(495,445,1);c.dot(800,600,2);c.dot(1000,480,3);c.label(620,850,'Make the passenger and bicycle movements explicit',25)

def draw_rack(c,p,i):
 c.rect((150,300,1090,770),C['walk']);c.rect((150,680,1090,770),C['mint']);c.arrow((180,725),(1060,725),C['blue'])
 kind=p['kind'];xs=([610] if kind=='footprint' else [370,610,850]) if kind not in ['cargo','door'] else [400,820]
 for x in xs:
  c.rect((x-65,375,x+65,625),C['bluepale'],C['blue'],r=12,width=2);c.asset('bike-rack',x,530,w=115,view='top')
  # Unoccupied bicycle in orthographic plan: no rider is implied by a parked cycle.
  c.line((x,440,x,600),C['ink'],5);c.line((x-26,470,x+26,470),C['ink'],6);c.line((x,480,x,565),C['green'],8);c.rect((x-5,423,x+5,465),C['ink'],r=4);c.rect((x-5,575,x+5,617),C['ink'],r=4);c.d.ellipse((x-13,543,x+13,559),fill=C['ink'])
 if kind=='cargo':c.rect((330,330,470,650),None,C['orange'],r=12,width=4);c.label(400,270,'Long-cycle bay',23)
 elif kind=='door':c.rect((550,300,710,410),C['paper']);c.arrow((630,320),(630,640),C['green']);c.label(630,270,'Door approach',23)
 elif kind=='aisle':c.dim(175,1070,835,'Connected approach aisle')
 elif kind=='curb':c.rect((150,300,1090,330),C['road']);c.line((150,330,1090,330),C['ink'],4);c.arrow((185,725),(185,520),C['blue'])
 else:c.dim(545,675,835,'Full bicycle footprint')
 c.dot(350,495,1);c.dot(600,645,2);c.dot(1010,725,3)

# Crosswalk and circulation detail plans.
def draw_crosspath(c,p,i):
 kind=p['kind'];c.rect((150,285,1100,410),C['walk']);c.rect((150,410,1100,700),C['road']);c.rect((150,700,1100,810),C['walk']);crossing(c,500,410,220,290)
 c.arrow((610,315),(610,785),C['blue']);c.asset('FP-056',815,360,h=80)
 if kind=='group':people(c,[520,600,680],395,90,['FP-046','FP-065','FP-050'])
 elif kind=='desire':c.dash((920,325),(400,770),C['orange'],6);c.pill(930,265,'Direct destination')
 elif kind=='landing':c.rect((470,700,750,810),C['mint']);c.asset('tree-street',905,795,h=130,view='top')
 elif kind=='island':c.rect((300,520,920,590),C['walk'],r=30);c.rect((500,520,720,590),C['mint']);c.arrow((610,315),(610,785),C['blue'])
 else:c.arrow((200,350),(610,350),C['blue'])
 c.dot(585,350,1);c.dot(705,550,2);c.dot(595,750,3)
 c.label(615,858,'Connect the approach, crossing, and landing',26)

def draw_transitions(c,p,i):
 kind=p['kind'];c.rect((150,650,1090,720),C['road'])
 path=([(150,650),(350,650),(465,595),(1090,595)] if kind=='entry' else [(150,595),(900,595),(1030,650),(1090,650)] if kind=='exit' else [(150,650),(350,650),(465,595),(900,595),(1030,650),(1090,650)])
 c.d.polygon(path+[(1090,680),(150,680)],fill=C['mint']);c.line(path,C['green'],5)
 c.asset('FP-116',680,595,h=250);c.arrow((230,420),(1010,420),C['green'])
 if kind=='driveway':c.rect((570,595,770,680),C['bluepale']);c.asset('sedan-blue',960,650,w=220,view='left');c.pill(670,755,'Vehicle crossing')
 elif kind=='entry':c.dim(345,465,770,'Entry transition');c.pill(750,755,'Raised bikeway')
 else:c.dim(900,1030,770,'Exit transition');c.pill(580,755,'Continue the riding line')
 c.dot(350,650,1);c.dot(680,620,2);c.dot(1010,650,3);c.text(180,850,'Grade transitions and usable width must be checked together.',23,C['muted'],width=920)

def draw_side(c,p,i):
 c.rect((150,300,1100,500),C['walk']);c.rect((150,500,1100,790),C['road']);c.rect((475,280,775,790),C['road']);kind=p['kind']
 if kind in ['sidewalk','raised']:c.rect((475,350,775,480),C['walk']);c.line((475,350,775,350),C['ink'],3);c.line((475,480,775,480),C['ink'],3)
 else:
  c.rect((475,300,550,500),C['walk'],r=15);c.rect((700,300,775,500),C['walk'],r=15);crossing(c,550,350,150,130,travel='vertical')
 c.arrow((200,415),(1060,415),C['blue']);c.arrow((625,720),(625,515),C['green']);c.asset('person',350,440,h=65,view='top');c.asset('sedan-blue',625,740,h=200,view='top',rotate=90)
 if kind=='raised':
  for y in [332,490]:
   for x in range(490,770,42):c.d.polygon([(x,y),(x+17,y-20),(x+34,y)],fill=C['white'])
 c.dot(420,415,1);c.dot(625,460,2);c.dot(790,515,3);c.label(620,850,'Preserve the walking route through the entrance',25)

def draw_drain(c,p,i):
 c.rect((130,305,1110,470),C['green']);c.rect((130,470,1110,590),C['bluepale']);c.rect((130,590,1110,775),C['road']);kind=p['kind']
 if kind=='planting':
  c.rect((130,470,1110,590),C['mint']);
  for x in [250,450,750,950]:c.asset('grasses',x,565,w=100,view='top')
 else:
  for x in [180,380,710,910]:c.rect((x,500,x+130,555),C['darkroad'],C['ink'],r=10)
 c.arrow((180,655),(610,655),C['blue']);c.arrow((610,655),(610,510),C['blue']);c.arrow((610,510),(1040,510),C['blue'])
 if kind=='inlet':
  c.rect((880,480,1040,565),C['muted']);
  for x in range(894,1030,20):c.line((x,487,x,558),C['line'],5)
 elif kind=='planting':c.rect((575,560,650,590),C['bluepale']);c.arrow((610,655),(610,520),C['blue'])
 c.asset('cyclist',390,405,w=150,view='top');c.dot(570,655,1);c.dot(630,540,2);c.dot(940,375,3)
 c.label(610,850,'Design the water path alongside the movement path',25)

def draw_vehicle(c,p,i):
 c.rect((145,665,1100,740),C['road']);c.line((145,665,1100,665),C['ink'],3);c.line((205,665,205,740),C['white'],9);c.line((1030,665,1030,740),C['white'],9)
 c.rect((350,270,900,665),C['bluepale'],r=40);c.asset(p['asset'],625,665,h=380 if p['kind']=='bus' else 315)
 c.dim(350,900,800,'Operating envelope');c.dim(205,1030,875,'Marked lane allocation')
 c.dot(625,620,1);c.dot(375,460,2);c.dot(990,690,3);c.label(625,245,'Body + projecting equipment + operating allowance',24)

def draw_waiting(c,p,i):
 kind=p['kind'];c.rect((150,300,1100,770),C['road']);c.rect((150,300,1100,400),C['walk']);crossing(c,680,400,170,370)
 if kind=='bike':
  c.rect((150,400,650,560),C['green']);
  for x in [280,420,560]:c.asset('cyclist',x,535,w=105,view='top')
  c.arrow((200,480),(620,480),C['white'])
 elif kind=='ped':
  c.rect((590,300,950,400),C['mint']);people(c,[650,730,810,890],395,75,['FP-046','FP-050','FP-056','FP-065'])
 else:
  c.rect((400,490,1050,610),C['walk'],r=35);c.rect((680,490,850,610),C['mint']);people(c,[710,775,830],590,72,['FP-046','FP-056','FP-065'])
 c.arrow((770,350),(770,745),C['blue']);c.dot(600,390,1);c.dot(840,500,2);c.dot(880,740,3);c.label(610,845,'Waiting space is part of the movement system',25)

def draw_public(c,p,i):
 kind=p['kind'];c.rect((140,300,1100,735),C['walk']);c.rect((140,600,1100,735),C['mint']);c.arrow((180,665),(1060,665),C['blue'])
 if kind=='dining':
  for x in [330,620,900]:c.asset('cafe-set',x,550,w=230,view='top')
  c.dash((170,580),(1070,580),C['orange'],3);c.label(620,270,'Occupied furniture + service space',24)
 elif kind=='market':
  for x in [330,650,950]:c.asset('vendor-cart',x,480,w=180,view='top')
  for x in [320,430,620,850,1000]:c.asset('person',x,565,h=65,view='top')
  c.label(620,270,'Stalls and browsing zone',24)
 else:
  c.rect((520,300,700,370),C['paper']);c.label(610,270,'Entry',24)
  for x in [620,730,840,950]:c.asset('person',x,500,h=70,view='top')
  c.arrow((1000,540),(630,540),C['green']);c.arrow((630,540),(630,380),C['green'])
 c.dot(310,430,1);c.dot(670,545,2);c.dot(1000,665,3);c.label(620,830,'Keep active frontage beside the through route',26)

# A consistent shallow axonometric ground plane, populated by the supplied matching views.
def iso(x,y,z=0):return (130+.98*x+.67*y,530+.33*x-.43*y-z)
def poly(c,pts,fill,outline=None,width=2):c.d.polygon([iso(*p) for p in pts],fill=fill,outline=outline);
def band(c,y1,y2,color):poly(c,[(0,y1),(720,y1),(720,y2),(0,y2)],color)
def axo_obj(c,key,x,y,h=None,w=None,view='front34',z=0):
 xx,yy=iso(x,y,z)
 a=rawasset(key,view)
 hh=h if h else a.height*w/a.width
 if yy-hh<220:
  return c.asset(key,xx,yy,h=max(45,yy-220),view=view)
 return c.asset(key,xx,yy,h=h,w=w,view=view)
def axo_line(c,a,b,col,width=4):c.line([iso(*a),iso(*b)],col,width)
def axo_arrow(c,a,b,col=C['white'],width=5):c.arrow(iso(*a),iso(*b),col,width)
def axo_dot(c,x,y,n):xx,yy=iso(x,y);c.dot(xx,yy,n)

def draw_axo(c,p,i):
 family=c.r['family'];mode=p['mode'];basey=420
 # Thin ground slab, not a pseudo-3D block composition.
 poly(c,[(0,0),(720,0),(720,basey),(0,basey)],C['road'],C['line'])
 band(c,0,155,C['road']);band(c,155,195,C['bluepale']);band(c,195,285,C['green']);band(c,285,420,C['walk'])
 axo_line(c,(0,285),(720,285),C['ink'],3);axo_line(c,(0,195),(720,195),C['white'],3)
 axo_arrow(c,(45,235),(235,235));axo_arrow(c,(420,235),(650,235))
 if family=='axo-separation':
  if mode=='parking':
   band(c,80,155,C['road']);axo_obj(c,'sedan-blue',400,132,w=285);axo_obj(c,'sedan-white',90,132,w=200)
  elif mode=='median':
   poly(c,[(20,160,10),(700,160,10),(700,185,10),(20,185,10)],C['walk'],C['ink'])
   for x in [80,380,650]:axo_obj(c,'qb-bollard',x,172,h=65)
  else:
   count=5 if mode=='posts' else 4
   for k in range(count):axo_obj(c,p['asset'],75+k*(580/(count-1)),175,h=100 if mode=='posts' else None,w=155 if mode=='curbs' else (125 if mode=='planters' else None))
  axo_obj(c,'cyclist',370,245,h=130);axo_obj(c,'person',570,360,h=100);axo_obj(c,'tree-street',90,370,h=190)
  axo_dot(c,620,175,1);axo_dot(c,240,240,2);axo_dot(c,105,175,3)
 elif family=='axo-furniture':
  band(c,195,285,C['walk']);band(c,285,420,C['mint']);
  axo_obj(c,p['asset'],370,245,h={'tree':270,'bench':95,'light':255,'bin':90,'hydrant':100}[mode]);axo_obj(c,'person',165,350,h=105);axo_obj(c,'person',595,350,h=105)
  if mode=='bench':axo_obj(c,'tree-street',80,240,h=235)
  if mode=='light':axo_obj(c,'bench',590,245,w=150)
  if mode=='hydrant':
   poly(c,[(230,205),(490,205),(490,285),(230,285)],C['bluepale']);axo_obj(c,p['asset'],370,245,h=100)
  axo_arrow(c,(60,350),(645,350),C['blue']);axo_dot(c,530,350,1);axo_dot(c,340,245,2);axo_dot(c,660,245,3)
 elif family=='axo-bikeparking':
  band(c,195,420,C['walk']);band(c,320,420,C['mint'])
  if mode=='corral':
   band(c,40,160,C['bluepale']);
   for x in [90,270,450,630]:axo_obj(c,'bike-rack',x,110,w=110)
   for x in [20,700]:axo_obj(c,'qb-flex-post',x,100,h=70)
  elif mode=='perpendicular':
   for x in [110,270,430,590]:axo_obj(c,'bike-rack',x,265,w=115,view='rear34')
  elif mode=='cargo':
   for x in [120,590]:axo_obj(c,'bike-rack',x,255,w=110)
   poly(c,[(250,215),(480,215),(480,305),(250,305)],C['bluepale'],C['blue']);axo_obj(c,'cyclist',355,265,h=130)
  else:
   for x in [150,380,610]:axo_obj(c,'bike-rack',x,255,w=130)
  if mode=='transit':axo_obj(c,'bus-stop-sign',60,255,h=180);axo_obj(c,'bus-40',380,85,w=375)
  else:axo_obj(c,'person',100,370,h=105)
  axo_arrow(c,(35,365),(675,365),C['blue']);axo_dot(c,365,255,1);axo_dot(c,600,365,2);axo_dot(c,65,310,3)
 elif family=='axo-boarding':
  band(c,130,240,C['walk']);band(c,240,320,C['green']);band(c,320,420,C['walk'])
  for y in [243,269,295]:poly(c,[(190,y),(278,y),(278,y+12),(190,y+12)],C['white'])
  axo_obj(c,'bus-60' if mode=='long' else 'bus-40',370,105,w=500 if mode=='long' else 430)
  if mode=='shelter':axo_obj(c,'bus-shelter',480,180,h=180)
  elif mode=='modular':
   # Flat black modular deck; the old asset's chevrons do not represent a
   # Vectorial platform. Show modules, boarding warning and access separately.
   poly(c,[(135,140,7),(650,140,7),(650,225,7),(135,225,7)],C['ink'])
   for x in range(150,650,35):axo_line(c,(x,140,7),(x,225,7),C['muted'],1)
   poly(c,[(135,140,8),(650,140,8),(650,156,8),(135,156,8)],C['yellow'])
   poly(c,[(135,140,0),(650,140,0),(650,140,7),(135,140,7)],C['red'])
   poly(c,[(190,225,7),(278,225,7),(278,320,0),(190,320,0)],C['ink'])
  elif mode=='crossing':
   poly(c,[(170,240),(290,240),(290,320),(170,320)],C['bluepale'])
   for y in [243,269,295]:poly(c,[(180,y),(290,y),(290,y+12),(180,y+12)],C['white'])
   axo_obj(c,'person',200,370,h=105);axo_obj(c,'person',140,380,h=100)
  elif mode=='long':
   axo_obj(c,'bench',580,185,w=125);axo_obj(c,'bus-stop-sign',90,185,h=130)
  else:axo_obj(c,'bus-stop-sign',600,190,h=170)
  axo_obj(c,'person',270,185,h=105);axo_obj(c,'cyclist',525,280,h=115);axo_arrow(c,(90,280),(190,280));axo_arrow(c,(240,385),(240,200),C['blue'])
  axo_dot(c,400,135,1);axo_dot(c,620,280,2);axo_dot(c,220,300,3)
 elif family=='axo-frontage':
  band(c,195,420,C['walk']);band(c,260,340,C['mint'])
  if mode=='entry':
   axo_obj(c,'bldg-storefronts',440,430,w=370);axo_arrow(c,(400,275),(400,400),C['blue']);axo_obj(c,'person',520,350,h=105)
  elif mode=='school':
   axo_obj(c,'school-bus',380,90,w=420)
   for x in [180,270,420,510]:axo_obj(c,'person',x,380,h=90 if x in [270,510] else 110)
  elif mode=='seat':axo_obj(c,'bench',370,380,w=185);axo_obj(c,'tree-street',70,380,h=235);axo_obj(c,'person',560,380,h=105)
  else:
   axo_obj(c,p['asset'],390,390,w=230);axo_obj(c,'person',190,380,h=105);axo_obj(c,'person',570,380,h=105)
  axo_arrow(c,(60,300),(650,300),C['blue']);axo_dot(c,420,370,1);axo_dot(c,160,300,2);axo_dot(c,670,300,3)
 elif family=='axo-loading':
  band(c,195,420,C['walk']);band(c,305,420,C['mint']);axo_obj(c,p['asset'],370,115,w=390 if mode in ['liftgate','food'] else 330)
  if mode=='liftgate':poly(c,[(70,60),(240,60),(240,165),(70,165)],C['bluepale'],C['blue']);axo_arrow(c,(140,100),(140,285),C['blue'])
  elif mode=='food':
   for x in [200,360,520]:axo_obj(c,'person',x,255,h=105)
   axo_obj(c,'trash-can',620,245,h=75)
  elif mode=='service':poly(c,[(150,150),(620,150),(620,270),(150,270)],C['bluepale']);axo_obj(c,'qb-cone',200,260,h=70);axo_obj(c,'qb-cone',570,260,h=70)
  elif mode=='delivery':
   axo_arrow(c,(190,160),(190,290),C['blue']);axo_obj(c,'person',210,245,h=110)
  else:axo_obj(c,'person',300,255,h=110);axo_obj(c,'person',480,255,h=110)
  axo_arrow(c,(50,365),(650,365),C['blue']);axo_dot(c,330,150,1);axo_dot(c,530,245,2);axo_dot(c,620,365,3)
 elif family=='axo-planting':
  band(c,195,420,C['walk']);band(c,195,280,C['mint']);
  if mode=='wells':
   for x in [90,370,650]:
    poly(c,[(x-50,205),(x+50,205),(x+50,275),(x-50,275)],C['sand']);axo_obj(c,'tree-street',x,255,h=220)
  elif mode=='low':
   for x in [100,320,550]:axo_obj(c,'grasses',x,250,w=140)
  elif mode=='large':axo_obj(c,'qb-planter-wood',340,245,w=260);axo_obj(c,'person',590,275,h=105)
  elif mode=='shade':axo_obj(c,'tree-jacaranda',310,245,h=285);axo_obj(c,'bench',500,255,w=180)
  else:
   for x in [100,250,550,690]:axo_obj(c,'hedge',x,245,w=160)
   axo_arrow(c,(400,380),(400,200),C['blue'])
  axo_arrow(c,(45,365),(665,365),C['blue']);axo_obj(c,'person',560,365,h=105);axo_dot(c,240,245,1);axo_dot(c,610,365,2);axo_dot(c,450,245,3)
 elif family=='axo-maintenance':
  if mode=='sweeper':
   poly(c,[(20,205),(700,205),(700,275),(20,275)],C['mint']);axo_arrow(c,(30,240),(665,240),C['blue']);
   for x in [70,350,650]:axo_obj(c,'qb-flex-post',x,175,h=90)
   c.pill(540,276,'Equipment clearance corridor')
  elif mode=='drainage':
   for x in [90,280,600]:axo_obj(c,'qb-modular-curb',x,175,w=170)
   axo_arrow(c,(40,150),(470,150),C['blue']);axo_arrow(c,(470,150),(470,195),C['blue'])
  elif mode=='removable':
   for x in [100,290,620]:axo_obj(c,'qb-bollard',x,175,h=90)
   axo_arrow(c,(470,70),(470,270),C['blue']);c.pill(560,276,'Managed access opening')
  elif mode=='replace':
   for x in [120,600]:axo_obj(c,'qb-planter-concrete',x,175,w=150)
   poly(c,[(300,145),(450,145),(450,195),(300,195)],C['bluepale'],C['blue']);axo_arrow(c,(365,70),(365,160),C['blue'])
  else:
   for x in [100,260,420,580]:axo_obj(c,'qb-cone',x,170,h=70)
   axo_obj(c,'person',390,240,h=110);axo_obj(c,'qb-barricade',640,220,w=110)
  axo_obj(c,'person',210,365,h=105);axo_dot(c,460,245,1);axo_dot(c,620,175,2);axo_dot(c,140,175,3)
 # Lower explanatory keys keep the geometry readable at card scale.
 c.pill(290,816,'Physical elements');c.pill(625,816,'Connected routes');c.pill(960,816,'Clear operating space')
 c.text(180,875,'Oblique concept view • asset positions show relationships, not surveyed dimensions.',21,C['muted'],width=930)

DRAW={'sidewalk-zones':draw_sidewalk,'pinchpoints':draw_pinch,'rideable':draw_rideable,'passing':draw_passing,'doors':draw_doors,'curb-extensions':draw_curb,'refuges':draw_refuge,'boarding-access':draw_boarding,'stop-amenities':draw_stop,'ramps':draw_ramps,'daylighting':draw_visibility,'profiles':draw_profiles,'marking-meaning':draw_markings,'transit-conflicts':draw_transitplan,'rack-access':draw_rack,'crossing-path':draw_crosspath,'transitions':draw_transitions,'side-streets':draw_side,'drainage':draw_drain,'vehicles':draw_vehicle,'waiting':draw_waiting,'public-realm':draw_public}

def contact(records,name,cols=5,tw=320,th=225):
 rows=math.ceil(len(records)/cols);im=Image.new('RGB',(cols*tw,rows*th),'white');d=ImageDraw.Draw(im)
 for i,r in enumerate(records):
  a=Image.open(THUMB/(r['id']+'.webp')).convert('RGB');a=a.resize((tw,200));x=(i%cols)*tw;y=(i//cols)*th;im.paste(a,(x,y));d.text((x+6,y+204),r['id'][7:][:47],font=font(12),fill=C['ink'])
 im.save(ART/name,quality=90)

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--sample',action='store_true');ap.add_argument('--only');args=ap.parse_args()
 assert len(REC)==138,(len(REC),'recipes');assert len(set(r['id'] for r in REC))==138
 for p in [OUT,THUMB,ART]:p.mkdir(parents=True,exist_ok=True)
 targets=REC
 if args.sample:
  keys=['axo-separation','axo-boarding','axo-frontage','sidewalk-zones','rideable','passing','doors','ramps','profiles','vehicles']
  targets=[next(r for r in REC if r['family']==k) for k in keys]
 if args.only:targets=[r for r in REC if args.only in r['id'] or args.only==r['family']]
 qa=[]
 for j,r in enumerate(targets):
  c=Canvas(r);(draw_axo if r['view']=='axonometric' else DRAW[r['family']])(c,r['params'],r['variant']);q=c.save();q.update(id=r['id'],bytes=(OUT/(r['id']+'.webp')).stat().st_size);qa.append(q)
  if (j+1)%10==0:print(f'Rendered {j+1}/{len(targets)}',flush=True)
 if not args.sample and not args.only:
  public=[{k:v for k,v in r.items() if k not in ['notes','params','variant']} for r in REC]
  (ROOT/'data/illustrations/details.json').write_text(json.dumps(public,indent=2)+'\n')
  (ROOT/'data/illustrations/details-recipes.json').write_text(json.dumps(REC,indent=2)+'\n')
  for st in range(0,len(REC),30):contact(REC[st:st+30],f'details-contact-{st//30+1:02d}.jpg')
 else:contact(targets,'details-sample-contact.jpg')
 (ART/('details-sample-qa.json' if args.sample else 'details-qa.json')).write_text(json.dumps(qa,indent=2)+'\n')
 print(json.dumps({'count':len(targets),'families':len(set(r['family'] for r in targets)),'axonometric':sum(r['view']=='axonometric' for r in targets),'bytes':sum(q['bytes'] for q in qa),'largest':max(q['bytes'] for q in qa),'text_bbox_checks':sum(q['text_boxes'] for q in qa)},indent=2))
if __name__=='__main__':main()
