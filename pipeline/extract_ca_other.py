"""Render labeled California panel variants using the 2026 manual and Caltrans charts.
The 2014 Revision 3 figures are used only when the exact designation appears on
the active sign specification index and is absent from the July 2026 withdrawal list.
Run python extract_ca_other.py [output]. Requires PyMuPDF and Pillow.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from urllib.request import urlopen
import pymupdf as fitz
from PIL import Image, ImageChops

BASE = "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/"
HASHES = {'2b': '3d8ebaa1958e86e9dd5e7e3fa14d20612260ad8c341d37e111a8e12c116f5511',
 '2c': '9ee8c5da6216095b9becfed0bd95a1b807f8545695e40d8c251606213ba62ab7',
 '2d': '06b06e7d4854f4a4d0e5d78d3ebbe229e2f073d055ee4de14cc565e3e7567071',
 '2e': '77f75b5b4d34627812becd365dfa7fe62334800e90b6a32b357a3da877284202',
 '2g': 'c9f18f767c7c36ea2407e55a2fb9f63a5f74400ae2f69d992156ad2946a822c7',
 '2i': '63dfb9831e043a8d300afb8611c5dee42bbd6583e4270a0a8ba3e6d26f94a3c9',
 'chart': 'da6358aacc0e3744c25cf951dec620a4022be1a390317aa6dba536e0d2e94e92'}
# Chapter, PDF page, vector path (negative = image), sign, title, inches, group, spec
PANELS = [
    ('2b', 117, 14, 'R28A(S)', 'No stopping any time with arrow', None, None, 'regulatory', 'r/f0019018-r28a-s-a11y.pdf'),
    ('2b', 117, 33, 'R28D(S)', 'No stopping vehicles over 6 feet high with double arrow', 18, 18, 'regulatory', 'r/f0019021-r28d-s-a11y.pdf'),
    ('2b', 117, 97, 'R31(S)', 'No stopping and one-hour parking by time of day', None, None, 'regulatory', 'r/f0019034-r31-s-a11y.pdf'),
    ('2b', 118, 21, 'R38(S)', 'Tow away, no stopping and one-hour parking by time of day', 18, 31, 'regulatory', 'r/f0019053-r38-s-a11y.pdf'),
    ('2b', 121, -1, 'R10-3e', 'Push button to cross with countdown', None, None, 'regulatory', 'r/r10-3e_ca-a11y.pdf'),
    ('2b', 121, -2, 'R10-3i', 'Push button to cross with countdown and street name', None, None, 'regulatory', 'r/r10-3i_ca-a11y.pdf'),
    ('2b', 121, -3, 'R10-3j', 'Push or wave at button for pedestrian crossing', None, None, 'regulatory', 'r/r10-3j-ca-a11y.pdf'),
    ('2b', 123, 307, 'SR39A(U)', 'Left or U-turn on green arrow only', 42, 24, 'regulatory', 'sr/f0019392-sr39a-u-a11y.pdf'),
    ('2b', 126, 105, 'R102aP', 'Hazardous waste prohibited', 24, 18, 'regulatory', 'r/f0018955-r102a-a11y.pdf'),
    ('2b', 126, 108, 'R103aP', 'Hazardous waste permitted', 24, 18, 'regulatory', 'r/f0018957-r103a-a11y.pdf'),
    ('2b', 126, 93, 'R104aP', 'Hazardous material prohibited', 24, 18, 'regulatory', 'r/f0018959-r104a-a11y.pdf'),
    ('2b', 126, 96, 'R105aP', 'Hazardous material permitted', 24, 18, 'regulatory', 'r/f0018961-r105a-a11y.pdf'),
    ('2b', 128, 226, 'SR15aP', 'Safety belt law enforced', 18, 18, 'regulatory', 'sr/f0019381-sr15a-a11y.pdf'),
    ('2c', 51, 207, 'W30cP', 'Right (left) exit plaque', None, None, 'warning', 'w/f0019473-w30c-a11y.pdf'),
    ('2c', 56, 181, 'W88-2', 'Meter on (activated blank-out)', None, None, 'warning', 'w/f0019512-w88-2-ca-a11y.pdf'),
    ('2c', 56, 182, 'W88-3', 'Route and direction with meter on (activated blank-out)', 96, 48, 'warning', 'w/f0019513-w88-3-ca-a11y.pdf'),
    ('2c', 56, 183, 'W89', 'Prepare to stop (activated blank-out)', 96, 48, 'warning', 'w/f0019514-w89-ca-a11y.pdf'),
    ('2c', 60, 0, 'W44aP', 'Two-way traffic plaque', None, None, 'warning', 'w/f0019485-w44a-a11y.pdf'),
    ('2g', 28, 14, 'R91bP', 'Two-seat autos and pickups with two people OK', 36, 18, 'regulatory', 'r/f0019145-r91b-a11y.pdf'),
    ('2g', 28, 62, 'R82bP', 'Two time periods and days plaque', 36, 24, 'regulatory', 'r/r82b-a11y.pdf'),
    ('2g', 28, 82, 'R82aP', 'Specific hours and days plaque', None, None, 'regulatory', 'r/f0019130-r82a-a11y.pdf'),
    ('2i', 26, 16, 'G79aP', 'Next rest area mileage plaque', None, None, 'guide', 'g/g79a-a11y.pdf'),
    ('2i', 26, 18, 'G80bP', 'Patrolled by Highway Patrol plaque', None, None, 'guide', 'g/g80b-a11y.pdf'),
    ('2e', 98, 93, 'G95dP', 'Bus service plaque', 96, 24, 'guide', 'g/f0018937-g95d-a11y.pdf'),
    ('2e', 98, 95, 'G95eP', 'Park and ride plaque', None, None, 'guide', 'g/g95e-a11y.pdf'),
    ('2d', 97, 2, 'G30aP', 'Scenic route, rectangular plaque', None, None, 'guide', 'g/f0018814-g30a-a11y.pdf'),
    ('2d', 97, 148, 'G30bP', 'Scenic route, pentagonal plaque', 18, 18, 'guide', 'g/f0018815-g30b-a11y.pdf'),
    ('chart', 4, 682, 'R25F', 'School bus passenger loading only with double arrow', None, None, 'regulatory', 'r/r25f-a11y.pdf'),
    ('chart', 5, 103, 'S3-1', 'Freeway access rights restricted on this section of highway', None, None, 'regulatory', 's/f0019277-s3-1-a11y.pdf'),
    ('chart', 5, 112, 'S20', 'State property, removal prohibited', None, None, 'regulatory', 's/f0019259-s20-a11y.pdf'),
    ('chart', 5, 339, 'R57', 'Begin freeway', 48, 26, 'regulatory', 'r/f0019076-r57-a11y.pdf'),
    ('chart', 5, 337, 'R58', 'End freeway', 48, 26, 'regulatory', 'r/f0019077-r58-a11y.pdf'),
    ('chart', 5, 728, 'R73-1', 'Left turn lane control', None, None, 'regulatory', 'r/f0019109-r73-1-a11y.pdf'),
    ('chart', 5, 892, 'SR2', 'Rest area disclaimer', None, None, 'regulatory', 'sr/f0019385-sr2-a11y.pdf'),
    ('chart', 6, 47, 'SR22-1', 'Dumping prohibited', None, None, 'regulatory', 'sr/f0019387-sr22-1-a11y.pdf'),
    ('chart', 6, 78, 'SR23-1', 'No household garbage', None, None, 'regulatory', 'sr/f0019388-sr23-1-a11y.pdf'),
    ('chart', 9, 188, 'W73', 'Right (left) lane exits ahead', None, None, 'warning', 'w/f0019500-w73-a11y.pdf'),
    ('chart', 10, 457, 'G1-16', 'Destination, three directions with distances', None, None, 'guide', 'g/g1-16-a11y.pdf'),
    ('chart', 10, 433, 'G11-1', 'Bridge inventory marker', None, None, 'guide', 'g/f0018757-g11-1-a11y.pdf'),
    ('chart', 10, 514, 'G11-2', 'Overcrossing inventory marker', None, None, 'guide', 'g/f0018759-g11-2-a11y.pdf'),
    ('chart', 10, 437, 'G11-4.1', 'Bridge inventory marker with reflectors', None, None, 'guide', 'g/f0018761-g11-4-1-a11y.pdf'),
    ('chart', 10, 573, 'G11-5', 'Two-line bridge inventory marker with reflectors', None, None, 'guide', 'g/f0018764-g11-5-a11y.pdf'),
    ('chart', 10, 527, 'G11-6', 'Vertical postmile marker with reflectors', None, None, 'guide', 'g/f0018765-g11-6-a11y.pdf'),
    ('chart', 10, 529, 'G11-7', 'Vertical postmile marker', None, None, 'guide', 'g/f0018767-g11-7-a11y.pdf'),
    ('chart', 10, 572, 'G11-10', 'Environmentally sensitive area inventory marker', None, None, 'guide', 'g/f0018758-g11-10-a11y.pdf'),
    ('chart', 11, 343, 'G81-63', 'Vending machines', None, None, 'guide', 'g/f0018893-g81-63-a11y.pdf'),
    ('chart', 12, 875, 'G97A', 'Amtrak', None, None, 'guide', 'g/g97a-a11y.pdf'),
    ('chart', 12, 431, 'G200-82', 'Botanical management area symbol', None, None, 'guide', 'g/202405-g200-82ca-a11y.pdf'),
    ('chart', 12, 866, 'G200-82A', 'Botanical management area, word message', None, None, 'guide', 'g/f0018786-g200-82a-a11y.pdf'),
    ('chart', 13, 825, 'S1-1', 'State property', None, None, 'guide', 's/s1-1_ca-a11y.pdf'),
    ('chart', 13, 25, 'S2', 'Survey monument, do not disturb', None, None, 'guide', 's/f0019258-s2-a11y.pdf'),
    ('chart', 13, 20, 'S9', 'Fire hydrant with street name', None, None, 'guide', 's/f0019295-s9-a11y.pdf'),
    ('chart', 13, 8, 'S10', 'Fire hydrant with distance and arrow', None, None, 'guide', 's/f0019252-s10-a11y.pdf'),
    ('chart', 13, 235, 'S19', 'Opposite sex attendant for a disabled person', None, None, 'guide', 's/f0019257-s19-a11y.pdf'),
    ('chart', 13, 292, 'S26', 'Caution, rattlesnakes', None, None, 'guide', 's/f0019266-s26-a11y.pdf'),
    ('chart', 13, 225, 'S27', 'Caltrans construction field office', None, None, 'guide', 's/f0019267-s27-a11y.pdf'),
    ('chart', 13, 543, 'S28', 'Using recycled water', None, None, 'guide', 's/s28-a11y.pdf'),
    ('chart', 13, 31, 'S32A', 'Adopt-A-Highway symbol', None, None, 'guide', 's/s32a-ca-a11y.pdf'),
    ('chart', 13, 67, 'S32-1', 'Litter removal', None, None, 'guide', 's/s32-1-a11y.pdf'),
    ('chart', 13, 124, 'S32-2', 'Wildflower planting', None, None, 'guide', 's/s32-2-a11y.pdf'),
    ('chart', 13, 162, 'S32-3', 'Tree planting', None, None, 'guide', 's/s32-3-a11y.pdf'),
    ('chart', 13, 84, 'S32-4', 'Graffiti removal', None, None, 'guide', 's/s32-4-a11y.pdf'),
    ('chart', 13, 201, 'S32-5', 'Vegetation control', None, None, 'guide', 's/s32-5-a11y.pdf'),
    ('chart', 14, 18, 'S36', 'Watershed boundary', None, None, 'guide', 's/s36-a11y.pdf'),
    ('chart', 14, 20, 'S36A', 'Entering', None, None, 'guide', 's/f0019293-s36a-s36b-a11y.pdf'),
    ('chart', 14, 22, 'S36B', 'Leaving', None, None, 'guide', 's/f0019293-s36a-s36b-a11y.pdf'),
    ('chart', 14, 64, 'SG26', 'Caltrans facility entrance', None, None, 'guide', 'sg/f0019321-sg26-a11y.pdf'),
    ('2b', 92, 18, 'R70A', 'Trucks panel for overhead signs', 72, 30, 'regulatory', 'r/r70a-b-ca-a11y.pdf'),
    ('2b', 92, 20, 'R70B', 'OK panel for overhead signs', 72, 30, 'regulatory', 'r/r70a-b-ca-a11y.pdf'),
    ('chart', 9, 151, 'W46aP', 'Exempt 2W-5.1-C plaque', 15, 9, 'warning', 'w/f0019487-w46a-a11y.pdf'),
    ('chart', 12, 311, 'G96aP', 'Transit system name plaque, Trolley', None, None, 'guide', 'g/f0018942-g96a-a11y.pdf'),
]

def build(out):
    out.mkdir(parents=True,exist_ok=True)
    records=[]
    for ch,digest in HASHES.items():
        chapter=ch+'-1' if ch=='2e' else ch
        url=BASE+('signs/ca-sign-chart-2014-rev3-a11y.pdf' if ch=='chart'
                  else f'ca-mutcd/2026/2026-camutcd-2026-{chapter}-a11y.pdf')
        path=Path(ch+'.pdf')
        raw=path.read_bytes() if path.is_file() else urlopen(url,timeout=120).read()
        if sha256(raw).hexdigest()!=digest:
            raise ValueError('Check new artwork at '+url)
        with fitz.open(stream=raw,filetype='pdf') as pdf:
            last=None
            for section,num,index,short,name,width,height,category,spec in PANELS:
                if section!=ch:continue
                if num!=last:
                    page=pdf[num-1]
                    paths=page.get_drawings()
                    images=page.get_image_info()
                    text=page.get_text()
                    words=page.get_text('words')
                    separate=[(a[0],a[1],b[2],b[3],a[4]+b[4])
                              for a,b in zip(words,words[1:])
                              if b[4]=='(CA)' and abs(a[1]-b[1])<3]
                    words.extend(separate)
                    last=num
                code=short+'(CA)'
                if ch=='chart':
                    folio=num-1
                    figure=f'Sheet {folio}'
                    source='CA MUTCD 2014 Revision 3 Sign Charts, '+figure
                else:
                    folio=int(re.search(r'Page\s+(\d+)',text)[1])
                    figure=re.findall(r'Figure\s+(\S+)',text)[-1].rstrip('.')
                    source='CA MUTCD 2026, Figure '+figure
                rect=paths[index]['rect'] if index>=0 else fitz.Rect(images[-index-1]['bbox'])
                # The index adds P for two plaques whose linked specification and original chart omit it.
                caption={'G96aP(CA)':'G96A(CA)', 'W46aP(CA)':'W46A(CA)'}.get(code,code)
                if not any(w[4].strip('*')==caption and abs(w[0]+w[2]-rect.x0-rect.x1)<32
                           and -1<w[1]-rect.y1<13 for w in words):
                    raise ValueError('Missing caption: '+code)
                # The two pedestrian diagram footnotes start beyond these panel edges.
                if short=='R10-3e':rect.x1=165.0
                if short=='R10-3i':rect.x1=290.0
                pix=1300/max(rect.width,rect.height)
                clip=rect+(-.35,-.35,.35,.35) if index>=0 else rect
                pm=page.get_pixmap(matrix=fitz.Matrix(pix,pix),clip=clip)
                im=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
                im=im.crop(ImageChops.invert(im).getbbox())
                filename=re.sub(r'[^a-z0-9-]','',code.lower())+'.webp'
                im.save(out/filename,lossless=True,method=3)
                records.append(dict(code=code,name=name,width=width,height=height,category=category,
                    sourceUrl=url,source=source,sha256=digest,image=filename,page=folio,figure=figure,
                    pathIndex=index,pdfPage=num,sourceLabel=caption,aspect=round(im.width/im.height,6),specUrl=BASE+'signs/'+spec))
    if len({r['image'] for r in records})!=len(PANELS):
        raise ValueError('Duplicate sign')
    (out/'manifest.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n')

if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path('more'))
