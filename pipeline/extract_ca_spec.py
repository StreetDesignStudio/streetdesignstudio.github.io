"""Extract exact sign faces from Caltrans vector specification pages.

Run python extract_ca_spec.py [output]. Requires PyMuPDF, pypdf and Pillow.
The reviewed path indices are numbers of PDF path paint operators, counted
from 0. Removing dimension callouts at the operator level preserves embedded
lettering and paths even where annotation crosses artwork.
"""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from urllib.request import urlopen

from PIL import Image
import pymupdf as fitz
from pypdf import PdfReader

BASE='https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/'
SPECS={
 'R94LT':('r/r94-lt-a11y.pdf','8608d35dc93bf8531e0ee53f8db37f22f14c8120891fd5c80868c4f46e88f925',
          'Left turn HOV 2+ lane control',60,42,43,272,
          [(42,45),(47,60),(61,71),(74,78),(96,107)]),
 'R94RT':('r/r94-rt-a11y.pdf','3972b7a552808a3f20fdb1681e2ee70ab2fbdbe7609eea9aa4efd4585c21aea0',
          'Right turn HOV 2+ lane control',60,42,3,247,[(2,5),(8,12),(21,55)]),
 'G9-1':('g/g9-1-a11y.pdf','cbc77956f61234b1282432797a86393e39e5d8f2a9784db2c9539d52dabbe4cd',
         'Population or elevation overlay, seven numerals',30,6,1,657,[]),
}


def build(out):
    out.mkdir(exist_ok=True,parents=True)
    rows=[]
    for short,(file,digest,name,w,h,idx,count,intervals) in SPECS.items():
        url=BASE+file
        src=Path('spec')/(short+'.pdf')
        data=src.read_bytes() if src.is_file() else urlopen(url,timeout=90).read()
        if sha256(data).hexdigest()!=digest:
            raise ValueError('Check updated specification for '+short)
        code=short+'(CA)'
        overlay=short=='G9-1'
        pdf=fitz.open(stream=data,filetype='pdf')
        page=pdf[0]
        rect=page.get_drawings()[idx]['rect']
        if abs(rect.width/rect.height-w/h)>.001: raise ValueError(code)
        stream=PdfReader(BytesIO(data)).pages[0].get_contents()
        operations=[]
        labels=[]
        paint=0
        for args,op in stream.operations:
            if op in (b'TJ',b'Tj'):
                label=''.join(v for v in args[0] if isinstance(v,str)) if op==b'TJ' else str(args[0])
                if not (paint==1 and label!="B" if overlay else label=='HOV  2+'): continue
                labels.append(label)
            if op in (b'S',b'f',b'f*'):
                if not any(lo<=paint<hi for lo,hi in intervals):args,op=[],b'n'
                paint+=1
            operations.append((args,op))
        if paint!=count or ''.join(labels)!=('0,000,000' if overlay else 'HOV  2+'):
            raise ValueError('Recheck labels and dimensions on '+code)
        stream.operations=operations
        raw=stream.get_data()
        if overlay:
            # The source diagram shows gray variable numerals. Apply the
            # sheet's published white-on-green scheme for the sign legend.
            raw=b'q 0 .42 .33 rg 0 0 612 792 re f Q\n'+raw.replace(b'0.659 0.651 0.651 sc',b'1 1 1 rg')
        xref=page.get_contents()[0]
        pdf.update_stream(xref,raw)
        page.set_contents(xref)
        visible=''.join(chr(c[0]) for t in page.get_texttrace() for c in t['chars'])
        if visible!=('0,000,000' if overlay else 'HOV  2+'):
            raise ValueError('Unexpected text in '+short)
        scale=1620/rect.width
        pm=page.get_pixmap(matrix=fitz.Matrix(scale,scale),clip=rect)
        image=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
        filename=short.lower()+'ca.webp'
        image.save(out/filename,lossless=True,method=3)
        source='Caltrans sign specification '+code
        rows.append(dict(code=code,sourceLabel=code,name=name,width=w,height=h,
                         category='guide' if overlay else 'regulatory',source=source,sha256=digest,
                         sourceUrl=url,specUrl=url,image=filename,pdfPage=1,page=1,
                         figure=short,pathIndex=idx,aspect=round(image.width/image.height,6)))
    (out/'manifest.json').write_text(json.dumps(rows,indent=2)+'\n')


if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path('exact'))
