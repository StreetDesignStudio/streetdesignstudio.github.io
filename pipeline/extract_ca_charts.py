"""Re-extract sign panels from the 2026 CA MUTCD chapter PDFs, including the original type.

Input: SDS checkout data/signs/signs.json, baseline chart gap rows. An individual chapter is
downloaded once and the matching folio, label and outermost sign shape pin each exact crop.
"""
import re,json,hashlib
from pathlib import Path
from collections import defaultdict
from urllib.request import urlopen
import pymupdf
from PIL import Image,ImageChops

CHAPTER='https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/ca-mutcd/2026/2026-camutcd-2026-'
def extract(repo, cards, out, cache):
    data={r['code']:r for r in json.loads((repo/'data/signs/signs.json').read_text())}
    tasks=defaultdict(lambda:defaultdict(list))
    for card in cards:
        if '/ca/' not in card['image'] or card['code']=='R61(CA)':continue
        r=data[card['code']];ch=r['source'].split('Figure ')[1].split('-')[0].lower()
        tasks[ch][r['pdf_page']].append(r)
    rows=[]
    out.mkdir(parents=True,exist_ok=True);cache.mkdir(parents=True,exist_ok=True)
    for ch,folios in tasks.items():
        url=CHAPTER+ch+('-1' if ch in ['1a','2e'] else '')+'-a11y.pdf'
        release=cache/(ch+'.pdf')
        if not release.is_file():release.write_bytes(urlopen(url,timeout=75).read())
        digest=hashlib.sha256(release.read_bytes()).hexdigest()
        with pymupdf.open(release) as doc:
            start=int(re.search(r'Page\s+(\d+)',doc[0].get_text())[1])
            for folio,signs in folios.items():
                page=doc[folio-start]; shapes=page.get_drawings()
                words=page.get_text('words')
                for r in signs:
                    code=r['code']
                    candidates=[]
                    for x,y,x1,y1,word,*_ in words:
                        if word.upper()!=code.upper():continue
                        for i,shape in enumerate(shapes):
                            rect=shape['rect'];center=abs(x+x1-rect.x0-rect.x1)/2
                            if center>max(7,rect.width*.15) or not -1<y-rect.y1<20 or min(rect.width,rect.height)<8:continue
                            candidates.append((rect.get_area(),i,rect))
                    if not candidates:
                        print('Missing',code);continue
                    _,idx,rect=max(candidates)
                    # The signed assembly includes an adjoining extension tab or a second panel.
                    if code.startswith(('G83-','G85-','G88-')) or code in {'G86-15(CA)','R32B(CA)'}:
                        rect=pymupdf.Rect(rect)
                        for d in shapes:
                            extension=d['rect']
                            if (extension.x0>=rect.x0-1 and extension.x1<=rect.x1+1
                                  and extension.width>rect.width*.2 and extension.height>2
                                  and extension.intersects(rect+(0,-1,0,1))):
                                rect.include_rect(extension)
                    clip=rect+(-.5,-.5,.5,.5)
                    scale=(1600 if rect.width>100 else 1050)/max(rect.width,rect.height)
                    pm=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),clip=clip,alpha=False)
                    im=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
                    im=im.crop(ImageChops.invert(im).getbbox())
                    aspect=im.width/im.height
                    if abs(aspect/r['aspect']-1)>.075:print('Check',code,round(aspect,3),r['aspect'],idx,rect)
                    name=r['slug']+'.png';im.save(out/name,compress_level=3)
                    rows.append(dict(code=code,name=r['name'],source=r['source'],image=name,
                                     sourceUrl=url,sha256=digest,pdfPage=folio-start+1,page=folio,pathIndex=idx))
    (out/'manifest.json').write_text(json.dumps(rows,indent=2,ensure_ascii=False)+'\n')
if __name__=='__main__':
    import sys
    extract(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()),Path('ca'),Path('raw'))
