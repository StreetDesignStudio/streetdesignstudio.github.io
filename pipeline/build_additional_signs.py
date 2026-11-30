"""Build individual inch-based drawings and matching browser legend geometry from FHWA faces."""
import gzip
import io
import json
import re
import subprocess
import sys
import tempfile
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

import contourpy
import ezdxf
import numpy as np
from PIL import Image
from matplotlib.path import Path as VectorPath
from build_issued_block_faces import render_pixels, monochrome, isolate_issued_panel

CODES = """R1-2aP R1-2bP R1-2cP R1-3P R1-10P R2-5P R2-5aP R2-5bP R2-5cP
R2-6P R2-6aP R3-5bP R3-5dP R3-5fP R3-5gP R3-9dP R9-11a R9-12
W8-5P W8-5aP W8-5bP W8-5cP W10-9P W10-13P W11-15P W16-12aP W16-13P W16-15P
W7-3aP R9-20 W10-12 R10-27 R10-12b R15-2P W16-2aP W16-1P W16-6P W4-5aP R10-24 R10-32P
R14-3 R4-9 R9-13 R9-23 W13-1aP W16-1aP W16-20P R15-8 R2-2P W13-20aP W8-11 W8-15aP
R1-5d R10-10c R10-14 R10-14b R10-15a R10-23a R10-30 R10-40a R10-41 R10-41a R10-41b R2-6bP
R3-5cP R6-5P R9-8 W10-11 W11-15a W13-20 W16-11P W16-3P W16-4P W16-5P W23-2 W25-1
W3-5b W3-5c W7-3bP W8-12 W8-15 W8-16 W8-17 W8-17P W8-23 W9-5 W9-5a R10-29
R10-3k(CA) R10-41c R2-12 R2-2aP R3-12a R3-12c R39-3(CA) R4-16 R4-9a R5-10 R9-22 R9-25
S23(CA) W11-12P W13-11 W25-2 W4-4aP W4-4bP W4-6 W5-3a W6-5 W6-5a R1-6d R1-7
R1-7a R1-8 R10-10a R10-11c R10-11d R10-12a""".split()
# The second block: California signs the manuals cite most that had no drawing (see CAD-BLOCKS.md).
# The third block (2026-11-29): California signs with a Caltrans specification sheet, sized from that sheet
# (data/reference/ca-sign-spec-sizes.json), and the remaining CA-adopted federal signs the manuals cite.
CODES += """R9-14 W9-6 G20-5aP R9-15 R9-16 R11-3 R12-1 W9-6e R1-9 R3-33 R3-51d R4-10 R10-14a R12-2 W1-11 W1-13 W1-15 W3-6 W3-8 W9-6a W9-6f W9-6gP W9-6hP W9-7 W13-6 W16-17P R22-2 R3-28 W3-7 W12-2a W12-2b R1-9d R2-2bP R2-2cP R2-3P R2-4P R2-13 R2-14 R3-1a R3-1d R3-1e R3-1f R3-1g R3-1h R3-2a R3-5hP R3-6a R3-6b R3-9e R3-9f R3-9g R3-9h R3-9i R3-11hP R3-12h R3-14b R3-14c R3-15a R3-15b R3-15d R3-17aP R3-19 R3-19a R3-19b R3-20 R3-23 R3-23a R3-24 R3-25 R3-29P R3-30P R3-31 R3-32P R3-33a R3-40 R3-42 R3-42a R3-42b R3-42c R3-43 R3-44 R3-44a R3-44b R3-45 R3-45a R3-51 R3-51aP R3-51bP R3-51cP R3-51e R3-52 R3-52a R3-52c R3-56 R3-57P R4-8a R4-8b R4-12 R4-13 R4-14 R4-18 R4-19 R4-20 R4-21 R5-1b R5-2aP R5-2b R5-7 R5-8 R5-10dP R5-11 R5-12 R6-6 R6-7 R7-10 R7-20 R7-21 R7-21aP R7-22 R7-111 R7-112 R7-113 R7-114 R7-200a R7-201P R7-202P R7-203 R8-3c R8-3d R8-3f R8-10 R8-10a R9-3cP R9-19P R9-21 R9-23a R9-23b R9-23c R9-24 R9-26 R9-27 R10-18 R10-18a R10-19P R10-19aP R10-20aP R10-28 R10-31P R12-4 R12-6 R12-7 R12-7aP R14-2 R14-4 R14-5 R15-3P R15-4a R15-4b R15-4c R15-5 R15-5a R15-6a R15-7 R15-7a R16-3 R16-4 R16-5 R16-6 R16-7 R16-8 R16-9 R16-10 R16-11 R16-15 R16-15a W2-10 W2-11 W3-5a W3-9 W4-5 W5-4a W7-2P W7-2bP W7-3P W7-4b W7-4c W7-6 W8-13 W8-14 W8-18 W8-19 W8-21 W8-22 W8-25 W8-26 W9-6dP W10-1aP W10-5P W10-7 W10-8 W10-9 W10-11a W10-14aP W10-14P W10-15P W10-16 W11-11 W11-14 W13-10 W13-12 W14-1a W16-7aP W16-10P W16-10aP W16-12P W16-16aP W16-19P W16-21P W19-1 W19-2 W19-3 W19-4 W19-5 W23-2a W26-1 R3-12b R3-12d R3-13a R3-14a R3-15c R3-15e R8-3e R11-2b R11-2c W13-7 W13-8 W13-9 W13-13 W14-2a R100A(CA) R101(CA) R108(CA) R111(CA) R113(CA) R113A(CA) R114(CA) R114A(CA) R115(CA) R116(CA) R18B(CA) R2-4(CA) R20-1(CA) R20D-1P(CA) R20D-2P(CA) R20H(CA) R21(CA) R22(CA) R23(CA) R24(CA) R24B(CA) R24C(CA) R24D(CA) R24E(CA) R24F(CA) R25(CA) R25E(CA) R26A(CA) R26K(CA) R27(CA) R27A(CA) R28(CA) R28A(CA) R28C(CA) R29(CA) R3(CA) R30C(CA) R30E(CA) R30F(CA) R32C(CA) R32D(CA) R32F(CA) R36(CA) R38(CA) R39-1(CA) R47(CA) R47A(CA) R48-1P(CA) R48-2(CA) R53E(CA) R55(CA) R6-3A(CA) R6-4A(CA) R61-1(CA) R61-11(CA) R61-13(CA) R61-15(CA) R61-17(CA) R61-22(CA) R61-24(CA) R61-26(CA) R61-28(CA) R61-3(CA) R61-32(CA) R61-36(CA) R61-5(CA) R73-4(CA) R73-8(CA) R74(CA) R75(CA) R76(CA) R76-1(CA) R78(CA) R79(CA) R80-1(CA) R90-1(CA) R91-1(CA) R91-4(CA) S12(CA) S18(CA) S22-1(CA) S25(CA) S35(CA) S35-1P(CA) S35-2P(CA) S35-3P(CA) SC10(CA) SC11(CA) SC13(CA) SC15(CA) SG19(CA) SG20(CA) SG30(CA) SG31(CA) SG32(CA) SG34(CA) SG35-1P(CA) SG35P(CA) SG42-1(CA) SG42-10(CA) SG42-11(CA) SG42-12(CA) SG42-2(CA) SG42-3(CA) SG42-4(CA) SG42-5(CA) SG42-6(CA) SG42-7(CA) SG42-8(CA) SG42-9(CA) SG47A(CA) SG47B(CA) SG47C(CA) SG47D(CA) SR15(CA) SR17(CA) SR18(CA) SR19-1(CA) SR20-1(CA) SR25(CA) SR26(CA) SR46(CA) SR49(CA) SR50-1(CA) SR50-2(CA) SR53(CA) SR54(CA) SR55(CA) SR58(CA) SR6-1(CA) SR60-1(CA) SR60-2(CA) SR60-4(CA) SR60-6(CA) SR60-8(CA) SR62(CA) SR63(CA) SR63A(CA) SR64A(CA) SR8-1(CA) W11-1(CA) W20-8 W20A(CA) W34C(CA) W48P(CA) W59-1(CA) W72B(CA) W74-1(CA)""".split()
SPEC = json.loads(Path('data/reference/ca-sign-spec-sizes.json').read_text())


