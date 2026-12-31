"""Independent decoded graph and plate comparison. Library checks only."""
import collections
import json
import math
import os
from pathlib import Path
import sys
import zipfile
import ezdxf
import fitz
import numpy as np
from PIL import Image, ImageFont, ImageDraw
from sign_faces import FONT, sha

PITCH = 10  # image sample pixels per inch


def inspect(name, offset=(0,0)):
    doc = ezdxf.readfile(name+'.decoded.dxf')
    assert doc.units == 1 and tuple(doc.header['$INSBASE']) == (0,0,0)
    assert all(not layer.is_off() and not layer.is_frozen() for layer in doc.layers if layer.dxf.name=='0')
    # Include every definition, without skipping frozen/invisible entities.
    entities = [e for block in doc.blocks for e in block]
    assert entities == list(doc.modelspace())
    colors = Path(name+'.rgb').read_text().splitlines()
    paths = []
    contours = []
    counts = collections.Counter()
    texts = []
    for i,(e,color) in enumerate(zip(entities,colors,strict=True)):
        t = e.dxftype()
        counts[t] += 1
        assert e.dxf.layer == '0' and not e.dxf.get('invisible',0) and e.dxf.lineweight == 0
        assert bytes(e.rgb).hex() == color, (i,e.rgb,color)
        if t == 'HATCH':
            assert not paths and e.dxf.solid_fill and e.dxf.pattern_name == 'SOLID'
            assert e.dxf.hatch_style == 0 and len(e.paths) > 0
            for p in e.paths:
                assert p.type.name == 'POLYLINE' and p.is_closed and len(p.vertices) >= 3
                assert all(abs(v[2]) < 1e-12 for v in p.vertices)
                paths.append([(x-offset[0],y-offset[1]) for x,y,_ in p.vertices])
            contours.append((color, paths.copy()))
        elif t == 'LWPOLYLINE':
            assert paths and e.closed and not e.dxf.get('const_width',0)
            assert color == contours[-1][0]
            for (x,y),(a,b,w,h,bulge) in zip(paths.pop(0),e.get_points('xyseb'),strict=True):
                assert w == h == bulge == 0 and math.dist((x+offset[0],y+offset[1]),(a,b)) < .000001
        elif t == 'MTEXT':
            assert not paths and e.text == 'STOP' and e.dxf.attachment_point == 5 and color == 'ffffff'
            assert doc.styles.get(e.dxf.style).dxf.font == FONT
            assert e.dxf.char_height in (6,8,10,12,16)
            texts.append((*tuple(e.dxf.insert)[:2], e.dxf.char_height))
        else:
            raise ValueError(t)
    assert not paths and contours
    return counts, contours, texts, len(doc.blocks)


def render(bounds, contours, texts, pitch=PITCH):
    w,h = [v*pitch for v in bounds]
    canvas = fitz.open()
    page = canvas.new_page(width=w, height=h)
    for color, rings in contours:
        shape = page.new_shape()
        for pts in rings:
            points = [(x*pitch+w/2,h/2-y*pitch) for x,y in pts]
            shape.draw_polyline([*points,points[0]])
        shape.finish(color=None,fill=tuple(c/255 for c in bytes.fromhex(color)),even_odd=True)
        shape.commit()
    pix = page.get_pixmap()
    im = Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    for x,y,cap in texts:
        # Supersample MTEXT to avoid whole-pixel advance rounding at 10 ppi.
        factor = 8
        layer = Image.new('L',(im.width*factor,im.height*factor))
        font = ImageFont.truetype(FONT,round(pitch*cap*factor))
        ImageDraw.Draw(layer).text(((x*pitch+w/2)*factor,(h/2-y*pitch+cap*pitch/2)*factor),'STOP',
                                fill='white',font=font,anchor='ms')
        im.paste('white', (0,0,*im.size),layer.resize(im.size,Image.Resampling.LANCZOS))
    return im


def report(meta, source):
    name = Path(meta['file']).stem
    counts, contours, texts, blocks = inspect(name)
    assert texts == ([(0,0,meta['cap'])] if meta['cap'] else [])
    pts = np.array([pt for _,rings in contours for path in rings for pt in path])
    extents = [*pts.min(axis=0),*pts.max(axis=0)]
    bounds = meta['bounds']
    delta = max(abs(abs(v)-d/2) for v,d in zip(extents,bounds*2))
    if 'artOffset' in meta:
        x,y = meta['artOffset']
        contours = [(c,[[(u+x,v+y) for u,v in r] for r in rings]) for c,rings in contours]
    im = render(bounds,contours,texts)
    result = {}
    if source:
        page = fitz.open(stream=source,filetype='pdf')[meta['page']-1]
        assert sha(source) == meta['pdfSha256']
        z = PITCH/72
        pix = page.get_pixmap(matrix=fitz.Matrix(z,z))
        arr = np.array(im,dtype='int16')
        original = np.array(Image.frombytes('RGB',(pix.width,pix.height),pix.samples),dtype='int16')
        H,W = min(len(arr),len(original)),min(im.width,pix.width)
        error = abs(arr[:H,:W]-original[:H,:W])
        result['meanRGBDelta'] = round(float(error.mean()),4)
        result['over64Pct'] = round(float((error.max(axis=2)>64).mean()*100),5)
        if result['over64Pct']>.3 or delta>.02:
            Image.fromarray(error.astype('uint8')).save(name+'-error.png')
            print(name, result, round(delta,4),flush=True)
    data = Path(meta['file']).read_bytes()
    assert data.startswith(b'AC1018')
    im.thumbnail((164,164))
    im.save(name+'.png')
    shape = [[c, [[[round(x,6),round(y,6)] for x,y in ring] for ring in rings]] for c,rings in contours]
    ident = sha(json.dumps([shape,texts,sha(Path(FONT).read_bytes()) if texts else None]).encode())
    return dict(meta,sha256=sha(data),bytes=len(data),face=ident,entities=counts,
                spaces=blocks,extents=[round(v,6) for v in extents],trimDeltaIn=round(delta,5),**result)


def run(work):
    os.chdir(work/'production')
    rows = json.loads(Path('index.json').read_text())
    archives = {}
    output = []
    for m in rows:
        archive = m['source'].split('/')[-1]
        if archive not in archives:
            archives[archive] = zipfile.ZipFile(work/'federal'/archive)
        try:
            output.append(report(m, archives[archive].read(m['plate'])))
        except Exception:
            print(m['file'],flush=True)
            raise
    Path('results.json').write_text(json.dumps(output))


if __name__ == '__main__':
    run(Path(sys.argv[1]).resolve())
