"""One card per sign, with distinct selectable drawings, on full and incremental builds."""
from __future__ import annotations

from collections import defaultdict
from io import BytesIO
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import quote, unquote
from zipfile import ZipFile

from lxml import etree as et, html
from sign_catalog_groups import _edit_reader

PACK_PARTS = tuple(f'data/reference/sign-supplement.zip.{i:03}' for i in range(1,12))
PACK_HASH = 'f21e8da31518527ed74b1492ed80536396beb39c2a716371e2c31377a3f39179'
REGISTRY = 'data/reference/california-work-zone.json'
STORAGE = 'data/reference/storage.json'
CATALOG = 'data/sign-block-options.json'
INDEX = 'data/cad-sign-entities/index.json'
CHART = 'signs/index.html'
CAD = 'signs/cad/index.html'
LAB = 'data/blocklab-catalog.json'
GROUPS = {'regulatory':'Regulatory', 'warning':'Warning', 'guide':'Guide and route markers',
          'ttc':'Temporary traffic control', 'school':'School'}
KEY = lambda s: re.sub(r'[^A-Z0-9]', '', s.upper())
# These plan records reproduce the same issued artwork. Keep their document links.
DUPES = {'/signs/plan-w73a/':'/signs/w73aca/', '/signs/plan-w74/':'/signs/w74ca/'}
SHORT = {'R1-1':'Stop','R1-2':'Yield','R1-3':'4-way plaque','R1-4':'All-way plaque',
         'R31(CA)':'Timed parking restrictions','R2-1':'Speed limit'}
def node(parent, tag, cls='', text=None, **attrs):
    if cls:
        attrs['class'] = cls
    child = et.SubElement(parent, tag, {k.replace('_','-'):str(v) for k,v in attrs.items()})
    if text is not None:
        child.text = text
    return child

def encoded(value):
    return (json.dumps(value, ensure_ascii=False, separators=(',',':'))+'\n').encode()

def load(path):
    return json.loads(path.read_bytes())

def checked(name, binary, hash_value):
    if sha256(binary).hexdigest() != hash_value:
        raise ValueError('Sign content hash mismatch for '+name)

def checked_path(name):
    path=Path(name)
    if not name or path.is_absolute() or '..' in path.parts or '\\' in name or str(path)!=name:
        raise ValueError('Invalid sign asset '+name)
    return name

def extend_assets(site, archive, options, lab, geometry, write):
    existing={r['id'] for r in options}
    names={r['blockName'].upper() for r in options}
    files={r['file'].lower() for r in options}
    addition=json.loads(archive.read('options.json'))
    meta=json.loads(archive.read('geometry.json'))
    if set(meta)!={r['id'] for r in addition}:
        raise ValueError('Incomplete supplemental sign drawings')
    for row in addition:
        key, file = row['id'], checked_path(row['file'])
        alias={'C23B(CA)':'C23BP(CA)','S21(CA)':'S21P(CA)'}.get(row['code'])
        if alias and alias not in row['aliases']:
            row['aliases'].append(alias)
        if key in existing or key in geometry or file.lower() in files or row['blockName'].upper() in names:
            raise ValueError('Duplicate sign or file '+key)
        names.add(row['blockName'].upper())
        files.add(file.lower())
        if not re.fullmatch(r'[A-Za-z0-9()_.-]+', key) or not file.startswith('individual/') or not file.endswith('.dwg'):
            raise ValueError('Invalid file reference '+key)
        dwg = archive.read(file)
        checked(file, dwg, row['sha256'])
        if dwg[:6]!=b'AC1015' or len(dwg)!=row['bytes']:
            raise ValueError('Incorrect drawing version or length '+key)
        url='/downloads/sign-blocks/'+quote(file, safe='/()')
        row['downloadUrl']=url
        write('downloads/sign-blocks/'+file, dwg)
        info=meta[key]
        fragment=archive.read('geometry/'+key+'.dxf.gz')
        checked(key, fragment, info['sha256'])
        if info['name']!=row['blockName'] or not info['entities']:
            raise ValueError('Incorrect drawing identity '+key)
        path='data/cad-sign-entities/'+key+'.dxf.gz'
        write(path,fragment)
        preview=checked_path(unquote(row['preview'].removeprefix('/')))
        if preview in archive.namelist():
            if not preview.startswith(('signs/extra/','figs/cad-blocks/')) or not preview.endswith(('.webp','.png')):
                raise ValueError('Incorrect artwork path '+preview)
            art=archive.read(preview)
            if (site/preview).exists() and (site/preview).read_bytes()!=art:
                raise ValueError('Immutable image changed '+preview)
            write(preview,art)
        else:
            art=(site/preview).read_bytes()
        color=row.get('chartImage')
        if color:
            chart_image=checked_path(unquote(color.removeprefix('/')))
            if not chart_image.startswith('signs/extra/') or not chart_image.endswith(('.webp','.png')):
                raise ValueError('Invalid sign face '+color)
            write(chart_image, archive.read(chart_image))
        geometry[key]=info
        options.append(row)
        lab.append(dict(id=key,kind='sign',code=row['code'],blockName=row['blockName'],name=row['name'],
                        group=file.split('/')[1].replace('-',' ').capitalize(),aliases=row['aliases'],
                        preview=row['preview'],previewSha256=sha256(art).hexdigest(),dwg=url,sha256=row['sha256'],
                        geometry='/'+quote(path),geometrySha256=info['sha256'],bounds=info['bounds'],
                        units='in',page=row['signUrl'],variant=row['variant'],width=row['width'],
                        height=row['height'],sizeStatus=row['sizeStatus']))
    return addition

