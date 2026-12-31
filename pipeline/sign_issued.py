"""Build jurisdiction panels from the printed measurements and checked source runs.

Run with one directory containing the issuer PDFs and the pinned ACadSharp package.
No supplied or substitute font program is read from the PDFs.
"""
from pathlib import Path
from collections import Counter
import io, os, sys, math, re, json, zipfile
import xml.etree.ElementTree as ET
import ezdxf, fitz
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union
from svgpathtools import parse_path
from sign_faces import encode, sha, ROOT, curves
from adot_sign_faces import blank
from issued_words import subset, WORDS

PUB=ROOT/'public'
WHITE='ffffff'
BLACK='000000'
sources={
    'OR':'https://www.oregon.gov/odot/Engineering/Documents_TrafficStandards/Sign-Policy-2026.pdf',
    'UT':'https://drive.google.com/file/d/1Ihdf08aQYNCpvmJ05hPJ1Rj-9wo5JHaQ/view?usp=sharing',
    'ID':'https://apps.itd.idaho.gov/apps/manuals/Sign_Supplement.pdf'}
fonts={}
panels=[]


def face(area,issuer,code,title,date,w,h,page,pdf,source=None):
    source=source or sources[area]
    size='%gx%g'%(w,h)
    file=area+'-'+code.replace('(CA)','')+'-'+size+'.dwg'
    row=dict(code=code,title=title,size=size,bounds=[w,h],cap=0,source=source,page=page,
        drawingDate=date,pdfSha256=sha(pdf.read_bytes()),file=file,
        bindings=[[area,issuer,code,size,source,page,date,0]],legends=[])
    motifs=[]
    panels.append((row,motifs))
    return row,motifs


def fill(motifs,color,poly):
    if poly.is_empty:return
    if poly.geom_type!='Polygon':
        for p in poly.geoms:
            if p.area>1.e-9:fill(motifs,color,p)
        return
    assert poly.is_valid
    paths=[list(r.coords)[:-1] for r in [poly.exterior,*poly.interiors]]
    motifs.append((color,paths))


def panel(motifs,w,h,r,inset,border,bg,ink):
    def frame(d):return blank(w-2*d,h-2*d,r-d)
    fill(motifs,bg,frame(0))
    fill(motifs,ink,frame(inset).difference(frame(inset+border)))


def legend(row,motifs,t,i,word,rgb,series):
    run,font,delta=subset(t,i,word)
    assert delta<.001
    key=run['style']
    path='SDS-SHS-'+key+'.ttf'
    assert fonts.setdefault(path,font)==font
    run.update(file=path,sha256=sha(font),rgb=rgb,series=series)
    row['legends'].append(run)
    motifs.append((rgb,run))


def oregon(root):
    src=root/'or.pdf'
    book=fitz.open(src)
    for page,code,title,sequence in [
        (29,'OR3-5TD','Left and right turns', [140,-142,-143,178,-177,176,175,-174,173,172,-171,170,-169,168,-161,-167,162,-163,-164,165,-166,146,141]),
        (30,'OR3-5TT','Through, left and right', [161,-162,-163,164,-165,166,167,-168,169,170,-171,172,-173,-174,-175,176,-181,-185,189,200,201,-218,217,-216,-215,213,-214,-222,221,-220,219,223])]:
        p=book[page-1]
        assert code in p.get_text() and 'October 2018' in p.get_text()
        g=p.get_drawings()
        ring=[]
        for j in sequence:
            path,=curves(g[abs(j)]['items'],.00002)
            if j<0:path.reverse()
            if ring:
                if j==201: # two overlapping vertical dimension segments
                    assert abs(path[0].real-ring[-1].real)<.04 and path[0].imag<ring[-1].imag
                    path[0]=ring[-1]
                assert abs(path[0]-ring[-1])<.81,(j,path[0],ring[-1])
                joint=(path[0]+ring[-1])/2
                ring[-1]=path[0]=joint
            ring.extend(path[1:] if ring else path)
        # Close drafting gaps at the printed common intersection of the adjoining edges.
        assert abs(ring[0]-ring[-1])<.1
        ring[0]=ring[-1]=(ring[0]+ring[-1])/2
        symbol=Polygon([(z.real,-z.imag) for z in ring])
        from shapely.validation import explain_validity
        assert symbol.is_valid,(code,explain_validity(symbol))
        x,y,u,v=symbol.bounds
        scale=23/(u-x)
        pts=[((a-(u+x)/2)*scale,(b-y)*scale-10.25) for a,b in symbol.exterior.coords]
        # 7.5 inches below the centreline to spring, plus 2.75 to the foot.
        assert abs(pts[1][0]-1.25)<.01
        assert abs(pts[2][1]+7.5)<.04,pts[:4]
        row,m=face('OR','ODOT',code,title+' · overhead','2018-10',30,36,page,src)
        row['detail']='January 2026 Sign Policy and Guidelines, Figure and Table '+str(page-25)+'. Approved September 1998. White Type IX or XI, black non-reflective legend. Overhead only.'
        row['radius'],row['border'],row['inset']=2.25,.875,.625
        panel(m,30,36,2.25,.625,.875,WHITE,BLACK)
        fill(m,BLACK,Polygon(pts))