def build(converter):
    signs = {r['code']: r for r in json.loads(Path('data/signs/signs.json').read_text())}
    sizes = json.loads(Path('data/signs/ca_sizes.json').read_text())
    records, geometry = [], {}
    with tempfile.TemporaryDirectory() as temp, ZipFile('data/reference/additional-sign-blocks.zip','w',ZIP_DEFLATED) as archive:
        for code in CODES:
            r = signs[code]
            if code in SPEC:
                w,h = SPEC[code]['width'],SPEC[code]['height']
            else:
              sizes_by_use = sizes[code]['cols']
              size = next((v for k,v in sizes_by_use.items() if ('Single Lane' in k or k=='Conventional Road') and re.match(r'\d+ x \d+', v or '')),
                        next(v for v in sizes_by_use.values() if re.match(r'\d+ x \d+', v or '')))
              w,h = map(int,re.findall(r'\d+',size)[:2])
            pixels = render_pixels(Path('public'+r['svg']),1000)
            ink,panel = isolate_issued_panel(pixels,monochrome(pixels),code)
            y,x = np.where(panel if panel is not None else ink)
            ink = ink[y.min():y.max()+1,x.min():x.max()+1]
            height,width = ink.shape
            doc = ezdxf.new('R2000');doc.units=1
            curves = contourpy.contour_generator(z=np.pad(ink.astype(float),1),fill_type='OuterOffset')
            polys,cuts = curves.filled(.5,2)
            for poly,offsets in zip(polys,cuts):
                hatch=doc.modelspace().add_hatch(color=7)
                for i,(a,b) in enumerate(zip(offsets,offsets[1:])):
                    points=[((px-.5)*w/width-w/2,h/2-(py-.5)*h/height) for px,py in poly[a:b]]
                    path=VectorPath(points);path.simplify_threshold=min(w/width,h/height)*.5;loop=path.cleaned(simplify=True).vertices[:-1]
                    if len(loop)>3:hatch.paths.add_polyline_path(loop[:-1],is_closed=True,flags=int(i==0))
                if not hatch.paths:doc.modelspace().delete_entity(hatch)
            dxf=Path(temp)/'sign.dxf';dwg=dxf.with_suffix('.dwg');doc.saveas(dxf)
            subprocess.run([converter,'-y','-o',str(dwg),str(dxf)],check=True,capture_output=True)
            pairs=list(zip(*[iter(dxf.read_text().splitlines())]*2));tags=[]
            for k,v in pairs[pairs.index(('  2','ENTITIES'))+1:]:
                if int(k)==0 and v=='ENDSEC':break
                if int(k) not in (5,330):tags.extend([k,v])
            geom=gzip.compress(('\n'.join(tags)+'\n').encode(),mtime=0)
            key='shs-'+code.lower();native=dwg.read_bytes()
            preview='/figs/cad-blocks/'+key+'.webp';file='individual/FHWA/'+code+'.dwg'
            image=Image.fromarray(np.where(ink,0,255).astype('uint8'));image.thumbnail((320,320))
            buf=io.BytesIO();image.save(buf,'WEBP',lossless=True)
            archive.writestr(file,native);archive.writestr(preview[1:],buf.getvalue());archive.writestr('geometry/'+key+'.dxf.gz',geom)
            geometry[key]=dict(name=code,sha256=sha256(geom).hexdigest(),bytes=len(geom),entities=len(doc.modelspace()),bounds=[-w/2,-h/2,w/2,h/2])
            records.append(dict(id=key,code=code,blockName=code,file=file,width=w,height=h,sizeStatus='published reference size',aliases=[code],signUrl='/SoCal-Super-Standards/signs/'+r['slug']+'/',sourceDrawing='official-standard',preview=preview,sha256=sha256(native).hexdigest(),bytes=len(native),description=r['name'] or r.get('descriptor') or code,matchStatus='From issued artwork'))
        archive.writestr('records.json',json.dumps(records));archive.writestr('geometry.json',json.dumps(geometry))


if __name__=='__main__':
    build(sys.argv[1])