def caption(card, code, choices):
    name = ''.join(card.xpath('.//span[@class="sname"]//text()')).strip()
    alt = card.xpath('.//img/@alt')
    if alt and alt[0].lower().startswith(code.lower()+' '):
        candidate=alt[0][len(code):].strip()
        if candidate and len(candidate)<105:
            name=candidate
    if not name and choices:
        name=choices[0]['name']
    name=re.sub(r' (regulatory|warning|work zone|school|guide) sign$','',name,flags=re.I)
    return SHORT.get(code,name)

def picker(parent, row, url, main):
    code=row['blockName']
    choice=node(parent,'div','sign-choice',data_code=code,data_printed=row['code'],
                data_aliases=json.dumps(row['aliases'],ensure_ascii=False),data_preview=row['preview'],data_url=row['signUrl'],data_size=row['sizeLabel'])
    if not main:
        choice.set('hidden','')
    label=node(choice,'label','sign-check')
    node(label,'input',type='checkbox',data_cart_select=row['id'],aria_label='Add '+code+' to legend')
    node(label,'span',text='Add')
    node(choice,'a','sign-dwg','DWG',download='',href=url,aria_label='Download '+code+' DWG',data_no_confirm='')
    return choice

def render_chart(text, options, lab, extra, panels):
    by_id={r['id']:r for r in options}
    urls={r['id']:r['dwg'] for r in lab if r['kind']=='sign'}
    by_page=defaultdict(list)
    for r in extra:
        by_page[r['signUrl'].split('#')[0]].append(r)
    found=set()
    def edit(root):
        # Keep publisher anchors. Group duplicate plan renderings under their issued record.
        tiles={a.get('href'):a.getparent() for a in root.xpath('.//a[@data-code and contains(concat(" ",@class," ")," scard ")]')}
        ttc=root.xpath('.//h2[@id="ttc"]')[0]
        zone=et.Element('div',{'class':'sseries','data-cat':'ttc'})
        ttc.addnext(zone)
        node(zone,'h3',text='C · California work zones',id='series-ca-work-zones')
        grid=node(zone,'div','sgrid')
        for row in sorted((r for r in options if r['code'] in panels),key=lambda r: int(re.search(r'\d+',r['code'])[0])):
            code,url=row['code'],row['signUrl'].split('#')[0]
            panel=panels[code]
            if url in tiles:
                tile=tiles[url]
                card=tile.find('a')
                grid.append(tile)
            else:
                tile=node(grid,'div','sign-tile')
                tiles[url]=tile
                card=node(tile,'a','scard',href=url,data_sign_grouped='1')
                node(node(card,'span','simg'),'img',loading='lazy',decoding='async')
                node(card,'span','scode')
                node(card,'span','sname')
            card.attrib.update({'data-code':code, 'data-cat':'ttc','data-ca':'ca','data-name':panel['name']+' construction temporary traffic control work zone Caltrans',
                                'data-cad':'1','data-spec':panel['specUrl'],'data-figure':panel['sourceUrl']+'#page='+str(panel['pdfPage'])})
            card.find('.//img').attrib.update({'src':row.get('chartImage') or card.find('.//img').get('src'),'alt':code+' '+panel['name']})
            card.find('span[@class="scode"]').text=code
            if code=='C44(CA)':
                card.find('.//img').set('alt',code+' '+row['name'])
        added={}
        for row in extra:
            url=row['signUrl']
            if not url.startswith('/signs/?') or url in tiles:
                continue
            cat=row['category']
            if cat not in added:
                group=et.Element('div',{'class':'sseries','data-cat':cat})
                heading=root.xpath('.//h2[@id=$id]',id=cat)[0]
                # Follow the core series, keeping the numbers in each section together.
                existing=root.xpath('.//div[@class="sseries" and @data-cat=$cat]',cat=cat)
                (existing[-1] if existing else heading).addnext(group)
                node(group,'h3',text='California '+GROUPS[cat].lower()+' signs',id='series-california-'+cat)
                added[cat]=node(group,'div','sgrid')
            code=row['code']
            tile=node(added[cat],'div','sign-tile')
            tiles[url]=tile
            card=node(tile,'a','scard',href=row['specUrl'],data_sign_grouped='1',data_code=code,
                      data_cat=cat,data_ca='ca',data_cad='1',data_name=row['name']+' Caltrans',data_spec=row['specUrl'])
            node(node(card,'span','simg'),'img',loading='lazy',decoding='async',src=row['chartImage'],alt=code+' '+row['name'])
            node(card,'span','scode',code)
            node(card,'span','sname',row['name'])
        more=defaultdict(list)
        for url,primary in DUPES.items():
            if url in tiles and primary in tiles and not tiles[url].xpath('.//input'):
                tile=tiles.pop(url)
                more[primary].append((url,tile.find('a').get('data-code')))
                tile.getparent().remove(tile)
        # R61(CA) was a crop of a lane dimension. The series has numbered layouts.
        # Route its designation to those layouts, retaining the parent reference.
        parent=tiles.get('/signs/r61ca/')
        if parent is not None and not parent.xpath('.//input') and '/signs/r61ca/' not in by_page:
            layouts=[url for url in tiles if re.fullmatch(r'/signs/r61-\d+ca/',url)]
            if layouts:
                parent.getparent().remove(parent)
                del tiles['/signs/r61ca/']
                for url in layouts:
                    more[url].append(('/signs/r61ca/','R61(CA)'))
        speed='/signs/r2-1/'
        for url,tile in list(tiles.items()):
            if url!=speed and re.fullmatch(r'R2-1\(\d+\)',tile.find('a').get('data-code','')) and speed in tiles:
                ids=tile.xpath('.//input/@data-cart-select')
                if ids and all(re.fullmatch(r'R2-1\(\d+\)',by_id[i]['code']) for i in ids):
                    by_page[speed].extend(by_id[i] for i in ids)
                    more[speed].append((url,tile.find('a').get('data-code')))
                    tile.getparent().remove(tile)
                    del tiles[url]
        owners=defaultdict(list)
        for url,tile in tiles.items():
            for identity in tile.xpath('.//input/@data-cart-select'):
                owners[identity].append(url)
        for url,tile in tiles.items():
            card=tile.find('a')
            code=card.get('data-code','')
            references=[(x.get('href'),x.text_content()) for x in tile.xpath('./details//a[@href]')]+more[url]
            ids=tile.xpath('.//input/@data-cart-select')
            # A few legacy controls occur on both a family and a child card.
            # Keep each under its own record whenever that route exists.
            ids=[i for i in ids if len(owners[i])==1 or by_id[i]['signUrl'].split('#')[0] not in owners[i] or by_id[i]['signUrl'].split('#')[0]==url]
            choices=list({r['id']:r for r in [*by_page.get(url,[]),*(by_id[i] for i in ids)]}.values())
            choices.sort(key=lambda r:(KEY(code) not in {KEY(r['code']),KEY(r['blockName'])},r['variant']!='Issued layout'))
            if url==speed:
                choices.sort(key=lambda r:(r['code']!='R2-1(50)',r['code']))
            for ch in list(tile):
                if ch!=card:
                    tile.remove(ch)
            if choices:
                card.set('data-dwg','1')
                if url in by_page and url!=speed and code not in panels:
                    art=card.find('.//img')
                    if art is not None:
                        art.set('src',choices[0].get('chartImage') or choices[0]['preview'])
                        art.set('alt',code+' '+choices[0]['name'])
            aliases=[code,*card.get('data-aliases','').split('|'),*(v for r in choices for v in [r['code'],r['blockName'],*r['aliases']]),*(v for _,v in more[url])]
            card.set('data-aliases','|'.join(dict.fromkeys(filter(None,aliases))))
            if code=='R31(CA)' and card.get('data-mod-records'):
                variants=json.loads(card.get('data-mod-records'))
                for v in variants:
                    if v['code']=='R31(CA)(MOD)':
                        v['name']='Timed parking restrictions (modified)'
                        v['alt']=v['label']+' '+v['name']
                card.set('data-mod-records',json.dumps(variants))
            name=caption(card,code,choices)
            label=card.find('span[@class="sname"]')
            if label is None:
                label=node(card,'span','sname')
            label.clear()
            label.set('class','sname')
            label.text=name
            card.set('data-name',card.get('data-name','')+' '+name)
            meta=node(tile,'div','sign-meta')
            if choices:
                node(meta,'span','sign-size',choices[0]['sizeLabel'] or 'Size unverified')
            if len(choices)>1:
                node(meta,'button','designs',str(len(choices))+' options',type='button',aria_haspopup='dialog',aria_label='Choose drawing for '+code)
            if choices:
                pick=node(tile,'div','sign-tile-pick')
                for i,r in enumerate(choices):
                    picker(pick,r,urls[r['id']],i==0)
                    found.add(r['id'])
            else:
                node(tile,'a','sign-reference','View source',href=url)
            if references and len(choices)<2:
                node(meta,'button','designs','Sources',type='button',aria_haspopup='dialog',aria_label='Sources for '+code)
            if references:
                refs=node(tile,'div','sign-refs',hidden='')
                for href,ref in dict.fromkeys(references):
                    node(refs,'a',text=ref,href=href)
            if code in panels:
                card.set('href',panels[code]['specUrl'])
                card.set('title','Open the Caltrans sign specification')
        group_series(root)
        if found!=set(by_id):
            raise ValueError('Unreachable chart options '+str(sorted(set(by_id)-found)[:10]))
        return True
    return _edit_reader(text,edit)