def idaho(root):
    src=root/'id.pdf'
    doc=fitz.open(src)
    p=doc[21]
    g=p.get_drawings()
    assert '901P' in p.get_text() and '12/2016' in p.get_text()
    field=g[0]['rect']
    w,h=30,24
    row,m=face('ID','ITD','W16-901P','Open range plaque','2016-12',w,h,22,src)
    row.update(radius=1.875,border=.75,inset=.5,detail='ITD Sign Supplement, April 2020. Two 5 inch Series C legends on reflective yellow.')
    panel(m,w,h,1.875,.5,.75,'ffcd00',BLACK)
    for word,indices,baseline,width in [('OPEN',[67,82,85,88],10.5,13.95),('RANGE',[102,106,109,120,123],18.5,17.30)]:
        art=[]
        for i in indices:
            assert g[i]['fill'] is not None
            loops=curves(g[i]['items'],.00002)
            art.append({'loops':[[v for a in path for v in ((a.real-field.x0)*72*w/field.width,
                                                             (a.imag-field.y0)*72*h/field.height)] for path in loops]})
        xs=[v/72 for a in art for r in a['loops'] for v in r[::2]]
        assert abs(max(xs)-min(xs)-width)<.012
        legend(row,m,dict(art=art),0,word,BLACK,'C')
        run=row['legends'][-1]
        assert abs(run['height']-5)<.01 and abs(run['y']-baseline)<.01
        run.update(y=baseline,height=5)


def utah(root):
    src=root/'UT.pdf'
    doc=fitz.open(src)
    alphabet=json.loads((PUB/'js/sign-alphabets.json').read_text())['series']['D']['letters']
    for page,h,code,title,lines in [
        (278,48,'IS13-1a','Begin check 500 ft',[[('BEGIN',9.31,29.38)],[('CHECK',7.56,32.88)],[('500',4.81,19.63),('FT',32.44,10.75)]]),
        (279,30,'IS13-1b','End check',[[('END',14.5,19)],[('CHECK',7.56,32.88)]])]:
        p=doc[page-1]
        assert code in p.get_text() and 'White on Green' in p.get_text()
        field=p.get_drawings()[0]['rect']
        spans=[s for b in p.get_text('rawdict')['blocks']for l in b.get('lines',[])for s in l['spans']if s['size']>30]
        row,m=face('UT','UDOT',code,title+' · speedometer check','2013-11-19',48,h,page,src)
        row.update(radius=3,border=1,inset=0,detail='Utah Standard Highway Signs Supplement. Series D at 8 inches. Pair placement measured from the printed layout.')
        panel(m,48,h,3,0,1,'006b54',WHITE)
        for idx,(span,parts) in enumerate(zip(spans,lines,strict=True)):
            assert span['font']=='HighwayDPlus'
            chars=[c for c in span['chars'] if c['c']!=' ']
            base=[14,28,42][idx] if h==48 else [12.75,25.25][idx]
            assert abs((span['origin'][1]-field.y0)*h/field.height-base)<.015
            for word,left,width in parts:
                art=[]
                for c in word:
                    ch=chars.pop(0)
                    assert ch['c']==c
                    x=(ch['origin'][0]-field.x0)*48/field.width
                    _,xmin,_,xmax,_,d=alphabet[c]
                    if not art:assert abs(x-left)<.015
                    loops=[]
                    for piece in d[1:-1].split('ZM'):
                        loop=[]
                        for pair in piece.split():
                            a,b=map(float,pair.split(','))
                            loop.extend([(x+(a-xmin)*.008)*72,(base+b*.008)*72])
                        loops.append(loop)
                    art.append({'loops':loops})
                first=min(v for poly in art[0]['loops'] for v in poly[::2])/72
                delta=x+(xmax-xmin)*.008-first-width
                assert abs(delta)<.08,(word,delta)
                # Published overall widths govern the interletter advance, never scale the glyph.
                gap=delta/(len(word)-1)
                for letter,piece in enumerate(art):
                    for loop in piece['loops']:
                        loop[::2]=[x-gap*letter*72 for x in loop[::2]]
                legend(row,m,dict(art=art,nominalCap=8,baseline=base),0,word,WHITE,'D')
                run=row['legends'][-1]
                run.update(x=left,y=base,height=8,sourceWidth=width,spacingCorrectionIn=round(-gap,5))
            assert not chars


