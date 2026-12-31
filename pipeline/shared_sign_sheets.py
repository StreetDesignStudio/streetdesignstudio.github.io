"""Resolve DDOT's express SHS incorporation in the 2023 manual, section 44.13.
Use the same drawings as the SHS release. Re-run after sign_issued.py.
"""
from collections import Counter
import json, os, sys, zipfile, shutil, math
from pathlib import Path
import fitz
from sign_faces import ROOT, draw, encode, sha
from sign_face_check import inspect

DDOT='https://ddotwiki.atlassian.net/wiki/rest/api/content/2069271070/child/attachment/'
DESIGN=DDOT+'att2316501005/download'
MEMO=DDOT+'att2316140567/download'
TABLE='https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/part2b.pdf'
SOURCES=[
    (DESIGN,'ddot-11.pdf','37a4095d28d60c98f7fa545105dc6358cd07ebd3ee21a5e51c4faacea2c9c424'),
    (MEMO,'ddot-13.pdf','562e9e269007fee1ada262e7c03201e65218a20a50553d948e8e056d4fb1a154'),
    (TABLE,'mutcd-b.pdf','4ab3d01da7927d38322437a67821f333ec8e15f25259726fd9afed6861bfec15')]
SIZES=['30x30','36x36','48x48']
PACK=ROOT/'public/downloads/sign-faces'
INDEX=ROOT/'public/js/sign-faces.json'


def source_checks(root):
    def page(file,number):
        with fitz.open(root/file) as pdf:return ' '.join(pdf[number-1].get_text().split())
    for url,name,digest in SOURCES:
        assert sha((root/name).read_bytes())==digest, url
    intro=page('ddot-11.pdf',618)
    stop=page('ddot-11.pdf',619)
    assert 'Standard Highway Signs manual' in intro and 'minimum of 36 inches' in intro
    assert 'Stop signs must be a minimum of 30 inches tall.' in stop
    assert 'Metrobus Zone' in stop and 'WMATA' in stop
    assert 'now in effect' in page('ddot-13.pdf',1)
    assert 'R1-1 2B.04 30 x 30 36 x 36 36 x 36' in page('mutcd-b.pdf',4)


def build(root):
    source_checks(root)
    os.chdir(root/'production')
    data=json.loads(INDEX.read_text())
    cells=[]
    totals=Counter()
    for size,x in zip(SIZES,[-60,0,60],strict=True):
        m,=[r for r in data['faces']if r['code']=='R1-1' and r['size']==size]
        assert m['bindings'][0][0]=='FHWA' and m['cap']*3==int(size[:2])
        assert m['plate']==f'R01-01 Stop/R01-01 Stop {size}.pdf'
        assert sha(Path(m['file']).read_bytes())==sha((PACK/m['file']).read_bytes())==m['sha256']
        counts,fills,texts,_=inspect(Path(m['file']).stem)
        assert texts==[(0,0,m['cap'])] and counts==m['entities']
        assert m['trimDeltaIn']<.001 and m['over64Pct']<.1
        totals.update(counts)
        cells.append((m,fills,x,0))
    draw('DC-sheet',cells)
    encode(root,['DC-sheet'])
    counts,paths,texts,spaces=inspect('DC-sheet')
    assert counts==totals and texts==[(x,y,r['cap']) for r,_,x,y in cells]
    for m,fills,x,y in cells:
        for color,rings in fills:
            actual,loops=paths.pop(0)
            assert actual==color
            for a,b in zip(rings,loops,strict=True):
                assert all(math.dist((u+x,v+y),pt)<1e-6 for (u,v),pt in zip(a,b,strict=True))
    assert not paths
    cad=Path('DC-sheet.dwg').read_bytes()
    rec=dict(area='DC',file='DC-sheet.dwg',placements=[[m['file'],x,y]for m,_,x,y in cells],
             entities=counts,bytes=len(cad),sha256=sha(cad),spaces=spaces)
    Path('DC-sheet.json').write_text(json.dumps(rec))
    print(rec)



