#!/usr/bin/env python3
"""Build 180 original, dimensionally exact Street Design Studio section images.

The catalogue is authored as purposeful allocations, not random widths or colors.
These are descriptive EXAMPLES, not minimum standards or project approvals.
Run from any directory: python3 pipeline/illustrations_sections.py
"""
from __future__ import annotations
from pathlib import Path
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont, ImageOps
import argparse, hashlib, json, re, shutil, textwrap

ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/'data/illustrations/source-assets'
OUT=ROOT/'public/illustrations/sections'
ART=ROOT/'artifacts/illustrations'
FONTS=SOURCE/'fonts'
W,H=1600,900
P={'ink':'#00242E','jade':'#1B795A','emerald':'#00574A','pale':'#D9F1D6','cream':'#EEEDE8','blue':'#568CBB','gray':'#E7E8E8','white':'#FFFFFF','green':'#6BD688','red':'#B84538','muted':'#5F7276'}
CAT={a['id']:a for a in json.loads((SOURCE/'source-catalog.json').read_text()) if a['source']=='FP Custom'}
ASSET_PATHS={p.stem[:6]:p for p in (SOURCE/'fp').rglob('FP-*.png')}
NACTO='https://nacto.org/publication/urban-bikeway-design-guide/designing-bikeways-for-all-ages-and-abilities/protected-bike-lanes/designing-protected-bike-lanes/'
URBAN='https://nacto.org/publication/urban-street-design-guide/'
TRANSIT='https://nacto.org/publication/transit-street-design-guide/'

# Code: displayed label, fill, physical elevation, functional category.
KINDS={
 'W':('Walk',P['cream'],.5,'walk'),'A':('Frontage',P['cream'],.5,'frontage'),
 'F':('Furnish',P['pale'],.5,'furnish'),'Z':('Planting',P['pale'],.5,'planting'),
 'T':('Travel',P['gray'],0,'travel'),'E':('Service',P['gray'],0,'service'),
 'G':('Shared lane',P['gray'],0,'sharedlane'),
 'P':('Parking',P['gray'],0,'parking'),'L':('Loading',P['gray'],0,'loading'),
 'Y':('Pick-up',P['gray'],0,'pickup'),'PK':('Parklet',P['cream'],.5,'parklet'),
 'C':('Bike lane',P['jade'],0,'bike'),'B':('Bike zone',P['jade'],0,'protected'),
 'R':('Raised bike',P['jade'],.5,'raised-bike'),'Q':('2-way bike',P['jade'],0,'two-way-bike'),
 'S':('Buffer',P['cream'],0,'buffer'),'K':('Separator',P['cream'],.25,'separator'),
 'D':('Plant buffer',P['pale'],.5,'plant-buffer'),'M':('Median',P['pale'],.5,'median'),
 'X':('Turn lane',P['gray'],0,'turn'),'U':('Bus lane',P['red'],0,'bus'),
 'SC':('School bus',P['gray'],0,'schoolbus'),'I':('Boarding',P['cream'],.5,'boarding'),
 'H':('Shared path',P['jade'],.5,'sharedpath'),'N':('Walk path',P['cream'],.5,'walkpath'),
 'J':('Jog path',P['cream'],.5,'jogpath'),'V':('Rail',P['gray'],0,'rail'),
 'O':('Work buffer',P['cream'],0,'workbuffer'),'WK':('Work area',P['gray'],0,'workarea'),
}