def california(root):
    forms=json.loads((PUB/'js/sign-official.json').read_bytes())['templates']
    for t in forms:
        if t['authority']!='Caltrans':continue
        code=t['code']
        w,h=t['w'],t['h']
        src=root/(code[:-4]+'.pdf')
        assert sha(src.read_bytes())==t['sourceSha256']
        row,m=face('CA','Caltrans',code,t['title'],'2010-01-21' if code=='R30E(CA)' else t['source'][-10:],w,h,1,src,t['page'])
        row['detail']='Caltrans sign specification, '+code+', '+row['drawingDate']+'. Install the measured Caltrans word subsets before opening.'
        skipped=set()
        field=blank(w,h,1.5)
        fill(m,WHITE,field)
        for i,elem in enumerate(ET.fromstring('<svg>'+t['fixed']+'</svg>')):
            if i in WORDS[code]:
                word=WORDS[code][i]
                rgb=elem.get('fill').strip('#')
                assert len(rgb)==6
                legend(row,m,t,i,word,rgb,'Caltrans '+code)
                skipped.update(range(i,i+len(word)))
            if i in skipped or i==0: continue
            paths=[]
            for part in parse_path(elem.get('d')).continuous_subpaths():
                pts=[]
                for segment in part:
                    n=1 if segment.__class__.__name__=='Line' else max(8,math.ceil(segment.length()/4))
                    pts.extend(segment.point(k/n) for k in range(n))
                pts.append(part.end)
                paths.append([(v.real/72-w/2,h/2-v.imag/72) for v in pts])
            if elem.get('fill','None')!='None':
                region=Polygon()
                for pts in paths:
                    if len(pts)>2:region=region.symmetric_difference(Polygon(pts).buffer(0))
                if region.area>0:fill(m,elem.get('fill')[1:],field.intersection(region))
            if elem.get('stroke'):
                wide=float(elem.get('stroke-width'))
                if wide<3 and i==1:continue  # printer cut line, not the colored border
                for pts in paths:
                    if len(pts)<2:continue
                    band=LineString(pts).buffer(wide/144,cap_style='flat',join_style='mitre',
                                    mitre_limit=float(elem.get('stroke-miterlimit',4)))
                    fill(m,elem.get('stroke')[1:],field.intersection(band))
        assert skipped


def layout(cells):
    for r,m,dx,dy in cells:
        w,h=r['bounds']
        for color,geom in m:
            if isinstance(geom,dict):
                yield color,dict(geom,x=geom['x']-w/2+dx,y=h/2-geom['y']+dy)
            else:
                yield color,[[(x+dx,y+dy) for x,y in path]for path in geom]