def group_series(root):
    """Keep useful headings and old anchors without a separate row for every code."""
    groups=root.xpath('.//div[@class="sseries"]')
    lookup={}
    for group in groups:
        title=group.find('h3').text_content().strip()
        lookup[group.get('data-cat'),title.split(' · ')[0]]=group.find('div[@class="sgrid"]')
    for group in groups:
        for tile in group.xpath('./div[@class="sgrid"]/div[@class="sign-tile"]'):
            card=tile.find('a')
            cat=card.get('data-cat')
            if cat==group.get('data-cat'):
                continue
            family=re.match(r'[A-Z]+[0-9]+',card.get('data-code',''))
            grid=lookup.get((cat,family[0])) if family else None
            if grid is None:
                grid=lookup[cat,'Drawing designations']
            grid.append(tile)
    merged={}
    pending=[]
    for group in groups:
        heading=group.find('h3')
        title=heading.text_content().strip()
        grid=group.find('div[@class="sgrid"]')
        cat=group.get('data-cat')
        if not len(grid):
            if heading.get('id'):
                pending.append((heading.get('id'),title.split(' · ')[0]))
            group.getparent().remove(group)
            continue
        match=re.fullmatch(r'([A-Z]+)\d+ · Other(?: regulatory)?',title)
        if not match:
            if title=='Drawing designations':
                heading.text='Plan-specific signs'
            if title=='California guide and route markers signs':
                heading.text='California guide signs and route markers'
            continue
        prefix=match[1]
        if (cat,prefix) not in merged:
            merged[cat,prefix]=grid
            heading.text=prefix+' series'
            continue
        if heading.get('id') and not grid[0].get('id'):
            grid[0].set('id',heading.get('id'))
        merged[cat,prefix].extend(list(grid))
        group.getparent().remove(group)
    for anchor,prefix in pending:
        for card in root.xpath('.//a[starts-with(@data-code,$prefix)]',prefix=prefix):
            tile=card.getparent()
            if not tile.get('id'):
                tile.set('id',anchor)
                break
    seen=set()
    for anchor in root.xpath('.//*[starts-with(@id,"series-")]'):
        name=anchor.get('id')
        if name in seen:
            group=anchor.xpath('ancestor::div[@class="sseries"]')[0]
            name+='-'+group.get('data-cat')
            anchor.set('id',name)
        seen.add(name)

