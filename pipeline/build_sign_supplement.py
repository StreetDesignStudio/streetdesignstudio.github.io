"""Build the SDS sign supplement from reviewed panels and the baseline chart.

Run at the repository root with a pinned checkout of the sign inputs:
  python pipeline/build_sign_supplement.py --cards cards.json --ca ca --ttc ready --federal guide --more more \
    --libredwg BIN --libdxfrw BIN/dxfrw-dwg2dxf --output WORK
Input folders: extract_ca_charts.py, extract_ca_ttc.py, extract_fhwa_releases.py.
The cards list is frozen prior to supplementation. Use the existing issued variant for
dimensions when available. Otherwise normalize the long edge of the legend artwork
without implying a fabrication size. Uniform scale is used throughout.
"""
import argparse, hashlib, io, json, math, re, gzip, sys, tempfile, zipfile, os
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from urllib.parse import quote
import numpy as np
import contourpy
import ezdxf
from PIL import Image, ImageDraw, ImageChops
from scipy import ndimage
from shapely.geometry import LineString
from sign_cells import encode, fit
from sign_names import base_name
from build_issued_block_faces import render_pixels

def read(path):
    return json.loads(path.read_text())

def sha(data):
    return hashlib.sha256(data).hexdigest()

PRIMARY={'R4-7a':(24,30),'R10-3a':(9,15),'R10-4a':(9,15),'R10-6a':(24,30)}
DIAMOND=set('C12 C19 C20 C23 C24 C27 C40A C43 C44 C45 C46 SC5 SC9 SC18 SW47A W73'.split())
GROUPS={'regulatory':'regulatory','warning':'warning','ttc':'temporary-traffic-control',
        'school':'school','guide':'guide-and-route-markers'}

# Replace OCR fragments in the original chart with the visible issued legends.
LABELS={
    'R7-8bP':'Van accessible', 'R61-7':'Left or through, right turn only',
    'R61-34':'Two left-turn lanes and one through lane',
    'S21':'Notice to providers of disabled vehicle repair service',
    'SW33':'Safety awareness zone, drive safely',
    'W73B':'Right 2 lanes for exit only',
    'G11-8':'George F. Butler Memorial Bridge, Napa River',
    'G12-2A':'Dedicated to CHP Officer Joe Smith',
    'G66-55':'STAA truck service', 'G66-56aP':'Next exit OK',
    'G81-61P':'Emergency call 9-1-1', 'G81-64aP':'When flashing',
    'G81-67':'Pedestrians prohibited, call 911',
    'SC21':'Caution, frequent stopping and backing. Stay back 100 feet',
    'SC6-3P':'Mon Jan 23, 6 AM–5 PM', 'SC6-4P':'Mon Jan 23 through Fri Jan 27, 6 AM–5 PM',
    'G1-10':'Salinas 50, Roseville 5, Sacramento 23', 'G5':'Roseville 5, Sacramento 23, Oakland 110',
    'G86-13':'Coliseum, exit 44', 'G86-14':'Sacramento Valley National Cemetery, exit 60',
    'G22':'Salinas right turn, ¼ mile', 'G33-1P':'Right arrow plaque',
    'G10B':'Welcome to California', 'G83-2':'I-5 North, Los Angeles, exit 1 mile',
    'G85-2':'Exit 444 A, Main St', 'G85-3':'Exit 444 A, SR 299 North, Redding',
    'G85-4':'Exits 102 A and B, I-80', 'G85-5':'Exit 444 A, Oakland Rd East',
    'G85-6':'Exit 444 A, US 101 North, Eureka', 'G85-11':'Exit 444 A, street exit',
    'G88-13':'Exit 444 A, Second St, exit only', 'G95A-1':'Park and ride, exit 67',
    'SG2':'El Camino Real', 'SG2A':'El Camino Real, horizontal',
    'G13-1A':'Mission Santa Cruz, 2 miles', 'G14A':'Sutter’s Fort, marker 500 feet ahead',
    'S29':'Historic bridge, Purdon Bridge 1895', 'S29-1':'Historic bridge, Rancho Murieta Bridge 1908',
    'S29-2':'Historic bridge, Rancho Murieta Bridge 1908, 2 miles',
    'C44':'Trucks entering and exiting',
}