def write(name,cells):
    doc=ezdxf.new('R2004')
    doc.units=1
    doc.header['$INSBASE']=(0,0,0)
    model=doc.modelspace()
    style={'layer':'0','lineweight':0}
    rgb=[]
    for color,obj in layout(cells):
        ink=tuple(bytes.fromhex(color))
        if isinstance(obj,dict):
            key='SHS_'+obj['style']
            if key not in doc.styles:doc.styles.add(key,font=obj['file'])
            text=model.add_mtext(obj['value'],dxfattribs=dict(style,style=key,
                 char_height=obj['height'],attachment_point=7,insert=(obj['x'],obj['y'],0)))
            text.rgb=ink
            rgb.append(color)
        else:
            hatch=model.add_hatch(dxfattribs=style.copy())
            hatch.set_solid_fill(color=7)
            hatch.rgb=ink
            rgb.append(color)
            for i,pts in enumerate(obj):
                hatch.paths.add_polyline_path(pts,is_closed=True,flags=0 if i else 1)
                edge=model.add_lwpolyline(pts,format='xy',close=True,dxfattribs=style.copy())
                edge.rgb=ink
                rgb.append(color)
    doc.saveas(name+'.dxf')
    Path(name+'.rgb').write_text('\n'.join(rgb)+'\n')


def inspect(name,cells,meta):
    doc=ezdxf.readfile(name+'.decoded.dxf')
    items=[e for b in doc.blocks for e in b]
    assert len(doc.blocks)==2 and items==list(doc.modelspace())
    assert doc.units==1 and tuple(doc.header['$INSBASE'])==(0,0,0)
    for e in items:
        assert e.dxftype() in ('MTEXT','HATCH','LWPOLYLINE')
        assert e.dxf.layer=='0' and not e.dxf.get('invisible',0) and e.dxf.lineweight==0
    assert not doc.layers.get('0').is_off() and not doc.layers.get('0').is_frozen()
    rendered=[]
    stream=iter(items)
    for color,obj in layout(cells):
        e=next(stream)
        assert bytes(e.rgb).hex()==color
        if isinstance(obj,dict):
            assert e.dxftype()=='MTEXT' and e.text==obj['value']
            assert e.dxf.style=='SHS_'+obj['style'] and doc.styles.get(e.dxf.style).dxf.font==obj['file']
            assert sha(fonts[obj['file']])==obj['sha256']
            verify_letters(obj)
            assert e.dxf.attachment_point==7 and abs(e.dxf.char_height-obj['height'])<1e-7
            assert math.dist(tuple(e.dxf.insert),(obj['x'],obj['y'],0))<1e-7
            rendered.append((color,dict(obj,x=e.dxf.insert.x,y=e.dxf.insert.y,value=e.text,height=e.dxf.char_height)))
        else:
            assert e.dxftype()=='HATCH' and e.dxf.solid_fill and e.dxf.hatch_style==0 and e.dxf.pattern_name=='SOLID'
            paths=[]
            for boundary,pts in zip(e.paths,obj,strict=True):
                assert boundary.type.name=='POLYLINE' and boundary.is_closed
                edge=next(stream)
                assert edge.dxftype()=='LWPOLYLINE' and edge.closed and bytes(edge.rgb).hex()==color
                assert not edge.dxf.get('const_width',0)
                path=[]
                for (x,y,b),(a,c,s,t,bulge),pt in zip(boundary.vertices,edge.get_points('xyseb'),pts,strict=True):
                    assert s==t==bulge==b==0
                    assert max(math.dist((x,y),pt),math.dist((a,c),pt))<1e-6
                    path.append((x,y))
                assert len(path)>=3
                paths.append(path)
            rendered.append((color,paths))
    assert next(stream,None) is None
    data=Path(name+'.dwg').read_bytes()
    meta.update(sha256=sha(data),bytes=len(data),spaces=len(doc.blocks),entities=dict(Counter(e.dxftype()for e in items)))
    if 'bounds' in meta:
        w,h=meta['bounds']
        pts=[p for c,g in rendered if isinstance(g,list)for path in g for p in path]
        xx,yy=zip(*pts)
        extents=[min(xx),min(yy),max(xx),max(yy)]
        assert math.dist(extents,[-w/2,-h/2,w/2,h/2])<.001
        meta.update(extents=extents,face=sha(json.dumps(rendered,sort_keys=True).encode()))
        draw_preview(rendered,w,h).save(name+'.png')


def verify_letters(obj):
    from fontTools.ttLib import TTFont
    font=TTFont(io.BytesIO(fonts[obj['file']]))
    chars=[font.getBestCmap()[ord(c)] for c in obj['value']]
    assert font['OS/2'].sCapHeight==8000
    if 'sourceWidth' in obj:
        span=sum(font['hmtx'][c][0] for c in chars[:-1])+font['glyf'][chars[-1]].xMax
        if 'kern' in font:
            kern=font['kern'].kernTables[0].kernTable
            span+=sum(kern.get(pair,0) for pair in zip(chars,chars[1:]))
        delta=span*obj['height']/8000-obj['sourceWidth']
        assert abs(delta)<.002,(obj['value'],delta)