# Each family contains four intentionally different allocations. Left-to-right
# band order is geometry; each suffix describes the specific functional change.
FAMILIES=[
 ('Neighborhood street','Street sections',[],[
 ('Two-sided parking','W6 P7 T10 T10 P7 W6'),('One-sided parking and trees','W6 F4 P7 T10 T10 F5 W8'),('Wider walking space','A3 W10 P7 T10 T10 W10 A3'),('Planted center','W6 P7 T10 M6 T10 P7 W6')]),
 ('Main street','Street sections',['curb-parking-loading'],[
 ('Storefront and furnishing zones','A4 W8 F5 P7 T10 T10 P7 F5 W8 A4'),('Parklet and loading','A4 W10 PK8 T10 T10 L8 F4 W8 A4'),('Center turn access','A3 W8 F4 P7 T10 X10 T10 P7 F4 W8 A3'),('One-way pair with a loading side','A4 W10 L9 T11 T11 F6 W10 A4')]),
 ('Neighborhood collector','Street sections',['speed-and-calming'],[
 ('Planting on both sides','W6 Z5 P7 T10 T10 P7 Z5 W6'),('Walking priority on one side','W12 F4 T10 T10 P7 Z5 W6'),('Conventional bicycle lanes','W6 F4 P7 C6 T10 T10 C6 P7 F4 W6'),('Wide central planting','W6 F4 T10 M12 T10 F4 W6')]),
 ('Commercial avenue','Street sections',['curb-parking-loading'],[
 ('Four travel lanes and parking','W8 P7 T10 T10 T10 T10 P7 W8'),('Four lanes with a planted median','W8 F4 T10 T10 M8 T10 T10 F4 W8'),('Loading outside the through lanes','A3 W10 L9 T11 T11 M6 T11 T11 L9 W10 A3'),('One bus lane in each direction','W10 P7 U11 T10 T10 U11 P7 W10')]),
 ('Conventional bike lane','Bikeways',['bikeways'],[
 ('Parking on both sides','W7 P7 C6 T10 T10 C6 P7 W7'),('Parking on one side','W7 P7 C6 T10 T10 C6 F5 W8'),('Curbside lanes without parking','W8 C7 T10 T10 C7 W8'),('Bicycle lanes around a turn lane','W6 P7 C6 T10 X10 T10 C6 P7 W6')]),
 ('Buffered bike lane','Bikeways',['bikeways'],[
 ('Traffic-side buffer','W8 C7 S3 T10 T10 S3 C7 W8'),('Door buffer beside parking','W8 P7 S3 C7 T10 T10 C7 S3 P7 W8'),('Buffer on both edges','W8 P7 S3 C7 S3 T10 T10 S3 C7 S3 P7 W8'),('Buffered pair around a median','W7 C7 S3 T10 M8 T10 S3 C7 W7')]),
 ('Parking-protected bikeway','Bikeways',['bikeways','curb-parking-loading'],[
 ('Balanced neighborhood section','W8 B8 S3 P7 T10 T10 P7 S3 B8 W8'),('Wide bicycle zones and a median','W8 B10 S3 P7 T10 M8 T10 P7 S3 B10 W8'),('One loading edge','W9 B8 S4 L9 T11 T11 P7 S3 B8 W9'),('Tree zones outside the bikeways','A3 W7 F5 B8 S3 P7 T10 T10 P7 S3 B8 F5 W7 A3')]),
 ('Curb-separated bikeway','Bikeways',['bikeways'],[
 ('Low curb separation','W8 B8 K2 T10 T10 K2 B8 W8'),('Two planted separators','W8 B8 D5 T10 T10 D5 B8 W8'),('One-way street with protected bikes','W8 F4 B8 K2 T11 T11 P7 W10'),('Center median and curb protection','W8 B8 K3 T10 M8 T10 K3 B8 W8')]),
 ('Raised bikeway','Bikeways',['bikeways','accessibility'],[
 ('Separate walking and cycling bands','A3 W8 R8 K2 T10 T10 K2 R8 W8 A3'),('Planting between users','W8 F4 R8 K2 T10 T10 K2 R8 F4 W8'),('Raised track beside parking','W8 R8 S3 P7 T10 T10 P7 S3 R8 W8'),('One raised track with loading','A3 W10 R8 S4 L9 T11 T11 P7 W10')]),
 ('Two-way cycle track','Bikeways',['bikeways'],[
 ('Single-side protected track','W8 Q14 K3 T10 T10 P7 W8'),('Track behind parking','W8 Q14 S3 P7 T10 T10 P7 W8'),('Track with planted separation','W8 F4 Q16 D6 T11 T11 F4 W8'),('Track on a one-way street','A3 W8 Q14 S3 P7 T11 T11 L8 W10')]),
 ('Wide bicycle corridor','Bikeways',['bikeways'],[
 ('Passing space on both sides','W8 B12 D4 T10 T10 D4 B12 W8'),('Freight bike space beside loading','W10 B12 S5 L10 T11 T11 P7 S3 B10 W8'),('Two-way track and walk promenade','N12 F5 Q18 D6 T11 T11 P7 W8'),('Parallel tracks around a planted center','W8 B10 D4 T10 M10 T10 D4 B10 W8')]),
 ('Bicycle boulevard','Traffic calming',['bikeways','speed-and-calming'],[
 ('Shared carriageway with parking','W7 F4 P7 G10 G10 P7 F4 W7'),('Planting replaces one parking lane','W7 P7 G10 G10 Z8 W9'),('Central planted segment','W8 F4 G10 M10 G10 F4 W8'),('Loading retained near shops','A3 W9 L8 G10 G10 P7 F4 W8')]),
 ('Transit avenue','Transit',['transit'],[
 ('Curbside bus lanes','W10 U11 T10 T10 U11 W10'),('Bus lanes and parking','W8 P7 U11 T10 T10 U11 P7 W8'),('Bus lanes around a central median','W10 U11 T10 M8 T10 U11 W10'),('Bus lanes with protected bikes','W8 B8 K3 U11 T10 T10 U11 K3 B8 W8')]),
 ('Boarding island','Transit',['transit','bikeways','accessibility'],[
 ('Bikeway behind the island','W8 B8 I9 U11 T10 T10 U11 I9 B8 W8'),('One island and opposite parking','W10 B8 I10 U11 T11 T11 P7 S3 B8 W8'),('Wide waiting space','W8 B8 I12 U11 T10 M6 T10 U11 I12 B8 W8'),('One-way transit street','W10 B8 I10 U11 T11 L9 W10')]),
 ('Center-running transit','Transit',['transit'],[
 ('Paired bus lanes','W8 P7 T11 U11 U11 T11 P7 W8'),('Island for left-door buses','W8 B8 K3 T11 U11 I12 U11 T11 K3 B8 W8'),('Side platforms at center lanes','W8 T11 I10 U11 U11 I10 T11 W8'),('Planting beside a transit median','W8 B8 K3 T11 D4 U11 U11 D4 T11 K3 B8 W8')]),
 ('Transit stop edge','Transit',['transit','accessibility'],[
 ('Sidewalk boarding zone','A4 W8 I10 U11 T10 T10 P7 W8'),('Shelter and walking zone','A4 W8 F5 I8 U11 T10 T10 P7 W8'),('Bikeway and boarding platform','A3 W8 B8 I10 U11 T10 T10 W10'),('Expanded waiting area at shops','A5 W10 I12 U11 T11 L9 W10 A3')]),
 ('Light rail avenue','Transit',['transit','rail-crossings'],[
 ('Rail in a central reservation','W10 T11 D4 V12 V12 D4 T11 W10'),('Center platform and bike lanes','W8 B8 K3 T11 V12 I14 V12 T11 K3 B8 W8'),('Side boarding platforms','W8 T11 I10 V12 V12 I10 T11 W8'),('Rail and parallel shared path','H16 D6 V12 V12 D6 T11 T11 W8')]),
 ('Four-lane to three-lane concept','Traffic calming',['speed-and-calming','bikeways'],[
 ('Existing four-lane allocation','W8 P7 T11 T11 T11 T11 P7 W8'),('Center turn lane with bike lanes','W8 P7 C6 T10 X12 T10 C6 P7 W8'),('Protected bikes and one parking edge','W8 B8 S3 P7 T10 X10 T10 K2 B8 W8'),('Planted median segment','W8 B8 D4 T10 M14 T10 D4 B8 W8')]),
 ('Parking reallocation','Curb and parking',['curb-parking-loading','bikeways'],[
 ('Parking both curbs','A4 W8 P8 T10 T10 T10 T10 P8 W8 A4'),('Bikeway and three travel lanes','A4 W8 Q14 K3 T10 T10 T11 P8 W8 A4'),('Protected bikes and a median','A4 W8 B9 D4 T10 M10 T10 D4 B9 W8 A4'),('Parklet and a bicycle edge','A4 W8 PK8 T10 X11 T10 P7 S3 B7 W8 A4')]),
 ('Sidewalk zones','Walking and accessibility',['accessibility'],[
 ('Storefront walking and trees','A5 W10 F6 P7 T10 T10 P7 F6 W10 A5'),('Clear route outside café frontage','A8 W8 F5 P7 T10 T10 P7 F5 W8 A8'),('Tree strip against the curb','A3 W8 Z7 T10 T10 Z7 W8 A3'),('Walk and furniture at transit','A4 W10 F6 I9 U11 T11 W10 A4')]),
 ('Neighborhood walking edge','Walking and accessibility',['accessibility','speed-and-calming'],[
 ('Detached sidewalk and tree strip','A3 W6 Z8 P7 T10 T10 P7 Z8 W6 A3'),('Attached sidewalk and parking','A3 W8 P7 T10 T10 P7 W8 A3'),('Wide walking space without parking','A4 W12 Z5 T10 T10 Z5 W12 A4'),('One-side school walking priority','A3 W14 F6 Y9 T10 T10 P7 W8 A3')]),
 ('Commercial walking edge','Walking and accessibility',['accessibility','curb-parking-loading'],[
 ('Frontage and furniture separated','A6 W10 F6 L9 T10 T10 P7 F5 W10 A4'),('Parklets within curb space','A4 W10 PK10 T10 T10 PK10 W10 A4'),('Bicycle parking in a furnishing band','A4 W9 F8 P7 T10 T10 P7 F8 W9 A4'),('Pedestrian space beside a cycle track','A5 W12 F4 Q16 D5 T11 T11 P7 W8')]),
 ('Separated shared-use path','Walking and accessibility',['bikeways','accessibility'],[
 ('Path outside a planted roadside','H14 Z8 T11 T11 W8'),('Walking separated from cycling','N8 F4 Q14 Z8 T11 T11 W8'),('Wide path and recovery space','Z5 H18 Z10 T11 T11 Z5 W8'),('Path beside a transit corridor','N8 F4 Q14 D8 U11 U11 W10')]),
 ('Park trail','Walking and accessibility',['bikeways','accessibility'],[
 ('Shared path between planting','Z6 H14 Z6'),('Separate walk and bike routes','Z5 N8 F4 Q14 Z5'),('Walking cycling and jogging','Z5 N8 F4 Q14 F4 J6 Z5'),('Promenade with parallel cycling','A4 N14 F6 Q18 Z8')]),
 ('Waterfront promenade','Street context',['bikeways','accessibility'],[
 ('Walk and two-way cycling','Z5 N16 F6 Q16 Z5'),('Shared promenade with planting','A5 H20 F8 N8'),('Promenade beside access street','N14 F6 Q16 D6 E10 P7 W8'),('Walking edge with delivery access','N16 F6 Q16 D5 E10 L9 W8')]),
 ('Central median','Street sections',['speed-and-calming'],[
 ('Narrow planted median','W8 P7 T10 M4 T10 P7 W8'),('Broad landscape median','W8 P7 T10 M16 T10 P7 W8'),('Median and buffered bikes','W8 C7 S3 T10 M10 T10 S3 C7 W8'),('Median between bus corridors','W8 B8 K3 U11 T10 M12 T10 U11 K3 B8 W8')]),
 ('Turn-lane allocation','Markings and operations',['striping-intersections'],[
 ('Three-lane collector','W8 P7 T10 X10 T10 P7 W8'),('Turn lane and curb bicycle lanes','W8 C7 T10 X10 T10 C7 W8'),('Turn lane with loading','A4 W10 L9 T11 X11 T11 L9 W10 A4'),('Turn lane and wide sidewalks','A4 W12 F5 T10 X10 T10 F5 W12 A4')]),
 ('Curb loading','Curb and parking',['curb-parking-loading'],[
 ('Delivery zone beside walking space','A5 W10 L10 T11 T11 P7 W8'),('Loading outside a protected bikeway','A4 W10 B8 S4 L10 T11 T11 W10'),('Loading and passenger pick-up','A5 W12 L10 T11 T11 Y9 W12 A5'),('One-way loading street','A4 W10 L10 T11 T11 P7 F5 W10 A4')]),
 ('Passenger pick-up','Curb and parking',['curb-parking-loading','accessibility'],[
 ('Passenger loading at one curb','A4 W12 Y9 T10 T10 P7 W8'),('Passenger loading and cycling','A4 W10 B8 S4 Y9 T11 T11 W10'),('Two passenger loading edges','A4 W12 Y10 T11 T11 Y10 W12 A4'),('Waiting space behind a bike crossing','A4 W12 B8 I10 Y9 T11 T11 W8')]),
 ('School frontage','Curb and parking',['school-zones','accessibility'],[
 ('Wide school-side walking route','A5 W14 F6 Y9 T10 T10 P7 W8'),('Separate bus loading lane','A5 W14 I10 SC11 T10 T10 P7 W8'),('Protected student bikeway','A4 W12 B10 D5 T10 T10 P7 S3 B8 W8'),('School promenade without curb parking','A6 W16 F6 T10 T10 F6 W10 A4')]),
 ('School bicycle route','Bikeways',['school-zones','bikeways'],[
 ('Wide paired protected zones','W12 B10 D5 T10 T10 D5 B10 W12'),('One two-way school track','A4 W12 Q16 D6 T10 T10 P7 W8'),('Track behind the school bus island','A5 W12 B10 I12 SC11 T10 T10 W10'),('Shared school access path','Z6 H18 Z8 T10 T10 P7 W8')]),
 ('Neighborhood greenway','Street context',['speed-and-calming','bikeways'],[
 ('Planted curbside bands','W8 Z8 T10 T10 Z8 W8'),('Protected bikes and tree bands','W8 Z6 B8 D4 T10 T10 D4 B8 Z6 W8'),('Shared paths on both sides','H14 Z8 T10 T10 Z8 H14'),('Central green corridor','W8 P7 T10 M20 T10 P7 W8')]),
 ('Boulevard frontage','Street context',['accessibility','bikeways'],[
 ('Local access parallel to main lanes','W8 P7 E10 D8 T11 T11 M10 T11 T11 D8 E10 P7 W8'),('One access edge becomes a cycle route','W8 Q16 D8 T11 T11 M10 T11 T11 D8 E10 P7 W8'),('Frontage path and tree band','N10 F6 Q16 D8 T11 T11 M12 T11 T11 W10'),('Transit boulevard with local access','W8 P7 E10 D8 U11 T11 M10 T11 U11 D8 E10 P7 W8')]),
 ('One-way street','Street sections',['striping-intersections'],[
 ('One through lane and parking','W8 P7 T10 P7 W8'),('Two through lanes and loading','W10 L9 T11 T11 P7 W10'),('Protected track on one curb','W8 B8 K3 T11 T11 P7 W10'),('Two-way bicycle track on one curb','W10 Q16 D4 T11 P7 W10')]),
 ('Service street','Curb and parking',['curb-parking-loading'],[
 ('Loading on both edges','W8 L10 E10 E10 L10 W8'),('One delivery edge and protected path','H14 D5 E11 E11 L10 W8'),('Service street with a central turn lane','W8 L10 E11 X11 E11 L10 W8'),('Wide walking route past loading','A4 W14 L10 E11 E11 P7 W8')]),
 ('Compact commercial corridor','Street sections',['accessibility','curb-parking-loading'],[
 ('One parking edge retained','A3 W9 P7 T10 T10 W9 A3'),('Loading replaces parking','A3 W9 L9 T10 T10 W9 A3'),('Single-side two-way bikeway','A3 W8 Q14 K3 T10 T10 W8 A3'),('Bus priority on a one-way street','A3 W10 U11 T10 L9 W10 A3')]),
 ('Quick-build separation','Bikeways',['bikeways'],[
 ('Painted buffers beside the bicycle zones','W8 B8 S4 T10 T10 S4 B8 W8'),('Low separators inside wide buffers','W8 B8 K4 T10 T10 K4 B8 W8'),('Parking and planted protection','W8 B8 D4 P7 T10 T10 P7 D4 B8 W8'),('Flexible transition to a boarding island','W10 B8 I10 U11 T10 T10 P7 S3 B8 W10')]),
 ('Traffic-calmed street','Traffic calming',['speed-and-calming'],[
 ('Planting reduces carriageway space','W8 Z7 T10 T10 Z7 W8'),('A wide median divides directions','W10 T10 M14 T10 W10'),('Parking pockets with wide walking edges','A4 W12 P7 T10 T10 P7 W12 A4'),('Cycling space replaces excess roadway','W8 B10 D6 T10 T10 D6 B10 W8')]),
 ('Protected path at a road edge','Walking and accessibility',['bikeways','accessibility'],[
 ('Shared path behind a separator','H16 D6 T11 T11 P7 W8'),('Walking and cycling separated','N10 F4 Q16 D6 T11 T11 P7 W8'),('Path outside a bus lane','H16 D6 U11 T10 T10 U11 W10'),('Path separated from loading','N10 F4 Q16 D6 L10 T11 T11 W8')]),
 ('Work-zone continuity','Walking and accessibility',['temporary-traffic-control','accessibility'],[
 ('Temporary walk beside a work area','WK10 O3 W8 K3 T10 T10 P7 W8'),('Temporary protected bicycle space','WK12 O4 W8 B8 K3 T10 T10 W8'),('Shared temporary route','WK14 O4 H14 K3 T10 T10 W8'),('Work area behind a maintained sidewalk','WK12 O3 W10 F4 P7 T10 T10 P7 W8')]),
 ('Curbside public space','Curb and parking',['curb-parking-loading','accessibility'],[
 ('Parklet and retained parking','A4 W10 PK10 T10 T10 P7 W10 A4'),('Public space on both sides','A6 W12 PK10 T10 T10 PK10 W12 A6'),('Bikeway outside a planting zone','A4 W12 PK10 B8 D4 T10 T10 W10'),('Planted walking edge beside a path','A4 N12 F6 H16 D6 T10 T10 W10')]),
 ('Neighborhood access corridor','Street context',['accessibility','bikeways'],[
 ('Shared path and local access','H14 Z6 E10 E10 P7 W8'),('Two-way track and delivery space','W8 Q14 D5 E10 E10 L10 W8'),('Broad pedestrian route and service lane','N16 F6 E10 P7 W8'),('Separated walking cycling and service','N10 F5 Q14 D5 E10 L10 W8')]),
 ('Planted transit corridor','Transit',['transit','bikeways'],[
 ('Central transit with landscape edges','W10 B8 D6 U11 U11 D6 B8 W10'),('Planted separation and general traffic','W8 B8 D5 U11 T10 M10 T10 U11 D5 B8 W8'),('Boarding islands in a green corridor','W10 B8 I12 U11 M8 U11 I12 B8 W10'),('Transit and parallel walk-bike path','N10 F4 Q16 D8 U11 U11 D8 W10')]),
 ('Industrial street','Street sections',['curb-parking-loading','bikeways'],[
 ('Wider freight travel lanes','W8 L10 T12 T12 L10 W8'),('Freight access with a protected path','H16 D8 T12 T12 L10 W8'),('Freight turn lane and cycle track','W8 Q16 D6 T12 X12 T12 L10 W8'),('Separate walking and cycling by loading','A3 W10 Q16 D6 L10 T12 T12 W8')]),
 ('Library and civic frontage','Walking and accessibility',['accessibility','curb-parking-loading'],[
 ('Wide approach and passenger loading','A6 W16 F6 Y10 T10 T10 P7 W10'),('Civic promenade with cycling','A6 N16 F6 Q16 D6 T10 T10 W10'),('Transit stop at the civic edge','A6 W14 I12 U11 T10 T10 P7 W10'),('Public-space edge with center planting','A6 W16 F6 T10 M12 T10 F4 W10')]),
 ('Campus circulation','Street context',['bikeways','accessibility'],[
 ('Walk cycling and service separated','A4 N12 F6 Q16 D5 E10 W8'),('Transit and path spine','N12 F5 Q16 D6 U11 U11 W10'),('Pedestrian spine with service edge','A6 N20 F8 E10 Y9 W10'),('Parallel paths and planted center','N10 F5 Q14 M12 Q14 F5 N10')]),
]

