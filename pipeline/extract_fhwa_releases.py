"""Render matched FHWA vector files for the Release 5 and 6 index.

python extract_fhwa_releases.py [catalog] [mutcd-svg checkout] [output]
Use the pinned raw SVG mirror, whose flattening script copies one issued
Illustrator SVG per designation without modifying the file.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

from PIL import Image
from lxml import etree
import ctypes as ct

SHA = 'e471f83eb6ec5cc00a78ff96d94f2194926ed71c'
MIRROR = 'https://raw.githubusercontent.com/whizy76/mutcd-svg/'+SHA+'/svg/'
AGENCY = 'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/'
def render(data):
    rsvg=ct.CDLL('librsvg-2.so.2')
    handle=rsvg.rsvg_handle_new_from_data
    handle.argtypes=[ct.c_char_p,ct.c_size_t,ct.c_void_p]
    handle.restype=ct.c_void_p
    svg=ct.c_void_p(handle(data,len(data),None))
    if not svg: raise ValueError("Invalid SVG")
    get=rsvg.rsvg_handle_get_pixbuf
    get.restype=ct.c_void_p
    buf=ct.c_void_p(get(svg))
    if not buf: raise ValueError('Missing SVG pixel buffer')
    w,h=rsvg.gdk_pixbuf_get_width(buf),rsvg.gdk_pixbuf_get_height(buf)
    stride=rsvg.gdk_pixbuf_get_rowstride(buf)
    ptr=rsvg.gdk_pixbuf_get_pixels
    ptr.restype=ct.c_void_p
    data=ct.string_at(ptr(buf),stride*h)
    img=Image.frombytes('RGBA',(w,h),data,'raw','RGBA',stride)
    canvas=Image.new('RGB',(w,h),'white')
    canvas.paste(img,mask=img.getchannel('A'))
    rsvg.g_object_unref(buf)
    rsvg.g_object_unref(svg)
    return canvas


def normalized(value):
    return re.sub('[0-9]+',lambda m:str(int(m[0])),value.upper())

# Three missing/empty public SVG members have an exact, labeled federal
# example printed in California MUTCD Figures 2I-3 and 2D-14.
FIGURES = {
    'D9-18a': ('2i','2I-3',23,33,'63dfb9831e043a8d300afb8611c5dee42bbd6583e4270a0a8ba3e6d26f94a3c9'),
    'D9-18c': ('2i','2I-3',23,156,'63dfb9831e043a8d300afb8611c5dee42bbd6583e4270a0a8ba3e6d26f94a3c9'),
    'D3-1': ('2d','2D-14',69,1,'06b06e7d4854f4a4d0e5d78d3ebbe229e2f073d055ee4de14cc565e3e7567071')
}


def from_figure(t,out):
    from urllib.request import urlopen
    import pymupdf
    code=t['code']
    chapter,fig,pno,idx,digest=FIGURES[code]
    url='https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/ca-mutcd/2026/2026-camutcd-2026-'+chapter+'-a11y.pdf'
    source=Path(chapter+'.pdf')
    pdf=source.read_bytes() if source.is_file() else urlopen(url,timeout=90).read()
    if sha256(pdf).hexdigest()!=digest:raise ValueError('Check new source version for '+code)
    with pymupdf.open(stream=pdf,filetype='pdf') as doc:
        page=doc[pno-1]
        rect=page.get_drawings()[idx]['rect']
        if not any(w[4]==code and abs(w[0]+w[2]-rect.x0-rect.x1)<5 and 0<w[1]-rect.y1<7 for w in page.get_text('words')):
            raise ValueError('Check sign identity for '+code)
        ratio=1300/rect.width
        pm=page.get_pixmap(matrix=pymupdf.Matrix(ratio,ratio),clip=rect,alpha=False)
        im=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
        filename=code.lower()+'.webp'
        im.save(out/filename,lossless=True,method=2)
        return dict(code=code,name=t['name'],image=filename,width=None,height=None,
                    sourceUrl=url,sha256=digest,source='CA MUTCD 2026, Figure '+fig,figure=fig,
                    pdfPage=pno,pathIndex=idx,aspect=round(rect.width/rect.height,6),
                    pages=t['pages'],specUrl=AGENCY+'pdf/'+t['file']+'#page='+str(t['pages'][0]),
                    sizeNote='Illustrated example; see the issued size tables for application.')


def source_metadata(root,code):
    """Match the embedded Illustrator source title, including actual hand.
    PDF-to-SVG drawing scales vary. Only the source size label may supply inches.
    The PGF metadata is read as bytes, never interpreted as PostScript.
    """
    from base64 import b64decode
    import zlib
    import zstandard
    compressed=b64decode(root.xpath('//*[local-name()="aipgf"]')[0].text)
    if compressed.startswith(b'\x28\xb5'):
        metadata=zstandard.ZstdDecompressor().decompress(compressed,max_output_size=30000000)
    else:
        metadata=zlib.decompress(compressed)
    title=re.search(rb'%%Title: \((.+?)\)\r',metadata)[1].decode('latin1').replace('\\','')
    prefix=normalized(code)
    identity=normalized(title.split(' ')[0])
    if identity not in {prefix,prefix+'L',prefix+'R'}:
        raise ValueError('Embedded title disagrees with sign '+code+' '+title)
    w,h=re.search(r'\b(VAR|\d+)[xX](VAR|\d+)\b',title).groups()
    return {'sourceTitle':title, 'hand':identity[len(prefix):],
            'width':int(w) if w.isdigit() else None, 'height':int(h) if h.isdigit() else None}


def build(catalog, mirror, out):
    if subprocess.check_output(['git','-C',str(mirror),'rev-parse','HEAD'],text=True).strip()!=SHA:
        raise RuntimeError('Check out the pinned vector archive revision first.')
    files={normalized(p.stem):p for p in (mirror/'svg').glob('*.svg')}
    records=[]
    out.mkdir(exist_ok=True,parents=True)
    for t in json.loads(catalog.read_text()):
        code=t['code']
        if code in FIGURES:
            records.append(from_figure(t,out))
            continue
        p=files[normalized(code)]
        source=p.read_bytes()
        root=etree.fromstring(source)
        metadata=source_metadata(root,code)
        for elem in root.xpath('//*[local-name()="metadata" or local-name()="text"]'):
            # Reviewed labels in these files are mounting-hole instructions
            # or dimension values. All on-panel lettering is outlined.
            elem.getparent().remove(elem)
        if root.xpath('//*[local-name()="script" or local-name()="image" or local-name()="foreignObject"]'):
            raise ValueError(code)
        if any(not s.startswith('#') for s in root.xpath('//@*[local-name()="href"]')):
            raise ValueError(code)
        _,_,w,h=map(float,root.attrib['viewBox'].split())
        ratio=1300/max(w,h)
        ww,hh=round(w*ratio),round(h*ratio)
        root.attrib.update({'width':str(ww),'height':str(hh)})
        im=render(etree.tostring(root))
        filename=code.lower()+'.webp'
        im.save(out/filename,lossless=True,method=2)
        row=dict(code=code,name=t['name'],image=filename,**metadata,
                 sourceUrl=MIRROR+p.name,sha256=sha256(source).hexdigest(),
                 source='FHWA SHS 2024, release '+str(t['release'])+' (SVG mirror)',
                 aspect=round(w/h,6),pages=t['pages'],
                 specUrl=AGENCY+'pdf/'+t['file']+('#page='+str(t['pages'][0]) if t['pages'] else ''),
                 sizeNote='Illustrated example; see the issued size tables for application.')
        records.append(row)
        if len(records)%40==0 or len(records)==8:
            print(len(records),code,flush=True)

    (out/'manifest.json').write_text(json.dumps(records,indent=1)+'\n')

if __name__=='__main__':
    args=[Path(s) for s in sys.argv[1:]]
    build(*(args or [Path('../sds/data/reference/fhwa-layouts-5-6.json'),Path('federal/mutcd-svg'),Path('guide')]))