def cad_row(r, detail=False):
    code,key=r['blockName'],r['id']
    kind=GROUPS[r['category']]
    keys='|'.join(dict.fromkeys(v.upper().replace('(CA)','CA') for v in [code,r['code'],*r['aliases']]))
    dimensions=r['sizeLabel']
    row=et.Element('div',{'class':'cad-local-row'}) if detail else et.Element('li',{
        'id':'block-'+key, 'data-sign-family':r['signUrl'], 'data-availability':'dwg',
        'data-query':' '.join([code,r['name'],kind,dimensions,*r['aliases']]),
        'data-keys':keys, 'data-code':code, 'data-kind':kind,
        'data-status':'Published size' if dimensions else 'Size not published',
        'data-width':str(r['width']) if dimensions else '', 'data-height':str(r['height']) if dimensions else '',
        'data-source':'','data-sources':''})
    if dimensions.endswith('in sides'):
        row.set('data-published-width',dimensions.split()[0])
        row.set('data-published-height',dimensions.split()[0])
    preview=node(row,'a','cad-preview',href=r['preview'],aria_label='Open geometry preview for '+code)
    node(preview,'img',loading='lazy',decoding='async',width=84,height=72,src=r['preview'],alt='')
    meta=node(row,'div')
    title=node(meta,'strong','cad-code')
    node(title,'a',text=code,href=r['signUrl'] if not detail else '/signs/?q='+quote(r['code']))
    title.tail=' '
    node(meta,'span','cad-name',r['name'])
    spec=node(meta,'div','cad-spec',dimensions or 'Size not published')
    for note in ('sizeNote','layoutNote'):
        if r.get(note):
            node(spec,'small',text=' '+r[note])
    if r.get('specUrl'):
        node(spec,'a',text=' Caltrans specification',href=r['specUrl'])
    action=node(row,'div','cad-file-action')
    label=node(action,'label','sign-check sign-row-check')
    node(label,'input',type='checkbox',data_cart_select=key,aria_label='Add '+code+' to legend')
    node(label,'span',text='Add to legend')
    node(action,'a','cad-download','DWG',download='',data_no_confirm='',href=r['downloadUrl'],aria_label='Download '+code+' DWG')
    return row