def sources(args):
    cards={r['code']:r for r in read(args.cards)}
    sizes=read(Path('data/signs/ca_sizes.json'))
    standards={r['code']:r for r in json.load(gzip.open('data/reference/cad-standards/sign-standards.json.gz'))['records'].values()}
    panels={}
    for d in (args.ttc,args.ca,args.federal,args.more):
        if not d:continue
        for r in read(d/'manifest.json'):
            code=r['code']
            if d==args.ttc:
                if code in ('C30(CA)','C30A(CA)'):continue # already in catalogue
                cards[code]={'category':'ttc','signUrl':'/signs/?q='+quote(code)}
            if d==args.more:
                if code in cards:raise ValueError('Duplicate chart entry '+code)
                cards[code]={'category':r['category'],'signUrl':'/signs/?q='+quote(code)}
            if code not in cards:continue
            if code in panels:raise ValueError('Duplicate artwork '+code)
            if d==args.ca:
                std=standards.get(code,{})
                if (std.get('referenceFace') or {}).get('specification'):
                    r['specUrl']=std['referenceFace']['specification']
                if std.get('size'):
                    r['width'],r['height']=std['size']
                else:
                    dims=next((x for x in sizes.get(code,{}).get('cols',{}).values() if re.fullmatch(r'\d+ x \d+',x or '')),None)
                    if dims:r['width'],r['height']=map(int,dims.split(' x '))
            panels[code]=dict(r,path=d/r['image'])
    for code,(w,h) in PRIMARY.items():
        path=Path('public'+cards[code]['image'])
        panels[code]=dict(code=code,width=w,height=h,source='FHWA SHS 2024, Releases 1–4',sourceUrl=cards[code]['image'],
                          path=path,sha256=sha(path.read_bytes()),name=cards[code]['name'])
    for code,r in panels.items():
        slug=re.sub(r'[^a-z0-9-]','',code.lower())
        card=cards[code]
        yield dict(r,id='issued-'+slug,blockName=base_name(code),category=card['category'],signUrl=card['signUrl'])

def dimensions(r,aspect):
    w,h=r.get('width'),r.get('height')
    diamond=r['code'].split('(')[0] in DIAMOND
    if w and h and abs(w/h/aspect-1)<.055:
        if diamond:
            return (w*math.sqrt(2),h*math.sqrt(2),'published reference size',f'{w:g} in sides')
        return w,h,'published reference size',f'{w:g} × {h:g} in'
    a,b=(30,30/aspect) if aspect>=1 else (30*aspect,30)
    return round(a,5),round(b,5),'Normalized block: size not published',''

