"""Export the California C-series temporary traffic control panels, without dimension lines.

Run python extract_ca_ttc.py [output directory]. Input sheets are pulled from
Caltrans as needed, then content hashes guard the below figure coordinates.
These are scaled reference illustrations, not fabrication patterns.
"""
import hashlib
import json
from pathlib import Path
import sys
from urllib.request import urlopen

import pymupdf
from PIL import Image, ImageChops

BASE = 'https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/'
SHEETS = {
 '6g': ('218638e48e10e328bfc28bfc3565b335e8f00b1c500b4f07497487460271f374', 1258, 8, '6G-101(CA)'),
 '6h': ('f720440fe5885f23f076180e3c93980ca29a92029bfd2c17e3d0e4e070af460d', 1277, 17, '6H-1(CA)'),
 '6i': ('49b9058691965687b6c93f345dba938eeda68fbdbfb5404633239e7880dcab24', 1287, 5, '6I-1(CA)'),
 '6i-funding': ('49b9058691965687b6c93f345dba938eeda68fbdbfb5404633239e7880dcab24', 1288, 6, '6I-101(CA)'),
}
# Code, numbered outer panel path in PDF, caption, nominal panel sizes (inches).
# The July 1, 2026 withdrawal list supersedes C31A in the January manual.
# C28C is a handle and staff assembly, not a sign panel.
PANELS = {
 '6g': [
 ('C2',1,'Ramp closed',48,30),
 # The single-sign C40 sheet specifies the 72 x 36 rectangular face pictured
 # in Fig. 6G-101. Table 6G-1(CA) instead lists square panels for C40.
 ('C40',3,'Traffic fines doubled in construction zones',72,36),
 ],
 '6h': [
 ('C12',0,'Narrow lane',36,36),
 ('C19',14,'Ramp closed ahead',36,36),
 ('C20',24,'2 right lane closed ahead',36,36),
 ('C23',22,'Ramp work ahead',36,36),
 ('C23B',8,'Highway widening',None,18),
 ('C24',10,'Shoulder work ahead',30,30),
 ('C27',16,'Open trench',36,36),
 ('C30',18,'Lane closed',30,30),
 ('C30A',2,'Shoulder closed',30,30),
 ('C37',31,'Traffic control – Wait and follow pilot car',36,42),
 ('C40A',6,'Traffic fines doubled in work zones',36,36),
 ('C43',12,'Fresh concrete',36,36),
 ('C44',20,'Trucks entering exiting',36,36),
 ('C45',27,'Rumble strips',36,36),
 ('C46',29,'Uneven pavement',36,36),
 ('C46P',34,'Uneven pavement plaque',30,18),
 ],
 '6i': [
 ('C20A',3,'Left overlay',16,7),
 ('C20B',2,'Numeral overlay (2)',6,8),
 ('C38',0,'Use next exit',48,36),
 ],
 '6i-funding': [
 ('C48B',201,'Building California',48,30),
 ('C49A',399,'Clean California',48,30),
 ('C49D',663,'Clean California and Building California',48,30),
 ('C50C',743,'Federal-aid highway funds and Building California',48,30),
 ('C50D',785,'Federal-aid highway funds and Building California (alternate)',48,30),
 ('C51',934,'Local funds only',48,30),
 ],
}
SPEC = {
 "C2": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018717-c2-a11y.pdf",
 "C12": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018714-c12-a11y.pdf",
 "C19": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018716-c19-a11y.pdf",
 "C20": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018718-c20-a11y.pdf",
 "C20A": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018719-c20a-c20b-a11y.pdf",
 "C20B": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018719-c20a-c20b-a11y.pdf",
 "C23": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018720-c23-a11y.pdf",
 "C23B": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018721-c23b-a11y.pdf",
 "C24": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018722-c24-a11y.pdf",
 "C27": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018724-c27-a11y.pdf",
 "C30": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018727-c30-a11y.pdf",
 "C30A": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018728-c30a-a11y.pdf",
 "C37": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018730-c37-a11y.pdf",
 "C38": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018731-c38-a11y.pdf",
 "C40": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018732-c40-a11y.pdf",
 "C40A": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018733-c40a-a11y.pdf",
 "C43": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018734-c43-a11y.pdf",
 "C44": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018735-c44-a11y.pdf",
 "C45": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018736-c45-a11y.pdf",
 "C46": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018737-c46-a11y.pdf",
 "C46P": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/f0018738-c46p-a11y.pdf",
 "C48B": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/cfi/202506-c48b-ca-specification-a11y.pdf",
 "C49A": "https://dot.ca.gov/programs/safety-programs/pfi",
 "C49D": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/cfi/202506-c49d-ca-specification-a11y.pdf",
 "C50C": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/cfi/202506-c50c-ca-specification-a11y.pdf",
 "C50D": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/cfi/202506-c50d-ca-specification-a11y.pdf",
 "C51": "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/signs/c/c51-ca-a11y.pdf"
}


def build(out):
    out.mkdir(parents=True,exist_ok=True)
    records = []
    for key, panels in PANELS.items():
        digest, folio, pdf_page, figure = SHEETS[key]
        chapter = key.split('-')[0]
        url = BASE + f'ca-mutcd/2026/2026-camutcd-2026-{chapter}-a11y.pdf'
        path = Path(chapter + '.pdf')
        pdf = path.read_bytes() if path.exists() else urlopen(url,timeout=90).read()
        if hashlib.sha256(pdf).hexdigest() != digest:
            raise RuntimeError('Caltrans source changed. Check artwork first. '+url)
        with pymupdf.open(stream=pdf,filetype='pdf') as doc:
            page = doc[pdf_page-1]
            paths = page.get_drawings()
            labels = page.get_text('words')
            for code, idx, name, w, h in panels:
                rec = code + '(CA)'
                rect = paths[idx]['rect']
                # Exact label and proximity check to prevent adjacent-panel mixups.
                if not any(word[4] == rec and abs((word[0]+word[2]-rect.x0-rect.x1)/2)<5 and
                           -1 < word[1]-rect.y1 < 13 for word in labels):
                    raise ValueError('Recheck figure caption: '+rec)
                clip = rect + (-.5,-.5,.5,.5)
                scale = (1800 if key=='6i-funding' else 1200)/max(rect.width,rect.height)
                pm = page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),clip=clip,alpha=False)
                im = Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
                im = im.crop(ImageChops.invert(im).getbbox())
                filename = code.lower()+'ca.webp'
                im.save(out/filename,lossless=True,method=4)
                row = dict(code=rec,name=name,width=w,height=h,sourceUrl=url,sha256=digest,
                           image=filename,source='CA MUTCD 2026, Figure '+figure,figure=figure,
                           pdfPage=pdf_page,page=folio,pathIndex=idx,specUrl=SPEC[code],
                           aspect=round(im.width/im.height,5),table=chapter.upper()+'-1(CA)')
                if code=='C23B':
                    row.update(aliases=['C23BP(CA)'],sizeNote='Variable width, 18 or 24 inches high')
                if code=='C40':
                    row.update(sizeNote='72 × 36 inches per the Caltrans C40 specification. Table 6G-1(CA) lists conflicting square sizes.')
                records.append(row)
    (out/'manifest.json').write_text(json.dumps(records,indent=2,ensure_ascii=False)+'\n')


if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path('ready'))