def draw_preview(rendered,w,h):
    k=40
    size=(round(k*w),round(k*h))
    img=Image.new('RGB',size,'white')
    for color,obj in rendered:
        if isinstance(obj,dict):
            font=ImageFont.truetype(io.BytesIO(fonts[obj['file']]),round(k*obj['height']))
            pos=((obj['x']+w/2)*k,(h/2-obj['y'])*k)
            ImageDraw.Draw(img).text(pos,obj['value'],font=font,fill='#'+color,anchor='ls')
        else:
            mask=Image.new('L',size)
            draw=ImageDraw.Draw(mask)
            for i,path in enumerate(obj):
                draw.polygon([((x+w/2)*k,(h/2-y)*k) for x,y in path],fill=0 if i else 255)
            img.paste('#'+color,(0,0,*size),mask)
    return img.resize((round(w*12),round(h*12)),Image.Resampling.LANCZOS)



def florida(root):
    catalog=json.loads((PUB/'js/florida-sign-packages.json').read_text())
    alphabet=json.loads((PUB/'js/sign-alphabets.json').read_text())['series']['C']['letters']
    for idx,code,title,w,border,inset,words in [
        (7,'FTP-037-25','Florida law',36,.4,0,[('FLORIDA',3.7,17.9),('LAW',24.2,8.1)]),
        (20,'FTP-205-25','Golf cart on sidewalk plaque',42,.8,.5,[('ON',3.9,6.4),('SIDEWALK',13,25.1)]),
        (24,'FTP-204-25','Golf cart crossing plaque',24,.8,.5,[('X-ING',5.5,13)])]:
        archive=root/('FL-'+str(idx)+'.zip')
        record=catalog[idx]
        assert sha(archive.read_bytes())==record[4]['sha256'] and code in record[1]
        with zipfile.ZipFile(archive) as z:
            member,=[n for n in z.namelist() if n.lower().endswith('.pdf')]
            pdf=z.read(member)
        doc=fitz.open(stream=pdf,filetype='pdf')
        p=doc[0]
        assert 'C 2K' in p.get_text() and doc.metadata['modDate'].startswith('D:20260626')
        field=p.get_drawings()[10]
        rect=field['rect']
        bg=bytes(round(a*255)for a in field['fill']).hex()
        assert abs(rect.width*12/rect.height-w)<.07
        chars=sorted([(c['origin'][0],c['c']) for b in p.get_text('rawdict')['blocks']
                      for l in b.get('lines',[]) for s in l['spans'] if s['size']>20
                      for c in s['chars'] if c['c']!=' '])
        url=record[2].replace('fdotwww.blob.core.windows.net/sitefinity','www.fdot.gov')
        row,m=face('FL','FDOT',code,title,'2026-06-26',w,12,1,archive,url)
        row.update(archiveSha256=row['pdfSha256'],member=member,pdfSha256=sha(pdf),radius=1.5,
                   border=border,inset=inset,detail='FDOT Highway Sign Library. Series C 2K. PDF modification date only. See the printed code inside the package.')
        panel(m,w,12,1.5,inset,border,bg,BLACK)
        for word,left,length in words:
            art=[]
            for c in word:
                pos,value=chars.pop(0)
                assert c==value
                x=(pos-rect.x0)*w/rect.width
                if not art:assert abs(left-x)<.13,(left,x)
                _,xmin,_,xmax,_,d=alphabet[c]
                loops=[]
                for piece in d[1:-1].split('ZM'):
                    loop=[]
                    for pair in piece.split():
                        a,b=map(float,pair.split(','))
                        loop.extend([(x+(a-xmin)*.004)*72,(8+b*.004)*72])
                    loops.append(loop)
                art.append(dict(loops=loops))
            first=min(v for path in art[0]['loops']for v in path[::2])/72
            end=x+(xmax-xmin)*.004
            correction=(length-(end-first))/(len(word)-1)
            assert abs(correction)<.13,(word,correction)
            for j,glyph in enumerate(art):
                for path in glyph['loops']:
                    path[::2]=[v+j*72*correction for v in path[::2]]
            legend(row,m,dict(art=art,nominalCap=4,baseline=8),0,word,BLACK,'C 2K')
            row['legends'][-1].update(x=left,y=8,height=4,sourceWidth=length,spacingCorrectionIn=round(correction,5))
        assert not chars

