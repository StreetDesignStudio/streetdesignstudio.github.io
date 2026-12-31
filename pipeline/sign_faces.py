"""Build full-scale SDS sign DWGs from SHS vector plates. Requires Python 3.11+,
PyMuPDF, shapely, ezdxf, fonttools, numpy, Pillow, dotnet 8 and node.
Usage: python pipeline/sign_faces.py WORKDIR (with federal/*.zip, acadsharp.zip).
WORKDIR is a scratch directory outside the repository. Never use on untrusted PDFs.
"""
import base64
import collections
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import zipfile
import ezdxf
import fitz
from shapely.geometry import Polygon, LineString
from shapely.ops import polygonize, unary_union
from marker_color_review import HASH

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/zip_files/'
FONT = 'SDS-SHS-C60-STOP.ttf'
# Art review whitelist. Never interpret outlined lettering as geometry.
PLATES = '''W02-03aL W02-03aR W04-08 W06-05 W06-05a W16-07aP R03-06a R03-06bL R03-06bR R03-01 R03-02 R03-04 R03-06L R03-06R R03-18 R03-27 R04-08c R05-02 R05-06 R07-201P R09-03 R09-04 R09-13 R09-14 R10-19P R14-04 R14-05 R15-06 S01-01 W01-01L W01-01R W01-06L W01-06R W01-07 W01-08L W01-08R W01-13L W01-13R W01-15L W01-15R W02-01 W02-02L W02-02R W02-03L W02-03R W02-04 W03-03 W04-02L W04-02R W07-01 W07-05 W08-05 W08-10 W08-15aP W08-17L W08-17R W09-03 W10-02L W10-02R W10-03L W10-03R W10-04L W10-04R W10-05 W10-07 W10-11 W10-12L W10-12R W11-01 W11-02 W11-03 W11-04 W11-05 W11-06 W11-07 W11-08 W11-10 W11-11 W11-14 W11-15 W11-16 W11-17 W11-18 W11-19 W11-20 W11-21 W11-22 W12-01 W15-01 W16-05PL W16-05PR W16-06PL W16-06PR W16-07PL W16-07PR W16-10P W20-07 W21-01 R04-07 R04-07c R04-08 R06-05P S03-01 W01-02L W01-02R W01-03L W01-03R W01-04L W01-04R W01-04bL W01-04bR W01-04cL W01-04cR W01-05L W01-05R W01-10L W01-10R W01-10aL W01-10aR W01-10bL W01-10bR W01-10cL W01-10cR W01-10dL W01-10dR W01-10eL W01-10eR W01-11L W01-11R W02-05 W02-06 W02-07L W02-07R W02-08L W02-08R W03-01 W03-02 W04-01L W04-01R W04-03L W04-03R W04-05L W04-05R W04-06L W04-06R W06-01 W06-02 W06-03 W06-04 W24-01L W24-01R W24-01aL W24-01aR W24-01bL W24-01bR D09-01 D09-03 D09-04 D09-07 D09-08 D09-09 D09-12 D09-21 D09-22 D11-12 D11-13 D11-14 R01-01'''.split()
ARCHIVES = [
    '2024_SHS_Release_6-Signs_Vector_Graphics.zip',
    '2024_SHS_Release_5-Guide_Signs_Vector_Graphics.zip',
    '2024_SHS_Release_1-New_Warning_Sign_Vector_Graphics.zip',
    '2024_SHS_Release_2-New_Regulatory_TTC_School_Signs_Vector_Graphics.zip',
    '2024_SHS_Release_3-Regulatory_Warning_TTC_School_Signs_Vector_Graphics_1-of-2.zip',
    '2024_SHS_Release_3-Regulatory_Warning_TTC_School_Signs_Vector_Graphics_2-of-2.zip',
    '2024_SHS_Release_4-Regulatory_Warning_TTC_School_Signs_Vector_Graphics.zip',
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def curves(items, tol=.001):
    """PDF contour to closed polyline in points. Bound cubic chord error in inches."""
    def flatten(a, b, c, d):
        if max(abs(3*b-2*a-d), abs(3*c-a-2*d)) <= tol*72*3:
            yield d
        else:
            u, v, w = (a+b)/2, (b+c)/2, (c+d)/2
            x, y = (u+v)/2, (v+w)/2
            yield from flatten(a, u, x, (x+y)/2)
            yield from flatten((x+y)/2, y, w, d)
    paths = []
    for op, *args in items:
        if op == 're':
            r, direction = args
            pts = [r.bl, r.br, r.tr, r.tl][::direction]
            paths.append([complex(*p) for p in pts])
            continue
        points = [complex(*p) for p in args]
        if not paths or abs(paths[-1][-1]-points[0]) > .0001:
            paths.append([points[0]])
        if op == 'c':
            paths[-1].extend(flatten(*points))
        else:
            assert op == 'l'
            paths[-1].append(points[-1])
    return paths


def flat_contours(drawing, page):
    """Apply PDF nonzero or even/odd fill, preserving holes and disconnected islands."""
    loops = []
    for pts in curves(drawing['items']):
        ring = [((p.real-page.width/2)/72, (page.height/2-p.imag)/72) for p in pts]
        if len(set(ring)) >= 3:
            loops.append(ring + [ring[0]])
    def inside(poly):
        p = poly.representative_point()
        w = 0
        for loop in loops:
            for (x,y),(u,v) in zip(loop,loop[1:]):
                if (y <= p.y < v or v <= p.y < y) and x+(p.y-y)*(u-x)/(v-y) > p.x:
                    w += 1 if v > y else -1
        return w % 2 if drawing['even_odd'] else w
    if len(loops) == 1 and Polygon(loops[0]).is_valid:
        area = Polygon(loops[0])
    else:
        network = unary_union([LineString(r) for r in loops])
        area = unary_union([p for p in polygonize(network) if inside(p)])
    if drawing['type'] == 'fs':
        assert drawing['width'] <= 1
        stroke = unary_union([LineString(r) for r in loops]).buffer(drawing['width']/144)
        return [(area, drawing['fill']), (stroke, drawing['color'])]
    assert drawing['type'] == 'f'
    return [(area, drawing['fill'])]


def stop_font(drawings):
    """Reconstruct a Series C STOP subset from the 30-inch plate. Cap = 10 inches.
    Widths include the actual inter-letter gaps (40% reduction), without side padding."""
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from fontTools.ttLib import TTFont
    units = 4096
    glyphs = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
    metrics = {'.notdef': (units, 0), 'space': (units//2, 0)}
    letters = sorted(drawings[3:], key=lambda d: d['rect'].x0)
    start = [d['rect'].x0 for d in letters] + [letters[-1]['rect'].x1]
    for i, ch in enumerate('STOP'):
        pen = TTGlyphPen(None)
        for pts in curves(letters[i]['items'], .0007):
            xy = [(round((v.real-start[i])*units/720), round((1440-v.imag)*units/720)) for v in pts]
            # Reverse the PDF contour after changing coordinate system.
            pen.moveTo(xy[-1])
            for p in reversed(xy[:-1]):
                pen.lineTo(p)
            pen.closePath()
        glyphs[ch] = pen.glyph()
        metrics[ch] = round((start[i+1]-start[i])*units/720), 0
    fb = FontBuilder(units)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap({32: 'space', **{ord(ch): ch for ch in 'STOP'}})
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=4224, descent=-128)
    fb.setupNameTable({'familyName': 'SDS SHS C60 STOP', 'styleName': 'Regular',
                       'fullName': 'SDS SHS C60 STOP', 'psName': FONT[:-4]})
    fb.setupOS2(sTypoAscender=4224, sTypoDescender=-128, usWinAscent=4224,
                usWinDescent=128, sCapHeight=units, fsType=0)
    fb.setupPost()
    fb.setupMaxp()
    fb.save(FONT)
    font = TTFont(FONT)
    assert font['OS/2'].sCapHeight == units and set(font.getBestCmap()) == set(map(ord, ' STOP'))
    assert abs(sum(font['hmtx'][k][0] for k in 'STOP')*10/units-24.67) < .005


def plates(source, restrict=None):
    for archive in sorted(ARCHIVES):
        with zipfile.ZipFile(source/'federal'/archive) as z:
            for member in z.namelist():
                name = Path(member).name
                m = re.fullmatch(r'(\S+) (.+) (\d+)x(\d+)(?: 2024)?\.pdf', name, re.I)
                if not m or m[1] not in PLATES:
                    continue
                code = re.sub(r'(?<!\d)0(?=[1-9])', '', m[1])
                w,h = int(m[3]),int(m[4])
                if restrict and f'{code}-{w}x{h}' not in restrict:
                    continue
                data = z.read(member)
                page = fitz.open(stream=data, filetype='pdf')[0]
                assert not page.get_text().strip() and min(page.rect.width,page.rect.height)>72*5
                ds = page.get_drawings()
                cap = 0
                if code == 'R1-1':
                    assert len(ds) == 7
                    if w == 30:
                        stop_font(ds)
                    cap = w/3
                    ds = ds[:3]
                fills = []
                for d in ds:
                    # MuPDF loses winding for axis-aligned rectangular subpaths
                    # on these mirrored ties and the school bus windows.
                    if code in ('W10-2R','W10-3R','W10-4R','W10-11','W11-8') and any(
                            item[0]=='re' for item in d['items']) and len(d['items'])>1:
                        d['even_odd'] = True
                    for area, color in flat_contours(d, page.rect):
                        rgb = bytes(round(c*255) for c in color).hex()
                        for poly in getattr(area, 'geoms', [area]):
                            if poly.area < 1e-8:
                                continue
                            rings = [list(r.coords)[:-1] for r in [poly.exterior,*poly.interiors]]
                            fills.append((rgb, rings))
                meta = dict(code=code, title=m[2], size=f'{w}x{h}', source=BASE+archive,
                            plate=member, pdfSha256=sha(data), page=1, cap=cap,
                            bounds=[round(v/72,5) for v in (page.rect.width,page.rect.height)])
                # Some PDF media boxes are asymmetric. Use the actual panel center.
                points = [p for _,rings in fills for p in rings[0]]
                x,y = [(max(axis)+min(axis))/2 for axis in zip(*points)]
                if max(abs(x),abs(y)) > .01:
                    meta['artOffset'] = [x,y]
                    fills = [(c,[[(u-x,v-y) for u,v in ring] for ring in rings]) for c,rings in fills]
                yield meta, fills


def draw(file, cells):
    doc = ezdxf.new('R2004')
    doc.units = 1
    doc.header['$INSBASE'] = (0.,0.,0.)
    model = doc.modelspace()
    colors = []
    style = {'layer':'0', 'lineweight':0}
    for meta, fills, x, y in cells:
        for rgb,rings in fills:
            paths = [[(u+x,v+y) for u,v in r] for r in rings]
            fill = model.add_hatch(color=7, dxfattribs=style.copy())
            fill.set_solid_fill(color=7)
            fill.rgb = tuple(bytes.fromhex(rgb))
            colors.append(rgb)
            for i, path in enumerate(paths):
                fill.paths.add_polyline_path(path, is_closed=True, flags=0 if i else 1)
                edge = model.add_lwpolyline(path, format='xy', close=True, dxfattribs=style.copy())
                edge.rgb = tuple(bytes.fromhex(rgb))
                colors.append(rgb)
        if meta['cap']:
            if 'SHS_C60_STOP' not in doc.styles:
                doc.styles.add('SHS_C60_STOP', font=FONT)
            txt = model.add_mtext('STOP', dxfattribs=dict(style, style='SHS_C60_STOP',
                                   char_height=meta['cap'], attachment_point=5, insert=(x,y,0)))
            txt.rgb = (255,255,255)
            colors.append('ffffff')
    doc.saveas(file+'.dxf')
    Path(file+'.rgb').write_text('\n'.join(colors)+'\n')


def encode(source, jobs):
    package = source/'acadsharp.zip'
    assert hashlib.sha512(package.read_bytes()).digest() == base64.b64decode(HASH)
    with zipfile.ZipFile(package) as z:
        Path('ACadSharp.dll').write_bytes(z.read('lib/net8.0/ACadSharp.dll'))
    sdk = Path(shutil.which('dotnet')).resolve().parent
    compiler, = (sdk/'sdk').glob('8.*/Roslyn/bincore/csc.dll')
    reference, = (sdk/'packs/Microsoft.NETCore.App.Ref').glob('8.*/ref/net8.0')
    Path('Face.runtimeconfig.json').write_text(json.dumps({'runtimeOptions':{
        'tfm':'net8.0','framework':{'name':'Microsoft.NETCore.App','version':'8.0.0'}}}))
    shutil.copyfile(ROOT/'pipeline/SignFaces.cs', 'Program.cs')
    Path('jobs.txt').write_text('\n'.join(jobs)+'\n')
    subprocess.run(['dotnet',compiler,'-nologo','-target:exe','-out:Face.dll',
                    *['-r:'+str(p) for p in sorted(reference.glob('*.dll'))],
                    '-r:ACadSharp.dll','Program.cs'],check=True)
    subprocess.run(['dotnet','Face.dll'],check=True)
    for i in range(0,len(jobs),30):
        subprocess.run(['node',ROOT/'pipeline/face_decode.mjs',*jobs[i:i+30]],check=True)


def build(source):
    files = {}
    for meta, fills in plates(source):
        file = meta['code']+'-'+meta['size']
        if file in files:
            assert file == 'R1-1-18x18'
            continue
        print(file, len(fills), flush=True)
        meta['file'] = file+'.dwg'
        files[file] = (meta,fills)
        draw(file, [(meta,fills,0,0)])
    Path('index.json').write_text(json.dumps([m for m,f in files.values()]))
    encode(source, list(files))


if __name__ == '__main__':
    source = Path(sys.argv[1]).resolve()
    (source/'production').mkdir(exist_ok=True)
    os.chdir(source/'production')
    build(source)
