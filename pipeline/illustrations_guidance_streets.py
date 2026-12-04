#!/usr/bin/env python3
"""Clause-specific explanations for figure-free Los Angeles street guidance.

Every row is manually selected from an actual local source paragraph. Source page
validation rejects existing figures/images or a reference to a numbered figure.
Geometry is schematic; this renderer deliberately prints no invented dimensions.
"""
from __future__ import annotations
import argparse, hashlib, html, json, math, re
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from illustrations_plans import Plan, C, ROOT, ASSETS, FONTS, SS, W, H, font

OUT=ROOT/'public/illustrations/guidance-streets'
QA=ROOT/'artifacts/illustrations'
PDF='https://planning.lacity.gov/odocument/c9596f05-0f3a-4ada-93aa-e70bbde68b0b/Complete_Street_Design_Guide.pdf'

class Diagram(Plan):
    def p(self,x,y):
        if self.spec.get("view")=="section": y=(y-18)*1.45
        return super().p(x,y)
    def arrow(self, pts, color=None, width=.6, dashed=False):
        color=color or C['blue']; self.line(pts,color,width,dash=(2.1,1.4) if dashed else None)
        x,y=pts[-1];x0,y0=pts[-2];a=math.atan2(y-y0,x-x0);n=2.2
        self.poly([(x,y),(x-n*math.cos(a-.55),y-n*math.sin(a-.55)),(x-n*math.cos(a+.55),y-n*math.sin(a+.55))],color)
    def box(self,x,y,w,h,label=None,color=None):
        self.rect(x-w/2,y-h/2,x+w/2,y+h/2,color or C['gray'],C['white'],radius=.7)
        if label:self.label(x,y,label,16)
    def bench(self,x,y,vertical=False):
        self.rect(x-4 if not vertical else x-1.3,y-1.3 if not vertical else y-4,x+4 if not vertical else x+1.3,y+1.3 if not vertical else y+4,C['emerald'],radius=.4)
        for d in [-.6,0,.6]:
            self.line([(x-3.5,y+d),(x+3.5,y+d)] if not vertical else [(x+d,y-3.5),(x+d,y+3.5)],C['pale'],.12)
    def pole(self,x,y,label=None):
        self.ellipse(x,y,.8,.8,C['slate'],C['white'],.15)
        if label:self.label(x,y-3,label,14)
    def rack(self,x,y,occupied=True):
        self.asset('bike-rack',x,y,length=5.5)
        if occupied:self.asset('cyclist',x,y+1.3,length=7)
    def hatchbox(self,box,color=None):
        self.rect(*box,color or C['light']);self.hatch(box,spacing=2,fill=C['gray'])
    def notes(self, pts, note, other1, other2):
        values=[('Clause in context',note),other1,other2]
        for i,(pt,(title,body)) in enumerate(zip(pts,values),1): self.feature(i,*pt,title,body)
    def finish(self):
        im=super().finish();d=ImageDraw.Draw(im)
        def f(n,w='Regular'):return ImageFont.truetype(str(FONTS/f'AlbertSans-{w}.ttf'),n)
        d.rectangle((48,29,1555,59),fill=C['white'])
        d.text((54,35),f"{self.spec['view'].upper()}  /  SOURCE EXPLANATION",font=f(21,'Bold'),fill=C['slate'])
        d.rectangle((1225,191,1535,224),fill=C['white'])
        d.text((1236,197),'NOTES',font=f(21,'Bold'),fill=C['slate'])
        d.rectangle((45,913,1550,994),fill=C['white'])
        d.text((55,921),'SDS SCHEMATIC · NTS',font=f(19,'Bold'),fill=C['slate'])
        d.text((340,921),'Explanatory paths; dimensions are not prescribed.',font=f(21),fill=C['muted'])
        d.text((55,960),f"Los Angeles Complete Streets Design Guide · p. {self.spec['page_number']} · SDS explanatory figure, not an issued detail",font=f(18),fill=C['slate'])
        return im

def sidewalk(p):
    p.rect(-79,-48,79,-29,C['light'])
    p.label(-47,-39,'BUILDING FRONTAGE',19)
    p.rect(-79,-29,79,19,C['sidewalk'])
    p.rect(-79,-9,79,4,'#FAFBF8')
    for y in [-9,4]:p.line([(-79,y),(79,y)],C['gray'],.18,dash=(2,2))
    p.rect(-79,19,79,48,C['road']);p.line([(-79,19),(79,19)],C['white'],.5)
    p.label(-62,-19,'FRONTAGE',14);p.label(-62,11,'AMENITY',14)
    p.arrow([(-72,-2),(70,-2)],dashed=True);p.person(-51,-2);p.person(54,-2,270)
    p.label(-56,40,'ROADWAY',16,C['white'])