def build(root):
    for add in [oregon,idaho,utah,california,florida]:add(root)
    rows=[r for r,m in panels]
    sheets=[]
    jobs={Path(r['file']).stem:(r,[(r,m,0,0)]) for r,m in panels}
    for area in sorted({r['bindings'][0][0] for r in rows}):
        members=[(r,m) for r,m in panels if r['bindings'][0][0]==area]
        n=math.ceil(math.sqrt(len(members)))
        cells=[(r,m,(i%n-(n-1)/2)*54,((math.ceil(len(members)/n)-1)/2-i//n)*54)
               for i,(r,m) in enumerate(members)]
        name=area+'-sheet'
        sheet=dict(area=area,file=name+'.dwg',placements=[[r['file'],x,y]for r,m,x,y in cells])
        jobs[name]=(sheet,cells)
        sheets.append(sheet)
    for name,(meta,cells) in jobs.items():write(name,cells)
    encode(root,list(jobs))
    for name,(meta,cells) in jobs.items():inspect(name,cells,meta)
    Path('issued.json').write_text(json.dumps(dict(faces=rows,sheets=sheets)))
    with zipfile.ZipFile('SDS-Issuer-fonts.zip','w') as z:
        for path,data in sorted(fonts.items()):
            z.writestr(zipfile.ZipInfo(path),data,compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo('README.txt'),'''Install the TTF files and restart CAD before opening the panels.
These SDS word subsets are built from the measured issuer lettering or the specified FHWA series.
Use only for the words in the manifest. Check native pair spacing, insertion, save and plot.
The Utah Series D styles use the positions on the issued 2013 drawing. No vendor font file is included.
''')
    print('Independently decoded',len(jobs),'files and checked',len(fonts),'fonts.')




def publish(root):
    """Replace only the sign sets owned by this generator in an existing release."""
    import base64
    from shutil import copyfile
    dest=PUB/'downloads/sign-faces'
    index=PUB/'js/sign-faces.json'
    data=json.loads(index.read_bytes())
    stage=root/'issued'
    extra=json.loads((stage/'issued.json').read_bytes())
    for key in ('faces','sheets'):
        updated={r['file'] for r in extra[key]}
        data[key]=[r for r in data[key]if r['file'] not in updated]
        for r in extra[key]:
            src=stage/r['file']
            assert sha(src.read_bytes())==r['sha256']
            copyfile(src,dest/r['file'])
            if key=='faces':
                image=Image.open(src.with_suffix('.png'))
                image.thumbnail((112,112),Image.Resampling.LANCZOS)
                stream=io.BytesIO()
                image.quantize(32,dither=Image.Dither.NONE).save(stream,format='PNG',optimize=True)
                r['preview']=base64.b64encode(stream.getvalue()).decode()
            data[key].append(r)
    f='SDS-Issuer-fonts.zip'
    copyfile(stage/f,dest/f)
    data['issuerFonts']=dict(file=f,sha256=sha((dest/f).read_bytes()),bytes=(dest/f).stat().st_size,
        scope='Unzip and install before opening lettered CA, FL, ID and UT drawings. Fixed-word subsets. Check native kerning.',
        source='See the drawing and lettering provenance in manifest.json.')
    data['rights']=data['rights'].split(' Issued panels')[0]+' Issued panels use the listed sign designs and published dimensions. No commercial font program or source sheet included.'
    index.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n')
    for row in data['faces']:del row['preview']
    (dest/'manifest.json').write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
    with zipfile.ZipFile(dest/'sign-faces.zip','w',compression=zipfile.ZIP_DEFLATED) as z:
        for file in [data['font']['file'],f,'manifest.json',*(r['file']for r in data['faces']+data['sheets'])]:
            z.write(dest/file,file)


if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    (root/'issued').mkdir(exist_ok=True)
    os.chdir(root/'issued')
    build(root)
    publish(root)