def render_cad(text, extra):
    def edit(root):
        listing=root.xpath('.//ul[@class="cad-records"]')[0]
        for row in extra:
            listing.append(cad_row(row))
        for item in listing.xpath('.//li[@data-code="R109(CA)"]'):
            for attribute in ('data-keys','data-own-keys'):
                if attribute in item.attrib:
                    item.set(attribute,item.get(attribute)+'|R109PCA')
        for count in root.xpath('.//p[@class="cad-count"]'):
            n=len(listing.xpath('.//input[@data-cart-select]'))
            count.text=f'{n:,} individual drawings · AutoCAD 2000 DWG'
        for d in listing.xpath('.//details[@data-sign-versions]'):
            d.find('summary').text='Variants ('+str(len(d.xpath('.//li[@data-cad-version]')))+')'
        ordered=sorted(listing,key=lambda x:re.sub(r'\d+',lambda m:m[0].zfill(6),x.get('data-code','').upper()))
        listing[:]=ordered
        return True
    return _edit_reader(text,edit)

def details(text,row,shell):
    # Keep all original source notes and drawings. New individual links live before the sheets.
    start=re.search(r'<div\b[^>]*class="[^"]*\bsl-markdown-content\b[^"]*"[^>]*>',text)
    if not start:
        raise ValueError('No sign details reader '+row['signUrl'])
    block=et.Element('section',{'class':'cad-local','data-primary-cad':'','aria-label':'Sign drawing'})
    block.append(cad_row(row,True))
    lead='<link rel="stylesheet" href="/js/cad-downloads.css">'
    if 'data-sign-cart' not in text:
        lead+=shell
    lead+=et.tostring(block,encoding='unicode',method='html')
    text=text[:start.end()]+lead+text[start.end():]
    # Replace the chart face only; do not change dimensioned sheets.
    if row.get('chartImage'):
        text=re.sub(r'(<div class="sdetail-img">\s*<img\b[^>]*?src=")[^"]+',lambda m:m[1]+row['chartImage'],text,count=1)
    return text