# CDOT publishes its warning-sign source as the SHS 2004 book, alongside
# the 2012 supplement and separate 2026 Colorado-specific plates. Compare
# *only* the shared W2-1 / W2-2 family. This is not a state exception.
CO_INDEX='https://www.codot.gov/safety/traffic-safety/design/signing-and-markings'
CO_RULE='https://www.codot.gov/about/transportation-commission/documents-and-resolutions/commission-materials/2025-supporting-documents/12_december_2025/december-2025-approved-resolutions/tc_res_20251203_mutcd-and-colorado-state-supplement-11th-edition-dec-2025.pdf'
CO_SIGNS='https://www.codot.gov/safety/traffic-safety/assets/documents/mutcd/colorado-standard-highway-signs'
WARNING='https://mutcd.fhwa.dot.gov/SHSe/Warning.pdf'
W_TABLE='https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/part2c.pdf'
CO_SOURCES=[
    (CO_RULE,'cores.pdf','e2979c4dff128cd9d75ff832eb6bcabf537e86c551d720212b50cdf7ef2eec56'),
    (CO_SIGNS,'co.pdf','7c32cc2d2138391fd91dfae41e3908edffeec895156adfae9bc23b0fc1268ba9'),
    (WARNING,'shs2004w.pdf','104fb0ea2dc76749f86708ef6a14709aad8336fb8ea6798340781995552fbe64'),
    ('https://mutcd.fhwa.dot.gov/SHSe/shs_2004_2012_sup.pdf','shs2012.pdf','6a1bc63b2df1535c35b110f68546eaab285da5473d5c971c7826424712504550'),
    (W_TABLE,'mutcd-c.pdf','2079c5bff4feda915c0ef54445ad0173e532d1cb1207ef98e8307f5c9f5027de')]
# SHS pp 2-14/15. A maps to B (inset), C (border), D, E, F (corner radius).
W_SIZES={24:(.375,.625,8,4,1.5),30:(.5,.75,10,5,1.875),
         36:(.625,.875,12,6,2.25),48:(.75,1.25,16,8,3)}
W_CODES={'W2-1':14,'W2-2R':15,'W2-2L':15}


def colorado(root):
    import re
    from shapely.geometry import Polygon, box
    from shapely.affinity import rotate
    from shapely.ops import unary_union
    for url,name,digest in CO_SOURCES:
        assert sha((root/name).read_bytes())==digest,url
    assert WARNING in (root/'cosigning.htm').read_text()
    with fitz.open(root/'co.pdf')as doc:
        assert len(doc)==93
        assert not any(re.search(r'\bW2-[12](?:[LR])?(?:_CO)?\b',p.get_text())for p in doc)
    with fitz.open(root/'shs2012.pdf')as doc:
        assert not any(re.search(r'\bW2-[12](?:[LR])?\b',p.get_text())for p in doc)
    with fitz.open(root/'mutcd-c.pdf')as doc:
        assert 'W2-1,2,3,3a' in doc[3].get_text()
    with fitz.open(root/'shs2004w.pdf')as doc:
        for code,n in W_CODES.items():
            assert code in doc[n-1].get_text()
    os.chdir(root/'production')
    data=json.loads(INDEX.read_text())
    cells=[]
    totals=Counter()
    for i,c in enumerate(W_CODES):
        for j,(w,(b,t,d,e,r)) in enumerate(W_SIZES.items()):
            m,=[a for a in data['faces']if a['code']==c and a['size']==f'{w}x{w}']
            assert m['bindings'][0][0]=='FHWA' and not m['cap']
            assert sha(Path(m['file']).read_bytes())==sha((PACK/m['file']).read_bytes())==m['sha256']
            counts,fills,texts,_=inspect(Path(m['file']).stem)
            assert not texts and counts==m['entities']
            assert [a for a,_ in fills]==['ffd046','231f20','231f20','ffd046','231f20','231f20']
            polys=[Polygon(paths[0],paths[1:])for _,paths in fills]
            # Check the complete face/perimeter and both edges of the border.
            for idx,offset in [(0,0),(2,b),(3,b+t)]:
                h=w/2-r
                frame=box(-h,-h,h,h).buffer(r-offset,resolution=96)
                err=frame.hausdorff_distance(rotate(polys[idx],45,origin=(0,0)))
                assert err<.01,(m['file'],idx,err)
            limit=d+e/2
            if c=='W2-1':
                bars=[box(-limit,-e/2,limit,e/2),box(-e/2,-limit,e/2,limit)]
            elif c=='W2-2L':
                bars=[box(-d,-e/2,0,e/2),box(0,-limit,e,limit)]
            else:
                bars=[box(0,-e/2,d,e/2),box(-e,-limit,0,limit)]
            err=unary_union(polys[4:]).hausdorff_distance(unary_union(bars))
            assert err<.001,(m['file'],err)
            cells.append((m,fills,(j-1.5)*76,(1-i)*76))
            totals.update(counts)
    draw('CO-sheet',cells)
    encode(root,['CO-sheet'])
    counts,paths,texts,spaces=inspect('CO-sheet')
    assert counts==totals and not texts and spaces==2
    for _,fills,x,y in cells:
        for color,rings in fills:
            actual,loops=paths.pop(0)
            assert actual==color
            for a,b in zip(rings,loops,strict=True):
                assert all(math.dist((u+x,v+y),pt)<1e-6 for (u,v),pt in zip(a,b,strict=True))
    assert not paths
    cad=Path('CO-sheet.dwg').read_bytes()
    rec=dict(area='CO',file='CO-sheet.dwg',placements=[[m['file'],x,y]for m,_,x,y in cells],
             entities=counts,bytes=len(cad),sha256=sha(cad),spaces=spaces)
    Path('CO-sheet.json').write_text(json.dumps(rec))
    print(rec)

