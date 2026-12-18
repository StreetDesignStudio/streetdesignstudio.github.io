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
from scipy import ndimage
from matplotlib.path import Path as VectorPath
from build_issued_block_faces import render_pixels, monochrome, isolate_issued_panel
import svg_sign_faces
import center_sign_legends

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
# (data/reference/additional-sign-sizes.json), and the remaining CA-adopted federal signs the manuals cite.
CODES += """R9-14 W9-6 G20-5aP R9-15 R9-16 R11-3 R12-1 W9-6e R1-9 R3-33 R3-51d R4-10 R10-14a R12-2 W1-11 W1-13 W1-15 W3-6 W3-8 W9-6a W9-6f W9-6gP W9-6hP W9-7 W13-6 W16-17P R22-2 R3-28 W3-7 W12-2a W12-2b R1-9d R2-2bP R2-2cP R2-3P R2-4P R2-13 R2-14 R3-1a R3-1d R3-1e R3-1f R3-1g R3-1h R3-2a R3-5hP R3-6a R3-6b R3-9e R3-9f R3-9g R3-9h R3-9i R3-11hP R3-12h R3-14b R3-14c R3-15a R3-15b R3-15d R3-17aP R3-19 R3-19a R3-19b R3-20 R3-23 R3-23a R3-24 R3-25 R3-29P R3-30P R3-31 R3-32P R3-33a R3-40 R3-42 R3-42a R3-42b R3-42c R3-43 R3-44 R3-44a R3-44b R3-45 R3-45a R3-51 R3-51aP R3-51bP R3-51cP R3-51e R3-52 R3-52a R3-52c R3-56 R3-57P R4-8a R4-8b R4-12 R4-13 R4-14 R4-18 R4-19 R4-20 R4-21 R5-1b R5-2aP R5-2b R5-7 R5-8 R5-10dP R5-11 R5-12 R6-6 R6-7 R7-10 R7-20 R7-21 R7-21aP R7-22 R7-111 R7-112 R7-113 R7-114 R7-200a R7-201P R7-202P R7-203 R8-3c R8-3d R8-3f R8-10 R8-10a R9-3cP R9-19P R9-21 R9-23a R9-23b R9-23c R9-24 R9-26 R9-27 R10-18 R10-18a R10-19P R10-19aP R10-20aP R10-28 R10-31P R12-4 R12-6 R12-7 R12-7aP R14-2 R14-4 R14-5 R15-3P R15-4a R15-4b R15-4c R15-5 R15-5a R15-6a R15-7 R15-7a R16-3 R16-4 R16-5 R16-6 R16-7 R16-8 R16-9 R16-10 R16-11 R16-15 R16-15a W2-10 W2-11 W3-5a W3-9 W4-5 W5-4a W7-2P W7-2bP W7-3P W7-4b W7-4c W7-6 W8-13 W8-14 W8-18 W8-19 W8-21 W8-22 W8-25 W8-26 W9-6dP W10-1aP W10-5P W10-7 W10-8 W10-9 W10-11a W10-14aP W10-14P W10-15P W10-16 W11-11 W11-14 W13-10 W13-12 W14-1a W16-7aP W16-10P W16-10aP W16-12P W16-16aP W16-19P W16-21P W19-1 W19-2 W19-3 W19-4 W19-5 W23-2a W26-1 R3-12b R3-12d R3-13a R3-14a R3-15c R3-15e R8-3e R11-2b R11-2c W13-7 W13-8 W13-9 W13-13 W14-2a R100A(CA) R101(CA) R108(CA) R111(CA) R113(CA) R113A(CA) R114(CA) R114A(CA) R115(CA) R116(CA) R18B(CA) R2-4(CA) R20-1(CA) R20D-1P(CA) R20D-2P(CA) R20H(CA) R21(CA) R22(CA) R23(CA) R24(CA) R24B(CA) R24C(CA) R24D(CA) R24E(CA) R24F(CA) R25(CA) R25E(CA) R26A(CA) R26K(CA) R27(CA) R27A(CA) R28(CA) R28A(CA) R28C(CA) R29(CA) R3(CA) R30C(CA) R30E(CA) R30F(CA) R32C(CA) R32D(CA) R32F(CA) R36(CA) R38(CA) R39-1(CA) R47(CA) R47A(CA) R48-1P(CA) R48-2(CA) R53E(CA) R55(CA) R6-3A(CA) R6-4A(CA) R61-1(CA) R61-11(CA) R61-13(CA) R61-15(CA) R61-17(CA) R61-22(CA) R61-24(CA) R61-26(CA) R61-28(CA) R61-3(CA) R61-32(CA) R61-36(CA) R61-5(CA) R73-4(CA) R73-8(CA) R74(CA) R75(CA) R76(CA) R76-1(CA) R78(CA) R79(CA) R80-1(CA) R90-1(CA) R91-1(CA) R91-4(CA) S12(CA) S18(CA) S22-1(CA) S25(CA) S35(CA) S35-1P(CA) S35-2P(CA) S35-3P(CA) SC10(CA) SC11(CA) SC13(CA) SC15(CA) SG19(CA) SG20(CA) SG30(CA) SG31(CA) SG32(CA) SG34(CA) SG35-1P(CA) SG35P(CA) SG42-1(CA) SG42-10(CA) SG42-11(CA) SG42-12(CA) SG42-2(CA) SG42-3(CA) SG42-4(CA) SG42-5(CA) SG42-6(CA) SG42-7(CA) SG42-8(CA) SG42-9(CA) SG47A(CA) SG47B(CA) SG47C(CA) SG47D(CA) SR15(CA) SR17(CA) SR18(CA) SR19-1(CA) SR20-1(CA) SR25(CA) SR26(CA) SR46(CA) SR49(CA) SR50-1(CA) SR50-2(CA) SR53(CA) SR54(CA) SR55(CA) SR58(CA) SR60-1(CA) SR60-2(CA) SR60-4(CA) SR60-6(CA) SR60-8(CA) SR62(CA) SR63(CA) SR63A(CA) SR64A(CA) SR8-1(CA) W11-1(CA) W20-8 W20A(CA) W34C(CA) W48P(CA) W59-1(CA) W72B(CA) W74-1(CA) W30B(CA) SW4-1(CA) W51(CA) R48(CA) R6-3B(CA) R6-4B(CA) R61-30(CA) R73-2(CA) R73-3(CA) R18C(CA) R18D(CA) R70(CA) R20-1aP(CA) R20D-3P(CA) R20D-4P(CA) R53D(CA) R25C(CA) R26F(CA) R24A(CA) R25A-1(CA) R25F-1(CA) R25J(CA) R25H-1(CA) R26M(CA) R26M-1(CA) R25D-1(CA) R28E(CA) R30D(CA) R32E(CA) R38A(CA) R77(CA) R39-2(CA) R100B(CA) R109(CA) R112(CA) R99B(CA) SR39B(CA) R89A(CA) SR40(CA) SR13-1P(CA) SR11-1(CA) SR12-1(CA) SR41(CA) SR42(CA) SR9-1(CA) SR10-1(CA) SR7-1(CA) R110-1(CA) SR61-1(CA) R119(CA) SR43(CA) SR44(CA) SR47(CA) SR48(CA) SW37(CA) SW48(CA) SW48-1P(CA) W20(CA) W38(CA) SW32(CA) SW35(CA) SW41(CA) W85(CA) W84(CA) W70(CA) W83P(CA) SW58(CA) SW50-1P(CA) SW50-2P(CA) SW38(CA) SW49P(CA) W11-23(CA) SR57-1(CA) SR57-1P(CA) SW95(CA) R94(CA) R33B(CA) R33C(CA) R88(CA) R130(CA) R130P(CA) R131(CA) R132(CA) R133(CA) W130(CA) W90(CA) W55(CA) R15-1D(CA) R15-1E(CA) R44A-1(CA) R44B(CA) SR64B(CA) R1-5e R1-6a R1-6e R1-9a R1-9e R2-10 R2-11 R3-1c R3-8a R3-8xa R3-8xb R3-8xc R3-8zd R3-8ze R3-8zf R3-8zg R3-10a R3-11c R3-11d R3-11f R3-11g R3-24a R3-24b R3-25a R3-25b R3-26 R3-26a R3-48 R3-48a R3-52b R4-8c R7-4a R7-8aP R7-107b R7-111a R7-112a R7-112b R7-113aP R7-113bP R7-114a R7-114b R7-201aP R9-24a R9-25a R9-25b R9-26a R9-26b R9-27a R9-27b R10-16 R10-17a R13-1 W1-10 W1-10a W1-10b W1-10c W1-10d W1-10e W2-3a W2-8 W4-8 W7-4dP W7-4eP W7-4fP W8-10P W9-4 W9-6bP W9-6cP W10-21 W10-21aP W11-16 W11-17 W11-18 W11-19 W11-20 W11-21 W11-22 W16-3aP W16-8P W16-8aP W16-16P W16-18P W1-4b W1-4c W6-4 W8-24 W9-2a W9-3 W13-4P W20-3a W20-5b W21-2 W21-3 W21-5a W21-5b W21-7 W21-8 W23-1 W24-1cP R1-5a R1-5c R1-6b R1-6c R1-9b R1-9c OM1-2 OM3-C OM4-2 E5-2 E5-2a E5-3 M4-8P M4-8bP M4-9a S3-1 S3-2 S4-1P S4-2P S4-3P S4-4P S4-5 S4-5a S4-6P S4-7P G30(CA) G68(CA) S22(CA) G28-1(CA) G92-1(CA) G10-4P(CA) SG60A(CA) G66-56(CA) G66-21cP(CA) G66-57A(CA) G66-61A(CA) G66-11B(CA) SG38A(CA) S24(CA) G81-24(CA) G81-66(CA) SG41(CA) G13-2A(CA) G15A(CA) G200-81aP(CA) G11-4B(CA) G11-9(CA) SC7(CA)""".split()
# The fourth block (2026-12-16): the remaining FHWA chart faces that had no block of any kind.
CODES += """M4-9c OM2-1H OM2-1V OM2-2H OM2-2V OM4-1 R4-17 R10-13 W18-1 W2-7L W24-1L""".split()
# The chart draws the right-hand face of these symbol signs under the plain code (W2-7: the nearer side road
# is on the right; W24-1: the first curve is to the right), and that hand already has its block. The left-hand
# block is the chart face mirrored, named by sign_names.handed.
MIRRORED = {'W2-7L': 'W2-7', 'W24-1L': 'W24-1'}
# Type 2 object markers are borderless yellow or white panels, some with yellow reflectors: nothing on the
# chart face is dark. The panel edge and each reflector are drawn as a line 1.2% of the long side.
OUTLINED = {'OM2-1H', 'OM2-1V', 'OM2-2H', 'OM2-2V'}
SPEC = json.loads(Path('data/reference/additional-sign-sizes.json').read_text())