def parse(s):
    bands=[]
    for t in s.split():
        m=re.fullmatch(r'([A-Z]+)(\d+(?:\.\d+)?)',t)
        if not m or m[1] not in KINDS:raise ValueError(t)
        code,width=m[1],float(m[2]);label,fill,elev,kind=KINDS[code]
        bands.append({'code':code,'label':label,'width_ft':width,'kind':kind,'fill':fill,'elevation_ft':elev})
    return bands

@lru_cache(None)
def font(size,weight='Regular'):
    return ImageFont.truetype(str(FONTS/f'AlbertSans-{weight}.ttf'),int(size))

@lru_cache(None)
def technical_ink(a):
    """Render original orthographic assets as neutral drafting silhouettes.

    Keep original subject outlines and alpha geometry; remove glossy vehicle,
    tree and person colors so the image reads as a standards-style section.
    """
    alpha=a.getchannel('A')
    light=ImageOps.autocontrast(ImageOps.grayscale(a))
    # Deliberate four-ink technical halftone; no invented object contour.
    tones=light.point(lambda v: 37 if v<70 else 108 if v<144 else 185 if v<209 else 240)
    return Image.merge('RGBA',(tones,tones,tones,alpha))

@lru_cache(None)
def asset(id):
    if id.startswith('multi:'):
        _,name,view=id.split(':')
        im=Image.open(SOURCE/'multiview'/f'{name}__{view}.png').convert('RGBA')
        bbox=im.getchannel('A').getbbox()
        return technical_ink(im.crop(bbox)),(bbox[3]-bbox[1])/20
    im=Image.open(ASSET_PATHS[id]).convert('RGBA')
    bbox=im.getchannel('A').getbbox()
    return technical_ink(im.crop(bbox)),float(CAT[id]['height_ft'])