def publish(root):
    data=json.loads(INDEX.read_text())
    data['sheets']=[s for s in data['sheets'] if s['area'] not in ['DC','CO']]
    data['sharedStandards']={
        'DC':dict(title='DDOT manual §44.13 · SHS design',scope='30 inch minimum. Expressway and construction signs require at least 36 inches. Use Diamond Grade sheeting. Confirm sign use and placement with DDOT.',
                  applied='2023-12-14',basis=DESIGN+'#page=618',memo=MEMO,table=TABLE+'#page=4',sources=SOURCES),
        'CO':dict(title='CDOT index · shared FHWA drawings',scope='Shared SHS warning designs linked by CDOT. Check Colorado exceptions and use limits before installation. No Colorado-only artwork is assigned here.',
                  applied='2026-01-18',basis=CO_INDEX,memo=CO_RULE,table=W_TABLE+'#page=4',supplement=CO_SIGNS,sources=CO_SOURCES)}
    for row in data['faces']:
        # Never replace existing jurisdiction-specific art.
        code,size=row['code'],row['size']
        row['bindings']=[b for b in row['bindings'] if not (b[0]=='DC' and b[4]==DESIGN or b[0]=='CO' and b[4]==WARNING)]
        if row['bindings'][0][0]!='FHWA':continue
        if code=='R1-1' and size in SIZES:
            row['bindings'].append(['DC','DDOT',code,size,DESIGN,619,'2023-12',0])
        if code in W_CODES and size in {f'{w}x{w}' for w in W_SIZES}:
            row['bindings'].append(['CO','FHWA via CDOT',code,size,WARNING,W_CODES[code],'SHS 2004',0])
    for area in ['CO','DC']:
        meta=json.loads((root/'production'/(area+'-sheet.json')).read_text())
        assert {r['file'] for r in data['faces'] if any(b[0]==area for b in r['bindings'])}=={f for f,_,_ in meta['placements']}
        src=root/'production'/meta['file']
        assert sha(src.read_bytes())==meta['sha256']
        shutil.copyfile(src,PACK/src.name)
        data['sheets'].append(meta)
    INDEX.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n')
    for row in data['faces']:del row['preview']
    (PACK/'manifest.json').write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
    with zipfile.ZipFile(PACK/'sign-faces.zip','w')as archive:
        for name in [data['font']['file'],data['issuerFonts']['file'],'manifest.json',*(r['file'] for r in data['faces']+data['sheets'])]:
            archive.writestr(zipfile.ZipInfo(name),(PACK/name).read_bytes(),compress_type=zipfile.ZIP_DEFLATED)


if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    build(root)
    colorado(root)
    publish(root)