PACK = Path('data/reference/additional-sign-blocks.zip')


def build(converter, only=()):
    """Build every face, or only the named codes: every other record keeps the exact files already in the pack."""
    signs = {r['code']: r for r in json.loads(Path('data/signs/signs.json').read_text())}
    sizes = json.loads(Path('data/signs/ca_sizes.json').read_text())
    records, geometry, kept = [], {}, {}
    if only:
        if set(only) - set(CODES):
            raise SystemExit('Not in CODES: ' + ' '.join(sorted(set(only) - set(CODES))))
        with ZipFile(PACK) as archive:
            kept = {name: archive.read(name) for name in archive.namelist()}
        kept_records = {r['code']: r for r in json.loads(kept['records.json'])}
        kept_geometry = json.loads(kept['geometry.json'])
    with tempfile.TemporaryDirectory() as temp, ZipFile(PACK,'w',ZIP_DEFLATED) as archive:
        for built in CODES:
            if only and built not in only:
                record = kept_records[built]
                for name in (record['file'], record['preview'][1:], 'geometry/'+record['id']+'.dxf.gz'):
                    archive.writestr(name, kept[name])
                records.append(record);geometry[record['id']] = kept_geometry[record['id']]
                continue
            code = MIRRORED.get(built, built)                # the chart record the face is drawn from
            r = signs[code]
            face = Path('data/reference/additional-sign-faces')/(code+'.png')     # traced from the Caltrans specification sheet
            status = 'published reference size'
            if code in SPEC and SPEC[code].get('width'):
                w,h = SPEC[code]['width'],SPEC[code]['height']
            elif code in SPEC:
                w,h = None,None; status = 'Normalized block: size not published'
            else:
              sizes_by_use = sizes[code]['cols']
              size = next((v for k,v in sizes_by_use.items() if ('Single Lane' in k or k=='Conventional Road') and re.match(r'\d+ x \d+', v or '')),
                        next(v for v in sizes_by_use.values() if re.match(r'\d+ x \d+', v or '')))
              w,h = map(int,re.findall(r'\d+',size)[:2])
            vector = None
            if not face.exists() and code not in OUTLINED:
                # The chart's own lines and curves where its paint order reads as monochrome fills and islands.
                try:
                    art = Path('public'+r['svg'])
                    if w is None:
                        _, (a, b, c, d) = svg_sign_faces.face_document(art)
                        w,h = (30,round(30*(d-b)/(c-a),1)) if c-a>=d-b else (round(30*(c-a)/(d-b),1),30)
                    vector, _ = svg_sign_faces.face_document(art, w, h, mirror=built in MIRRORED)
                except ValueError:
                    vector = None
            if vector is not None:
                ink = None
            elif face.exists():
                ink = np.asarray(Image.open(face).convert('L'))<128
            else:
                pixels = render_pixels(Path('public'+r['svg']),1000)
                ink,panel = isolate_issued_panel(pixels,monochrome(pixels),code)
                if code in OUTLINED:
                    line = round(max(ink.shape)*.012)
                    plate = ndimage.binary_fill_holes(pixels.min(axis=2)<235)
                    yellow = (pixels[...,0]>200)&(pixels[...,1]>150)&(pixels[...,2]<140)
                    ink = plate&~ndimage.binary_erosion(plate,iterations=line)
                    if not (yellow&plate).sum()>.5*plate.sum():      # reflectors on a white panel, not a yellow panel
                        ink = ink|(yellow&~ndimage.binary_erosion(yellow,iterations=line))
                    panel = plate
                y,x = np.where(panel if panel is not None else ink)
                ink = ink[y.min():y.max()+1,x.min():x.max()+1]
            if vector is not None:
                doc = vector;doc.units=1
            else:
              if built in MIRRORED:
                ink = ink[:,::-1]
              height,width = ink.shape
              if w is None:                                  # no published size: drawn 30 in on its long side
                w,h = (30,round(30*height/width,1)) if width>=height else (round(30*width/height,1),30)
              doc = ezdxf.new('R2000');doc.units=1
              curves = contourpy.contour_generator(z=np.pad(ink.astype(float),1),fill_type='OuterOffset')
              polys,cuts = curves.filled(.5,2)
              hatch=doc.modelspace().add_hatch(color=7)        # one solid fill; rings alternate by nesting (odd parity)
              for poly,offsets in zip(polys,cuts):
                for i,(a,b) in enumerate(zip(offsets,offsets[1:])):
                    points=[((px-.5)*w/width-w/2,h/2-(py-.5)*h/height) for px,py in poly[a:b]]
                    path=VectorPath(points);path.simplify_threshold=min(w/width,h/height)*1.2;loop=path.cleaned(simplify=True).vertices[:-1]
                    if len(loop)>3:hatch.paths.add_polyline_path([(round(x,3),round(y,3)) for x,y in loop[:-1]],is_closed=True,flags=int(i==0))
              if not hatch.paths:doc.modelspace().delete_entity(hatch)
            dxf=Path(temp)/'sign.dxf';dwg=dxf.with_suffix('.dwg');doc.saveas(dxf)
            subprocess.run([converter,'-y','-o',str(dwg),str(dxf)],check=True,capture_output=True)
            pairs=list(zip(*[iter(dxf.read_text().splitlines())]*2));tags=[]
            for k,v in pairs[pairs.index(('  2','ENTITIES'))+1:]:
                if int(k)==0 and v=='ENDSEC':break
                if int(k) not in (5,330):tags.extend([k,v])
            geom=gzip.compress(('\n'.join(tags)+'\n').encode(),mtime=0)
            chart,code=code,built
            key='shs-'+code.lower();native=dwg.read_bytes()
            preview='/figs/cad-blocks/'+key+'.webp';file='individual/FHWA/'+code+'.dwg'
            if ink is None:
                long = max(w,h);size = (max(1,round(320*w/long)),max(1,round(320*h/long)))
                image = center_sign_legends.render(doc,[-w/2,-h/2,w/2,h/2],size).convert('L')
            else:
                image=Image.fromarray(np.where(ink,0,255).astype('uint8'));image.thumbnail((320,320))
            buf=io.BytesIO();image.save(buf,'WEBP',lossless=True)
            archive.writestr(file,native);archive.writestr(preview[1:],buf.getvalue());archive.writestr('geometry/'+key+'.dxf.gz',geom)
            geometry[key]=dict(name=code,sha256=sha256(geom).hexdigest(),bytes=len(geom),entities=len(doc.modelspace()),bounds=[-w/2,-h/2,w/2,h/2])
            records.append(dict(id=key,code=code,blockName=code,file=file,width=w,height=h,sizeStatus=status,aliases=list(dict.fromkeys([code,chart])),signUrl='/signs/'+r['slug']+'/',sourceDrawing='official-standard',preview=preview,sha256=sha256(native).hexdigest(),bytes=len(native),description=r['name'] or r.get('descriptor') or code,matchStatus='From issued artwork'))
        archive.writestr('records.json',json.dumps(records));archive.writestr('geometry.json',json.dumps(geometry))


if __name__=='__main__':
    build(sys.argv[1], sys.argv[2:])