def put(im,id,cx,ground,scale,used):
    a,h=asset(id);hh=h*scale;ww=a.width*hh/a.height
    # Original proportions are preserved. Check object bounds before export.
    x,y=round(cx-ww/2),round(ground-hh)
    if x<30 or y<218 or x+ww>W-30:
        raise AssertionError(('Asset outside illustration',id,(x,y,ww,hh)))
    im.alpha_composite(a.resize((max(1,round(ww)),max(1,round(hh))),Image.Resampling.LANCZOS),(x,y))
    used.append(id);return True

def txt(draw,xy,text,size=26,weight='Regular',fill=None,anchor='la',boxes=None):
    # Albert Sans supplied faces omit U+2032; an ASCII foot mark avoids tofu.
    text=text.replace('′', "'")
    f=font(size,weight);box=draw.textbbox(xy,text,font=f,anchor=anchor)
    if box[0]<35 or box[1]<28 or box[2]>W-35 or box[3]>H-20:raise AssertionError((text,box))
    draw.text(xy,text,font=f,fill=fill or P['ink'],anchor=anchor)
    if boxes is not None:boxes.append((text,box))
    return box

def fit_title(s,maxw=1472,start=54):
    while font(start,'SemiBold').getlength(s)>maxw:start-=1
    assert start>=37,(s,start)
    return start

def slug(s):return re.sub('[^a-z0-9]+','-',s.lower()).strip('-')