def get_ink(im,code):
    rgb=np.asarray(im).astype(np.int16)
    red,green,blue=rgb.transpose(2,0,1)
    light=.299*red+.587*green+.114*blue
    length=max(light.shape)
    # The warm substrate and the fluorescent pink W86 are white in the legend.
    warm=(red>145)&(green>94)&(blue<green-29)
    ink=(light<165)&~warm
    if code=='W86(CA)':ink=red<124
    if code.startswith(('C48','C49','C50','C51')):
        # These layouts have two distinct uses of orange. Retain the footer,
        # logo and agency placeholders on white and reverse the header band.
        band=warm.mean(axis=1)>.38
        cut=np.flatnonzero(band[:len(band)//3])[-1]+1
        ink[cut:]=(light[cut:]<195)|warm[cut:]
        ink[cut-1:cut+1]=True
    if code in ('G11-8(CA)','G11-4.1(CA)','G11-5(CA)','G11-6(CA)'):ink|=warm
    if code in ('G11-6(CA)','G11-7(CA)','G11-10(CA)'):
        field=ndimage.binary_fill_holes(light<246)
        ink|=field&~ndimage.binary_erosion(field,iterations=5)
    if code in ('G30aP(CA)','G30bP(CA)'):
        # The poppy and its stem are light against the dark field.
        ink=(blue>red+32)&(blue>green+12)|(light<70)&(np.ptp(rgb,axis=2)<22)|((red>green+22)&(light<120))
    if code=='G200-82(CA)':
        ink=light<109
    if code=='S32A(CA)':
        ink=light<202
    if code.startswith('S32-'):
        # Reverse the ink on the pale aqua field. Use the illustration's
        # original linework to separate its juxtaposed colors.
        aqua=(red<127)&(green>148)&(blue>green-11)&(blue>130)
        line=(np.ptp(rgb,axis=2)<23)&(light<93)
        ink=aqua|ndimage.binary_dilation(line,iterations=1)
    if code=='S36(CA)':
        ink=light<181
        field=light<237
        ink|=field&~ndimage.binary_erosion(field,iterations=5)
    if code=='G10B(CA)':ink&=~((green>blue+22)&(red<160))
    if code=='SC19(CA)':
        cut=len(ink)//2
        ink[cut:]|=warm[cut:]
    if code=='G86-7(CA)':
        shield=((blue>green+30)|(red>green+50))
        ink&=~(ndimage.binary_dilation(shield,iterations=4)&~shield)
    # Illuminate dark numerals on variable displays and keep a visible dividing
    # line when adjacent colored backgrounds share the same monochrome shade.
    if code.startswith('D9-16'):
        ink &= ~((red>57)&(red<200)&(np.ptp(rgb,axis=2)<12))
    if code.startswith(('E8-','E7-','D9-16','M10-3','I2-5','G11-8','C48','C49','C50','C51')):
        dark=(np.ptp(rgb,axis=2)<18)&(light<65)
        if code=='M10-3': dark=(green>red+29)&(blue>55)&(red<45)
        if dark.any():
            gap=ndimage.binary_dilation(dark,iterations=max(1,round(length*.002)))&~dark
            ink &= ~gap
    # Retain the document's field boundary if its outer fill drops out.
    if code.startswith(('C20A(','C20B(','E11-','E13-','M1-6','W86(')):
        field=ndimage.binary_fill_holes((rgb.min(axis=2)<165))
        ink|=field&~ndimage.binary_erosion(field,iterations=max(1,round(length*.0025)))
    return ink

def trace(ink,w,h):
    rows,cols=ink.shape
    scale=min(w/cols,h/rows)
    contour=contourpy.contour_generator(z=np.pad(ink.astype(np.uint8),1),fill_type='OuterOffset')
    polys,cuts=contour.filled(.5,2)
    doc=ezdxf.new('R2000');doc.units=1
    hatch=doc.modelspace().add_hatch(color=7)
    hatch.dxf.color=0
    for poly,offsets in zip(polys,cuts):
        for n,(a,b) in enumerate(zip(offsets,offsets[1:])):
            pts=poly[a:b]
            if len(pts)<=5:continue
            path=LineString(pts).simplify(.95,preserve_topology=False)
            if len(path.coords)<4:continue
            loop=[(round((x-.5-cols/2)*scale,5),round((rows/2-y+.5)*scale,5)) for x,y in list(path.coords)[:-1]]
            hatch.paths.add_polyline_path(loop,is_closed=True,flags=1 if n==0 else 0)
    if not hatch.paths:raise ValueError('No paths')
    f=io.StringIO();doc.write(f)
    pairs=list(zip(*[iter(f.getvalue().splitlines())]*2));tags=[]
    for k,v in pairs[pairs.index(('  2','ENTITIES'))+1:]:
        if int(k)==0 and v=='ENDSEC':break
        if int(k) not in (5,330):tags.extend([k,v])
    return '\n'.join(tags)+'\n',[-w/2,-h/2,w/2,h/2]

def loops(path,name):
    hatch=ezdxf.readfile(path).blocks[name][0]
    if hatch.dxftype()!='HATCH' or hatch.dxf.layer!='0':raise ValueError('Block layer or hatch')
    return [np.asarray(r.vertices)[:,:2] for r in hatch.paths]

def readback(tmp,name,bounds,ink):
    expected=loops(tmp/'cell.dxf',name)
    for f in ('rt.dxf','rw.dxf'):
        actual=loops(tmp/f,name)
        if len(actual)!=len(expected):raise ValueError('Hatch islands changed on '+f)
        if any(a.shape!=b.shape or np.max(abs(a-b))>.00001 for a,b in zip(expected,actual)):
            raise ValueError('Vertices differ after '+f)
    s,x,y=fit(bounds); w,h=bounds[2]*2,bounds[3]*2
    rows,cols=ink.shape
    factor=min(w/cols,h/rows)*s
    check=Image.new('1',(cols,rows))
    for ring in actual:
        pts=(ring-[x,y])*[1/factor,-1/factor]+[cols/2,rows/2]
        off=np.floor(pts.min(axis=0)).astype(int);hi=np.ceil(pts.max(axis=0)).astype(int)
        box=(*off,*hi+1)
        piece=Image.new('1',tuple(hi-off+1))
        ImageDraw.Draw(piece).polygon((pts-off).ravel().tolist(),fill=1)
        check.paste(ImageChops.logical_xor(check.crop(box),piece),box)
    rendered=np.asarray(check)
    overlap=np.count_nonzero(ink&rendered)/np.count_nonzero(ink|rendered)
    if overlap<.90:raise ValueError(f'CAD silhouette mismatch {overlap:.3%}')
    return ImageChops.invert(check.convert('L')),round(overlap,5)

def webp(im,size):
    small=im.copy();small.thumbnail((size,size),Image.Resampling.LANCZOS)
    buf=io.BytesIO();small.save(buf,'WEBP',lossless=True,method=3)
    return buf.getvalue()

def build(job):
    args,r=job;code=r['code'];key=r['id'];name=r['blockName']
    directory=args.output/'work'/key
    directory.mkdir(parents=True,exist_ok=True)
    if (directory/'receipt.json').is_file() and args.resume:return
    im=Image.fromarray(render_pixels(r['path'],1200))
    if code in ('S21(CA)','G81-64aP(CA)'):
        im=im.resize((im.width*2,im.height*2),Image.Resampling.LANCZOS)
    ink=get_ink(im,code)
    if not .01<ink.mean()<.983:raise ValueError('Empty or solid panel')
    w,h,status,label=dimensions(r,im.width/im.height)
    fragment,bounds=trace(ink,w,h)
    geom=gzip.compress(fragment.encode(),mtime=0)
    with tempfile.TemporaryDirectory() as temp:
        tmp=Path(temp)
        data,record,warnings=encode(r,fragment,bounds,tmp,args.libredwg,args.libdxfrw)
        if warnings-{'MATERIAL','MLEADERSTYLE'}:raise ValueError(str(warnings))
        cad,iou=readback(tmp,name,bounds,ink)
    path='individual/'+GROUPS[r['category']]+'/'+name+'.dwg'
    asset='/signs/extra/'+key
    opt=dict(id=key,code=code,name=r['name'],blockName=name,file=path,width=w,height=h,
             sizeStatus=status,sizeLabel=label,variant='Issued layout',
             preview=asset+'-cad.webp',chartImage=asset+'.webp',
             aliases=list(dict.fromkeys([code,*r.get('aliases',[])])),signUrl=r['signUrl'],
             sha256=sha(data),bytes=len(data),downloadUrl='/downloads/sign-blocks/'+quote(path,safe='/()'),
             source=r['source'],sourceUrl=r['sourceUrl'],category=r['category'])
    for field in ('specUrl','sizeNote','pdfPage','page','figure','hand','sourceTitle'):
        if field in r:opt[field]=r[field]
    if code in ('G85-4(CA)','G85-11(CA)'):
        opt['layoutNote']='The example destination names are truncated in the issued figure.'
    meta=dict(name=name,sha256=sha(geom),bytes=len(geom),entities=1,bounds=bounds)
    audit=dict(code=code,sourceSha256=r['sha256'],panelSha256=sha(r['path'].read_bytes()),
               overlap=iou,encoderAddedObjects=sorted(warnings),readers=['LibreDWG','libdxfrw'])
    for k,v in {'native.dwg':data,'face.dxf.gz':geom,'color.webp':webp(im,480),'cad.webp':webp(cad,360)}.items():
        (directory/k).write_bytes(v)
    (directory/'receipt.json').write_text(json.dumps([opt,meta,audit]))

def safe_build(job):
    try:build(job)
    except Exception as exc:
        print('FAIL',job[1]['code'],str(exc),flush=True)
        return False
    return True

def pack(args,rows):
    options=[];index={};audit={};names=set()
    tmp=args.output/'staging.zip'
    with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for r in rows:
            key=r['id'];directory=args.output/'work'/key
            opt,metadata,receipt=read(directory/'receipt.json')
            if opt['code'].endswith('(CA)'):
                opt['name']=LABELS.get(opt['code'][:-4],opt['name']).replace('Hov ','HOV ')
            if not opt['sizeLabel'] and r.get('width') and r.get('height'):
                opt['sizeNote']='The published dimensions and example have different proportions. The legend preserves the example artwork at a normalized scale.'
            if not opt['name'].strip():raise ValueError('Missing display name '+key)
            name=opt['blockName']
            if name!=r['blockName'] or name!=metadata['name'] or name in names:
                raise ValueError('Wrong or duplicate block name '+name)
            names.add(name)
            if key in index:raise ValueError(key)
            options.append(opt);index[key]=metadata;audit[key]=receipt
            for src,dst in [('native.dwg',opt['file']),('face.dxf.gz','geometry/'+key+'.dxf.gz'),
                            ('cad.webp',opt['preview'][1:]),('color.webp',opt['chartImage'][1:])]:
                z.writestr(dst,(directory/src).read_bytes())
        for src,data in [('options',options),('geometry',index),('audit',audit)]:
            z.writestr(src+'.json',json.dumps(data,ensure_ascii=False,separators=(',',':')))
    tmp.replace(args.output/('sample.zip' if args.only else 'sign-supplement.zip'))
    print('Verified',len(rows),'signs. Minimum readback intersection over union:',min(a['overlap'] for a in audit.values()))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('cards','ca','ttc','federal','libredwg','libdxfrw','output'):
        p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--more',type=Path,help='Additional Caltrans official index panels')
    p.add_argument('--jobs',type=int,default=4)
    p.add_argument('--only',nargs='*')
    p.add_argument('--resume',action='store_true',help='Reuse verified outputs after interruption. Use only when inputs are unchanged.')
    args=p.parse_args()
    rows=[r for r in sources(args) if not args.only or r['code'] in args.only]
    with ProcessPoolExecutor(args.jobs) as pool:
        results=list(pool.map(safe_build,[(args,r) for r in rows]))
    if not all(results):sys.exit(1)
    pack(args,rows)