def bulk_links(text, bulk, size):
    for path,data in bulk.items():
        old='/streetdesign-media-2/'+path
        text=text.replace(old,'/'+path)
        label=f'{len(data)/1048576:.1f} MB'
        text=re.sub(r'(href="/'+re.escape(path)+r'">[^<]*<small>)[^<]+',lambda m:m[1]+label,text)
        text=re.sub(r'(href="/'+re.escape(path)+r'">[^<]*</a>\s*</td>\s*<td>[^<]*</td>\s*<td>)[\d.]+ MB',lambda m:m[1]+label,text)
    return re.sub(r'All [\d,]+ sign blocks in one drawing',f'All {size:,} sign blocks in one drawing',text)

def publish(repo, site, write, *, bulk=True):
    """Install the verified supplement on an existing, unmodified full catalog."""
    from search_catalog import index_sign_blocks
    from sign_completeness import refresh_public_receipt
    from sign_collection import generate
    options=load(site/CATALOG)
    lab=load(site/LAB)
    geo=load(site/INDEX)
    panels={r['code']:r for r in load(repo/REGISTRY)}
    raw=b''.join((repo/path).read_bytes() for path in PACK_PARTS)
    checked('supplement',raw,PACK_HASH)
    pack=BytesIO(raw)
    with ZipFile(pack) as archive:
        extra=extend_assets(site,archive,options,lab['blocks'],geo.get('records',geo),write)
    by_code={r['code']:r for r in options}
    for code in ('C30(CA)','C30A(CA)'):
        write('signs/ca/ttc/'+panels[code]['image'],(repo/'data/reference/ttc'/panels[code]['image']).read_bytes())
        by_code[code]['chartImage']='/signs/ca/ttc/'+panels[code]['image']
    # A full build may place the earlier DWGs in a media shard. Retain its exact URL.
    native={r['id']:r for r in lab['blocks'] if r['kind']=='sign'}
    for row in options:
        if row['code']=='R109(CA)' and 'R109P(CA)' not in row['aliases']:
            row['aliases'].append('R109P(CA)')
            native[row['id']]['aliases']=row['aliases']
        url=native[row['id']]['dwg']
        if not unquote(url).endswith('/downloads/sign-blocks/'+row['file']):
            raise ValueError('Drawing URL does not match sign '+row['id'])
        # Match the legend worker's encodeURIComponent for each path segment.
        row['downloadUrl']=quote(unquote(url),safe='/()')
    write(CATALOG,encoded(options))
    write(LAB,encoded(lab))
    write(INDEX,encoded(geo))
    # One collection inventory is checked against every individual checksum.
    collection=generate(repo,pack,options) if bulk else {}
    for path,binary in collection.items():
        write(path,binary)
    chart=render_chart((site/CHART).read_text(),options,lab['blocks'],extra,panels)
    cad=render_cad((site/CAD).read_text(),extra)
    for name,body in ((CAD,cad),(CHART,chart),('cad/index.html',(site/'cad/index.html').read_text())):
        write(name,bulk_links(body,collection,len(options)).encode())
    tree=html.fromstring(chart)
    # Use the actual release shell so full and incremental builds have identical controls.
    controls=tree.xpath('//div[@data-sign-cart]')[0]
    shell='<link rel="stylesheet" href="/js/sign-cart.css">'+et.tostring(controls,encoding='unicode',method='html')
    shell+='<script defer src="/js/sign-cart-zip.js"></script><script defer src="/js/sign-cart.js"></script>'
    index=load(site/'data/signs-index.json')
    previews=load(site/'data/previews.json')
    search=load(site/'data/search-catalog.json')
    search_map={r[0]:r for r in search}
    for row in extra:
        code,url=row['code'],row['signUrl']
        title=code+' '+row['name']
        k=code.upper()
        ca=index.get(k,{}).get('ca','ca' if '(CA)' in code else 'unverified')
        index[k]=dict(code=code,descriptor=row['name'],url=url,svg=row['chartImage'],ca=ca)
        previews[url]=dict(t=title,i=[row['chartImage']],exact=True)
        keys=[code,*row['aliases']]
        if row['category']=='ttc':
            keys+=['work zone','temporary traffic control']
        if url not in search_map:
            search_map[url]=[url,'','Signs',[]]
            search.append(search_map[url])
        record=search_map[url]
        record[1]='Sign '+title
        record[3]=list(dict.fromkeys([*record[3],*keys]))
        if url.startswith('/signs/?'):
            continue
        path=checked_path(url.removeprefix('/')+'index.html')
        write(path,details((site/path).read_text(),row,shell).encode())
    # Generic R61 is a family. Its only old image was the pavement dimension on a plan.
    if '/signs/r61ca/' in search_map:
        search_map['/signs/r61ca/'][1]='R61(CA) Intersection lane-use control signs'
        page='signs/r61ca/index.html'
        members=[r for r in options if re.fullmatch(r'R61-\d+\(CA\)',r['code'])]
        if not members:
            raise ValueError('R61 family has no numbered drawings')
        card=('<p>Choose a numbered layout to match the lane movements. '
              '<a href="/signs/?q=R61%28CA%29">Browse the R61(CA) series</a></p>')
        def family(root):
            for item in root.xpath('.//div[@class="sdetail"]'):
                item.getparent().replace(item,html.fragment_fromstring(card))
            return True
        title='Intersection lane-use control signs'
        body=_edit_reader((site/page).read_text(),family)
        body=re.sub(r'100 Ft Minimum \(Solid White Line\) regulatory sign',title,body,flags=re.I)
        write(page,body.encode())
        previews['/signs/r61ca/']={'t':'R61(CA) '+title,'i':[r['preview'] for r in members[:4]]}
        if 'R61(CA)' in index:
            index['R61(CA)'].update(descriptor=title,url='/signs/?q=R61%28CA%29',svg='',family=[r['code'] for r in members])
    index_sign_blocks(search,options,site/CAD)
    for name,data in [('signs-index',index),('previews',previews),('search-catalog',search)]:
        write('data/'+name+'.json',encoded(data))
    receipt=refresh_public_receipt(load(site/'data/sign-completeness.json'),chart,cad,index,
        load(site/'data/plan-signs.json'),options,verified_native_files=len(options) if bulk else len(extra))
    missing=tree.xpath('//div[@class="sign-tile" and not(.//input[@data-cart-select])]/a/@data-code')
    receipt['cardsWithoutDrawings']=missing
    if len(tree.xpath('//div[@class="sign-choice"]/label/input[@data-cart-select]'))!=len(options):
        raise ValueError('Each drawing needs exactly one illustrated choice')
    shards=load(repo/STORAGE)['shards']
    for card in tree.xpath('//div[@class="sign-tile"]/a[@data-code]'):
        src=card.find('.//img').get('src')
        path=checked_path(unquote(src.removeprefix('/')))
        shard,_,rest=path.partition('/')
        if not (site/path).is_file() and not any(rest.startswith(prefix) for prefix in shards.get(shard,())):
            raise ValueError('Missing illustrated face for '+card.get('data-code'))
    receipt['supplement']={'options':len(extra),'sha256':PACK_HASH}
    if missing or receipt['failures']:
        raise ValueError('Missing sign options: '+str([*missing,*receipt['failures']][:12]))
    write('data/sign-completeness.json',encoded(receipt))
    link_chart_faces(site,write,extra)
    return len(options),receipt['chartCards']