def render(item):
    bands=item['bands']; total=sum(b['width_ft'] for b in bands)
    assert all(b['width_ft']>=10 for b in bands if b['kind'] in ('travel','service','turn','bus','schoolbus','sharedlane'))
    scale=min(1450/total,52)
    # One physical scale for the entire section; fit required trees and transit
    # rather than silently dropping an object at the top of the image.
    tallest=6.5
    if any(b.get('tree_required') for b in bands):tallest=15.6
    if any(b['kind']=='rail' for b in bands):tallest=max(tallest,16.1)
    if any(b['kind'] in ('bus','schoolbus') for b in bands):tallest=max(tallest,10.8)
    scale=min(scale,(602-225)/tallest)
    x=(W-total*scale)/2; base=602;used=[];boxes=[]
    im=Image.new('RGBA',(W,H),P['white']);d=ImageDraw.Draw(im)
    txt(d,(64,46),'SDS / TECHNICAL SECTION',19,'SemiBold',P['ink'],boxes=boxes)
    txt(d,(1536,46),'SDS SCHEMATIC / NTS',18,'Medium',P['ink'],'ra',boxes)
    title=item['title'];sz=fit_title(title)
    txt(d,(64,91),title,sz,'SemiBold',boxes=boxes)
    subtitle=item['description'];lines=[];words=subtitle.split();cur=''
    for word in words:
        test=(cur+' '+word).strip()
        if font(24).getlength(test)>1460:lines.append(cur);cur=word
        else:cur=test
    if cur:lines.append(cur)
    assert len(lines)<=2,(title,lines)
    for i,line in enumerate(lines):txt(d,(66,155+i*30),line,24,boxes=boxes)
    ext=[]
    # Geometry is measured edge to edge across every labeled allocation.
    for idx,b in enumerate(bands):
        a=x;z=x+b['width_ft']*scale;y=base-b['elevation_ft']*scale
        d.rectangle((a,y,z,642),fill=b['fill'])
        d.line((a,y,z,y),fill=P['ink'],width=2)
        if idx and y!=ext[-1]['y']:d.line((a,min(y,ext[-1]['y']),a,642),fill=P['ink'],width=2)
        if b['kind'] in ('buffer','workbuffer'):
            for xx in range(int(a)-30,int(z)+30,20):
                # Clip diagonal texture to this exact band.
                x1=max(a,xx);x2=min(z,xx+35)
                if x2>x1:d.line((x1,y+(x1-xx),x2,y+(x2-xx)),fill='#C5CFCA',width=2)
        ext.append(dict(b, x=a,end=z,cx=(a+z)/2,y=y))
        x=z
    motor=[i for i,b in enumerate(ext) if b['kind'] in ('travel','service','bus','schoolbus','sharedlane')]
    rail=[i for i,b in enumerate(ext) if b['kind']=='rail']
    oneway='one-way' in title.lower()
    directions={}
    for group in (motor,rail):
        if not group:continue
        # A railway and an adjacent road each have their own directional pair.
        divides=[b['cx'] for b in ext if b['kind'] in ('median','turn')
                 and ext[group[0]]['cx']<b['cx']<ext[group[-1]]['cx']]
        for position,idx in enumerate(group):
            directions[idx]=(True if (oneway and group is motor) or len(group)==1 else
                             ext[idx]['cx']<divides[0] if divides else
                             position < (len(group)+1)//2)
    for j,b in enumerate(ext):
        kind=b['kind'];cx=b['cx'];y=b['y'];w=b['width_ft']
        nearest=min(motor,key=lambda i:abs(ext[i]['cx']-cx)) if motor else None
        dirfront=directions.get(j,directions.get(nearest,cx<W/2))
        b['direction']='toward' if dirfront else 'away'
        if kind in ('travel','service'):
            choices=['FP-132','FP-136','FP-138'] if dirfront else ['FP-133','FP-137','FP-139']
            id=next((a for a in choices if a not in used),choices[0]);put(im,id,cx,y,scale,used)
        elif kind in ('parking','loading','pickup'):
            choices=(['FP-132','FP-138'] if kind=='loading' else ['FP-132','FP-136']) if dirfront else (['FP-133','FP-139'] if kind=='loading' else ['FP-133','FP-137'])
            id=next((a for a in choices if a not in used),choices[0]);put(im,id,cx,y,scale,used)
        elif kind in ('bus','schoolbus'):
            id=('FP-142' if dirfront else 'FP-143') if kind=='schoolbus' else ('FP-140' if dirfront else 'FP-141')
            put(im,id,cx,y,scale,used)
        elif kind=='rail':
            # Two rail heads identify the track allocation independently of the vehicle.
            for rx in (cx-2.35*scale,cx+2.35*scale):
                d.rectangle((rx-3,y-3,rx+3,y+3),fill=P['ink'])
            put(im,'FP-153' if dirfront else 'FP-154',cx,y,scale,used)
        elif kind in ('bike','protected','raised-bike','sharedlane'):
            id=('FP-098' if 'FP-098' not in used else 'FP-100') if dirfront else ('FP-107' if 'FP-107' not in used else 'FP-109')
            put(im,id,cx,y,scale,used)
        elif kind=='two-way-bike':
            fi=next(a for a in ['FP-098','FP-100','FP-101','FP-102'] if a not in used)
            bi=next(a for a in ['FP-109','FP-107','FP-106','FP-110'] if a not in used)
            put(im,fi,cx-w*scale*.22,y,scale,used);put(im,bi,cx+w*scale*.22,y,scale,used)
        elif kind=='sharedpath':
            fi=next(a for a in ['FP-098','FP-100','FP-101','FP-102'] if a not in used)
            bi=next(a for a in ['FP-109','FP-107','FP-106','FP-110'] if a not in used)
            put(im,fi,cx-w*scale*.25,y,scale,used);put(im,bi,cx+w*scale*.23,y,scale,used)
            pi=next(a for a in ['FP-051','FP-074','FP-078','FP-064'] if a not in used)
            if w>=14:put(im,pi,cx,y,scale,used)
        elif kind in ('walk','walkpath','jogpath','boarding','parklet'):
            ids=['FP-046','FP-056','FP-051','FP-048','FP-052','FP-054']
            if 'school' in title.lower():ids=['FP-076','FP-065','FP-079','FP-081','FP-056']
            elif 'civic' in title.lower():ids=['FP-078','FP-081','FP-048','FP-064','FP-056']
            elif 'commercial' in title.lower() or 'Main street' in title:ids=['FP-066','FP-068','FP-078','FP-052','FP-064']
            elif 'transit' in title.lower() or 'boarding' in title.lower():ids=['FP-072','FP-078','FP-064','FP-056','FP-048']
            elif 'trail' in title.lower() or 'promenade' in title.lower():ids=['FP-075','FP-074','FP-073','FP-078','FP-048']
            if kind=='jogpath':ids=['FP-074']
            id=next((a for a in ids if a not in used),ids[j%len(ids)])
            if kind=='boarding' and 'shelter' in title:put(im,'FP-176',cx,y,scale,used)
            if kind=='parklet':
                put(im,'multi:bench:front',cx-w*scale*.23,y,scale,used)
                put(im,id,cx+w*scale*.21,y,scale,used)
            else:put(im,id,cx,y,scale,used)
            if kind=='boarding' and w>=10:put(im,'FP-221',cx+w*scale*.32,y,scale,used)
            if kind in ('walkpath','parklet') and w>=12:put(im,'FP-050',cx+w*scale*.30,y,scale,used)
        elif kind in ('planting','furnish','plant-buffer','median'):
            if kind=='furnish' and 'bicycle parking' in title:
                put(im,'FP-177',cx-w*scale*.20,y,scale,used)
                put(im,'FP-177',cx+w*scale*.20,y,scale,used)
                continue
            # Tall trees only where they fit the common physical scale.
            if (b.get('tree_required') or scale<=23.5) and w>=4:
                ids=['FP-004','FP-009']
            else:
                ids=[]
                for candidate in ['FP-018','FP-014','FP-023','FP-027','FP-040','FP-044']:
                    pic,hh=asset(candidate)
                    if pic.width*hh/pic.height<=w*.95:ids.append(candidate)
                assert ids,('No planting asset fits',w,item['id'])
            # Keep the actual object within the canvas at the common scale.
            # Low planting is a valid fallback only when the band is not labeled trees.
            fitting=[]
            for candidate in ids:
                pic,hh=asset(candidate);aw=pic.width*hh/pic.height*scale
                if y-hh*scale>=218 and cx-aw/2>=30 and cx+aw/2<=W-30:fitting.append(candidate)
            if not fitting and not b.get('tree_required'):
                fitting=[a for a in ['FP-018','FP-014','FP-023','FP-027','FP-040','FP-044']
                         if asset(a)[0].width*asset(a)[1]/asset(a)[0].height<=w*.95]
            assert fitting,('No visible planting asset fits',item['id'],b['label'])
            id=next((a for a in fitting if a not in used),fitting[j%len(fitting)])
            put(im,id,cx,y,scale,used)
        elif kind in ('workbuffer','separator'):
            if kind=='workbuffer':put(im,'FP-186',cx,y,scale,used)
        elif kind=='workarea':
            put(im,'FP-053',cx,y,scale,used)
    # Redraw on the composite surface for all labels.
    d=ImageDraw.Draw(im)
    micro=[]
    for b in ext:
        a,z,cx=b['x'],b['end'],b['cx'];ww=z-a
        d.line((a,651,a,667),fill=P['ink'],width=1);d.line((z,651,z,667),fill=P['ink'],width=1)
        d.line((a+3,660,z-3,660),fill=P['ink'],width=1)
        val=f"{b['width_ft']:g}'"
        nsize=min(32,max(20,int(ww*.52)))
        while font(nsize,'SemiBold').getlength(val)>ww-2:nsize-=1
        txt(d,(cx,675),val,nsize,'SemiBold',P['emerald'] if 'bike' in b['kind'] or b['kind']=='protected' else P['ink'],'ma',boxes)
        short=b['label']
        if ww<70:
            short={'Buffer':'Buf.','Separator':'Sep.','Plant buffer':'Plant','Frontage':'Front','Furnish':'Furn.','Work buffer':'Work'}.get(short,short)
        fs=23
        while font(fs,'Medium').getlength(short)>ww-3 and fs>17:fs-=1
        if font(fs,'Medium').getlength(short)>ww-3:
            short={'Plant buffer':'Plant','Work buffer':'Work','Separator':'Sep.','Planting':'Plant','Median':'Med.','Frontage':'Front','Furnish':'Furn.','Boarding':'Board','Work area':'Work','Walk path':'Walk','Bike lane':'Bike','Bike zone':'Bike','Raised bike':'Bike','2-way bike':'2-way','Turn lane':'Turn','Bus lane':'Bus','School bus':'Bus','Travel':'Lane'}.get(short,short)
        if font(fs,'Medium').getlength(short)>ww-3:
            micro.append(f"{val} {b['label'].lower()}");short=''
        if short:txt(d,(cx,719),short,fs,'Medium',anchor='ma',boxes=boxes)
    # Overall dimension is explicitly total depicted allocation, not curb-to-curb
    # for drawings that also include sidewalks, paths or frontage bands.
    a,z=ext[0]['x'],ext[-1]['end'];yy=783
    d.line((a,yy,z,yy),fill=P['ink'],width=2)
    d.line((a,yy-7,a,yy+7),fill=P['ink'],width=2);d.line((z,yy-7,z,yy+7),fill=P['ink'],width=2)
    total_label=f"{total:g}' total shown"
    tw=font(29,'SemiBold').getlength(total_label)
    d.rectangle((W/2-tw/2-15,yy-23,W/2+tw/2+15,yy+23),fill=P['white'])
    txt(d,(W/2,yy),total_label,32,'SemiBold',anchor='mm',boxes=boxes)
    if micro:
        txt(d,(64,809),' / '.join(dict.fromkeys(micro)),17,'Medium',P['emerald'],boxes=boxes)
    footer='Example widths. Check usable space, gutters and separation for the project.'
    txt(d,(64,841),footer,19,fill=P['muted'],boxes=boxes)
    txt(d,(1536,841),item['family'],18,'Medium',P['emerald'],'ra',boxes)
    # Bounds and overlapping label checks use actual font metrics.
    for i,(s,b) in enumerate(boxes):
        for t,c in boxes[i+1:]:
            if min(b[2],c[2])-max(b[0],c[0])>2 and min(b[3],c[3])-max(b[1],c[1])>2:
                raise AssertionError(('Text overlap',item['id'],s,t,b,c))
    return im.convert('RGB'),used,total


# Captions explain the operating difference of each allocation. They are authored
# against the band geometry; no decorative tree/no-tree variations are counted.
CAPTIONS = {
'Neighborhood street': [
"Two 7-foot parking lanes frame a 20-foot, two-way carriageway, with 6-foot walks outside the curbs.",
"One parking edge leaves room for separate furnishing bands and an 8-foot walk on the opposite side.",
"Two 10-foot walking routes and 3-foot frontage zones keep sidewalk activity outside the travel lanes.",
"A 6-foot planted center divides opposing traffic while retaining parking at both curbs."],
'Main street': [
"Frontage, clear walking and furnishing bands each have their own space beside the parking lanes.",
"An 8-foot parklet and an 8-foot loading bay provide different curb uses on opposite sides.",
"A 10-foot center turn lane serves access while parking and sidewalk activity remain outside through traffic.",
"Both through lanes operate in one direction, with a 9-foot loading bay beside the storefront edge."],
'Neighborhood collector': [
"Planting separates both 6-foot walks from curbside parking; the two travel lanes remain 10 feet each.",
"A 12-foot walk and 4-foot furnishing band prioritize one frontage while retaining parking across the street.",
"Two 6-foot bicycle lanes run between parked vehicles and through traffic; no separate door buffer is shown.",
"A 12-foot landscape median replaces center roadway space; this midblock section does not show a crossing."],
'Commercial avenue': [
"Four 10-foot through lanes and two 7-foot parking lanes form the roadway between 8-foot sidewalks.",
"An 8-foot planted median divides four travel lanes; furnishing space sits outside the roadway.",
"Two 9-foot loading bays sit outside four 11-foot through lanes, preserving a dedicated delivery space.",
"Each direction has an 11-foot bus lane and a 10-foot general lane; parking occupies the outer curb space."],
'Conventional bike lane': [
"Each 6-foot bicycle lane sits directly beside 7-foot parking; usable width and door exposure need separate review.",
"Parking remains on one side, while a furnishing band and wider walk occupy the opposite edge.",
"The 7-foot bicycle lanes run beside the curbs, without parked vehicles between riders and sidewalks.",
"A 10-foot center turn lane serves access between through lanes; the bicycle lanes remain beside parking."],
'Buffered bike lane': [
"Each 7-foot bicycle lane has a 3-foot painted buffer against moving traffic; parking is absent.",
"A 3-foot buffer separates each bicycle lane from parked-car doors; no traffic-side buffer is shown.",
"Each bicycle lane has a 3-foot door buffer and a separate 3-foot traffic-side buffer.",
"A planted median divides traffic while 3-foot painted buffers separate the bicycle lanes from moving vehicles."],
'Parking-protected bikeway': [
"A 3-foot buffer separates each 8-foot bicycle zone from parked vehicles; parking shields riders from traffic.",
"Two 10-foot bicycle zones add riding space, while an 8-foot median separates opposing traffic.",
"A 4-foot transfer buffer separates the loading bay from one bikeway; the opposite side retains parking.",
"Tree bands sit on the sidewalk side of the bikeways, while buffers separate cycling from parked cars."],
'Curb-separated bikeway': [
"Low, 2-foot separators divide both 8-foot bicycle zones from moving traffic; no parking is shown.",
"Two 5-foot planted strips provide physical separation between the bicycle zones and the travel lanes.",
"One protected bikeway serves a street with two same-direction travel lanes and parking on the opposite curb.",
"Three-foot curb separators protect the bikeways, and an 8-foot median divides opposing traffic."],
'Raised bikeway': [
"The raised bicycle bands and walking routes have separate allocations, with curb separation beside traffic.",
"Four-foot planting bands distinguish walking from cycling; low separators also divide the bikeways from traffic.",
"Raised bikeways sit behind parking, with 3-foot buffers between riders and the parked vehicles.",
"An 8-foot raised bikeway passes behind loading, with a 4-foot buffer for separation and transfer."],
'Two-way cycle track': [
"A 14-foot track carries both cycling directions behind a 3-foot separator on one street edge.",
"Parking sits outside the 14-foot two-way track, with a 3-foot buffer between riders and parked vehicles.",
"A 6-foot planted strip separates the 16-foot two-way track from traffic; sidewalk furnishing stays outside cycling.",
"The bicycle track remains two-way while both motor-vehicle lanes operate in the same direction."],
'Wide bicycle corridor': [
"Each 12-foot bicycle zone provides additional passing space behind a 4-foot planted separator.",
"A 12-foot bicycle zone and 5-foot transfer buffer accommodate a loading edge; the opposite bikeway is 10 feet.",
"A 12-foot walking promenade and an 18-foot two-way track provide separate routes along one frontage.",
"Two 10-foot bicycle zones sit outside traffic; a separate 10-foot median divides the motor-vehicle directions."],
'Bicycle boulevard': [
"Bicycles and motor vehicles share each 10-foot lane; parking and furnishing bands remain at both edges.",
"An 8-foot planting strip occupies one curb edge while the opposite side retains a 7-foot parking lane.",
"A 10-foot median divides the shared lanes; the section represents a midblock segment, not a crossing layout.",
"An 8-foot loading bay serves shops outside the shared travel lanes, with parking on the opposite side."],
'Transit avenue': [
"Each direction has an 11-foot curbside bus lane and a separate 10-foot general travel lane.",
"Parking sits between the sidewalk and each bus lane; boarding access requires a stop-specific treatment.",
"An 8-foot median divides directions while curbside bus lanes remain outside the general travel lanes.",
"Protected bicycle zones run outside the bus lanes, with 3-foot separators between riders and buses."],
'Boarding island': [
"The bikeways pass behind 9-foot boarding islands, so buses stop beside the islands without crossing bicycle lanes.",
"One 10-foot boarding island serves the bus side; a parking buffer protects the opposite bikeway.",
"Two 12-foot islands provide wider waiting space, with the bicycle routes behind them and a center median.",
"A bikeway runs behind a 10-foot island on a one-way street with one bus lane and one general lane."],
'Center-running transit': [
"Two center bus lanes sit between the general lanes; this running section does not include a station platform.",
"The central 12-foot island assumes buses with left-side passenger doors; conventional right-door buses need another layout.",
"Two 10-foot side platforms sit outside the center bus lanes, supporting boarding at the right side of each bus.",
"Four-foot planted strips separate the center busway from general traffic; the bikeways remain at the outer edges."],
'Transit stop edge': [
"A 10-foot boarding zone sits beside the bus lane while an 8-foot clear walking route remains behind it.",
"Separate furnishing and boarding bands keep shelter activity outside the 8-foot walking route.",
"The bicycle route passes behind a 10-foot boarding platform; pedestrian crossings of the bikeway need a plan detail.",
"A 12-foot boarding zone and 10-foot walk provide separate waiting and movement space at the commercial frontage."],
'Light rail avenue': [
"The paired rail tracks occupy a central reservation, with planted strips separating them from general traffic.",
"A 14-foot island lies between the tracks; the rail vehicles must support boarding from that side.",
"Two 10-foot side platforms serve the rail tracks, with one general travel lane outside each platform.",
"The railway and adjacent road each carry opposing directions; a separate shared path runs beyond the planted buffer."],
'Four-lane to three-lane concept': [
"The 58-foot roadway contains four 11-foot through lanes and two 7-foot parking lanes; sidewalks add 16 feet.",
"Within the same 58-foot roadway, two through lanes flank a 12-foot turn lane and two 6-foot bicycle lanes.",
"The same 58-foot roadway retains one parking edge, a center turn lane and protected bicycle zones on both sides.",
"The same 58-foot roadway has two travel lanes, a 14-foot median and bicycle zones with planted separation."],
'Parking reallocation': [
"The 56-foot roadway contains four 10-foot travel lanes and two 8-foot parking lanes; walks and frontage are outside it.",
"Within the same 56-foot roadway, a 14-foot two-way track replaces one parking edge and part of the travel allocation.",
"The same 56-foot roadway has two travel lanes, a planted median and protected bicycle zones without parking.",
"The same 56-foot roadway combines an 8-foot parklet, a turn lane, one parking edge and one buffered bicycle zone."],
'Sidewalk zones': [
"Ten-foot walks lie between 5-foot frontage zones and 6-foot tree bands, keeping the pedestrian route distinct.",
"Eight-foot frontage bands hold sidewalk activity outside the 8-foot clear walking routes and furnishing zones.",
"Seven-foot tree strips separate both walking routes from the carriageway; no parking lane is shown.",
"Walking, furniture and boarding each have a separate band on the transit side of the street."],
'Neighborhood walking edge': [
"Eight-foot tree strips separate the walking routes from parked vehicles; frontage space remains behind the sidewalks.",
"The 8-foot walking routes meet the parking curb directly, with frontage zones behind them.",
"Two 12-foot walking routes and planted curb strips occupy the edges, with no curbside parking lanes.",
"A 14-foot school-side walk, 6-foot furnishing band and 9-foot pickup bay separate walking, waiting and loading."],
'Commercial walking edge': [
"Frontage and furnishing zones frame the 10-foot walks, while loading and parking occupy opposite curb edges.",
"Two 10-foot parklets provide public space in the curb zone; the 10-foot walks remain continuous behind them.",
"Bicycle racks sit in 8-foot furnishing bands, outside the 9-foot clear walking routes.",
"A 12-foot walk and 16-foot two-way track provide separate pedestrian and cycling space along the commercial edge."],
'Separated shared-use path': [
"An 8-foot planted strip separates the 14-foot shared path from two 11-foot travel lanes.",
"An 8-foot walk and a 14-foot two-way track separate users before the 8-foot roadside planting strip.",
"An 18-foot shared path has planted space on both sides, including a 10-foot strip beside the roadway.",
"A separate walk and two-way track run beside a bus-only corridor, with an 8-foot planted separation."],
'Park trail': [
"The 14-foot path is shared by walking and cycling, with 6-foot planting bands on both sides.",
"An 8-foot walking route and 14-foot two-way cycle track are separated by a 4-foot furnishing band.",
"Walking, two-way cycling and jogging each have a distinct route, with furnishing bands between uses.",
"A 14-foot promenade and 18-foot two-way track create separate walking and cycling spaces through the park."],
'Waterfront promenade': [
"A 16-foot walking promenade and 16-foot two-way track are separated by a 6-foot furnishing band.",
"A 20-foot shared promenade and a separate 8-foot walk offer distinct routes on either side of the furnishing band.",
"The walking promenade and cycle track sit outside the planted separation from a local access street.",
"The access street includes a 9-foot delivery bay; the promenade and cycle track stay behind planted separation."],
'Central median': [
"The 4-foot planted median divides traffic but is not drawn as a pedestrian refuge or accessible crossing.",
"A 16-foot landscape median provides a broad planted center, while both curb parking lanes remain.",
"The 10-foot median divides traffic; each 7-foot bicycle lane also has a 3-foot traffic-side buffer.",
"A 12-foot median divides the avenue, while bus lanes and protected bicycle zones occupy the outer roadway."],
'Turn-lane allocation': [
"A 10-foot center turn lane lies between two through lanes, with parking at both curbs.",
"The center turn lane remains between through traffic while 7-foot bicycle lanes occupy the curb edges.",
"An 11-foot center turn lane serves access, with separate 9-foot loading bays outside the through lanes.",
"A center turn lane serves access while 12-foot walks and 5-foot furnishing bands occupy both street edges."],
'Curb loading': [
"A 10-foot loading bay sits beside the commercial walk, outside two 11-foot through lanes.",
"A 4-foot buffer separates the loading bay from an 8-foot protected bikeway behind it.",
"Delivery loading and passenger pickup use opposite curb edges, with 12-foot walks behind both bays.",
"A 10-foot loading bay serves two same-direction travel lanes, with parking and furnishings on the opposite side."],
'Passenger pick-up': [
"The 9-foot pickup bay lies outside through traffic, beside a 12-foot walking route.",
"The protected bicycle zone passes behind passenger pickup, with a separate 4-foot transfer buffer.",
"Two 10-foot pickup bays serve opposite curb edges, with 12-foot walking routes behind them.",
"A 10-foot waiting island lies between the pickup bay and bikeway; pedestrian crossing connections need a plan detail."],
'School frontage': [
"A 14-foot walking route and separate furnishing band sit behind the pickup bay along the school frontage.",
"A 10-foot boarding band serves the school bus bay, keeping bus waiting outside the 14-foot walk.",
"The school-side bikeway is 10 feet wide with planted separation; the opposite track sits behind parking.",
"A 16-foot school-side walk and furnishing bands occupy curb space without pickup or parking lanes."],
'School bicycle route': [
"Two 10-foot bicycle zones have 5-foot planted separation from traffic, beside 12-foot walking routes.",
"A 16-foot two-way track concentrates both cycling directions along the school side, behind planted separation.",
"A 10-foot bikeway runs behind the 12-foot school bus island, keeping buses outside the bicycle route.",
"The 18-foot school access path shares walking and cycling space behind an 8-foot planted roadside strip."],
'Neighborhood greenway': [
"Eight-foot planted curb bands separate walking from two travel lanes; no parking lane is shown.",
"Protected bicycle zones sit between sidewalk tree bands and planted separators beside traffic.",
"Fourteen-foot shared paths run on both sides, separated from traffic by 8-foot planted bands.",
"A 20-foot planted center divides the two travel directions, while parking remains at both curbs."],
'Boulevard frontage': [
"Local access lanes and parking sit outside planted separators from the four-lane main carriageway.",
"One former access edge carries a two-way cycle track; the other retains a local access lane and parking.",
"Separate walking, furnishing and two-way cycling bands serve one frontage outside the main roadway.",
"Local access lanes remain at the edges, while bus lanes provide priority beside the main general lanes."],
'One-way street': [
"One 10-foot through lane operates in a single direction between the two parking lanes.",
"Two same-direction through lanes pass a loading bay on one side and parking on the other.",
"The protected bikeway follows the motor-vehicle direction behind a 3-foot separator on one curb.",
"A 16-foot track carries bicycles in both directions beside the single-direction motor-vehicle lane."],
'Service street': [
"Two 10-foot loading bays occupy the curb edges, with two-way service traffic in the center.",
"The shared path is behind a 5-foot planted separator; loading occupies the opposite service-street edge.",
"An 11-foot center turn lane serves access between the service lanes, with loading at both curbs.",
"A 14-foot walking route passes the loading frontage while a 10-foot bay keeps deliveries outside service traffic."],
'Compact commercial corridor': [
"One parking edge serves two 10-foot travel lanes, while 9-foot walks run along both frontages.",
"A 9-foot loading bay serves the commercial frontage, replacing the curb function otherwise assigned to parking.",
"A 14-foot two-way track occupies one street edge, separated from traffic by a 3-foot curb zone.",
"An 11-foot bus lane and 10-foot general lane operate in one direction, with loading on the opposite curb."],
'Quick-build separation': [
"Four-foot painted buffers separate the bicycle zones from traffic; paint alone provides no vertical protection.",
"Four-foot raised separator zones provide physical division between bicycles and moving traffic.",
"Planted buffers separate the bikeways from parked vehicles, with the parking lanes outside the bicycle routes.",
"One bikeway passes behind a boarding island; the opposite edge uses parking and a buffer for separation."],
'Traffic-calmed street': [
"Seven-foot planted curb bands frame a two-lane carriageway; the section shows the resulting space allocation.",
"A 14-foot median divides the travel directions, with 10-foot walks outside both curbs.",
"Twelve-foot walks occupy both frontages while parking remains beside the two 10-foot travel lanes.",
"Two 10-foot bicycle zones and 6-foot planted separators occupy the edges outside the two travel lanes."],
'Protected path at a road edge': [
"A 16-foot shared path lies behind 6 feet of planted separation from the roadway.",
"Walking and cycling have separate routes before a 6-foot planted separator meets the roadway.",
"The shared path sits outside planted separation from a bus lane, keeping path users out of transit space.",
"The walking route and two-way track run behind planted separation from a 10-foot loading bay."],
'Work-zone continuity': [
"An 8-foot temporary walking route lies between the work buffer and roadway separator.",
"Walking and cycling retain separate 8-foot bands alongside the work zone, behind a roadway separator.",
"A 14-foot temporary route shares walking and cycling space between the work buffer and roadway separator.",
"Work remains behind the sidewalk buffer, while a 10-foot walking route continues beside furnishing and parking."],
'Curbside public space': [
"A 10-foot parklet occupies one curb edge, with a continuous walk behind it and parking across the street.",
"Ten-foot parklets occupy both curb edges, with separate 12-foot walking routes behind them.",
"The bikeway lies outside the public-space band, with planted separation between riders and moving traffic.",
"A walking route and shared path have a furnishing band between them, plus planted separation from traffic."],
'Neighborhood access corridor': [
"A 14-foot shared path sits behind planting from two-way local access traffic and opposite-side parking.",
"The two-way cycle track stays behind planted separation, while a delivery bay serves the opposite curb.",
"A 16-foot walking route and furnishing band sit beside a single service lane and parking.",
"Walking, two-way cycling and a service lane each have separate allocations, with loading beside the service lane."],
'Planted transit corridor': [
"Two opposing bus lanes form the center; planted strips separate transit from the outer bicycle routes.",
"Each direction has a bus lane and general lane, with a center median and planted bikeway separation.",
"Twelve-foot boarding islands serve opposing bus lanes, with bikeways behind them and an 8-foot center median.",
"Walking and two-way cycling run beside the bus-only corridor, separated from buses by an 8-foot planted strip."],
'Industrial street': [
"Two 12-foot freight travel lanes run between 10-foot loading bays, with 8-foot walks outside the curbs.",
"A 16-foot shared path stays behind an 8-foot planted separator from freight traffic and opposite-side loading.",
"A 12-foot freight turn lane serves access; the two-way cycle track stays behind planted separation.",
"Walking and two-way cycling remain outside a planted separator from loading and the two freight travel lanes."],
'Library and civic frontage': [
"A 16-foot civic walking route and 6-foot furnishing band sit behind a 10-foot passenger loading bay.",
"A 16-foot promenade and 16-foot two-way track provide separate walking and cycling access to the civic frontage.",
"A 12-foot boarding band serves the civic stop, while a 14-foot walking route remains behind it.",
"A 16-foot civic walking route faces a planted center, with furnishings separated from the walking space."],
'Campus circulation': [
"Walking, two-way cycling and a service lane have separate bands, divided by furnishing and planting.",
"The walking route and two-way track run beside an opposing-direction bus corridor behind planted separation.",
"A 20-foot pedestrian spine sits beside furnishings, a service lane and a separate pickup bay.",
"Two two-way cycle tracks run on either side of a planted center, with walking routes at the outer edges."],
}

def specs():
    result=[];seen=set()
    for family,category,topics,variants in FAMILIES:
        for variant_index,(variant,seq) in enumerate(variants):
            bands=parse(seq)
            if re.search(r'\btrees?\b',variant.lower()):
                for b in bands:
                    if b['kind'] in ('furnish','planting'):
                        b['tree_required']=True;b['label']='Trees'
            finger=tuple((b['code'],b['width_ft']) for b in bands)
            if finger in seen:continue
            seen.add(finger)
            title=f'{family}: {variant.lower()}'
            desc=CAPTIONS[family][variant_index]
            if family=='Four-lane to three-lane concept':
                assert sum(b['width_ft'] for b in bands)==74
            if family=='Parking reallocation':
                assert sum(b['width_ft'] for b in bands)==80
            auto=set(topics)
            if any(b['kind'] in ('bike','protected','raised-bike','two-way-bike','sharedpath') for b in bands):auto.add('bikeways')
            if any(b['kind'] in ('bus','boarding','rail') for b in bands):auto.add('transit')
            if any(b['kind'] in ('parking','loading','pickup','parklet') for b in bands):auto.add('curb-parking-loading')
            if not auto:auto.add('striping-intersections')
            id='section-'+slug(family+' '+variant)
            result.append(dict(id=id,title=title,description=desc,category=category,family=family,variant=variant,bands=bands,topics=sorted(auto)))
    return result

def flagship_items():
    directory=ROOT/'data/illustrations/section-flagships'
    rows=[]
    configs=[('street-section-60ft','Make every foot work.','Street sections','A 60-foot curb-to-curb example with protected bikeways, parking and two-way traffic.', ['bikeways','curb-parking-loading'],60,[('Bike zone',10),('Door buffer',3),('Parking',7),('Travel',10),('Travel',10),('Parking',7),('Door buffer',3),('Bike zone',10)]),
             ('bike-zone-rideable-width','Measure the space people can ride.','Bikeways','A 10-foot bike zone includes a 1.5-foot gutter and 8.5 feet of usable riding space.',['bikeways'],20,[('Bike zone',10),('Door buffer',3),('Parking',7)])]
    for filename,title,category,description,topics,total,bands in configs:
        path=directory/(filename+'.png')
        if not path.exists():raise FileNotFoundError(f'Retain the approved original at {path}')
        im=Image.open(path).convert('RGB');id='section-'+filename
        im.save(OUT/(id+'.webp'),'WEBP',quality=88,method=6)
        th=im.copy();th.thumbnail((480,480),Image.Resampling.LANCZOS);th.save(OUT/'thumbs'/(id+'.webp'),'WEBP',quality=85,method=6)
        rows.append(dict(id=id,title=title,description=description,alt=description,category=category,view='section',src=f'/illustrations/sections/{id}.webp',thumb=f'/illustrations/sections/thumbs/{id}.webp',width=im.width,height=im.height,topics=topics,keywords=[title,'dimensioned','original F&P assets'],related=['/topics/'+t+'/' for t in topics],dimensions={'total_ft':total,'bands':[{'label':l,'width_ft':w} for l,w in bands]},source_urls=[NACTO],concept=True))
    return rows

def contact_sheets(items):
    fontsmall=font(17,'Medium')
    for offset in range(0,len(items),30):
        group=items[offset:offset+30]
        sheet=Image.new('RGB',(1600,6*225+70),P['cream']);d=ImageDraw.Draw(sheet)
        d.text((20,18),f'Street Design Studio | Sections {offset+1}–{offset+len(group)}',font=font(26,'SemiBold'),fill=P['ink'])
        for i,item in enumerate(group):
            x=(i%5)*320;y=65+(i//5)*225
            im=Image.open(ROOT/'public'/item['src'].lstrip('/'));im.thumbnail((310,176),Image.Resampling.LANCZOS)
            sheet.paste(im,(x+5,y))
            title=item['title']
            for j,line in enumerate(textwrap.wrap(title,34)[:2]):d.text((x+7,y+179+j*20),line,font=fontsmall,fill=P['ink'])
        sheet.save(ART/f'sections-contact-{offset//30+1:02d}.jpg',quality=91)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--limit',type=int);args=ap.parse_args()
    OUT.mkdir(parents=True,exist_ok=True);(OUT/'thumbs').mkdir(exist_ok=True);ART.mkdir(parents=True,exist_ok=True)
    all_specs=specs()
    if len(all_specs)<178:raise AssertionError(f'Need 178 unique authored allocations, have {len(all_specs)}')
    all_specs=all_specs[:178]
    result=flagship_items();seen_hashes={};render_log=[]
    for spec in all_specs[:args.limit] if args.limit else all_specs:
        im,used,total=render(spec)
        rawhash=hashlib.sha256(im.tobytes()).hexdigest()
        if rawhash in seen_hashes:raise AssertionError(('Duplicate image',spec['id'],seen_hashes[rawhash]))
        seen_hashes[rawhash]=spec['id'];name=spec['id']+'.webp'
        im.save(OUT/name,'WEBP',quality=88,method=6)
        th=im.resize((480,270),Image.Resampling.LANCZOS);th.save(OUT/'thumbs'/name,'WEBP',quality=84,method=6)
        dim={'total_ft':total,'bands':[{'label':b['label'],'width_ft':b['width_ft']} for b in spec['bands']]}
        assert abs(sum(b['width_ft'] for b in dim['bands'])-total)<1e-8
        desc=spec['description'];alt=spec['title']+'. Illustrative section, '+f'{total:g} feet total shown. '+', '.join(f"{b['width_ft']:g}-foot {b['label'].lower()}" for b in spec['bands'])+'.'
        source=[TRANSIT] if spec['category']=='Transit' else [NACTO] if 'bikeways' in spec['topics'] else [URBAN]
        result.append(dict(id=spec['id'],title=spec['title'],description=desc,alt=alt,category=spec['category'],view='section',src='/illustrations/sections/'+name,thumb='/illustrations/sections/thumbs/'+name,width=W,height=H,topics=spec['topics'],keywords=[spec['family'],spec['variant']]+sorted(set(b['label'].lower() for b in spec['bands'])),related=['/topics/'+t+'/' for t in spec['topics']],dimensions=dim,source_urls=source,concept=True))
        render_log.append({'id':spec['id'],'sha256_pixels':rawhash,'assets':used,'bytes':(OUT/name).stat().st_size})
    if not args.limit:assert len(result)==180
    (ROOT/'data/illustrations/sections.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    if not args.limit:
        keep={Path(r['src']).name for r in result}
        # Remove only this generator's unreferenced intermediate renders.
        for folder in (OUT,OUT/'thumbs'):
            for p in folder.glob('section-*.webp'):
                if p.name not in keep:p.unlink()
    (ART/'sections-qa.json').write_text(json.dumps({'count':len(result),'unique_authored_allocations':len(all_specs),'catalogue_families':len(set(s['family'] for s in all_specs)),'images':render_log},indent=2)+'\n')
    contact_sheets(result)
    print(json.dumps({'count':len(result),'available_unique_specs':len(specs()),'families':len(set(s['family'] for s in all_specs)),'full_webp_bytes':sum((ROOT/'public'/r['src'].lstrip('/')).stat().st_size for r in result),'manifest':'data/illustrations/sections.json'}))

if __name__=='__main__':main()