def frontage_scene(p,s):
    k=s['variant'];sidewalk(p)
    # Entry opening is continuous with the route, not hidden behind furniture.
    p.rect(-7,-33,7,-28,C['white']);p.label(0,-38,'ENTRY',16)
    if k=='entry':
        p.planter(-22,-20,12,8);p.planter(22,-20,12,8);p.arrow([(0,-2),(0,-27)]);pts=[(0,-15),(22,-20),(-30,-2)]
        rest=[('Entry furniture','Planters remain beside the doorway connection.'),('Continuous route','Passage remains open beyond the entry.')]
    elif k=='canopy':
        p.rect(-36,-27,36,-11,C['pale']);p.line([(-36,-27),(-36,-11),(36,-11),(36,-27)],C['emerald'],.4)
        for x in [-32,32]:p.pole(x,-14)
        p.arrow([(0,-2),(0,-27)]);pts=[(32,-14),(0,-20),(-27,-2)]
        rest=[('Overhead shelter','The canopy covers the entrance area.'),('Open walking line','The columns stay beside the walking route.')]
    elif k=='merchandise':
        for x in [-25,0,25]:p.box(x,-22,16,6,'DISPLAY')
        for x in [-18,9,32]:p.person(x,-15)
        p.line([(-38,-11),(38,-11)],C['emerald'],.4);pts=[(9,-15),(0,-22),(35,-2)]
        rest=[('Display footprint','Goods remain in the frontage area.'),('Through movement','Shoppers do not consume the clear route.')]
    elif k=='diverters':
        for x in [-26,0,26]:p.box(x,-21,17,7,'RACK')
        for x in [-40,40]:p.box(x,-18,2,15,color=C['emerald'])
        pts=[(-40,-13),(0,-21),(35,-2)];rest=[('Defined display edge','The display is contained behind the diverters.'),('Predictable route','A continuous clear line passes the display.')]
    elif k=='portable-sign':
        p.box(-15,-18,6,9,'A');p.rack(30,12);p.arrow([(0,-2),(0,-27)]);pts=[(-15,-18),(0,-16),(30,12)]
        rest=[('Doorway access','The sign does not occupy the entrance route.'),('Separate amenity zone','Curbside fixtures have their own footprint.')]
    elif k=='seating':
        for x in [-27,27]:p.bench(x,12);p.person(x,8)
        p.arrow([(0,-2),(0,17)]);pts=[(-27,8),(0,12),(0,-2)];rest=[('Curbside connection','A gap between seats provides curb access.'),('Through movement','Seating does not interrupt the walking line.')]
    elif k=='facing-seats':
        p.bench(-14,-19,True);p.bench(14,-19,True);p.person(-9,-19);p.person(9,-19)
        pts=[(0,-19),(-14,-19),(0,-2)];rest=[('Seats face inward','The arrangement supports conversation.'),('Clear route beside seating','Social space sits outside through movement.')]
    elif k=='equipment-gap':
        for x in [-39,39]:p.bench(x,11);p.tree(x-14,11,8)
        p.box(0,34,19,9,'TRUCK');p.arrow([(0,30),(0,10),(0,-17)],width=1.2)
        pts=[(0,10),(-39,11),(0,34)];rest=[('Grouped street furniture','Fixtures leave a usable gap between clusters.'),('Curbside activity','Equipment can move between vehicle and site.')]
    elif k=='dining-front':
        for x in [-25,0,25]:p.asset('cafe-set',x,-20,length=11)
        p.person(12,-12);pts=[(12,-12),(0,-20),(35,-2)];rest=[('Dining footprint','Tables and occupied chairs fit behind the route.'),('Pedestrian route','Include servers and bags in the occupied area.')]
    elif k=='dining-curb':
        for x in [-28,0,28]:p.asset('cafe-set',x,11,length=10)
        p.arrow([(0,-27),(0,-2),(0,7)]);p.planter(-43,14,7,5);p.planter(43,14,7,5)
        pts=[(0,-2),(28,11),(43,14)];rest=[('Dining away from frontage','Curbside tables require crossing the route.'),('Traffic edge','A separate buffer protects the dining area.')]
    elif k=='dining-diverters':
        for x in [-20,8]:p.asset('cafe-set',x,-19,length=12)
        for x in [-34,25]:p.box(x,-18,2,18,color=C['emerald'])
        p.arrow([(-47,-12),(-38,-2),(55,-2)],dashed=True);pts=[(-34,-12),(8,-19),(45,-2)];rest=[('Dining zone','Occupied chairs remain within the dining area.'),('Guided path','The end treatment guides people to the clear route.')]
    elif k=='dining-access':
        for x in [-32,0]:p.asset('cafe-set',x,-20,length=11)
        p.rect(35,17,55,20,C['blue']);p.arrow([(45,25),(45,-2),(45,-25)]);p.box(45,32,18,8,'ACCESS')
        pts=[(45,12),(-32,-20),(45,-22)];rest=[('Dining kept away','Tables avoid the accessible loading connection.'),('Building destination','The curb connection continues to the frontage.')]
    elif k=='art':
        p.poly([(-8,-24),(0,-11),(9,-25)],C['blue']);p.ellipse(0,-24,7,2,C['emerald']);p.person(13,-18)
        p.arrow([(20,-2),(20,-18),(13,-18)]);pts=[(0,-18),(20,-13),(-23,-2)];rest=[('Accessible viewing','The artwork can be approached from the route.'),('Walking zone preserved','The sculpture is outside through movement.')]
    elif k=='newsrack':
        for x in [-21,-7,7,21]:p.box(x,12,12,7,'NEWS')
        pts=[(0,12),(32,12),(0,-2)];rest=[('One organized group','Units share an amenity area.'),('Clear walking line','The bank of racks stays beside the route.')]
    elif k=='wayfinding':
        p.box(0,11,13,5,'MAP');p.person(0,6);p.arrow([(0,1),(0,-18),(48,-18)])
        pts=[(0,6),(0,11),(32,-18)];rest=[('Visible information','The map faces the pedestrian approach.'),('Connected destination','Wayfinding links users to the onward route.')]
    elif k=='pole-consolidation':
        p.pole(-20,12);p.box(-20,12,10,4,'A / B');p.rect(7,6,33,18,C['pale']);p.label(20,12,'BOARD',15)
        p.car(0,26,1,'bus-40');p.arrow([(20,-2),(20,16)]);pts=[(-20,12),(20,12),(0,26)];rest=[('Clear boarding space','Pole consolidation frees the passenger area.'),('Shared transit stop','Multiple routes use the same curb location.')]
    elif k=='sign-sight':
        p.pole(5,12);p.box(5,12,12,4,'SIGN');p.tree(-35,12,10);p.car(52,30)
        p.arrow([(45,27),(7,12)],dashed=True);pts=[(5,12),(-35,12),(30,22)];rest=[('Separate landscaping','The tree is outside the viewing line.'),('Visible approach','Drivers can see the sign before reaching it.')]
    elif k=='two-post':
        p.box(0,12,25,5,'INFORMATION');p.pole(-10,12);p.pole(10,12);pts=[(-10,12),(0,-2),(10,12)]
        rest=[('Continuous pedestrian space','The two supports remain in the amenity zone.'),('Both supports count','Check every post, not only the panel footprint.')]
    elif k=='transit-map':
        p.asset('bus-shelter',-25,12,length=26);p.box(17,12,13,5,'MAP');p.person(17,6);p.rect(30,5,50,18,C['pale'])
        pts=[(17,6),(40,12),(-25,12)];rest=[('Boarding remains clear','The map-reading space avoids the boarding area.'),('Waiting area','The shelter and map serve the same stop.')]
    elif k=='tactile-map':
        p.box(0,13,17,6,'MAP');p.rect(-7,7,7,10,C['blue']);p.person(0,3);p.arrow([(28,-2),(0,-2),(0,6)])
        pts=[(0,8),(0,3),(25,-2)];rest=[('Approach space','Readers can reach the information face.'),('Route connection','The reading area is connected to the walkway.')]
    elif k=='parking-rack':
        for x in [-23,0,23]:p.rack(x,12)
        p.rect(-37,5,37,18,C['pale']);
        for x in [-23,0,23]:p.rack(x,12)
        p.arrow([(45,-2),(37,6),(28,12)]);pts=[(28,12),(0,12),(-30,-2)];rest=[('Occupied rack footprint','The bicycle extends beyond the bare rack.'),('Through passage','Maneuvering remains outside the clear path.')]
    elif k=='rack-entry':
        p.rack(-23,12);p.rack(23,12);p.arrow([(0,-2),(0,-27)]);p.line([(-23,12),(0,-28),(23,12)],C['blue'],.4,dash=(2,2))
        pts=[(-23,12),(0,-20),(23,12)];rest=[('Close to the entrance','Bicycle parking is visible from an active doorway.'),('Open sight line','Tall screening does not hide parked bicycles.')]
    elif k=='rack-transit':
        for x in [-50,-35]:p.rack(x,12)
        p.car(20,26,1,'bus-40');p.rect(4,5,17,18,C['pale']);p.rect(31,5,44,18,C['pale']);p.arrow([(10,-2),(10,17)]);p.arrow([(37,-2),(37,17)])
        pts=[(-35,12),(10,12),(37,12)];rest=[('Front-door connection','The boarding path remains open.'),('Rear-door connection','Bicycle parking also avoids the rear door.')]
    elif k=='rack-cluster':
        for x in [-26,-13,0,13,26]:p.rack(x,-19)
        p.rect(-39,-29,39,-10,C['pale']);
        for x in [-26,-13,0,13,26]:p.rack(x,-19)
        p.arrow([(49,-2),(40,-18)]);pts=[(0,-19),(40,-18),(0,-2)];rest=[('Shared access aisle','Each rack remains reachable.'),('Walkway beside the cluster','High-capacity parking avoids the through route.')]
    elif k=='rack-shelter':
        p.rect(-36,-27,36,-10,C['pale']);
        for x in [-23,0,23]:p.rack(x,-19)
        for x in [-34,34]:p.pole(x,-11)
        pts=[(0,-19),(34,-11),(0,-2)];rest=[('Support placement','Shelter columns stay outside the route.'),('Accessible circulation','The route continues beside the covered parking.')]
    elif k=='locker':
        for x in [-24,0,24]:p.box(x,-20,20,12,'LOCKER')
        p.line([(-34,-12),(34,-12)],C['blue'],.5);p.arrow([(46,-2),(37,-10),(0,-10)])
        pts=[(0,-20),(0,-10),(43,-2)];rest=[('Door and retrieval space','Room is reserved in front of the lockers.'),('Route connection','Users reach the lockers from the walkway.')]
    elif k=='meter-pad':
        p.rect(-13,5,13,18,C['jade']);p.rect(-4,1,4,18,C['sidewalk']);p.pole(0,12,'PAY');p.arrow([(19,-2),(0,-2),(0,10)])
        pts=[(0,9),(-10,12),(0,-2)];rest=[('Landscaping beside access','A firm pad crosses the planted strip.'),('Connected walkway','The meter can be reached from the clear route.')]
    elif k=='pay-bulb':
        p.poly([(-24,19),(-17,29),(17,29),(24,19)],C['sidewalk'],C['white']);p.box(0,22,5,8,'PAY');p.arrow([(0,-2),(0,18)])
        pts=[(0,22),(-15,24),(0,-2)];rest=[('Curb extension footprint','The pay station occupies former curbside space.'),('Narrow sidewalk preserved','The station stays beyond the through route.')]
    elif k=='numbered-stalls':
        for x in [-40,-10,20,50]:
            p.line([(x-13,20),(x-13,31),(x+13,31),(x+13,20)],C['white'],.3);p.label(x,22,str((x+40)//30+1),17,C['white'])
        p.box(2,11,5,8,'PAY');pts=[(-10,22),(2,11),(20,31)];rest=[('Shared pay station','One station serves the identified spaces.'),('Stall boundaries','Striping corresponds to the curbside numbers.')]
    elif k=='plate-parking':
        for x in [-38,-6,35]:p.car(x,26)
        p.box(0,11,5,8,'PAY');p.label(0,37,'PAY BY PLATE',18,C['white']);pts=[(0,11),(-6,26),(35,26)];rest=[('Vehicle identifier','Payment is associated with the license plate.'),('Continuous curb space','Rigid numbered stall boundaries are unnecessary here.')]
    elif k=='utility-box':
        p.box(0,11,13,8,'UTILITY');p.hatchbox((-12,4,12,8),C['pale']);p.arrow([(25,-2),(13,1),(0,4)])
        pts=[(0,11),(0,5),(25,-2)];rest=[('Maintenance face','The door and service approach remain clear.'),('Walking route','The cabinet is outside pedestrian travel.')]
    elif k=='vault-cluster':
        for x in [-26,-14,-2]:p.box(x,12,9,6,'V')
        p.tree(29,12,13);pts=[(-14,12),(29,12),(0,-2)];rest=[('Tree rooting area','The planting area remains a separate allocation.'),('Continuous route','Vault placement does not fragment the walkway.')]
    elif k=='utility-entry':
        p.box(-28,-20,13,8,'UTILITY');p.arrow([(0,-2),(0,-27)]);p.rect(-41,-13,-15,-10,C['pale'])
        pts=[(-28,-20),(-28,-11),(0,-17)];rest=[('Service access','A clear approach is reserved at the cabinet face.'),('Entry connection','The doorway has a separate clear path.')]
    elif k=='utility-screen':
        p.box(0,12,13,8,'UTILITY');p.line([(-10,16),(-10,7),(10,7),(10,16)],C['emerald'],.8);p.arrow([(21,18),(8,18),(0,16)])
        pts=[(0,7),(0,12),(14,18)];rest=[('Equipment behind screen','The cabinet footprint remains identifiable.'),('Service opening','Screening leaves a usable maintenance approach.')]
    elif k=='waste':
        p.box(-7,12,10,9,'WASTE');p.box(7,12,10,9,'RECYCLE');p.arrow([(0,-2),(0,6)])
        pts=[(0,12),(0,6),(28,-2)];rest=[('Shared approach','The pair can be used from the same access area.'),('Clear pedestrian route','Both receptacles sit in the amenity zone.')]
    elif k=='waste-service':
        p.box(0,12,12,9,'BIN');p.line([(-6,7),(-12,7),(-12,15)],C['emerald'],.5);p.person(-16,12);p.arrow([(-17,24),(-17,12)])
        pts=[(-12,12),(0,12),(0,-2)];rest=[('Anchored footprint','The bin remains fixed in its assigned location.'),('Route remains open','Servicing occurs beside the through path.')]
    elif k=='waste-transit':
        p.asset('bus-shelter',-15,12,length=27);p.box(-38,12,9,8,'BIN');p.rect(12,5,33,18,C['pale']);p.car(22,26,1,'bus-40')
        pts=[(-38,12),(22,12),(-15,12)];rest=[('Boarding area','The bin does not occupy the door connection.'),('Waiting passengers','The receptacle serves a high-activity location.')]
    elif k=='furniture-buffer':
        p.bench(0,-19);p.person(0,-14);p.planter(0,12,28,7);p.car(20,26)
        pts=[(0,-19),(0,12),(20,26)];rest=[('Buffer to traffic','The amenity strip separates sitting from moving vehicles.'),('Travel lane','Seating is set away from the curbside traffic lane.')]
    elif k=='tree-access':
        p.rect(-60,5,60,18,C['pale']);
        for x in [-42,0,42]:p.tree(x,11,10)
        for x in [-21,21]:p.rect(x-4,3,x+4,20,C['sidewalk']);p.arrow([(x,-2),(x,20)])
        pts=[(21,12),(0,11),(-21,12)];rest=[('Continuous planted areas','Trees occupy the amenity strip.'),('Repeated curb connections','Openings serve adjacent parked vehicles.')]
    elif k=='convenience-strip':
        p.rect(-65,5,65,15,C['pale']);
        for x in [-45,0,45]:p.tree(x,10,7)
        p.rect(-65,15,65,19,C['sidewalk']);p.rect(-4,3,4,19,C['sidewalk']);p.arrow([(-52,17),(0,17),(0,-2)])
        pts=[(-27,17),(0,9),(45,10)];rest=[('Connection through planting','A paved opening joins the walkway.'),('Planted parkway','Passengers need not step through planting.')]
    elif k=='light-spacing':
        for x in [-42,0,42]:p.tree(x,12,11)
        for x in [-21,21]:p.ellipse(x,-2,17,13,'#E1EEDA');p.pole(x,12)
        p.arrow([(-72,-2),(70,-2)],dashed=True);pts=[(21,12),(0,12),(-21,-2)];rest=[('Tree canopy','Lights are placed between canopy areas.'),('Illuminated route','The light pattern reaches the walking zone.')]
    elif k=='frontage-light':
        for x in [-35,0,35]:p.poly([(x,-28),(x-12,-5),(x+12,-5)],'#E1EEDA');p.pole(x,-28)
        pts=[(0,-28),(0,-14),(31,-2)];rest=[('Light toward sidewalk','A building fixture reaches the frontage and route.'),('No added pole footprint','The walking zone remains open.')]
    elif k=='stop-light':
        p.asset('bus-shelter',-26,12,length=25);p.ellipse(18,12,19,17,'#E1EEDA');p.pole(32,12);p.rect(5,5,24,18,C['pale']);p.car(20,26,1,'bus-40')
        pts=[(18,12),(32,12),(-26,12)];rest=[('Fixture outside access','The pole stays beside the passenger connection.'),('Waiting area','Lighting also serves the shelter approach.')]
    elif k=='parklet-entry':
        p.rect(-30,19,30,35,C['sidewalk'],C['white']);p.planter(-33,27,5,16);p.planter(33,27,5,16);p.bench(-18,30);p.asset('cafe-set',14,28,length=10);p.arrow([(0,-2),(0,27)])
        pts=[(0,19),(0,33),(0,-2)];rest=[('Protected platform','Side barriers define the public space.'),('Connected access','The route continues from sidewalk to platform.')]
    elif k=='parklet-buffers':
        p.rect(-29,19,29,36,C['sidewalk'],C['white']);p.planter(-33,27,5,16);p.planter(33,27,5,16)
        for x in [-42,42]:p.box(x,27,2,14,color=C['slate']);p.pole(x,21)
        p.bench(0,30);pts=[(42,27),(33,27),(0,30)];rest=[('Traffic-facing protection','The planter forms a visible protective edge.'),('Usable public space','Seating fits inside the protected footprint.')]
    elif k=='parklet-public':
        p.rect(-32,19,32,36,C['sidewalk'],C['white']);p.bench(-16,29);p.asset('cafe-set',17,28,length=10);p.box(24,17,12,4,'PUBLIC');p.arrow([(-2,-2),(-2,27)])
        pts=[(24,17),(-2,19),(-16,29)];rest=[('Open entrance','Access is from the public sidewalk.'),('Shared seating','Use is not limited to an adjoining business.')]
    else:raise ValueError(k)
    p.notes(pts,s['note'],*rest)


def bmp_scene(p,s):
    k=s['variant'];p.rect(-79,-48,79,48,'#F3F4EF')
    # Section through a planter/soil system. Arrows are explanatory water paths.
    if k in {'infiltration','partial','flow-through','groundwater','foundation','utilities','permeable','subdrain','tree-soil','trench','filter','check-dams','crossfall','overflow','erosion'}:
        p.rect(-78,7,78,48,'#C7C4B4');p.rect(-77,4,77,7,C['sidewalk'])
        if k in {'permeable','subdrain'}:
            p.rect(-56,3,56,8,C['gray']);
            for x in range(-54,56,6):p.line([(x,3),(x,8)],C['white'],.2)
            p.rect(-56,8,56,21,'#AAB4B0')
            for x in range(-52,56,8):p.ellipse(x,14,1.6,1.4,C['cream'])
            for x in [-36,0,36]:p.arrow([(x,-12),(x,11),(x,25)],width=.65)
            if k=='subdrain':p.line([(-54,22),(58,22),(70,30)],C['blue'],1.4);p.arrow([(45,22),(70,30)])
            else:p.arrow([(-15,23),(-15,37)]);p.arrow([(20,23),(20,37)])
            pts=[(0,5),(30,15),(45,28)];rest=[('Storage layer','Open-graded material temporarily stores water.'),('Outlet path','Water infiltrates or reaches a designed drain.')]
        elif k=='crossfall':
            p.poly([(-60,-3),(52,5),(52,9),(-60,1)],C['sidewalk']);p.poly([(53,5),(73,5),(69,25),(57,25)],C['jade']);p.arrow([(-44,-8),(45,-1),(60,8)])
            pts=[(-20,0),(60,14),(27,-2)];rest=[('Receiving planting','Sidewalk runoff reaches the landscaped strip.'),('Surface flow direction','The arrow explains the crossfall, without prescribing slope.')]
        elif k=='tree-soil':
            p.rect(-45,6,45,27,C['pale']);p.line([(0,7),(0,-12)],C['emerald'],2);p.ellipse(0,-20,14,12,C['jade'])
            for a in [-35,-18,18,35]:p.line([(0,10),(a/2,18),(a,24)],C['emerald'],.6)
            p.arrow([(-52,-8),(-35,7),(-25,15)]);pts=[(24,22),(0,-10),(-45,5)];rest=[('Tree support','Rooting space is integrated below the surface.'),('Walkable surface','Soil design and pavement support work together.')]
        elif k=='filter':
            p.poly([(-73,-2),(-25,4),(-25,8),(-73,2)],C['road']);p.poly([(-25,4),(35,12),(35,17),(-25,9)],C['jade']);p.rect(35,9,66,27,C['pale']);p.arrow([(-60,-7),(-24,-1),(30,7),(48,19)])
            pts=[(5,10),(50,19),(-45,-4)];rest=[('Downstream facility','Pretreated runoff reaches a receiving BMP.'),('Impervious source','Runoff begins on the hard surface.')]
        elif k=='check-dams':
            p.poly([(-72,3),(72,16),(72,26),(-72,13)],C['jade'])
            for x in [-35,0,35]:y=9+(x+35)*.09;p.box(x,y,3,11,color=C['gray']);p.arrow([(x-18,y-7),(x-3,y-4)])
            pts=[(0,12),(-20,9),(44,18)];rest=[('Temporary storage','Water pools upstream of each low check.'),('Gradual conveyance','Flow continues along the vegetated channel.')]
        else:
            p.rect(-38,7,38,33,C['pale']);p.rect(-39,6,-36,34,C['gray']);p.rect(36,6,39,34,C['gray'])
            p.rect(-35,6,35,10,C['jade']);
            for x in [-28,-14,0,14,28]:p.line([(x,7),(x-1,-3)],C['jade'],.7)
            p.arrow([(-62,-5),(-44,-5),(-28,5)]);p.arrow([(0,-9),(0,16),(0,26)])
            sealed=k in {'flow-through','foundation','utilities'}
            if sealed:p.rect(-39,32,39,35,C['gray'])
            else:
                for x in [-20,0,20]:p.arrow([(x,29),(x,42)])
            if k in {'partial','flow-through','foundation','utilities','overflow'}:
                if k=='foundation':p.line([(30,29),(-50,29),(-65,38)],C['blue'],1.2);p.arrow([(-45,29),(-65,38)])
                else:p.line([(-30,29),(50,29),(65,38)],C['blue'],1.2);p.arrow([(45,29),(65,38)])
            if k=='groundwater':p.rect(-78,42,78,48,C['blue']);p.label(56,44,'WATER',14,C['white'])
            if k=='foundation':p.rect(52,-30,72,31,C['light']);p.rect(48,26,76,35,C['gray']);p.label(61,-14,'BUILDING',14)
            if k=='utilities':p.rect(51,9,67,24,C['slate']);p.label(59,15,'VAULT',12,C['white'])
            if k=='trench':
                for x in range(-29,33,9):
                    for y in [13,22,30]:p.ellipse(x,y,2.5,2.2,C['gray'])
            if k=='overflow':p.line([(25,0),(25,27),(63,27)],C['blue'],1.1);p.arrow([(5,-2),(25,-2),(25,22)])
            if k=='erosion':p.rect(-34,4,-19,13,C['gray']);p.arrow([(-60,-8),(-36,-8),(-24,5)],width=1.2)
            pts=[(0,19),(-29,6),(51,31) if sealed else (15,39)]
            rest=[('Capture and filtering','Water enters the planted treatment area.'),('Designed outlet','The section makes the water exit path explicit.')]
            if k=='groundwater':pts[2]=(30,44);rest[1]=('Groundwater level','The seasonal groundwater is a separate level below the facility.')
            if k=='partial':pts[2]=(51,30);rest[1]=('Drainage outlet','The pipe drains water while the open bottom still allows infiltration.')
            if k=='overflow':pts[2]=(49,27);rest[1]=('High-water outlet','The raised overflow inlet carries excess water when storage fills.')
            if k=='foundation':pts[2]=(61,27);rest[1]=('Building foundation','The contained flow path avoids saturating the adjacent foundation.')
            if k=='utilities':pts[2]=(59,20);rest[1]=('Utility vault','The below-grade utility creates a separate water-entry concern.')
    else:
        sidewalk(p)
        if k in {'curb-inlet','curb-extension','distributed','parking-access','utility-spacing','upstream-capture'}:
            locs=[-42,0,42] if k=='distributed' else [-23,23] if k=='parking-access' else [0]
            for x in locs:
                p.rect(x-17,6,x+17,17,C['jade']);p.rect(x-14,17,x-7,20,C['blue']);p.arrow([(x-29,24),(x-11,24),(x-11,12)])
            if k=='curb-extension':p.poly([(-25,19),(-17,32),(22,32),(30,19)],C['pale']);p.rect(-10,21,15,28,C['jade']);p.arrow([(-45,31),(-14,31),(-8,25)])
            if k=='parking-access':p.rect(-4,4,4,19,C['sidewalk']);p.arrow([(0,-2),(0,20)]);p.car(0,28)
            if k=='utility-spacing':p.box(40,12,13,9,'UTILITY');p.line([(21,12),(32,12)],C['slate'],.4)
            if k=='upstream-capture':
                p.rect(38,14,48,20,C['gray']);p.hatch((38,14,48,20),fill=C['slate']);p.arrow([(-60,22),(30,22),(43,18)]);p.rect(55,7,67,20,C['white']);p.rect(55,17,67,20,C['gold']);p.arrow([(61,-2),(61,13)])
            pts=[(0,12),(-11,18),(42,12) if k in {'distributed','utility-spacing','upstream-capture'} else (0,-2)]
            rest=[('Curbside inlet','Roadway runoff enters through a deliberate opening.'),('Coordinated street space','The treatment works with pedestrian and utility access.')]
            if k=='upstream-capture':
                pts=[(43,17),(61,13),(19,22)];rest=[('Ramp beyond the inlet','The pedestrian descent is downstream of the collection point.'),('Gutter flow','The approach carries runoff toward the inlet first.')]
            if k=='parking-access':
                pts=[(0,11),(-23,11),(0,-2)];rest=[('Planted treatment area','Roadway runoff enters beside the paved access opening.'),('Sidewalk destination','The curb connection joins the pedestrian route.')]
        else:raise ValueError(k)
    p.notes(pts,s['note'],*rest)

# CATALOG contains one record per actual clause and one actual geometric recipe.
CATALOG=[]
def add(page,para,key,title,mode,variant,note,topic='accessibility',view='plan'):
    CATALOG.append(dict(page_number=page,paragraph_index=para,key=key,title=title,mode=mode,variant=variant,note=note,topic=topic,view=view))

add(66,0,'entry-clear-route','Connect the clear route to the doorway','frontage','entry','Entry treatments preserve both the walking route and a direct doorway connection.')
add(66,2,'canopy-columns','Keep canopy supports beside the walkway','frontage','canopy','Place canopy supports in frontage or amenity space outside the walking route.')
add(68,3,'shopper-envelope','Allow room for the shoppers, too','frontage','merchandise','The occupied display area includes shoppers standing beside the fixtures.')
add(69,5,'display-diverters','Define the ends of a merchandise area','frontage','diverters','End diverters make the display edge detectable and guide people to the clear path.')
add(69,6,'portable-sign-footprint','Fit portable signs within a sidewalk zone','frontage','portable-sign','A freestanding sign belongs wholly in frontage or amenity space.')
add(73,5,'seating-route','Place seating beside through movement','frontage','seating','Benches and occupied seating space leave the walking route open.')
add(73,4,'social-seating','Use facing seats to form a social space','frontage','facing-seats','Facing seats create a small social area without extending into the walking zone.')
add(75,3,'equipment-curb-gap','Keep a curb connection for production equipment','frontage','equipment-gap','Gaps between amenities accommodate movement between curbside vehicles and the site.')
add(77,0,'dining-occupied-space','Count occupied chairs and service space','frontage','dining-front','The dining envelope includes servers, chairs, bags and other occupied space.')
add(77,2,'curb-dining-cross-traffic','Account for service crossing the walkway','frontage','dining-curb','Curbside dining creates restaurant-related trips across the pedestrian route.')
add(77,4,'dining-end-diverters','Guide people around the end of dining','frontage','dining-diverters','End diverters lead people toward the clear route beside outdoor dining.')
add(77,1,'dining-loading-access','Keep dining clear of accessible curb access','frontage','dining-access','Furniture must preserve the route from loading and accessible parking to the sidewalk.')
add(90,1,'open-bottom-planter','Show where an infiltration planter drains','bmp','infiltration','Impermeable sidewalls direct infiltration through the open bottom.','curb-parking-loading','section')
add(87,1,'partial-infiltration','Pair infiltration with a drainage outlet','bmp','partial','Partial-infiltration facilities also convey water through a designed drainage outlet.','curb-parking-loading','section')
add(90,7,'sealed-flow-through','Contain the flow-through planter','bmp','flow-through','A sealed planter treats runoff before discharging through its drainage pipe.','curb-parking-loading','section')
add(91,2,'permeable-storage','Store runoff below permeable pavement','bmp','permeable','Water passes through the surface to a temporary storage layer below.','curb-parking-loading','section')
add(88,10,'distributed-runoff','Distribute runoff among several facilities','bmp','distributed','A series of smaller facilities shares runoff instead of loading one location.','curb-parking-loading')
add(88,13,'bmp-parking-access','Preserve access through a planted curb strip','bmp','parking-access','A planted treatment area still needs connections between parking and the sidewalk.','accessibility')


def sources():
    result={}
    for path in sorted((ROOT/'src/content/docs/ladot/complete-streets').glob('*.md')):
        for block in re.split(r'(?=<span id="p\d+" class="anchor")',path.read_text())[1:]:
            n=int(re.search(r'id="p(\d+)"',block).group(1))
            if re.search(r'<(?:figure|img)\b|\bFigure\s*\d*',block,re.I):continue
            paras=[html.unescape(re.sub('<[^>]*>','',p)).strip() for p in re.findall(r'<p>(.*?)</p>',block,re.S)]
            paras=[p for p in paras if len(p)>100]
            result[n]=dict(page='/'+str(path.relative_to(ROOT/'src/content/docs')).removesuffix('.md')+'/',anchor=f'p{n}',paragraphs=paras)
    return result

def specs():
    source=sources();result=[]
    for it in CATALOG:
        src=source[it['page_number']];clause=src['paragraphs'][it['paragraph_index']]
        # Stable literal passage, excluding OCR bullet decoration.
        match=clause.lstrip('•♦ ').strip()[:120].rsplit(' ',1)[0]
        row=dict(it,id='guidance-street-'+it['key'],subtitle=it['note'],category=it['topic'].replace('-',' ').title(),
            description=it['title']+'. '+it['note']+' Schematic explanation of the cited source passage.',
            alt=it['title']+'. '+it['note'],topics=[it['topic']],keywords=it['key'].split('-'),
            src='/illustrations/guidance-streets/guidance-street-'+it['key']+'.webp',
            thumb='/illustrations/guidance-streets/thumbs/guidance-street-'+it['key']+'.webp',
            width=W,height=H,concept=True,related=[src['page']+'#'+src['anchor']],
            source_urls=[PDF+f"#page={it['page_number']}"],official_source_urls=[PDF+f"#page={it['page_number']}"],
            source_placements=[dict(page=src['page'],anchor=src['anchor'],match=match)],
            source_clause=clause,source_document='Los Angeles Complete Streets Design Guide',
            recipe=dict(family=it['mode'],variant=it['variant'],schematic=True))
        result.append(row)
    assert len({r['id'] for r in result})==len(result),'Duplicate figure ID'
    return result


def render(s):
    p=Diagram(s)
    globals()[s['mode']+'_scene'](p,s)
    assert len(p.features)==3,s['id']
    im=p.finish();dest=OUT/(s['id']+'.webp');im.save(dest,'WEBP',quality=90,method=6)
    im.resize((480,300),Image.Resampling.LANCZOS).save(OUT/'thumbs'/dest.name,'WEBP',quality=85,method=5)
    clean={k:v for k,v in s.items() if k not in {'subtitle','key','mode','variant','note','topic'}}
    clean['sha256']=hashlib.sha256(dest.read_bytes()).hexdigest();clean['bytes']=dest.stat().st_size
    clean['annotations']=[dict(number=n,title=t,text=b,x=x,y=y) for n,x,y,t,b in p.features]
    clean['recipe']['geometry']=p.geometry
    return clean

def contacts(rows,prefix='guidance-streets',per=12):
    for batch in range(math.ceil(len(rows)/per)):
        group=rows[batch*per:(batch+1)*per];im=Image.new('RGB',(1600,56+370*math.ceil(len(group)/3)),C['cream']);d=ImageDraw.Draw(im)
        f=ImageFont.truetype(str(FONTS/'AlbertSans-Medium.ttf'),17);d.text((17,15),f'CLAUSE-SPECIFIC STREET GUIDANCE / REVIEW {batch+1:02d}',font=f,fill=C['slate'])
        for j,it in enumerate(group):
            a=Image.open(OUT/(it['id']+'.webp')).resize((520,325),Image.Resampling.LANCZOS);x=7+j%3*533;y=52+j//3*370;im.paste(a,(x,y))
            d.text((x+2,y+330),it['id'].replace('guidance-street-','')[:48],font=f,fill=C['slate'])
        im.save(QA/f'{prefix}-contact-{batch+1:02d}.jpg',quality=92)

# Other scene families are defined below before main is invoked.
add(80,4,'art-access','Give public art an accessible approach','frontage','art','Art can be approached without placing its footprint in the clear pedestrian zone.')
add(69,1,'newsrack-bank','Consolidate newsracks in a single location','frontage','newsrack','A grouped bank reduces scattered obstructions and keeps fixtures in one zone.')
add(70,6,'wayfinding-route','Connect a wayfinding point to the onward route','frontage','wayfinding','Pedestrian wayfinding identifies nearby destinations from the walking network.','street-name-and-guide-signs')
add(71,1,'shared-stop-poles','Consolidate signs at a shared bus stop','frontage','pole-consolidation','Multiple transit agencies can share pole locations and preserve boarding room.','transit')
add(71,4,'visible-road-sign','Keep streetscape objects out of the sign view','frontage','sign-sight','Roadway signs need an unobstructed view past other streetscape elements.','street-name-and-guide-signs')
add(71,7,'two-post-clearance','Account for both supports of a sign','frontage','two-post','A two-post sign must not place either support in the pedestrian route.','street-name-and-guide-signs')
add(72,2,'transit-map-access','Place transit wayfinding beside boarding space','frontage','transit-map','Passengers can find and read information without reducing accessible boarding space.','transit')
add(72,4,'tactile-information','Make place information reachable by touch','frontage','tactile-map','Tactile information needs a connected approach and an accessible reading position.')
add(96,0,'occupied-bicycle-rack','Design for the occupied bicycle rack','frontage','parking-rack','Include parked bicycles and maneuvering space when checking rack clearances.','bikeways')
add(96,2,'visible-bicycle-parking','Put bicycle parking in view of the entrance','frontage','rack-entry','An active, visible entrance location supports convenient and observable parking.','bikeways')
add(95,5,'bicycle-parking-bus-doors','Keep bicycle parking clear of every bus door','frontage','rack-transit','Racks serve the transit stop while remaining outside boarding and alighting paths.','transit')
add(95,4,'destination-rack-cluster','Cluster racks where bicycle parking demand is high','frontage','rack-cluster','A destination can accommodate multiple racks with a shared maneuvering area.','bikeways')
add(96,5,'sheltered-bicycle-parking','Fit sheltered parking beside accessible circulation','frontage','rack-shelter','A bicycle shelter includes both parking capacity and unobstructed sidewalk access.','bikeways')
add(96,6,'bicycle-locker-access','Reserve retrieval space in front of lockers','frontage','locker','Secure long-term bicycle parking still requires clear doors and access.','bikeways')
add(101,3,'meter-access-pad','Connect a parking meter through landscaping','frontage','meter-pad','A firm pad connects the meter to the walkway through a landscaped strip.','curb-parking-loading')
add(102,1,'pay-station-bulb','Place a pay station in the curb extension','frontage','pay-bulb','A pay station in the flex zone can preserve a narrow sidewalk route.','curb-parking-loading')
add(102,2,'pay-space-numbers','Coordinate numbered parking stalls and payment','frontage','numbered-stalls','The curb numbers identify the spaces served by the shared pay station.','curb-parking-loading')
add(102,3,'pay-by-plate-curb','Use vehicle identity with continuous curb parking','frontage','plate-parking','Pay-by-plate can operate without rigid numbered stall delineations.','curb-parking-loading')
add(104,6,'utility-cabinet-route','Place utility cabinets outside pedestrian travel','frontage','utility-box','The cabinet and its maintenance face fit beside the clear pedestrian route.')
add(104,7,'clustered-utility-vaults','Group small vaults away from planting space','frontage','vault-cluster','Aligned vaults preserve larger uninterrupted areas for trees and landscaping.')
add(104,5,'frontage-utility-access','Keep frontage utilities reachable','frontage','utility-entry','A frontage utility location includes access without blocking the building entrance.')
add(104,10,'utility-screen-access','Screen a cabinet without sealing its service face','frontage','utility-screen','A screen can reduce the visual intrusion while retaining utility access.')
add(110,5,'paired-waste-recycling','Pair waste and recycling beside the walkway','frontage','waste','Waste and recycling share a convenient location outside through movement.')
add(110,3,'bin-servicing-envelope','Leave room for side-opening bin service','frontage','waste-service','The side-opening receptacle needs a clear bag-removal and replacement area.')
add(109,4,'transit-waste-location','Serve transit passengers without blocking boarding','frontage','waste-transit','Place a receptacle near waiting passengers and outside the bus-door connection.','transit')
add(75,0,'seating-traffic-buffer','Separate sitting space from moving traffic','frontage','furniture-buffer','Seating comfort depends on an adequate buffer from a curbside travel lane.')
add(81,5,'tree-strip-curb-access','Break planting strips with curbside connections','frontage','tree-access','Paved gaps between planting areas allow movement to and from the curb.')
add(83,6,'parkway-convenience-strip','Connect curb access along the planted parkway','frontage','convenience-strip','A walkable curbside strip links parked vehicles to openings through planting.')
add(106,5,'lights-between-canopies','Coordinate lights with tree canopies','frontage','light-spacing','Placing lights between trees reduces conflicts between illumination and canopy.')
add(106,3,'building-mounted-light','Light the sidewalk from the building frontage','frontage','frontage-light','Façade-mounted lighting can serve the walkway without adding a sidewalk pole.')
add(106,1,'light-boarding-connection','Illuminate the passenger connection','frontage','stop-light','The critical boarding and waiting areas remain visible after dark.','transit')
add(112,0,'flush-parklet-access','Connect a parklet platform to the sidewalk','frontage','parklet-entry','A flush platform joins the public sidewalk to usable curbside space.','curb-parking-loading')
add(114,0,'parklet-protective-edges','Build protection at the ends of a parklet','frontage','parklet-buffers','Wheel stops and safety planters separate the platform from adjacent parking.','curb-parking-loading')
add(114,4,'parklet-public-entry','Make the public entrance to a parklet clear','frontage','parklet-public','A sidewalk-facing sign communicates that the seating is open to everyone.','curb-parking-loading')
add(88,9,'groundwater-separation','Separate infiltration from the groundwater table','bmp','groundwater','The infiltration bottom and seasonal high groundwater are distinct design levels.','curb-parking-loading','section')
add(91,0,'planter-foundation','Use a contained outlet near vulnerable foundations','bmp','foundation','Where infiltration is unsuitable, a contained system directs treated water to an outlet.','curb-parking-loading','section')
add(90,2,'planter-utility-interface','Coordinate planters with underground utility vaults','bmp','utilities','A nearby utility vault must be protected from water entering from below.','curb-parking-loading','section')
add(92,3,'permeable-paving-drain','Provide an outlet where pavement cannot infiltrate','bmp','subdrain','A subdrain conveys stored water away when native soils cannot accept it.','curb-parking-loading','section')
add(93,0,'structural-soil-roots','Coordinate root space and pavement support','bmp','tree-soil','Structural soil can support the sidewalk while providing a usable rooting zone.','accessibility','section')
add(94,5,'infiltration-trench','Store runoff in a rock-filled infiltration trench','bmp','trench','The narrow rock-filled trench stores water and infiltrates through its bottom.','curb-parking-loading','section')
add(93,5,'filter-strip-sequence','Slow runoff before it reaches the next facility','bmp','filter','A vegetated filter strip spreads and pretreats runoff from a hard surface.','curb-parking-loading','section')
add(93,2,'swale-check-dams','Use check dams to interrupt a swale flow path','bmp','check-dams','Low checks create temporary storage along a gently sloping vegetated swale.','curb-parking-loading','section')
add(94,7,'sidewalk-runoff','Direct sidewalk runoff toward the parkway','bmp','crossfall','The sidewalk crossfall directs surface runoff toward adjacent planting.','accessibility','section')
add(88,6,'planter-overflow','Give high storm flows a deliberate overflow path','bmp','overflow','Inlet and overflow design protect the treatment area during high inflow.','curb-parking-loading','section')
add(88,6,'inlet-energy','Reduce concentrated inflow at the planting edge','bmp','erosion','Inlet attenuation limits channeling and erosion where runoff enters vegetation.','curb-parking-loading','section')
add(86,0,'roadway-runoff-inlet','Bring roadway runoff through the curb','bmp','curb-inlet','A curb opening carries road runoff into the planted treatment area.','curb-parking-loading')
add(91,1,'stormwater-extension','Put treatment space in a curb extension','bmp','curb-extension','A vegetated extension captures runoff where the sidewalk has limited room.','curb-parking-loading')
add(88,11,'bmp-utility-spacing','Coordinate stormwater treatment and utility access','bmp','utility-spacing','The treatment footprint and utility service space are separate allocations.','curb-parking-loading')
add(104,8,'upstream-drainage','Collect gutter flow before the crossing approach','bmp','upstream-capture','Drainage collection is coordinated upstream of pedestrian ramp areas.','crosswalks')

def street_scene(p,s):
    k=s['variant'];pts=[]
    if k in {'bike-pass','bike-door','climb','bike-left','bike-left-turn','contra','contra-driveway','maintenance','barrier-drain','hydrant','filming','post-buffer','sharrow-parking','sharrow-open'}:
        if k in {'sharrow-parking','sharrow-open'}:
            park=8 if k=='sharrow-parking' else 0;p.street(1,11,parking=park,trees=False);p.parked(exclude=(-12,12));p.mark('sharrow',0,5.5,1,length=12);p.rider(-30,5.5);p.car(39,-5.5,-1)
            if park:
                p.rect(-47,10,47,13,'#789294');p.line([(-47,13),(47,13)],C['blue'],.5,dash=(2,2));p.mark('sharrow',0,5.5,1,length=12)
            p.arrow([(-21,5.5),(20,5.5)],dashed=True)
            pts=[(0,5.5),(33,15) if park else (20,11),(-30,5.5)];rest=[('Roadside reference','The marking position relates to parking or the roadway edge.'),('Bicycle travel line','The symbol indicates a riding position in the shared lane.')]
        elif k in {'bike-left','bike-left-turn','contra','contra-driveway'}:
            p.street(1,11,parking=8,oneway=True,trees=False);p.rect(-79,-19,79,-11,C['jade']);p.line([(-79,-11),(79,-11)],C['gold'] if k.startswith('contra') else C['white'],.5)
            p.bicycle(-48,-15,-1 if k.startswith('contra') else 1);p.rider(25,-15,-1 if k.startswith('contra') else 1);p.car(-32,5.5);p.mark('straight',35,5.5)
            if k=='bike-left':p.car(8,15,1,'bus-40');p.arrow([(-56,-15),(50,-15)],dashed=True);pts=[(0,-15),(8,15),(35,5.5)];rest=[('Right-side transit','The bus stop remains on the right side of the one-way street.'),('One-way traffic','Bicycles use the left side in the same direction.')]
            elif k=='bike-left-turn':
                p.rect(12,-19,79,-11,C['road']);p.line([(-8,-15),(18,-5),(64,-5)],C['jade'],6);p.arrow([(-42,-15),(-11,-15),(18,-5),(63,-5)]);p.arrow([(28,5),(43,5),(47,-24)],C['white']);pts=[(18,-5),(47,-15),(-35,-15)];rest=[('Separate left-turn lane','Turning traffic occupies the space left of the bicycle pocket.'),('Bicycle approach','The route transitions before the turn conflict.')]
            elif k=='contra':p.arrow([(48,-15),(-38,-15)]);pts=[(5,-15),(-10,-11),(25,5.5)];rest=[('Opposing-flow separation','The centerline separates legal opposing bicycle travel.'),('Motor traffic direction','Cars continue in the one-way direction.')]
            else:
                p.rect(-8,-48,8,-19,C['road']);p.car(0,-35,1,angle=-90);p.line([(0,-27),(25,-15)],C['blue'],.5,dash=(2,2));p.arrow([(35,-15),(-25,-15)]);pts=[(0,-24),(25,-15),(-14,-11)];rest=[('Unexpected approach direction','The bicycle approaches opposite the normal one-way flow.'),('Dedicated opposing lane','The contra-flow allocation remains distinct from motor traffic.')]
        elif k=='climb':
            p.street(1,11,parking=8,trees=False);p.rect(-79,11,79,19,C['jade']);p.bicycle(-38,15);p.rider(8,15);p.mark('sharrow',30,-5.5,-1,length=12);p.arrow([(-56,15),(48,15)]);p.label(0,27,'UPHILL',18);p.label(0,-28,'DOWNHILL',18)
            pts=[(8,15),(30,-5.5),(-15,0)];rest=[('Downhill shared lane','The descending bicycle movement uses the shared traffic lane.'),('Asymmetric allocation','Space is assigned differently in the two directions.')]
        else:
            p.street(1,11,parking=8,bike=7,buffer=5,trees=False);p.parked(exclude=(-18,18));p.rider(-30,27.5);p.car(48,-5.5,-1)
            if k=='bike-pass':p.rider(6,26);p.rider(20,29);p.arrow([(-20,28),(-4,25),(23,25),(42,28)]);pts=[(6,26),(20,29),(0,21)];rest=[('Slower bicycle','The wider usable area accommodates distinct travel lines.'),('Separation from traffic','The passing movement remains inside the bikeway.')]
            elif k=='bike-door':
                p.car(0,15);p.line([(1,18),(4,22)],C['blue'],1);p.line([(-20,23),(27,23)],C['blue'],.4,dash=(2,2));pts=[(4,21),(0,27.5),(0,15)];rest=[('Bicycle operating space','The bicycle line is outside the opening-door envelope.'),('Parked vehicle','Passenger doors open toward the buffer.')]
            elif k=='maintenance':p.box(10,27.5,18,5,'SWEEPER');p.bollards(-65,65,22,13);p.arrow([(-48,27.5),(0,27.5),(48,27.5)]);pts=[(10,27.5),(-1,22),(43,27.5)];rest=[('Fixed separation','Posts define the available equipment envelope.'),('Continuous cleaning path','The equipment must fit through the full route.')]
            elif k=='barrier-drain':
                for a,b in [(-65,-12),(0,50)]:p.rect(a,20,b,23,C['gray'])
                p.arrow([(-42,24),(-7,24),(-7,18)]);p.box(-7,17,7,3,color=C['slate']);pts=[(-7,22),(20,21),(0,27.5)];rest=[('Raised separator','Solid segments preserve the protected allocation.'),('Bicycle path','Water does not need to pond in the riding area.')]
            elif k=='hydrant':
                p.bollards(-66,-18,22,12);p.bollards(18,66,22,12);p.pole(0,36,'HYDRANT');p.arrow([(0,7),(0,22),(0,34)]);pts=[(0,22),(0,36),(-34,27.5)];rest=[('Fire-service destination','The access connection reaches the hydrant.'),('Bicycle facility','The crossing of the bikeway is an access condition to coordinate.')]
            elif k=='filming':
                p.bollards(-65,-20,22,12);p.bollards(20,65,22,12);p.box(0,15,26,9,'PRODUCTION');p.arrow([(0,15),(0,22),(0,37)],width=1.2);pts=[(0,22),(0,15),(0,35)];rest=[('Curbside vehicle','Equipment starts at the production vehicle.'),('Sidewalk destination','The temporary gap connects to the frontage.')]
            else:p.bollards(-66,66,22,12);pts=[(0,22),(0,27.5),(0,15)];rest=[('Bicycle space','The protected lane remains on the curb side.'),('Reallocated road space','The buffer separates bicycles from parking or traffic.')]
    elif k in {'sharedbus-leapfrog','sharedbus-turn','offset-bulb','offset-turn','median-bus','bus-pad','bus-tail','bus-queue'}:
        p.street(2,11,parking=8,trees=False)
        p.rect(-79,11,79,22,C['red']);p.line([(-79,11),(79,11)],C['white'],.4);p.car(-25,-5.5,-1)
        if k not in {'median-bus','bus-pad','bus-tail','bus-queue'}:p.car(10,16.5,1,'bus-40')
        if k=='sharedbus-leapfrog':p.rider(-35,19);p.arrow([(-35,19),(-20,7),(30,7),(43,18)]);pts=[(-15,8),(10,16.5),(-35,19)];rest=[('Stopped bus','Boarding and alighting interrupt the bus movement.'),('Bicycle approach','A rider catches the bus before it resumes travel.')]
        elif k=='sharedbus-turn':p.car(48,16.5);p.arrow([(44,16.5),(58,16.5),(65,38)],C['blue']);p.rider(-35,19);pts=[(48,16.5),(0,16.5),(-35,19)];rest=[('Shared lane','Turning vehicles can obstruct transit movement.'),('Bicycle movement','The bicycle shares the same limited curbside allocation.')]
        elif k=='offset-bulb':p.extension(10,1,8,58);p.rect(-15,24,28,29,C['pale']);p.arrow([(10,39),(10,25)]);pts=[(10,26),(10,16.5),(-40,26)];rest=[('Bus stays in its lane','The curb extension reaches the offset bus lane.'),('Parking retained elsewhere','The extension interrupts the parking lane at the stop.')]
        elif k=='offset-turn':p.rect(45,22,79,30,C['road']);p.line([(22,16),(38,26),(67,26)],C['white'],.3,dash=(2,3));p.arrow([(28,5.5),(43,16),(52,26),(62,39)]);pts=[(43,16),(52,26),(0,16.5)];rest=[('Turn approach','The right turn uses a defined approach area.'),('Transit lane','The bus movement remains legible through the transition.')]
        elif k=='median-bus':p.rect(-79,11,79,22,C['road']);p.rect(-79,-11,79,11,C['red']);p.rect(-24,11,33,18,C['sidewalk'],C['white']);p.car(0,5.5,1,'bus-40');p.arrow([(42,40),(42,21),(23,14)]);pts=[(0,14),(0,5.5),(42,26)];rest=[('Median transit lane','The bus serves a platform away from the sidewalk.'),('Pedestrian connection','Reaching the platform requires a crossing connection.')]
        elif k=='bus-pad':p.rect(-22,10,36,22,C['gray']);p.car(8,16,1,'bus-40');pts=[(-19,16),(8,16),(43,16)];rest=[('Frequent heavy loading','The bus wheels follow the reinforced pad area.'),('Adjacent roadway','The pad is coordinated with surrounding pavement.')]
        elif k=='bus-tail':p.intersection(22,x=-42);p.extension(4,1,8,65);p.car(4,16,1,'bus-40');p.line([(-31,22),(-31,29)],C['blue'],.7);pts=[(-17,16),(-31,26),(4,27)];rest=[('Intersection boundary','The rear of the stopped bus clears the crossing street.'),('Passenger area','The stop platform lies beyond the intersection.')]
        else:p.car(-36,16,1,'bus-40');p.car(16,16,1,'bus-40');p.extension(-10,1,8,120);p.arrow([(-50,38),(-50,26)]);p.arrow([(20,38),(20,26)]);pts=[(-36,16),(16,16),(-10,26)];rest=[('Second bus position','The platform must serve a second simultaneous arrival.'),('Continuous boarding edge','Door connections align with the available stop length.')]
    elif k in {'road-diet','lane-narrow','neckdown','neckdown-drain','neckdown-truck','chicane-path','chicane-island','chicane-drain','median-driveway','median-stormwater'}:
        if k in {'road-diet','lane-narrow'}:
            p.street(1,11,bike=7,buffer=3,median=10 if k=='road-diet' else 0,trees=False);p.traffic();p.rider(-5,p.half-3.5)
            if k=='road-diet':p.rect(-79,-5,79,5,C['road']);p.mark('left',0,0,1);pts=[(0,0),(0,p.half-3.5),(30,10.5)];rest=[('Bicycle allocation','Reallocated width creates a separate bicycle facility.'),('One through lane','Through movements occupy fewer lanes.')]
            else:p.line([(-79,14),(79,14)],C['blue'],.35,dash=(2,3));p.arrow([(0,14),(0,11)]);pts=[(0,12),(0,17.5),(32,5.5)];rest=[('Recovered roadway width','The width supports a bicycle allocation.'),('Travel lane','Lane narrowing is coordinated with vehicle use.')]
        elif k.startswith('neckdown'):
            p.street(1,11,parking=8,trees=False);a=p.extension(0,1,8,40);b=p.extension(0,-1,8,40);p.crosswalk(0,b,a,12);p.parked(exclude=(-35,35))
            if k=='neckdown-drain':p.box(-25,19,7,3,color=C['slate']);p.arrow([(-64,19),(-28,19),(-25,18)]);pts=[(-25,18),(0,11),(0,-11)];rest=[('New curb edge','The extension changes the original gutter line.'),('Crossing connection','Drainage is coordinated with the crossing surface.')]
            elif k=='neckdown-truck':p.box(-35,6,28,8,'TRUCK');p.arrow([(-65,6),(-15,6),(45,6)],width=1.2);pts=[(0,6),(0,11),(-35,6)];rest=[('Constricted edge','The curb extension defines the available opening.'),('Design vehicle','Check larger vehicles through the narrowed section.')]
            else:p.arrow([(0,28),(0,-28)]);pts=[(0,0),(0,14),(0,-14)];rest=[('Extended sidewalk','Waiting space projects into the parking lane.'),('Opposite landing','The two curb extensions shorten the crossing.')]
        elif k.startswith('chicane'):
            p.street(1,11,parking=8,trees=False);p.extension(-32,-1,11,32);p.extension(32,1,11,32);p.arrow([(-72,5),(-35,9),(0,0),(35,-9),(70,-5)],width=1)
            if k=='chicane-island':p.rect(-13,-3,13,3,C['sidewalk'],C['white'],radius=2);p.arrow([(-30,9),(-8,8),(14,7),(35,-9)]);pts=[(0,0),(-32,-9),(32,9)];rest=[('First deflection','A curbside island moves traffic away from a straight line.'),('Second deflection','The opposing island completes the lateral shift.')]
            elif k=='chicane-drain':p.rect(17,17,48,19,C['road']);p.arrow([(0,18),(57,18)]);pts=[(32,18),(32,10),(-20,7)];rest=[('Edge island','The island is separated from the original gutter.'),('Vehicle path','The deflection remains outside the drainage slot.')]
            else:pts=[(0,0),(-32,-9),(32,9)];rest=[('First curb extension','Traffic shifts away from one curb.'),('Opposing curb extension','The next extension returns the travel path.')]
        else:
            p.street(1,11,parking=8,median=8,trees=False);p.car(-35,9.5);p.car(35,-9.5,-1)
            if k=='median-driveway':p.rect(10,-48,26,-27,C['road']);p.arrow([(-20,9.5),(20,9.5)]);p.line([(18,-27),(18,-7)],C['blue'],.5,dash=(2,2));p.line([(14,-5),(22,3)],C['red'],.9);pts=[(18,0),(18,-30),(-20,9.5)];rest=[('Driveway destination','The opposite-side entrance has no direct median opening.'),('Through movement','The raised median separates opposing traffic.')]
            else:p.rect(-60,-3,60,3,C['jade']);p.arrow([(-28,9),(-18,6),(-18,2)]);p.arrow([(32,-9),(22,-6),(22,-2)]);pts=[(0,0),(-18,4),(22,-4)];rest=[('Roadway collection','Curb openings admit runoff from one side.'),('Opposite drainage area','The median can collect from both directions.')]
    elif k in {'backin-visibility','backin-loading','backin-buffer','loading','loading-visibility','carshare','corral','parklet-drain','plaza-edge','plaza-loading'}:
        # In the angled-parking bicycle example the 6 ft bicycle lane is a
        # modeled 6 ft facility BETWEEN the 11 ft travel lane and the stalls,
        # not a green rectangle drawn over an unmodeled parking bay.
        is_bike = k=='backin-buffer'
        p.street(1,11,parking=11,bike=6 if is_bike else 0,
                 bike_before_parking=is_bike,trees=False)
        p.car(-40,-5.5,-1)
        if k.startswith('backin'):
            for x in [-40,-10,20,50]:
                p.line([(x-10,18 if is_bike else 12),
                        (x+3,28 if is_bike else 22)],C['white'],.3)
                p.car(x,23 if is_bike else 17,1,angle=135)
            if k=='backin-visibility':p.arrow([(-8,17),(8,8),(40,8)]);p.line([(-8,14),(32,5)],C['blue'],.5,dash=(2,2));pts=[(-8,14),(25,6),(2,20)];rest=[('Traffic approach','The driver looks toward approaching road users.'),('Reverse-in orientation','The vehicle front points toward the travel lane.')]
            elif k=='backin-loading':p.person(-4,27);p.arrow([(-4,23),(-4,31)]);pts=[(-4,23),(-4,31),(-15,13)];rest=[('Sidewalk transfer','Loading takes place at the curb side.'),('Traffic-facing front','The vehicle can depart forward into traffic.')]
            else:
                # The lane surface and its edges come from Plan.street, and
                # the annotation leader refers to the actual y=11..17 bike lane.
                p.rider(2,14)
                p.line([(-79,11),(79,11)],C['white'],.4)
                p.geometry.append(dict(kind='bike_lane_check',width_ft=6,
                                       inner_edge_ft=11,outer_edge_ft=17,
                                       adjacent='back-in angled parking'))
                pts=[(2,14),(-8,18),(42,5.5)]
                rest=[('Stall edge','Check the occupied angled-vehicle envelope beside the 6 ft bicycle lane.'),
                      ('Motor lane','The 11 ft travel lane is separated from the bicycle lane.')]
        elif k in {'loading','loading-visibility'}:
            p.rect(-28,19,28,22,C['gold']);p.box(0,16,34,9,'DELIVERY');p.arrow([(10,21),(10,30),(38,30)]);p.person(18,29)
            if k=='loading-visibility':p.intersection(22,x=56);p.rect(-28,19,28,22,C['gold']);p.box(0,16,34,9,'DELIVERY');p.arrow([(10,21),(10,30),(38,30)]);p.line([(43,-10),(29,16),(64,37)],C['blue'],.45,dash=(2,2));pts=[(0,16),(43,12),(10,27)];rest=[('Corner visibility','The large vehicle stays outside the intersection sight area.'),('Delivery connection','Goods move from the midblock curb to the sidewalk.')]
            else:pts=[(0,16),(10,27),(42,5.5)];rest=[('Curbside goods transfer','A defined loading area connects to the destination.'),('Travel lane kept available','Deliveries need not occupy the through lane.')]
        elif k=='carshare':
            p.car(-29,16);p.box(-29,31,23,6,'CARSHARE');p.rect(1,19,28,22,C['gold']);p.box(15,16,24,8,'LOADING');p.rect(45,19,70,22,C['blue']);p.label(57,31,'ACCESS',15)
            pts=[(-29,16),(15,20),(57,20)];rest=[('Loading allocation','A carshare space does not replace a reserved loading zone.'),('Accessible allocation','Reserved accessible spaces remain a separate curb function.')]
        elif k=='corral':
            p.rect(-30,11,30,22,C['pale']);p.bollards(-35,35,11,14)
            for x in [-23,-12,0,12,23]:p.rack(x,16)
            p.arrow([(0,31),(0,22)]);pts=[(0,16),(0,27),(35,11)];rest=[('Sidewalk connection','The corral entrance faces the pedestrian area.'),('Defined roadway edge','Delineation separates parked bicycles from moving vehicles.')]
        elif k=='parklet-drain':
            p.rect(-33,10,33,20,C['sidewalk'],C['white']);p.rect(-33,20,33,22,C['road']);p.arrow([(-60,21),(53,21)]);p.bench(0,15);pts=[(0,21),(0,15),(35,21)];rest=[('Raised platform','The public space sits above the gutter flow line.'),('Clear drainage outlet','Debris and constrictions must not block through flow.')]
        else:
            p.poly([(-39,22),(-39,-7),(36,22)],C['pale'],C['white']);p.bollards(-35,32,19,13);p.bench(-22,4);p.asset('cafe-set',0,13,length=11);p.rack(-22,14)
            if k=='plaza-loading':p.box(34,5,20,8,'DELIVERY');p.arrow([(54,5),(34,5),(9,3)]);p.label(18,-12,'SCHEDULED ACCESS',15);pts=[(34,5),(-22,4),(9,3)];rest=[('Occupied public space','Delivery access must be separated from active use.'),('Managed connection','The access path enters the plaza at a defined edge.')]
            else:p.car(37,5.5);pts=[(8,15),(-22,4),(37,5.5)];rest=[('Public activity area','Seating and bicycle parking occupy the converted space.'),('Remaining roadway','The plaza boundary distinguishes it from moving traffic.')]
    elif k in {'esplanade','esplanade-cross'}:
        p.street(1,11,trees=False);p.rect(-79,15,79,29,C['jade']);p.line([(-79,22),(79,22)],C['gold'],.25,dash=(3,3));p.rect(-79,34,79,45,C['sidewalk']);p.rider(-35,18.5);p.rider(35,25.5,-1);p.person(0,40)
        if k=='esplanade':p.rect(-79,29,79,34,C['pale']);p.tree(-30,31.5,8);p.tree(30,31.5,8);pts=[(0,31.5),(0,22),(0,40)];rest=[('Two-way bicycle path','Cyclists use their own travel space.'),('Pedestrian path','Walking occurs beyond the separating parkway.')]
        else:p.rect(-8,11,8,48,C['road']);p.line([(-8,15),(-8,29)],C['white'],.3);p.arrow([(0,7),(0,41)]);p.line([(0,8),(-30,18),(28,26)],C['blue'],.5,dash=(2,2));pts=[(0,22),(-28,18.5),(28,25.5)];rest=[('First bicycle direction','Turning drivers must detect this approach.'),('Opposite bicycle direction','Two-way travel creates a second approach to check.')]
    else:raise ValueError(k)
    p.notes(pts,s['note'],*rest)
add(128,1,'bicycle-passing-space','Allow a passing movement within the bicycle lane','street','bike-pass','Higher bicycle volumes can justify width that accommodates different riding speeds.','bikeways')
add(128,4,'door-buffer','Put the door-opening envelope in the buffer','street','bike-door','A parking-side buffer separates bicycle travel from opening vehicle doors.','bikeways')
add(133,1,'climbing-lane-allocation','Allocate the bicycle lane to the uphill direction','street','climb','The climbing lane separates slow uphill riding while the downhill side remains shared.','bikeways')
add(132,2,'left-bike-transit','Separate the bicycle route from right-side transit','street','bike-left','A left-side bicycle lane can avoid repeated conflicts with right-side bus stops.','bikeways')
add(132,3,'left-bike-turn-pocket','Place bicycles beside the left-turn approach','street','bike-left-turn','A separate left-turn pocket can place through bicycles to its right.','bikeways')
add(134,3,'contraflow-separation','Separate contra-flow bicycles from one-way traffic','street','contra','A dedicated opposing bicycle lane supports legal two-way bicycle access.','bikeways')
add(134,5,'contraflow-driveway','Show the bicycle approach a driveway driver must check','street','contra-driveway','Drivers exiting a driveway must account for contra-flow bicycle travel.','bikeways')
add(138,2,'bikeway-maintenance-fit','Check the cleaning vehicle inside the protected lane','street','maintenance','Fixed separation must leave a continuous route usable by maintenance equipment.','bikeways')
add(138,3,'separator-drainage','Let gutter water pass a raised separator','street','barrier-drain','Raised buffers require deliberate drainage connections and cleaning access.','bikeways')
add(138,4,'hydrant-bikeway-access','Preserve a connection to the fire hydrant','street','hydrant','Protected bicycle space must be coordinated with fire-service access.','bikeways')
add(138,5,'filming-bikeway-gap','Provide managed equipment access across the bikeway','street','filming','Movable or at-grade separation can accommodate planned production access.','bikeways')
add(138,6,'interim-protected-buffer','Turn reallocated width into physical bicycle separation','street','post-buffer','A delineated buffer separates bicycles from the adjacent roadway allocation.','bikeways')
add(140,0,'sharrow-parking-reference','Locate the shared-lane symbol relative to parked cars','street','sharrow-parking','Shared-lane placement accounts for the space occupied by curbside parking.','bikeways')
add(140,2,'sharrow-road-edge','Locate shared-lane guidance from the road edge','street','sharrow-open','Without parking, the roadway edge becomes the lateral placement reference.','bikeways')
add(143,5,'shared-bus-bike-overtake','Explain leapfrogging in a shared bus-bicycle lane','street','sharedbus-leapfrog','A bicycle can catch a stopped bus and then be overtaken when the bus resumes.','transit')
add(143,4,'shared-bus-right-turn','Show a turn queue occupying shared transit space','street','sharedbus-turn','Right-turning vehicles can delay buses and bicycles in the shared curbside lane.','transit')
add(146,1,'offset-bus-bulb','Bring the boarding edge to the offset bus lane','street','offset-bulb','A bus bulb lets the bus stop in its lane without pulling through the parking lane.','transit')
add(146,4,'offset-lane-turn-conflict','Define the right-turn movement across an offset lane','street','offset-turn','The intersection approach must account for other vehicles turning across transit space.','transit')
add(148,3,'median-transit-access','Connect a median transit platform to the sidewalk','street','median-bus','A median boarding island adds a pedestrian connection across the roadway.','transit')
add(149,2,'bus-pad-wheel-load','Place the pavement reinforcement under bus loading','street','bus-pad','A bus pad supports the concentrated loading associated with frequent heavy vehicles.','transit')
add(118,3,'bus-tail-clearance','Keep the stopped bus tail beyond the intersection','street','bus-tail','Stop placement accounts for the bus rear so it does not protrude into the intersection.','transit')
add(118,2,'simultaneous-bus-arrivals','Provide boarding length for simultaneous arrivals','street','bus-queue','More than one bus at a time requires distinct usable stopping positions.','transit')
add(152,3,'road-diet-reallocation','Reassign through-lane space to turns and bicycles','street','road-diet','A conventional road diet exchanges through lanes for a center turn lane and bikeways.','striping-intersections')
add(154,0,'lane-width-reallocation','Recover useful space by narrowing broad travel lanes','street','lane-narrow','The recovered width can support another roadway function such as a bicycle lane.','striping-intersections')
add(155,1,'neckdown-crossing-length','Shorten the crossing between opposed curb extensions','street','neckdown','The extensions move pedestrian waiting points out from the original curb line.','crosswalks')
add(155,6,'neckdown-gutter','Coordinate a neckdown with the original gutter','street','neckdown-drain','A new curb line can require relocation or adjustment of drainage collection.','crosswalks')
add(155,5,'neckdown-design-vehicle','Check the larger vehicle through a neckdown','street','neckdown-truck','The narrowed opening must account for buses, service trucks and emergency vehicles.','speed-and-calming')
add(157,0,'chicane-lateral-path','Make the chicane change the travel path','street','chicane-path','Alternating curbside projections create a deliberate lateral deflection.','speed-and-calming')
add(157,2,'chicane-center-island','Prevent a straight shortcut through the chicane','street','chicane-island','A center island can keep vehicles from straightening the intended deflection.','speed-and-calming')
add(157,1,'chicane-drainage-slot','Retain the gutter behind an edge island','street','chicane-drain','A gap between the curb and island can preserve drainage continuity.','speed-and-calming')
add(159,1,'median-driveway-access','Show the driveway movement removed by a median','street','median-driveway','A continuous raised median prevents direct left access to an opposite-side driveway.','striping-intersections')
add(159,5,'median-runoff','Collect roadway runoff within a vegetated median','street','median-stormwater','Median drainage and planting can be designed as one stormwater treatment system.','curb-parking-loading')
add(162,0,'back-in-departure-view','Leave a back-in stall facing approaching traffic','street','backin-visibility','The departure orientation gives the driver a forward view toward the travel lane.','curb-parking-loading')
add(162,3,'back-in-trunk-access','Put trunk loading at the sidewalk side','street','backin-loading','Reverse-in parking places the rear loading area toward the curb.','curb-parking-loading')
add(163,4,'angled-parking-bike-space','Check bicycle space beside angled parking','street','backin-buffer','The bicycle lane is fitted beside the actual angled parked-vehicle envelope.','bikeways')
add(164,1,'loading-travel-lane','Provide a curb position for the delivery vehicle','street','loading','Dedicated loading space reduces the need to stop in a through lane.','curb-parking-loading')
add(164,3,'loading-corner-sight','Keep a large delivery vehicle away from the corner','street','loading-visibility','Midblock loading can preserve intersection sight lines and reduce turning conflicts.','curb-parking-loading')
add(161,4,'carshare-curb-conflicts','Allocate carshare outside other reserved curb uses','street','carshare','A carshare assignment must respect loading and accessible parking allocations.','curb-parking-loading')
add(95,6,'bicycle-corral-sidewalk','Move bicycle parking into a defined curbside corral','street','corral','A corral accommodates bicycle parking demand where sidewalk space is constrained.','bikeways')
add(114,3,'parklet-gutter-flow','Keep the drainage route beneath the parklet open','street','parklet-drain','The platform and its maintenance details preserve the gutter flow path.','curb-parking-loading')
add(127,1,'plaza-roadway-boundary','Give a converted plaza a clear traffic boundary','street','plaza-edge','A visible, physical edge distinguishes public activity space from the adjacent roadway.','speed-and-calming')
add(127,0,'plaza-managed-loading','Separate plaza loading from occupied public use','street','plaza-loading','Loading access is managed for specific periods when the plaza is not occupied.','curb-parking-loading')
add(121,1,'esplanade-separated-users','Separate the walking and bicycle paths','street','esplanade','A parkway strip can provide physical separation between walking and bicycle travel.','bikeways')
add(121,5,'esplanade-two-way-conflict','Account for both bicycle directions at a sidepath crossing','street','esplanade-cross','A two-way setback path creates approaches that turning drivers may not expect.','bikeways')

def crossing_scene(p,s):
    k=s['variant']
    if k in {'continental','all-legs','study','enhanced','demand','warning','multiple-threat','yield-setback','refuge-stages','refuge-destination'}:
        med=8 if k.startswith('refuge') or k=='enhanced' else 0
        p.street(2 if k in {'study','enhanced','multiple-threat','yield-setback','refuge-stages','refuge-destination'} else 1,11,median=med,parking=8 if k=='yield-setback' else 0,trees=False)
        p.crosswalk(0,width=12,stops=k not in {'multiple-threat','yield-setback'},ramps=True)
        if med:p.refuge(0,med)
        if k=='continental':
            p.rect(-6,-11,6,11,C['road'])
            for y1,y2 in [(-10,-7.8),(-2.8,-.6),(.6,2.8),(7.8,10)]:p.rect(-6,y1,6,y2,C['white'])
            for y in [-7.5,-3.5,3.5,7.5]:p.line([(-54,y),(54,y)],C['blue'],.35,dash=(1,2))
            p.car(-42,5.5);p.arrow([(-35,5.5),(25,5.5)]);pts=[(0,-4),(-26,5.5),(0,17)];rest=[('Vehicle tire paths','The explanatory tracks show why bar placement affects wear.'),('Pedestrian direction','The crossing bars are perpendicular to walking travel.')]
        elif k=='all-legs':
            p.intersection(22);p.crosswalk(-26);p.crosswalk(26);p.horizontal_crosswalk(-25,-11,11);p.horizontal_crosswalk(25,-11,11);p.arrow([(-30,28),(-26,-25)]);pts=[(-26,0),(26,0),(0,25)];rest=[('Opposite intersection leg','A crossing connection serves the other side.'),('Side-street connection','Crossings complete the pedestrian network around the intersection.')]
        elif k=='study':
            p.car(-49,5.5);p.car(49,-16.5,-1);p.person(0,29);p.line([(-49,5.5),(0,26),(49,-16.5)],C['blue'],.5,dash=(2,2));pts=[(0,26),(-35,5.5),(35,-16.5)];rest=[('First vehicle approach','Assess speed, volume and visibility from this direction.'),('Opposing approach','The other direction needs its own visibility assessment.')]
        elif k=='enhanced':
            p.extension(0,1,3,30);p.extension(0,-1,3,30);p.crosswalk(0,-23,23,width=12);p.refuge(0,8);p.pole(13,33,'BEACON');p.pole(-13,-33,'BEACON');p.arrow([(0,35),(0,0)]);pts=[(0,0),(13,33),(0,22)];rest=[('Additional control','A beacon is one possible treatment subject to engineering study.'),('Crossing geometry','A refuge and shorter exposure can complement pavement markings.')]
        elif k=='demand':
            p.rect(-13,-11,13,11,C['road']);p.crosswalk(0,width=24);p.person(-8,-18);p.person(0,-18);p.person(8,-18);p.arrow([(-8,-18),(-8,18)]);p.arrow([(8,-18),(8,18)]);pts=[(0,0),(-8,-18),(8,18)];rest=[('Arriving pedestrians','Crossing width relates to the actual pedestrian approach.'),('Receiving sidewalk','The crossing connects to usable space at the far side.')]
        elif k=='warning':p.arrow([(0,22),(0,13),(0,-13)]);pts=[(0,12),(0,17),(0,0)];rest=[('Ramp connection','The ramp joins sidewalk and street level.'),('Marked crossing','The detectable edge aligns with the crossing route.')]
        elif k in {'multiple-threat','yield-setback'}:
            back=-33 if k=='multiple-threat' else -43;p.car(back,16.5);p.car(back-15,5.5);p.person(0,11)
            for y in [5.5,16.5]:
                for yy in [y-3,y,y+3]:p.poly([(back+9,yy-1),(back+9,yy+1),(back+11,yy)],C['white'])
            p.line([(back-15,5.5),(0,11)],C['blue'],.6,dash=(2,2));p.arrow([(0,26),(0,-26)],dashed=True)
            pts=[(back+10,16.5),(back-15,5.5),(0,11)];rest=[('Adjacent-lane driver','Setback opens the view beyond the yielding vehicle.'),('Crossing pedestrian','The pedestrian can become visible before entering the next lane.')]
            if k=='yield-setback':
                p.rect(-43,22,-7,30,C['light']);p.car(-63,26);p.line([(-58,5.5),(0,26)],C['blue'],.45,dash=(2,2));pts=[(-23,26),(-63,26),(0,11)];rest=[('Parking outside the view','The nearest parked vehicle stays behind the sight area.'),('Crossing pedestrian','The open curbside area preserves the approach view.')]
        elif k=='refuge-stages':p.arrow([(0,34),(0,2)]);p.arrow([(0,-2),(0,-34)]);p.person(1,0);pts=[(0,0),(0,17),(0,-17)];rest=[('First crossing stage','Only one direction is crossed before the refuge.'),('Second crossing stage','The remaining direction can be assessed separately.')]
        else:p.box(41,-39,43,10,'DESTINATION');p.car(40,20.5,1,'bus-40');p.arrow([(22,38),(0,38),(0,0),(0,-37),(20,-37)]);pts=[(0,0),(23,36),(18,-37)];rest=[('Transit or activity origin','The crossing serves an actual pedestrian desire line.'),('Destination connection','The refuge is part of a complete route to the destination.')]
    elif k in {'bulb-parking','bulb-turn','big-vehicle','effective-radius','directional-ramps','opposing-stop','maintenance-corner','interim-corner','diagonal-ramp','landing-clear','ramp-utilities','material-surface','waste-corner','diverter-emergency','mini-refuge'}:
        p.street(1,11,parking=8,trees=False);p.intersection(22);p.crosswalk(-25,width=10);p.horizontal_crosswalk(29,-11,11)
        if k in {'bulb-parking','bulb-turn','big-vehicle','interim-corner','maintenance-corner'}:
            p.extension(-24,1,8,34,painted=k=='interim-corner');p.crosswalk(-25,y2=11,width=10);p.parked(exclude=(-45,45))
        if k=='bulb-parking':p.arrow([(-25,28),(-25,11)]);pts=[(-25,14),(-61,15),(-25,0)];rest=[('Parking lane','The extension occupies space previously assigned to parking.'),('Shorter crossing','The pedestrian enters the carriageway from the extended curb.')]
        elif k=='bulb-turn':p.arrow([(-63,5.5),(-24,5.5),(-8,12),(-5,42)],width=1.1);pts=[(-14,7),(-25,13),(-5,34)];rest=[('Pedestrian waiting edge','The new curb edge is closer to the crossing.'),('Exit path','The turning vehicle aligns with the receiving lane.')]
        elif k=='big-vehicle':p.box(-53,5.5,30,8,'BUS / TRUCK');p.arrow([(-52,5.5),(-20,5.5),(3,13),(5,42)],width=1.5);p.line([(-27,10),(-9,15),(1,36)],C['blue'],.45,dash=(2,2));pts=[(-8,14),(-25,13),(-53,5.5)];rest=[('Corner constraint','The swept envelope is checked against the new curb.'),('Design vehicle','The large vehicle determines a different turning envelope.')]
        elif k=='effective-radius':p.arrow([(-62,15),(-20,15),(-5,27),(-5,44)],width=.8);p.arrow([(-62,5),(-14,5),(6,19),(6,44)],width=1.1);pts=[(-9,12),(-20,19),(-44,15)];rest=[('Physical curb','The curb return is only one part of the turn geometry.'),('Approach position','Lane and parking allocation change the available turning path.')]
        elif k=='directional-ramps':
            p.ramp(-25,19,1);p.rect(-17,24,-11,34,C['white']);p.rect(-13,25,-11,33,C['gold']);p.arrow([(-37,27),(-25,27),(-25,7)]);p.arrow([(-28,38),(-17,29),(3,29)])
            pts=[(-25,22),(-14,29),(-30,31)];rest=[('Second ramp direction','The other ramp points toward the side-street crosswalk.'),('Corner landing','The two routes connect through the sidewalk corner.')]
        elif k=='opposing-stop':
            p.rect(0,33,11,35,C['white']);p.car(5.5,44,-1,angle=90);p.arrow([(-58,5.5),(-8,5.5),(4,21),(5.5,31)],width=1.2);pts=[(5.5,34),(0,20),(-35,5.5)];rest=[('Large-vehicle turn','The setback frees space used by the turning envelope.'),('Approach route','The turning path is checked with opposing queues present.')]
        elif k=='maintenance-corner':p.box(-29,14,11,5,'SWEEP');p.arrow([(-55,17),(-35,17),(-20,12),(-13,22),(-13,40)]);pts=[(-29,14),(-20,12),(-13,35)];rest=[('Tight curb return','A smaller maintenance unit can follow the edge.'),('Continuous service path','The cleaning route continues around the corner.')]
        elif k=='interim-corner':p.arrow([(-52,6),(-20,6),(-5,18),(-5,40)]);pts=[(-25,13),(-15,15),(-5,34)];rest=[('Visible temporary edge','Delineation communicates the proposed curb shape.'),('Vehicle path','The interim layout changes the effective turn.')]
        elif k=='diagonal-ramp':p.poly([(-15,21),(-24,25),(-18,32),(-11,25)],C['white']);p.arrow([(-29,34),(-17,25),(-10,16),(-25,10),(-25,-11)]);pts=[(-16,25),(-10,16),(-25,0)];rest=[('Reorientation area','The pedestrian must turn after entering the street area.'),('Desired crosswalk','The direct crossing line differs from the diagonal ramp direction.')]
        elif k=='landing-clear':p.rect(-35,21,-16,34,C['pale']);p.arrow([(-54,27),(-25,27),(-25,15)]);p.person(-25,28);pts=[(-25,27),(-25,19),(-42,27)];rest=[('Ramp run','The descending portion begins beyond the landing.'),('Sidewalk approach','Pedestrians reach the landing along the clear route.')]
        elif k=='ramp-utilities':p.box(-47,26,9,9,'UTILITY');p.arrow([(-65,30),(-33,30),(-25,22),(-25,10)]);pts=[(-47,26),(-25,22),(-36,30)];rest=[('Ramp remains open','The utility is outside the turning and descent area.'),('Connected route','A continuous path passes the utility cabinet.')]
        elif k=='material-surface':
            p.rect(-30,-19,-20,19,'#C3D6D7');p.crosswalk(-25);p.box(-25,31,16,6,'SMOOTH');p.arrow([(-25,27),(-25,-25)]);pts=[(-25,0),(-25,31),(-25,-18)];rest=[('Accessible surface','Material changes avoid ridges, gaps and excessive vibration.'),('Crossing edge','The surface remains coordinated with the curb ramp.')]
        elif k=='waste-corner':p.box(-52,26,10,8,'BIN');p.line([(-35,7),(-15,25),(-5,39)],C['blue'],.5,dash=(2,2));pts=[(-52,26),(-17,24),(-5,36)];rest=[('Clear sight area','Street furniture is kept away from the corner viewing line.'),('Crossing approach','The visibility connection serves approaching pedestrians.')]
        elif k=='diverter-emergency':
            p.line([(-11,-19),(11,19)],C['sidewalk'],8);p.line([(-11,-19),(11,19)],C['white'],.4);p.rect(-3,-6,3,6,C['gray']);p.arrow([(-48,5),(0,5),(48,5)],width=1.2);p.box(-47,5,24,8,'EMERGENCY')
            pts=[(0,0),(-47,5),(16,19)];rest=[('Exceptional access','Emergency movement is coordinated with the physical restriction.'),('Normal traffic deflection','The diverter redirects routine motor traffic.')]
        else:
            p.ellipse(0,0,12,12,C['sidewalk'],C['white']);p.ellipse(0,0,8,8,C['gray']);p.rect(-3,21,3,43,C['sidewalk'],C['white'],radius=2);p.horizontal_crosswalk(31,-11,-3);p.horizontal_crosswalk(31,3,11);p.arrow([(-44,5),(-18,8),(-12,15),(-7,23)],width=.7)
            pts=[(0,31),(-7,31),(7,31)];rest=[('First traffic direction','The splitter island separates the crossing stages.'),('Second traffic direction','The pedestrian can assess the next direction from the refuge.')]
    elif k in {'driveway-level','driveway-consolidate','driveway-gate','driveway-visibility'}:
        sidewalk(p);p.rect(-12,-48,12,19,C['road']);p.rect(-12,-9,12,4,'#FAFBF8');p.line([(-79,-9),(79,-9)],C['gray'],.2,dash=(2,2));p.line([(-79,4),(79,4)],C['gray'],.2,dash=(2,2));p.arrow([(-70,-2),(68,-2)],dashed=True)
        if k=='driveway-level':p.poly([(-12,4),(12,4),(17,19),(-17,19)],C['gray']);p.arrow([(25,1),(18,1),(0,1)]);pts=[(0,-2),(0,12),(-35,-2)];rest=[('Vehicle apron','The grade transition occurs outside the walking zone.'),('Continuous sidewalk','Walking travel does not tilt with the driveway apron.')]
        elif k=='driveway-consolidate':p.rect(-79,-48,79,-20,C['light']);p.line([(0,-22),(-36,-22)],C['blue'],.9);p.line([(0,-22),(36,-22)],C['blue'],.9);p.arrow([(0,29),(0,-21)]);p.box(-33,-34,26,8,'SITE A');p.box(33,-34,26,8,'SITE B');pts=[(0,-2),(-33,-23),(33,-23)];rest=[('First property','Internal access reaches one destination.'),('Second property','Shared access serves the neighboring use.')]
        elif k=='driveway-gate':p.line([(-12,-38),(12,-38)],C['emerald'],1.6);p.car(0,-23,1,angle=90);p.arrow([(0,27),(0,10),(0,-13)]);pts=[(0,-23),(0,-38),(0,-2)];rest=[('Set-back gate','The gate sits behind the vehicle waiting position.'),('Unblocked sidewalk','The waiting vehicle remains behind the pedestrian route.')]
        else:p.car(0,-22,1,angle=-90);p.car(-44,27);p.car(44,27);p.rider(32,18);p.line([(0,-14),(34,18)],C['blue'],.6,dash=(2,2));p.line([(0,-14),(-35,18)],C['blue'],.6,dash=(2,2));pts=[(0,-14),(32,18),(-25,19)];rest=[('Bicycle approach','The driver needs a view along the curbside bicycle line.'),('Parking gap','Removing the nearest parked obstruction improves the view.')]
    elif k in {'bike-pocket','bike-merge','bike-green','bike-box','bike-left-box','two-stage'}:
        p.street(1,11,parking=8,bike=6,trees=False);p.intersection(22,x=40);p.crosswalk(18,width=9);p.rect(-79,11,12,17,C['jade']);p.line([(-79,11),(12,11)],C['white'],.3);p.bicycle(-56,14);p.car(-48,5.5)
        if k in {'bike-pocket','bike-merge','bike-green'}:
            p.rect(-17,17,26,25,C['road']);p.line([(-35,22),(-15,14),(15,14)],C['white'],.35,dash=(2,2));p.arrow([(-58,22),(-38,22),(-18,14),(11,14)]);p.arrow([(-33,5.5),(-17,22),(16,22),(39,40)],C['blue'])
            if k=='bike-green':p.rect(-23,11,-9,17,C['green']);p.arrow([(-33,5.5),(-17,22),(16,22)],C['blue'])
            pts=[(-17,14),(0,22),(-48,14)];rest=[('Vehicle turn pocket','The turn lane is on the curb side of the through bicycle movement.'),('Bicycle approach','The lane transition starts before the intersection.')]
            if k=='bike-pocket':
                p.rect(-79,11,14,17,C['jade']);p.rect(-79,17,14,25,C['road']);p.line([(-79,11),(14,11)],C['white'],.35);p.line([(-79,17),(14,17)],C['white'],.35);p.arrow([(-60,14),(10,14)]);p.car(-25,21);p.arrow([(-15,21),(15,21),(40,41)]);pts=[(0,14),(-25,21),(-48,5.5)];rest=[('Right-turn lane','The turn lane sits to the right of the through bicycle lane.'),('Through motor lane','The bicycle pocket separates the two motor movements.')]
            if k=='bike-green':
                p.street(1,11,parking=8,bike=6,trees=False);p.rect(-10,11,10,48,C['road']);p.rect(-10,19,10,25,C['green']);p.rider(-28,22);p.car(0,38,1,angle=90);p.arrow([(0,37),(0,17),(-16,5.5)]);p.arrow([(-50,22),(44,22)]);pts=[(0,22),(0,34),(-35,22)];rest=[('Driveway movement','The entering or exiting vehicle crosses the bicycle route.'),('Continuous bicycle line','The conflict treatment highlights a specific crossing of paths.')]
        elif k in {'bike-box','bike-left-box'}:
            p.rect(2,0,13,19,C['jade'],C['white']);p.rect(0,1,2,11,C['white']);p.rider(8,6);p.car(-20,5.5);p.arrow([(-42,14),(8,14),(8,5)])
            if k=='bike-left-box':p.arrow([(8,5),(8,-4),(39,-4),(44,-36)]);pts=[(8,2),(-19,5.5),(18,-4)];rest=[('Vehicle queue behind','Bicycles establish a position ahead of queued vehicles.'),('Desired turn','The waiting position prepares the cyclist for the left movement.')]
            else:pts=[(8,6),(-20,5.5),(18,0)];rest=[('Vehicle stop location','Drivers wait behind the bicycle space.'),('Pedestrian crossing','The bicycle waiting area stays behind the crosswalk.')]
        else:p.rect(51,18,66,28,C['jade'],C['white']);p.rider(58,23);p.arrow([(-44,22),(45,22),(59,22)]);p.arrow([(59,20),(59,10),(45,10),(45,-36)]);pts=[(59,23),(34,22),(45,-18)];rest=[('First stage','The rider proceeds across to the waiting location.'),('Second stage','The rider reorients for the cross-street movement.')]
    else:raise ValueError(k)
    p.notes(pts,s['note'],*rest)
add(171,0,'continental-wheel-paths','Place continental bars between wheel paths','crossing','continental','Crosswalk bar placement can reduce the paint area repeatedly crossed by vehicle tires.','crosswalks')
add(170,6,'intersection-crossing-network','Connect the pedestrian route on every intersection leg','crossing','all-legs','Crossings on the intersection legs complete the routes around the junction.','crosswalks')
add(170,5,'crossing-both-approaches','Study the uncontrolled crossing from both approaches','crossing','study','Crossing assessment includes vehicle approaches, pedestrian demand and visibility.','crosswalks')
add(171,3,'crossing-treatment-package','Combine markings with the needed crossing treatments','crossing','enhanced','A multi-lane crossing can require treatments beyond paint and signs.','crosswalks')
add(171,4,'crosswalk-demand-width','Coordinate crossing width with pedestrian demand','crossing','demand','The crossing allocation responds to the sidewalk connection and expected pedestrian use.','crosswalks')
add(171,5,'ramp-warning-connection','Connect the ramp, warning surface and crosswalk','crossing','warning','The ramp and tactile edge form a continuous connection into the marked crossing.','accessibility')
add(174,2,'multiple-threat-view','Open the view past a yielding vehicle','crossing','multiple-threat','An advance yielding position helps reveal pedestrians to the adjacent-lane driver.','crosswalks')
add(174,6,'yield-setback-sightline','Coordinate parking with the advance-yield sight area','crossing','yield-setback','The yield location and curbside parking are checked together for a clear pedestrian view.','crosswalks')
add(184,1,'refuge-two-stages','Divide the crossing into two decisions','crossing','refuge-stages','A refuge provides a protected waiting point between opposing traffic directions.','crosswalks')
add(184,5,'refuge-desire-line','Place the refuge on the route people need','crossing','refuge-destination','A crossing refuge should serve an actual connection to transit or nearby destinations.','crosswalks')
add(177,3,'bulbout-parking-envelope','Fit the bulbout within the parking allocation','crossing','bulb-parking','A curb extension can occupy parking space while keeping the through lane open.','crosswalks')
add(177,5,'bulbout-turning-conflict','Show how a bulbout changes the turn','crossing','bulb-turn','The curb extension changes turning geometry beside the pedestrian crossing.','crosswalks')
add(177,6,'bulbout-large-turn','Check the large-vehicle envelope at the bulbout','crossing','big-vehicle','A corner change must account for the paths of buses, trucks and emergency vehicles.','striping-intersections')
add(179,4,'effective-turn-radius','Distinguish curb radius from the available turn','crossing','effective-radius','Parking and lane position change the effective turn even when the curb is unchanged.','striping-intersections')
add(180,1,'two-directional-ramps','Align each ramp with its own crosswalk','crossing','directional-ramps','Two directional ramps connect the corner landing directly to the two crossing routes.','accessibility')
add(180,4,'opposing-stop-setback','Set back the opposing queue where the turn needs room','crossing','opposing-stop','An opposing stop-line setback can free space for a large emergency-vehicle turn.','striping-intersections')
add(180,7,'corner-maintenance-path','Match corner cleaning equipment to the curb shape','crossing','maintenance-corner','A tight curb return may need a smaller machine or a different cleaning approach.','striping-intersections')
add(181,1,'interim-corner-outline','Test the corner geometry with a visible interim edge','crossing','interim-corner','Delineators and striping can represent a tighter corner before reconstruction.','speed-and-calming')
add(182,5,'diagonal-ramp-reorientation','Show the extra turn from a diagonal ramp','crossing','diagonal-ramp','A diagonal ramp directs the user toward the intersection before they reorient to the crosswalk.','accessibility')
add(183,0,'ramp-landing-space','Preserve the landing before the ramp descent','crossing','landing-clear','A clear landing allows users to approach and align before entering the ramp.','accessibility')
add(183,1,'ramp-utility-conflict','Move the obstruction away from the ramp route','crossing','ramp-utilities','Utility equipment must not occupy the approach, landing or ramp path.','accessibility')
add(173,5,'crossing-surface-continuity','Keep decorative crossing surfaces smooth and usable','crossing','material-surface','Surface choices preserve a stable, slip-resistant crossing without disruptive level changes.','accessibility')
add(110,1,'corner-waste-visibility','Put the receptacle behind the corner sight area','crossing','waste-corner','A near-corner bin serves pedestrians while preserving intersection visibility.','crosswalks')
add(199,3,'diverter-emergency-crossing','Coordinate emergency passage through a diverter','crossing','diverter-emergency','A mountable treatment can retain emergency access through a motor-traffic restriction.','speed-and-calming')
add(204,2,'roundabout-splitter-refuge','Use the splitter island as a crossing refuge','crossing','mini-refuge','The splitter island separates entering and exiting traffic and offers a waiting point.','crosswalks')
add(186,4,'level-driveway-walkway','Keep the pedestrian zone level across a driveway','crossing','driveway-level','Vehicle grade changes occur outside the continuous pedestrian route.','accessibility')
add(187,0,'shared-driveway-access','Serve neighboring uses with a consolidated driveway','crossing','driveway-consolidate','Shared internal access reduces the number of crossings of the sidewalk.','accessibility')
add(187,1,'driveway-gate-queue','Store the gate queue behind the sidewalk','crossing','driveway-gate','The gate setback lets a waiting vehicle clear the pedestrian path.','accessibility')
add(186,3,'driveway-bicycle-sight','Open the driveway view past parked vehicles','crossing','driveway-visibility','Parking placement affects whether the exiting driver can see approaching bicycles.','bikeways')
add(188,3,'bicycle-through-pocket','Put the through bicycle lane left of the right-turn lane','crossing','bike-pocket','The bicycle pocket separates through riding from the curbside turn movement.','bikeways')
add(189,2,'bicycle-merge-area','Define where turning traffic crosses the bicycle lane','crossing','bike-merge','The marked merging area makes the transition to the right-turn lane legible.','bikeways')
add(189,1,'bicycle-conflict-color','Highlight the actual bicycle-vehicle conflict area','crossing','bike-green','Green treatment focuses attention where the two paths cross.','bikeways')
add(193,0,'bicycle-box-vehicle-queue','Keep the motor-vehicle queue behind the bicycle box','crossing','bike-box','The bicycle box provides waiting space ahead of vehicles and behind the pedestrian crossing.','bikeways')
add(193,2,'bicycle-box-left-position','Use the bicycle box to establish a left-turn position','crossing','bike-left-box','The forward waiting area lets a cyclist position for the desired movement.','bikeways')
add(196,7,'two-stage-clear-waiting','Put the two-stage waiting box outside vehicle paths','crossing','two-stage','The turn is divided by a protected waiting position that does not obstruct through traffic.','bikeways')

def path_base(p):
    p.rect(-79,-48,79,48,'#EFF3EA');p.rect(-79,-17,79,17,C['cream']);p.rect(-79,-11,79,11,C['road'])
    p.line([(-79,0),(79,0)],C['gold'],.25,dash=(4,4));
    for y in [-11,11]:p.line([(-79,y),(79,y)],C['white'],.35)
    p.rider(-40,5.5);p.rider(40,-5.5,-1)

def path_scene(p,s):
    k=s['variant']
    if k in {'channel','channel-side','handrail'}:
        p.rect(-70,-32,70,32,C['sidewalk'])
        for x in range(-60,65,8):p.line([(x,-31),(x,31)],C['gray'],.45)
        p.label(0,-42,'STAIRWAY PLAN',18);p.arrow([(-60,5),(61,5)],dashed=True)
        if k=='channel':p.rect(-68,-27,68,-23,C['gray']);p.line([(-68,-27),(68,-27)],C['slate'],.5);p.line([(-68,-23),(68,-23)],C['slate'],.5);p.rider(-14,-25);p.person(-14,-16);pts=[(0,-25),(-14,-16),(23,5)];rest=[('Person beside the bicycle','The person walks on the stair treads.'),('Remaining stair use','The channel is a separate edge treatment.')]
        elif k=='channel-side':p.rect(-68,-27,68,-22,C['gray']);p.line([(-68,-27),(68,-27)],C['slate'],1.1);p.rider(-14,-24);p.person(-14,-14);p.arrow([(4,-26),(4,-15)]);pts=[(12,-27),(-14,-24),(-14,-14)];rest=[('Bicycle wheel path','The wheel rests on the channel surface.'),('User on open side','The bicycle leans toward the person for support.')]
        else:p.rect(-68,-28,68,-23,C['gray']);p.line([(-68,0),(68,0)],C['emerald'],1.2);p.rider(-14,-25);p.person(-14,-14);pts=[(0,0),(12,-25),(-14,-14)];rest=[('Side bicycle channel','The wheel channel remains at the stair edge.'),('Working space','A central handrail avoids the bicycle handlebar envelope.')]
    elif k in {'maintenance-load','vertical-clear','descending','cross-slope','bridge-approach'}:
        p.rect(-79,-48,79,48,'#F5F6F2')
        if k=='maintenance-load':
            p.rect(-72,17,72,23,C['road']);p.rect(-72,23,72,32,C['gray']);p.rect(-72,32,72,48,'#C7C4B4');p.box(0,10,35,12,'MAINTENANCE');p.ellipse(-11,16,3,3,C['slate']);p.ellipse(11,16,3,3,C['slate']);p.arrow([(-11,20),(-11,29)]);p.arrow([(11,20),(11,29)]);pts=[(0,20),(0,28),(0,39)];rest=[('Structural layer','The pavement section spreads vehicle loads.'),('Subgrade condition','The soil beneath determines support needs.')]
        elif k=='vertical-clear':
            p.rect(-60,34,60,39,C['road']);p.rect(-58,-8,-53,34,C['gray']);p.rect(53,-8,58,34,C['gray']);p.rect(-58,-9,58,-5,C['gray']);p.line([(-45,31),(-45,-3)],C['blue'],.6);p.arrow([(-45,28),(-45,-2)]);p.arrow([(-45,1),(-45,31)]);p.box(0,25,17,16,'USER');pts=[(-45,15),(0,-7),(0,36)];rest=[('Overhead obstruction','Clearance applies across the usable path width.'),('Path surface','The usable envelope is measured above the finished surface.')]
        elif k=='descending':
            p.poly([(-74,1),(70,31),(70,36),(-74,6)],C['road']);p.arrow([(-60,-3),(45,20)],width=1);p.box(-45,2,12,5,'BIKE');p.box(53,25,8,8,'OBJECT');p.line([(-43,-4),(53,21)],C['blue'],.4,dash=(2,2));pts=[(-45,0),(12,15),(53,24)];rest=[('Downhill sight line','The visible distance must allow perception and braking.'),('Potential obstruction','Stopping sight distance ends at the obstacle.')]
        elif k=='cross-slope':
            p.poly([(-65,11),(65,19),(65,24),(-65,16)],C['road']);p.arrow([(-45,6),(45,12),(69,18)]);p.label(0,-4,'PATH CROSS SECTION',18);p.rect(66,22,74,29,C['jade']);pts=[(0,16),(68,25),(-40,13)];rest=[('Drainage edge','Surface water reaches the receiving side.'),('Usable riding surface','The slope remains part of the bicycle operating surface.')]
        else:
            p.rect(-8,18,8,48,C['road']);p.label(0,43,'ROAD',16,C['white']);p.line([(-73,31),(-36,8),(36,8),(73,31)],C['road'],5);p.line([(-73,26),(-36,3),(36,3),(73,26)],C['gray'],.6);p.arrow([(-66,25),(-32,4),(31,4),(66,25)]);pts=[(-43,12),(0,8),(43,12)];rest=[('Raised crossing','The path passes above the roadway.'),('Longer approach','Required elevation creates ramp length on both sides.')]
    else:
        path_base(p)
        if k=='terminus':p.rect(38,-48,63,48,C['road']);p.line([(49,-48),(49,48)],C['gold'],.3,dash=(4,4));p.rect(31,-48,38,48,C['jade']);p.arrow([(-42,5.5),(25,5.5),(34,5.5),(34,-36)]);pts=[(34,6),(-10,5.5),(34,-25)];rest=[('Path approach','The off-street route reaches an intentional connection.'),('On-street continuation','The bicycle facility continues from the terminus.')]
        elif k=='access-spacing':
            for x in [-45,0,45]:p.rect(x-5,17,x+5,42,C['sidewalk']);p.arrow([(x,38),(x,7)])
            p.line([(-72,42),(72,42)],C['gray'],8);p.label(0,-33,'LOCAL PATH CONNECTIONS',18);pts=[(0,29),(-45,29),(45,29)];rest=[('Additional access point','A neighboring connection reduces out-of-direction travel.'),('Distributed access','The route is reachable from more than one location.')]
        elif k=='road-barrier':p.rect(-79,30,79,48,C['road']);p.line([(-79,23),(79,23)],C['gray'],2);p.bollards(-70,70,23,14);p.car(-15,39);pts=[(0,23),(0,5.5),(-15,39)];rest=[('Bicycle path','The barrier prevents unintended movement toward road traffic.'),('Adjacent roadway','The two facilities have separate operating spaces.')]
        elif k=='shoulder-clear':
            for x in [-43,0,43]:p.pole(x,-23,'SIGN' if x==0 else None)
            p.arrow([(0,-10),(0,-20)]);pts=[(0,-16),(0,-23),(0,-5.5)];rest=[('Roadside object','The sign is outside the shoulder and riding space.'),('Bicycle operating area','The clear envelope protects usable path width.')]
        elif k=='centerline':p.arrow([(-57,5.5),(17,5.5)]);p.arrow([(57,-5.5),(-17,-5.5)]);pts=[(0,0),(0,11),(0,-11)];rest=[('Path edge','A separate edge line defines the usable pavement.'),('Opposite edge','Two directional movements share the continuous path.')]
        elif k in {'curve-widen','curve-sight'}:
            p.rect(-79,-48,79,48,'#EFF3EA');route=[(-76,25),(-40,25),(-12,18),(9,-2),(31,-18),(75,-18)]
            p.line(route,C['road'],25 if k=='curve-widen' else 21);p.line(route,C['gold'],.25,dash=(3,3));p.rider(-44,28);p.rider(47,-22,-1);p.arrow([(-42,28),(-12,22),(12,4),(35,-14)])
            if k=='curve-widen':p.line([(-33,12),(-9,6),(8,-13),(30,-31)],C['blue'],.45,dash=(2,2));pts=[(1,9),(-23,19),(33,-18)];rest=[('Curve entry','The usable width changes before the bend.'),('Curve exit','The wider envelope continues through the constrained alignment.')]
            else:p.line([(-31,19),(32,-17),(18,27),(-31,19)],C['blue'],.35,dash=(2,2));p.line([(-31,19),(32,-17)],C['blue'],.65,dash=(2,2));p.tree(33,30,14);pts=[(1,1),(33,30),(-31,19)];rest=[('Obstruction outside the view','Vegetation is kept away from the inside sight line.'),('Approaching rider','The user can see farther around the curve.')]
        elif k=='underpass-light':p.rect(-17,-48,17,-17,C['gray']);p.rect(-17,17,17,48,C['gray']);p.rect(-17,-17,17,17,'#728685');p.line([(-17,0),(17,0)],C['gold'],.25,dash=(3,3));
        elif k=='river-gate':p.rect(-79,30,79,48,C['blue']);p.line([(-79,24),(79,24)],C['gray'],.9);p.line([(-4,-16),(-4,-3)],C['red'],1.5);p.line([(-4,3),(-4,16)],C['red'],1.5);p.arrow([(-47,5.5),(-13,5.5)]);p.label(-5,-30,'CONTROLLED ACCESS',17);pts=[(-4,0),(0,24),(0,39)];rest=[('Channel-side barrier','The edge keeps users within the designated path.'),('Flood-control channel','Hazardous water conditions can require closure.')]
        elif k=='river-fence':p.rect(-79,29,79,48,C['blue']);p.line([(-79,22),(79,22)],C['gray'],.8);p.bollards(-70,70,22,10);p.arrow([(0,5),(0,17)]);pts=[(0,22),(0,5),(0,39)];rest=[('Path travel way','The fence bounds the designated path.'),('Waterway hazard','The channel is separated from the user area.')]
        elif k in {'rail-setback','rail-barrier','future-rail'}:
            for yy in [33,40]:p.line([(-79,yy),(79,yy)],C['slate'],.6)
            for x in range(-74,78,7):p.line([(x,30),(x,43)],C['gray'],1.1)
            if k=='rail-setback':p.line([(-8,11),(-8,36.5)],C['blue'],.7);p.line([(-13,11),(-3,11)],C['blue'],.5);p.line([(-13,36.5),(-3,36.5)],C['blue'],.5);pts=[(-8,24),(10,36.5),(0,11)];rest=[('Track reference','Rail setback is referenced to the track centerline.'),('Path edge reference','The other endpoint is the edge of the bicycle facility.')]
            elif k=='rail-barrier':p.line([(-79,23),(79,23)],C['slate'],1);p.bollards(-70,70,23,10);pts=[(0,23),(0,36),(0,5.5)];rest=[('Active rail operations','The separation discourages entry to the track area.'),('Path users','The trail has a continuous, independent travel envelope.')]
            else:p.rect(-79,18,79,28,C['light']);p.hatch((-79,18,79,28),fill=C['gray']);p.label(0,24,'FUTURE RAIL SPACE',16);pts=[(0,24),(0,36),(0,5.5)];rest=[('Existing rail','The active corridor remains operational.'),('Path alignment','The path must fit without consuming the reserved corridor.')]
        elif k in {'coastal','beach-crossings'}:
            p.rect(-79,31,79,48,'#DDD9C7');p.rect(-79,21,79,30,C['sidewalk']);p.person(-34,25);p.person(34,25)
            if k=='coastal':p.rect(-79,13,79,20,C['pale']);p.arrow([(-60,25),(60,25)],dashed=True);pts=[(0,17),(0,25),(0,5.5)];rest=[('Walking path','Pedestrians have their own continuous route.'),('Bicycle path','The offset alignment reduces passing conflicts.')]
            else:
                for x in [-45,0,45]:p.arrow([(x,25),(x,42)])
                p.label(0,42,'BEACH DESTINATIONS',17);pts=[(0,25),(0,38),(0,5.5)];rest=[('Frequent pedestrian destinations','Walking trips reach the beach without repeatedly crossing bicycles.'),('Bicycle alignment','The route is on the side with fewer pedestrian crossings.')]
        elif k=='belvedere':p.rect(-18,11,18,33,C['sidewalk']);p.bench(0,27);p.person(0,21);p.line([(-79,17),(-18,17),(-18,33),(18,33),(18,17),(79,17)],C['gray'],.6);p.arrow([(-29,6),(0,6),(0,20)]);pts=[(0,23),(0,5.5),(18,25)];rest=[('Through path','Stopping does not consume the moving bicycle space.'),('Overlook edge','The wider structure accommodates the pause area.')]
        elif k=='privacy':p.rect(-79,-48,79,-28,C['light']);p.label(0,-39,'ADJACENT HOMES',18);p.line([(-79,-24),(79,-24)],C['emerald'],1.5);p.arrow([(0,-5),(0,-20)],dashed=True);pts=[(0,-24),(0,-39),(0,-5)];rest=[('Adjacent property','The fence responds to the privacy needs of the edge.'),('Path visibility','Screening choices also affect the experience along the path.')]
        else:raise ValueError(k)
        if k=='underpass-light':
            for x in [-11,0,11]:p.ellipse(x,0,8,12,'#C6D8BE');p.pole(x,-14)
            p.arrow([(-52,5.5),(45,5.5)]);pts=[(0,0),(0,-14),(-32,5.5)];rest=[('Protected fixture position','Lighting equipment remains outside the clear travel way.'),('Approach transition','Users can see the path into and through the underpass.')]
    p.notes(pts,s['note'],*rest)


def network_scene(p,s):
    k=s['variant'];p.rect(-79,-48,79,48,'#F1F3ED')
    for x in [-48,0,48]:p.line([(x,-48),(x,48)],C['sidewalk'],10)
    for y in [-30,0,30]:p.line([(-79,y),(79,y)],C['sidewalk'],10)
    for x in [-24,24]:
        for y in [-15,15]:p.box(x,y,30,16,color=C['light'])
    if k=='layered':
        p.line([(-79,-30),(79,-30)],C['red'],5);p.line([(-48,-48),(-48,48)],C['jade'],5);p.line([(-79,30),(79,30)],C['road'],5);p.line([(0,-30),(0,30)],C['blue'],2)
        p.label(45,-30,'TRANSIT',16,C['white']);p.label(45,30,'ROAD',16,C['white']);p.rider(-48,12,1);pts=[(-48,-30),(0,0),(48,30)];rest=[('Connecting streets','Local links join the mode-priority corridors.'),('Different corridor role','The street network shares travel functions across routes.')]
    elif k=='neighborhood':
        p.line([(-79,0),(79,0)],C['jade'],6);p.line([(-48,0),(-48,48)],C['jade'],6);p.ellipse(0,0,4,4,C['sidewalk'],C['emerald']);p.box(-48,0,10,4,color=C['sidewalk']);p.arrow([(-70,0),(-48,0),(-48,40)]);p.line([(48,-48),(48,48)],C['red'],5);pts=[(0,0),(-48,0),(48,0)];rest=[('Calmed local route','Street treatments reduce through-traffic appeal.'),('Network connection','The local bicycle and walking route connects to a major corridor.')]
    elif k=='pedestrian':
        p.box(-24,-15,26,14,'SCHOOL');p.box(24,15,26,14,'TRANSIT');p.box(24,-15,26,14,'SHOPS');p.arrow([(-24,-9),(-24,0),(0,0),(0,15),(11,15)]);p.arrow([(0,0),(24,0),(24,-8)]);p.bench(-40,8);pts=[(0,0),(-24,-15),(24,15)];rest=[('Neighborhood destination','The route links major pedestrian origins and destinations.'),('Transit connection','The district approach prioritizes a complete walking trip.')]
    else:
        p.rect(-79,-48,79,48,C['light']);p.rect(-79,-7,79,7,C['sidewalk']);p.label(0,-32,'REAR ACCESS TO PROPERTIES',18);p.box(-28,-20,28,17,'SITE A');p.box(28,20,28,17,'SITE B');p.arrow([(-70,0),(-28,0),(-28,-11)]);p.arrow([(70,0),(28,0),(28,11)]);p.rect(-15,-7,15,7,C['pale']);p.line([(-15,0),(15,0)],C['blue'],.7);pts=[(0,0),(-28,-7),(28,7)];rest=[('First rear connection','The alley supports access outside the main street frontage.'),('Second rear connection','Shared access can serve multiple adjoining uses.')]
    p.notes(pts,s['note'],*rest)

add(228,0,'stair-bicycle-channel','Give bicycle wheels a separate stair-edge path','path','channel','A bicycle channel lets a person guide the bicycle while walking on the stairs.','bikeways')
add(229,1,'l-channel-orientation','Put the L-channel upright on the outside','path','channel-side','The outside upright guides the wheels while the bicycle leans toward its user.','bikeways')
add(229,3,'stair-handrail-envelope','Separate the handrail from bicycle working space','path','handrail','A central handrail can avoid the handlebar and pedal envelope at a side channel.','bikeways')
add(230,5,'path-terminus-continuity','Continue the bicycle route beyond the path end','path','terminus','A useful path terminus connects to another path or a usable on-street bicycle facility.','bikeways')
add(231,1,'distributed-path-access','Connect the path to several nearby streets','path','access-spacing','Frequent access points reduce out-of-direction travel to reach the path.','bikeways')
add(233,3,'path-structural-loading','Design the path section for maintenance loads','path','maintenance-load','The pavement and subgrade must support the intended maintenance and emergency vehicles.','bikeways','section')
add(231,4,'path-road-separation','Keep the adjacent roadway outside the path envelope','path','road-barrier','A physical barrier separates path users from nearby highway traffic.','bikeways')
add(232,2,'path-object-clearance','Place signs beyond the usable shoulder','path','shoulder-clear','Object clearance is checked from the path and shoulder, not only the centerline.','bikeways')
add(232,3,'path-overhead-envelope','Check overhead clearance across the path width','path','vertical-clear','The usable travel envelope includes the space beneath overhead obstructions.','bikeways','section')
add(232,4,'path-direction-lines','Make the two path directions legible','path','centerline','The centerline separates opposing movements and edge lines define the path.','bikeways')
add(235,0,'path-curve-envelope','Widen the usable envelope through a constrained curve','path','curve-widen','Additional path width can help address the operating constraints of a tight curve.','bikeways')
add(235,1,'path-curve-sight','Keep an open sight line across the inside of the curve','path','curve-sight','Stopping sight distance depends on what the rider can see around the bend.','bikeways')
add(235,2,'downhill-stopping-view','Check the descending direction for stopping distance','path','descending','A downhill approach can control the required stopping sight distance.','bikeways','section')
add(234,2,'path-crossfall','Coordinate crossfall and the riding surface','path','cross-slope','The path needs drainage while retaining a usable surface for its users.','bikeways','section')
add(236,1,'underpass-path-light','Light the path through the underpass','path','underpass-light','Lighting makes direction, surface conditions and obstacles visible through the underpass.','bikeways')
add(237,3,'river-path-access-control','Make the river-path access point deliberate','path','river-gate','Defined access points can include a gate and clear route identification.','bikeways')
add(238,0,'river-path-hazard-edge','Keep the path separate from the flood channel','path','river-fence','Channel-side fencing keeps users in the designated travel way and away from water hazards.','bikeways')
add(239,4,'rail-path-setback-reference','Measure the path setback from the track centerline','path','rail-setback','The setback references the track centerline and the edge of the bicycle facility.','rail-crossings')
add(240,5,'rail-path-separation','Provide a continuous separation from active rail','path','rail-barrier','Physical separation keeps path use distinct from railroad operations.','rail-crossings')
add(239,3,'future-rail-reservation','Preserve the corridor needed for future rail service','path','future-rail','Path feasibility includes space already reserved for future rail operations.','rail-crossings')
add(243,1,'coastal-path-offset','Offset the walking route from the bicycle path','path','coastal','Separate paths reduce conflicts among the different users of a coastal corridor.','bikeways')
add(243,2,'coastal-destination-side','Put the walking route on the destination side','path','beach-crossings','Locate the bicycle path where fewer pedestrian trips will cross it.','bikeways')
add(246,0,'bridge-pause-space','Give stopped users a space beside the bridge path','path','belvedere','A belvedere or widening accommodates viewing without blocking through movement.','bikeways')
add(246,2,'bridge-elevation-approach','Show how crossing height creates approach length','path','bridge-approach','An overcrossing requires elevation change and corresponding ramps on its approaches.','bikeways','section')
add(248,0,'path-private-edge','Coordinate path fencing with the adjacent property','path','privacy','The boundary treatment responds to privacy, security and the path setting.','bikeways')
add(24,0,'layered-street-network','Assign complementary roles across the street network','network','layered','Different corridors can prioritize transit, bicycles and vehicles while remaining connected.','striping-intersections')
add(25,1,'neighborhood-network-link','Keep calmed local streets connected to major routes','network','neighborhood','Neighborhood safety treatments can discourage through traffic while preserving useful connections.','speed-and-calming')
add(25,2,'pedestrian-district-links','Build a walking network between everyday destinations','network','pedestrian','A pedestrian district coordinates improvements along the connections people use.','crosswalks')
add(38,1,'alley-rear-access','Use alleys to serve access behind the main frontage','network','alley','An alley supplies additional access and can incorporate green infrastructure.','curb-parking-loading')


def main():
    ap=argparse.ArgumentParser();ap.add_argument('--sample',action='store_true');ap.add_argument('--start',type=int,default=0);ap.add_argument('--count',type=int);a=ap.parse_args()
    OUT.mkdir(parents=True,exist_ok=True);(OUT/'thumbs').mkdir(exist_ok=True);QA.mkdir(parents=True,exist_ok=True)
    allspec=specs();assert len(allspec)==175,len(allspec)
    selected=[allspec[i] for i in [0,8,12,15,55,68,87,111,123,146,154,171]] if a.sample else allspec[a.start:a.start+a.count if a.count else None]
    rows=[]
    for i,s in enumerate(selected):
        rows.append(render(s))
        if (i+1)%10==0:print(f'Rendered {i+1}/{len(selected)}',flush=True)
    manifest=ROOT/'data/illustrations/guidance-streets.json'
    if a.sample:
        contacts(rows,'guidance-streets-sample');(QA/'guidance-streets-sample.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
    else:
        if a.start or a.count:
            old=json.loads(manifest.read_text()) if manifest.exists() else [];byid={r['id']:r for r in old};byid.update({r['id']:r for r in rows});rows=list(byid.values())
        rows.sort(key=lambda x:x['id']);manifest.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n');contacts(rows)
        assert len({r['sha256'] for r in rows})==len(rows),'Repeated raster output'
    print(json.dumps(dict(figures=len(rows),bytes=sum(r['bytes'] for r in rows),source_pages=len({r['page_number'] for r in rows}))))


# The published PDF contains several diagrams omitted by the imported image
# inventory. Replace direct/close redraws with genuinely unillustrated clauses.
REPLACED_SOURCE_DIAGRAMS={
 'open-bottom-planter','partial-infiltration','sealed-flow-through','left-bike-transit',
 'climbing-lane-allocation','sharrow-parking-reference','median-transit-access',
 'road-diet-reallocation','lane-width-reallocation','neckdown-crossing-length',
 'bulbout-parking-envelope','bulbout-turning-conflict','effective-turn-radius',
 'two-directional-ramps','opposing-stop-setback','bicycle-box-vehicle-queue',
 'bicycle-box-left-position','two-stage-clear-waiting','path-overhead-envelope',
 'river-path-hazard-edge','rail-path-setback-reference','coastal-path-offset',
 'bridge-elevation-approach','bicycle-through-pocket',
}
CATALOG[:]=[r for r in CATALOG if r['key'] not in REPLACED_SOURCE_DIAGRAMS]

def person_section(p,x,y,seated=False):
    if seated:
        # Seated y denotes the floor so the feet and seat have explicit support.
        p.ellipse(x,y-16,1.5,1.5,C['slate']);p.line([(x,y-13),(x,y-8),(x+4,y-8),(x+4,y)],C['slate'],1.2);p.line([(x,y-12),(x+5,y-10)],C['slate'],.8)
    else:
        p.ellipse(x,y-10,1.5,1.5,C['slate']);p.line([(x,y-8),(x,y+2)],C['slate'],1.4);p.line([(x,y+2),(x-2,y+8)],C['slate'],1);p.line([(x,y+2),(x+2,y+8)],C['slate'],1)

def gap_scene(p,s):
    k=s['variant']
    if s['view']=='section':
        p.rect(-79,-48,79,48,'#F4F5F0');p.rect(-79,26,79,31,C['sidewalk']);p.rect(-79,31,79,48,'#CBC8B8')
        if k=='entry-light':
            p.rect(-65,-12,-57,26,C['light']);p.line([(-57,-7),(-43,-7)],C['slate'],.8);p.poly([(-43,-7),(-51,26),(-17,26)],'#DFEED7');p.line([(-43,-10),(-39,-7)],C['slate'],1);person_section(p,-6,18)
            p.line([(-43,-7),(40,-7)],C['blue'],.3,dash=(2,2));p.line([(15,-12),(25,-2)],C['red'],.5);pts=[(-43,-7),(-31,20),(20,-7)];rest=[('Entrance illumination','The light reaches the intended entrance area.'),('Limit horizontal spill','The fixture orientation avoids projecting light across the street.')]
        elif k=='canopy-section':
            p.rect(-63,-17,-56,26,C['light']);p.rect(-56,-13,25,-9,C['gray']);p.rect(20,-9,23,26,C['emerald']);person_section(p,-5,18);p.line([(-39,25),(12,25)],C['blue'],.65);p.label(-6,37,'CLEAR WALKING ROUTE',17)
            pts=[(21,12),(-7,-11),(-5,25)];rest=[('Overhead canopy','The cover extends over the sidewalk space.'),('Ground-level passage','The supporting post remains outside the walking allocation.')]
        elif k=='sign-projection':
            p.rect(32,-12,34,26,C['slate']);p.rect(16,-12,45,0,C['emerald']);person_section(p,-12,18);p.line([(12,-14),(12,26)],C['blue'],.45,dash=(2,2));p.arrow([(32,9),(14,9)])
            pts=[(17,-6),(33,18),(-12,25)];rest=[('Post location','A clear pole location alone does not establish panel clearance.'),('Pedestrian envelope','The full sign extent must remain outside the required clear route.')]
        elif k=='seat-wall':
            p.rect(-28,4,4,26,C['gray']);p.rect(-25,5,-3,21,C['pale']);p.line([(-17,6),(-17,-2)],C['jade'],1);p.rect(1,18,11,21,C['emerald']);person_section(p,10,26,True);p.arrow([(26,25),(62,25)],dashed=True)
            pts=[(7,19),(-16,13),(39,25)];rest=[('Planter body','The seating edge is integrated into the planter structure.'),('Walking space','The occupied seat and feet remain outside through movement.')]
        elif k=='dining-low-edge':
            p.rect(-7,12,-3,26,C['emerald']);p.rect(-39,15,-17,17,C['gray']);p.line([(-28,17),(-28,26)],C['slate'],.6);p.rect(-46,18,-36,20,C['gray']);p.line([(-46,11),(-46,26)],C['slate'],.6);person_section(p,-42,26,True);person_section(p,27,18);p.line([(-42,10),(27,8)],C['blue'],.5,dash=(2,2))
            pts=[(-5,19),(-28,16),(11,8.5)];rest=[('Outdoor dining','The edge defines the dining space without enclosing it.'),('Visual connection','A low edge preserves interaction with the public realm.')]
        elif k=='planter-basement':
            p.rect(-65,32,60,48,C['light']);p.label(0,41,'BASEMENT / SUB-SIDEWALK SPACE',16);p.rect(-35,5,5,25,C['gray']);p.rect(-32,6,2,21,C['pale']);
            for x in [-24,-13,-2]:p.line([(x,7),(x-2,-3)],C['jade'],.9)
            p.line([(-78,29),(78,29)],C['slate'],.6);pts=[(-15,15),(0,29),(0,42)];rest=[('Supporting slab','The planter sits above the structural surface.'),('Subsurface constraint','An occupied basement prevents ordinary in-ground planting.')]
        elif k=='trenchless':
            p.rect(-65,19,-50,43,C['gray']);p.rect(50,19,65,43,C['gray']);p.line([(-57,38),(-25,41),(25,41),(57,38)],C['blue'],1.4);p.line([(0,25),(0,7)],C['emerald'],2);p.ellipse(0,0,12,9,C['jade'])
            for x in [-24,-12,12,24]:p.line([(0,27),(x,34)],C['emerald'],.6)
            pts=[(0,41),(-57,28),(0,31)];rest=[('Localized access pit','Entry and exit excavations are kept away from the central area.'),('Existing streetscape','The bore passes beneath the features being preserved.')]
        elif k=='light-spill':
            p.rect(0,-12,2,26,C['slate']);p.line([(1,-12),(15,-12)],C['slate'],1);p.rect(11,-13,20,-10,C['slate']);p.poly([(15,-10),(-12,26),(51,26)],'#DFEED7');p.rect(-63,-13,-43,26,C['light']);p.rect(-59,-4,-47,6,C['blue']);p.line([(-40,1),(5,1)],C['blue'],.4,dash=(2,2));pts=[(15,-11),(27,21),(-53,2)];rest=[('Useful illumination','The beam is directed to the surface being served.'),('Adjacent window','Limiting spill reduces light trespass to neighboring properties.')]
        elif k=='crest-sight':
            p.rect(-79,26,79,48,'#F4F5F0');p.poly([(-76,33),(-15,12),(15,12),(76,33),(76,38),(15,17),(-15,17),(-76,38)],C['road'])
            p.ellipse(-56,22,3.8,3.8,C['slate']);p.ellipse(-40,16.4,3.8,3.8,C['slate']);p.line([(-56,22),(-48,21),(-40,16.4),(-47,13),(-56,22)],C['emerald'],.8);p.line([(-48,21),(-50,13),(-47,13)],C['emerald'],.8)
            p.ellipse(-48,3,1.5,1.5,C['slate']);p.line([(-49,7),(-45,12),(-49,17)],C['slate'],1);p.line([(-49,7),(-42,10)],C['slate'],.8)
            p.box(45,27,8,8,'OBJECT');p.line([(-48,3),(45,23)],C['blue'],.5,dash=(2,2));p.line([(-1,10),(5,18)],C['red'],.8)
            pts=[(0,14),(-48,3),(45,26)];rest=[('Approaching rider','The crest limits the view to the far side.'),('Hidden-side obstacle','Vertical alignment can govern stopping sight distance.')]
        elif k=='rail-vertical':
            p.rect(-79,13,-2,31,C['gray']);p.rect(-2,13,2,39,C['slate']);p.line([(-75,13),(-10,13)],C['slate'],1);p.box(-42,3,27,17,'RAIL');p.rect(9,35,73,40,C['road']);person_section(p,35,27);p.line([(5,13),(5,32)],C['blue'],.6)
            pts=[(0,24),(-42,13),(35,38)];rest=[('Rail operating level','The railroad remains on a separate vertical level.'),('Path operating level','A lower path uses retaining separation at a constrained location.')]
        elif k=='fence-baffle':
            p.rect(-76,26,-16,31,C['road']);p.box(-48,18,22,10,'ROAD');p.rect(-1,-1,3,26,C['emerald']);p.rect(19,26,76,31,C['road']);person_section(p,49,18)
            for y in [8,15,22]:p.arrow([(-31,y),(-6,y)]);p.ellipse(-11,y,1,1,C['gray'])
            pts=[(1,12),(-25,15),(49,25)];rest=[('Roadside exposure','Dust and debris approach from the adjacent corridor.'),('Path environment','A screening treatment buffers the path side of the boundary.')]
        else:raise ValueError(k)
    else:
        sidewalk(p)
        if k=='storefront-visibility':
            p.rect(-29,-40,29,-28,C['white']);p.line([(-29,-28),(29,-28)],C['emerald'],.6)
            for x in range(-26,30,7):p.line([(x,-39),(x,-28)],C['gray'],.25)
            p.person(0,-2);p.line([(0,-2),(-21,-36),(21,-36),(0,-2)],C['blue'],.4,dash=(2,2));pts=[(0,-28),(0,-36),(0,-2)];rest=[('Storefront interior','A transparent security treatment preserves a view inside.'),('Pedestrian observer','Visual contact remains after the business closes.')]
        elif k=='removable-display':
            p.box(-24,-20,20,7,'DISPLAY');p.box(25,-38,25,11,'STORAGE');p.arrow([(-24,-20),(8,-20),(25,-32)]);p.rect(-36,-27,-12,-12,C['pale']);p.box(-24,-20,20,7,'DISPLAY');pts=[(-24,-20),(25,-34),(0,-2)];rest=[('After-hours storage','The freestanding item returns to the business.'),('Public route','Removal supports a clear sidewalk when the use closes.')]
        elif k=='single-sign':
            p.rect(-79,-48,79,-29,C['light'])
            for x,t in [(-45,'SHOP A'),(0,'SHOP B'),(45,'SHOP C')]:p.label(x,-38,t,16);p.box(x,-18,6,8,'A')
            p.line([(-24,-29),(-24,-10)],C['gray'],.3);p.line([(24,-29),(24,-10)],C['gray'],.3);pts=[(0,-18),(-45,-18),(45,-18)];rest=[('Separate business frontage','One fixture is associated with this establishment.'),('Avoid repeated clutter','The sign allocation is considered business by business.')]
        elif k=='rest-stations':
            p.rect(-79,-48,79,48,C['sidewalk']);route=[(-68,28),(-36,28),(-36,-17),(6,-17),(6,23),(60,23)];p.arrow(route,dashed=True)
            for x,y in [(-54,22),(-28,-4),(17,17)]:p.bench(x,y)
            p.box(-65,37,24,8,'ORIGIN');p.box(59,35,31,8,'DESTINATION');pts=[(-28,-4),(-54,22),(17,17)];rest=[('First rest opportunity','Seats are useful along the journey, not only at its end.'),('Next rest opportunity','Distributed seating supports a longer walking trip.')]
        elif k=='chair-pullout':
            p.rect(-79,-48,79,48,C['sidewalk']);p.rect(-79,14,79,27,C['white']);p.arrow([(-70,20),(70,20)],dashed=True);p.ellipse(0,-16,13,10,C['gray']);p.box(0,0,9,7,color=C['emerald']);p.line([(-16,12),(16,12),(16,-32),(-16,-32),(-16,12)],C['blue'],.4,dash=(2,2));p.arrow([(0,-1),(0,10)]);pts=[(0,9),(0,-16),(35,20)];rest=[('Table footprint','The table alone understates the occupied dining area.'),('Walking route','The clear route begins beyond the chair pullout envelope.')]
        elif k=='planter-seat-service':
            p.rect(-29,5,9,17,C['gray']);p.rect(-27,7,5,15,C['jade']);p.bench(-11,18);p.box(38,12,13,9,'UTILITY');p.arrow([(38,-2),(38,6)]);pts=[(-11,18),(38,8),(-11,-2)];rest=[('Service connection','The seating planter preserves access to adjacent equipment.'),('Pedestrian line','The integrated amenity remains beside the clear path.')]
        elif k=='meter-front':
            p.car(-20,26);p.car(26,26);p.pole(-11,12,'PAY');p.pole(35,12,'PAY');p.line([(-33,20),(-33,33),(-8,33),(-8,20)],C['white'],.3);p.arrow([(-23,26),(-11,26)]);pts=[(-11,12),(-11,26),(26,26)];rest=[('Front of the parked vehicle','The meter aligns with the front end of the stall.'),('Next parking space','The same location logic serves the neighboring stall.')]
        elif k=='payfinding':
            p.box(0,12,5,8,'PAY');p.pole(-47,12);p.pole(47,12);p.arrow([(-47,6),(-8,6)]);p.arrow([(47,6),(8,6)]);p.car(-45,27);p.car(43,27);pts=[(0,12),(-47,12),(47,12)];rest=[('First approach','Directional guidance leads patrons to the shared station.'),('Opposite approach','The station can be found from both ends of the parking area.')]
        elif k=='pay-production':
            p.box(-50,12,6,9,'PAY');p.box(-12,28,35,8,'PRODUCTION');p.box(39,28,35,8,'PRODUCTION');p.arrow([(-12,24),(-12,8),(-12,-19)],width=1);p.arrow([(39,24),(39,8),(39,-19)],width=1);pts=[(-50,12),(-12,12),(39,12)];rest=[('Equipment connection','Removing individual meter poles opens curb access.'),('Second connection','A shared station can serve the block without a pole at every stall.')]
        elif k=='utility-root':
            p.tree(0,11,20)
            for x,y in [(-20,3),(-23,17),(17,0),(23,19)]:p.line([(0,11),(x,y)],C['emerald'],.6)
            p.line([(-72,12),(-30,12),(-26,-14),(27,-14),(31,12),(72,12)],C['blue'],1.1);pts=[(0,-14),(0,11),(42,12)];rest=[('Existing rooting area','The routing avoids the center of the tree and root zone.'),('Utility continuation','The alignment returns to its corridor beyond the tree.')]
        elif k=='utility-sequence':
            p.rect(-70,22,70,42,C['gray']);p.hatch((-46,22,-26,42),fill=C['light']);p.line([(-66,31),(63,31)],C['blue'],1.1);p.rect(-46,22,-26,42,C['road']);p.label(-36,31,'OPEN',15,C['white']);p.label(24,36,'RENEWAL AREA',16);pts=[(-36,28),(6,31),(34,36)];rest=[('Utility work corridor','Complete underground work while the surface is already open.'),('Pavement renewal','Coordinate the finished paving after the utility intervention.')]
        elif k=='light-coordination':
            p.asset('bus-shelter',-34,12,length=25);p.box(0,12,11,8,'UTILITY');p.rect(25,5,49,19,C['pale']);p.pole(57,12);p.arrow([(37,-2),(37,17)]);pts=[(57,12),(37,12),(0,12)];rest=[('Boarding allocation','The pole avoids the passenger connection.'),('Utility allocation','Lighting placement also preserves equipment access.')]
        elif k=='handlebar-fence':
            p.rect(-79,-48,79,48,'#EFF3EA');p.rect(-79,-12,79,21,C['road']);p.line([(-79,-21),(79,-21)],C['gray'],1.2);p.line([(-31,-1),(31,-1)],C['white'],.2,dash=(2,2));p.asset('cyclist',0,-1,length=29);p.line([(9,-8),(9,6)],C['blue'],.6,dash=(1,1));p.arrow([(9,-9),(9,-19)]);p.line([(-16,10),(-4,2)],C['blue'],.3);p.label(34,-31,'SMOOTH PATH-SIDE FACE',16);pts=[(9,-16),(-16,10),(35,-21)];rest=[('Bicycle envelope','Handlebars extend laterally beyond the tire line.'),('Fence face','The boundary detail avoids exposed snagging features.')]
        else:raise ValueError(k)
    p.notes(pts,s['note'],*rest)

add(66,3,'entrance-light-direction','Aim entrance light into the intended space','gap','entry-light','Fixture direction limits skyward and horizontal spill beyond the entrance.','accessibility','section')
add(66,2,'canopy-walking-envelope','Keep canopy support outside the walking envelope','gap','canopy-section','The canopy may extend overhead while its support stays beside the route.','accessibility','section')
add(67,2,'storefront-security-view','Preserve a view through the closed storefront','gap','storefront-visibility','A transparent security treatment preserves the connection between the street and storefront.')
add(69,3,'removable-fixture-storage','Plan where removable sidewalk fixtures go after closing','gap','removable-display','Freestanding merchandise fixtures can be removed at the end of business hours.')
add(69,2,'business-sign-allocation','Limit repeated signs along each business frontage','gap','single-sign','A business-level sign allocation reduces clutter along the pedestrian environment.','street-name-and-guide-signs')
add(71,6,'sign-panel-projection','Check the sign panel as well as the post','gap','sign-projection','A panel can protrude into walking space even when the post is outside it.','accessibility','section')
add(73,3,'walking-rest-opportunities','Distribute resting places along the walking trip','gap','rest-stations','Well-distributed seating provides useful rest opportunities near pedestrian destinations.')
add(75,1,'planter-seating-edge','Use the planter edge as an informal seat','gap','seat-wall','An integrated seating wall provides a rest place beside the walking route.','accessibility','section')
add(77,0,'chair-pullout-envelope','Keep the chair pullout beyond the clear route','gap','chair-pullout','The occupied dining footprint includes movement around the furniture.')
add(77,5,'dining-open-edge','Define dining space without fully enclosing it','gap','dining-low-edge','Low enclosing elements maintain a visual connection to the public realm.','accessibility','section')
add(83,3,'planting-above-basement','Use above-ground planting over a basement','gap','planter-basement','An above-ground planter accommodates a location where in-ground planting is not possible.','accessibility','section')
add(83,2,'seating-planter-utility','Keep utility access beside a seating planter','gap','planter-seat-service','A planter used as seating must still preserve access to adjacent street elements.')
add(101,4,'meter-stall-orientation','Align the meter with the front end of the stall','gap','meter-front','Meter location is coordinated with the orientation of the parked vehicle.','curb-parking-loading')
add(102,1,'pay-station-directions','Lead patrons to the shared pay station','gap','payfinding','Directional guidance connects curbside parking to its shared payment location.','curb-parking-loading')
add(102,5,'pay-station-equipment-access','Open equipment access by consolidating meter poles','gap','pay-production','A shared pay station can reduce obstructions in front of parked production vehicles.','curb-parking-loading')
add(103,5,'utility-tree-routing','Route the utility installation around an existing tree','gap','utility-root','Utility undergrounding should avoid or minimize removal of existing trees.')
add(104,4,'utility-paving-sequence','Coordinate utility work with pavement renewal','gap','utility-sequence','Installing utilities during the street project avoids cutting newly completed pavement.','striping-intersections')
add(104,9,'trenchless-streetscape','Pass beneath streetscape features with a trenchless route','gap','trenchless','A trenchless installation reduces open excavation through established street features.','accessibility','section')
add(106,4,'light-stop-utility-coordination','Fit the light pole around boarding and utility access','gap','light-coordination','Light poles share constrained sidewalk space with transit, furniture and utilities.','transit')
add(108,2,'lighting-neighbor-spill','Keep useful light off the neighboring window','gap','light-spill','Fixture control can improve the light spread while limiting light trespass.','accessibility','section')
add(235,1,'crest-stopping-sight','Check the hidden side of a path crest','gap','crest-sight','Vertical alignment can limit the distance available to see and stop for an obstacle.','bikeways','section')
add(240,4,'rail-path-vertical-separation','Use vertical separation at a constrained rail edge','gap','rail-vertical','Additional barriers or vertical separation can address a locally constrained corridor.','rail-crossings','section')
add(248,2,'fence-handlebar-envelope','Keep the handlebar envelope clear of fence snags','gap','handlebar-fence','Fence details and path-side screening can reduce handlebar-catching hazards.','bikeways')
add(247,3,'path-roadside-screen','Buffer the path from adjacent dust and debris','gap','fence-baffle','Vegetation or screening on the boundary can reduce corridor exposure.','bikeways','section')

if __name__=='__main__':main()
