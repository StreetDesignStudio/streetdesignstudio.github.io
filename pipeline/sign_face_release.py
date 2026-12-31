"""Full-scale sheets and issued sign bindings. All non-graphical data stay external."""
import base64
import collections
import json
import io
import math
from PIL import Image
import os
from pathlib import Path
import re
import shutil
import sys
import zipfile
from sign_faces import draw, encode, ROOT, FONT, sha
from sign_face_check import inspect

OUT = ROOT/'public/downloads/sign-faces'
WA = 'https://wsdot.wa.gov/publications/manuals/fulltext/M55-05/SeriesW.pdf'
TX = 'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section'
FHWA = json.loads((ROOT/'public/js/fhwa-sign-releases.json').read_text())


def bindings(m):
    code = m['code']
    if code.startswith('OM'):
        yield ['AZ','ADOT',code,m['size'],m['source'],m['page'],m['drawingDate'],0]
        if code=='OM2-2aV':
            yield ['AZ','ADOT','OM2-2aH','24x6',m['source'],1,m['drawingDate'],90]
        return
    base = code.removesuffix('L').removesuffix('R')
    release = re.search(r'Release_(\d)',m['source'])[1]
    pages = FHWA['destinations'][release]
    key = next((k for k in [code,base] if k in pages),None)
    source,page = (FHWA['releases'][release],pages[key][0]) if key else (m['source'],1)
    dates = [a[3] for series in FHWA['tables'] for a in series if a[0] in [base,code] and a[4].startswith(release)]
    yield ['FHWA','FHWA',code,m['size'],source,page,dates[0] if dates else 'SHS 2024 · Release '+release,0]
    # Washington 11/25 specifies SHS symbol details. The 36 and 48 inch
    # plates have B/C/E = .625/.875/2.25 and .75/1.25/3 respectively.
    # Exclude W2-5 (symbol height rounding) and the nonstandard oblique variant.
    if base in ['W2-1','W2-2','W2-3','W2-4'] and m['size'] in ['36x36','48x48']:
        yield ['WA','WSDOT',code,m['size'],WA,13+int(base[-1]),'2025-11',0]
    # Texas Section 1 p.1-1 A–G including 40% spacing reduction. Section 2
    # pp.2-20/21/23. W2-4 18 inch has a different measured stem extent.
    if code=='R1-1':
        yield ['TX','TxDOT',code,m['size'],TX+'1.pdf',28,'2026-09',0]
    if base in ['W2-1','W2-2','W2-4'] and (base,m['size'])!=('W2-4','18x18'):
        yield ['TX','TxDOT',code,m['size'],TX+'2.pdf',33+int(base[-1]),'2026-09',0]


def catalog():
    rows = json.loads(Path('results.json').read_text()) + json.loads(Path('adot.json').read_text())
    assert len(set(m['face'] for m in rows)) == len(rows)
    assert len(set(m['file'].lower() for m in rows)) == len(rows)
    for m in rows:
        m['bindings'] = list(bindings(m))
        assert m.get('over64Pct',0) < .1
    return rows


def masters(source,rows):
    sheets = {}
    for area in ('AZ','TX','WA','FHWA'):
        members = [m for m in rows if any(b[0]==area for b in m['bindings'])]
        columns = math.ceil(math.sqrt(len(members)))
        height = math.ceil(len(members)/columns)
        cells, placements = [],[]
        pitch = 104 if area=='AZ' else 76
        expected = collections.Counter()
        for n,m in enumerate(sorted(members,key=lambda a:a['file'])):
            x = (n%columns-(columns-1)/2)*pitch
            y = ((height-1)/2-n//columns)*pitch
            counts,fills,_,_ = inspect(Path(m['file']).stem)
            assert max(map(abs,m['extents'])) < pitch/2 and counts == m['entities']
            expected.update(counts)
            cells.append((m,fills,x,y))
            placements.append([m['file'],x,y])
        file=area+'-sheet'
        print(file,len(cells),flush=True)
        draw(file,cells)
        sheets[file]=dict(file=file+'.dwg',area=area,placements=placements,entities=expected)
    encode(source,list(sheets))
    for k,m in sheets.items():
        counts,contours,texts,spaces=inspect(k)
        assert counts==m['entities']
        data=Path(m['file']).read_bytes()
        m.update(bytes=len(data),sha256=sha(data),spaces=spaces)
    Path('masters.json').write_text(json.dumps(list(sheets.values())))


def publish(rows):
    OUT.mkdir(exist_ok=True,parents=True)
    sheets=json.loads(Path('masters.json').read_text())
    for m in [*rows,*sheets]:
        assert sha(Path(m['file']).read_bytes()) == m['sha256']
        shutil.copyfile(m['file'],OUT/m['file'])
    shutil.copyfile(FONT,OUT/FONT)
    font=dict(file=FONT,sha256=sha(Path(FONT).read_bytes()),bytes=Path(FONT).stat().st_size,
              scope='STOP only. FHWA Series C, 40% spacing reduction. Install before opening any STOP drawing.',
              source='https://mutcd.fhwa.dot.gov/resources/interim_approval/ia5rptcongress/ch5.htm#fn24')
    info=dict(units='inches',base=[0,0,0],nativeVerified=False,
        review='ACadSharp write/read and separate LibreDWG decode. Check native insertion, save, reopen, plot and measured overlay before design use. Each master uses direct geometry with placement coordinates in this manifest.',
        comparison='SHS at 10 pixels per inch. over64Pct measures pixels differing by more than 64 in any RGB channel. trimDeltaIn compares media box to contour extrema, including page margins. ADOT stripe maskDifferencePct compares the printed pattern with the nominal dimensions. No native plots.',
        exceptions='Media margins on S1-1 and W6-5 at 30 in. W24-1L at 36 in and S1-1 centered on artwork. STOP requires supplied font. Verify material colors with the issuer.',
        rights='MUTCD 1D.06 and 17 USC 105 for public federal sign designs. No Interstate, 511, Scenic Byway or agency logos. SDS panels built from numerical ADOT dimensions. No state PDF, sign software or state CAD file included.',
        font=font,bindingFields=['area','issuer','code','size','source','page','drawingDate','rotation'],
        faces=rows,sheets=sheets)
    (OUT/'manifest.json').write_text(json.dumps(info,ensure_ascii=False,indent=2)+'\n')
    with zipfile.ZipFile(OUT/'sign-faces.zip','w',compression=zipfile.ZIP_DEFLATED) as z:
        for name in [FONT,'manifest.json',*(m['file'] for m in [*rows,*sheets])]:
            z.write(OUT/name,name)
    # Previews are rendered from independently decoded DWGs, never source thumbnails.
    for m in rows:
        image = Image.open(Path(m['file']).with_suffix('.png'))
        image.thumbnail((112,112),Image.Resampling.LANCZOS)
        out=io.BytesIO()
        image.quantize(32,dither=Image.Dither.NONE).save(out,format='PNG',optimize=True)
        m['preview']=base64.b64encode(out.getvalue()).decode()
    (ROOT/'public/js/sign-faces.json').write_text(json.dumps(info,ensure_ascii=False,separators=(',',':'))+'\n')


if __name__=='__main__':
    work=Path(sys.argv[1]).resolve()
    os.chdir(work/'production')
    rows=catalog()
    if '--publish' not in sys.argv:
        masters(work,rows)
    publish(rows)