def link_chart_faces(site,write,extra):
    """Keep the sign search and give each referring link a real HTML destination."""
    codes={r['code']:r for r in extra}
    seen=set()
    if len(codes)!=len(extra):
        raise ValueError('Ambiguous sign destinations')
    def anchor(match):
        markup=match[0]
        if match[1]=='R61-1(CA)':
            return markup[:-1]+' id="family-r61ca">'
        row=codes.get(match[1])
        if not row:
            return markup
        if row['id'] in seen or ' id="' in markup:
            raise ValueError('Existing or duplicate sign anchor '+row['id'])
        seen.add(row['id'])
        return markup[:-1]+' id="face-'+checked_path(row['id'])+'">'
    chart=re.sub(r'<a (?=[^>]*?class="scard")[^>]*?data-code="([^"]+)"[^>]*>',anchor,(site/CHART).read_text())
    if len(seen)!=len(extra):
        raise ValueError('Not every drawing has a unique sign card')
    family='signs/r61ca/index.html'
    reference=(site/family).read_text()
    href='/signs/?q=R61%28CA%29'
    if chart.count('id="family-r61ca"')!=1 or reference.count(href)!=1:
        raise ValueError('Missing R61 family reference')
    write(family,reference.replace(href,href+'#family-r61ca').encode())
    write(CHART,chart.encode())
    pages={}
    for row in extra:
        url=row['signUrl']
        page=CAD if url.startswith('/signs/?') else checked_path(url.removeprefix('/')+'index.html')
        if not page.startswith('signs/') or not page.endswith('/index.html'):
            raise ValueError('Invalid sign reference '+page)
        if page not in pages:
            pages[page]=(site/page).read_text()
        href='/signs/?q='+quote(row['code'])
        before='href="'+href+'">'+escape(row['blockName'])+'</a>'
        after=before.replace(href,href+'#face-'+row['id'])
        if pages[page].count(before)!=1:
            raise ValueError('Unexpected sign reference '+row['code'])
        pages[page]=pages[page].replace(before,after)
    for page,content in pages.items():
        write(page,content.encode())
    return len(seen)


def refresh_scripts(site,write):
    versions={name:sha256((site/'js'/name).read_bytes()).hexdigest()[:12].encode() for name in
              ('site.js','page-tools.js','sign-catalog.js','sign-catalog.css','sign-cart.js','sign-cart.css','library.js','search.js',
               'cad-downloads.js','cad-downloads.css','sliders.js')}
    include=re.compile(rb'((?:src|href)="/js/(' +b'|'.join(re.escape(s.encode()) for s in versions)+rb'))(?:\?v=[^"]*)?"')
    for page in site.rglob('*.html'):
        before=page.read_bytes()
        if b'/js/library.js' not in before and b'/js/sign-' not in before:
            continue
        after=include.sub(lambda m:m[1]+b'?v='+versions[m[2].decode()]+b'"',before)
        if after!=before:
            write(page.relative_to(site).as_posix(),after)

if __name__=='__main__':
    import sys
    site=Path(sys.argv[1])
    def save(path,data):
        target=site/checked_path(path)
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
    print('Native sign options and sign cards:',publish(Path.cwd(),site,save))
    refresh_scripts(site,save)
