"""Guide hierarchy, operator library, geographic API and homepage."""
import json,re,io,zipfile
from pathlib import Path
from html import escape
import pymupdf
from current_catalog import BASE,save
from regional_reader import write,slug
from publisher_urls import transcript

def build(root,lookup):
    api=Path('public/api/v1');api.mkdir(exist_ok=True,parents=True)
    editions=json.loads(Path('data/reference/transit-guides.json').read_text())
    folder=Path('public/transit-publications')
    from transit_publications import prepare,source_toc
    prepare(editions)
    intro=[]
    modes=json.loads(Path('public/data/agency-modes.json').read_text())
    instructions={
       'ictc':'Use the on-street bus stop and transfer station chapters for Imperial Valley Transit projects. The handbook includes a stop relocation checklist.',
       'gold-coast':'Use the stop classification and amenity guidance when reviewing projects with the operator and the street owner.',
       'la-metro':'Start with the service design chapter for stop location, transfer movements and zone layout.',
       'octa':'Follow the street design and stop layout guidance from network planning to the curbside footprint.',
       'mts':'Use the bus design chapter for stop placement, boarding areas, amenities and fleet accommodation.',
       'omnitrans':'Review the stop requirements alongside development review and facility placement.',
       'riverside-transit':'Review stop placement, passenger amenities and the interface with the public right-of-way.'
    }
    for key,name,county,title,source in editions:
        route='transit/'+key;url=BASE+'/'+route+'/';pdf=folder/(key+'.pdf')
        countyurl=BASE+'/regions/#county-'+slug(county)
        intro.append(f'<a class="operator-entry" href="{url}"><strong>{escape(name)}</strong><span>{escape(title)}</span><small>{escape(county)} County</small></a>')
        publisher=f'[Publisher edition]({source})'
        if key=='riverside-transit':
            publisher=f'[August 2015 publisher PDF]({source}) · [RTA publications catalog](https://www.riversidetransit.com/index.php/news-a-publications/publications)'
        body=[instructions[key],f'{publisher} · [{county} County references]({countyurl})','']
        if pdf.is_file():
            with pymupdf.open(pdf) as doc:
                from PIL import Image
                art=Path('public/operator-pages')/key;art.mkdir(exist_ok=True,parents=True)
                for i,page in enumerate(doc,1):
                    dest=art/(str(i)+'.webp')
                    if not dest.exists():
                        pix=page.get_pixmap(matrix=pymupdf.Matrix(1150/max(page.rect.width,page.rect.height),1150/max(page.rect.width,page.rect.height)),alpha=False)
                        Image.frombytes('RGB',(pix.width,pix.height),pix.samples).save(dest,'WEBP',quality=71)
                toc=source_toc(key,doc)
                if key=='ictc':
                    toc=[(1,t,n) for n,t in [(8,'Introduction'),(10,'Need and purpose'),(12,'Sustainability and transit-oriented development'),(14,'Transit vehicles'),(22,'On-street bus stops'),(40,'Off-street transfer stations'),(56,'Appendices and checklists')]]
                if key=='la-metro':
                    toc=[(1,t,n) for n,t in [(7,'Introduction and purpose'),(11,'Bus system design'),(15,'Bus service design guidelines'),(38,'Bus service performance evaluation'),(42,'Metro Micro'),(48,'Customer information and amenities'),(54,'Service change process')]]
                if key=='mts':
                    toc=[(1,t,n) for n,t in [(9,'Introduction'),(17,'Making transit work better for your community'),(31,'Transit-oriented communities'),(45,'Design standards for bus transit'),(63,'Development around light rail transit')]]
                groups=sorted(set([1]+[p for n,t,p in toc if n==1]))
                body.append(f'<div class="operator-book" data-pdf="{BASE}/transit-publications/{key}.pdf" data-sections="{",".join(map(str,groups))}" data-count="{len(doc)}" data-images="{BASE}/operator-pages/{key}/"><label>Page <input type="number" min="1" max="{len(doc)}" value="1"></label> of {len(doc)} <button type="button" data-turn="-1">Previous</button> <button type="button" data-turn="1">Next</button><div class="export-tools"></div><img alt="{escape(title)} · source page" src="{BASE}/operator-pages/{key}/1.webp"></div>')
                for level, title_in_book, page_no in toc:
                    if level<=2:
                        lookup.setdefault(name+' '+title_in_book,[]).append([name+' · '+title_in_book,url+'#page-'+str(page_no)])
                if toc:body+=['','## Contents','']+[f'- [{escape(t)}](#page-{p})' for n,t,p in toc if n<=2]
                body+=['','## Find a source page','']
                for i,page in enumerate(doc,1):
                    text_html=transcript(page)
                    label=next((t for _,t,p in reversed(toc) if p==i),f'Page {i}')
                    body.append(f'<details id="page-{i}"><summary><a href="#page-{i}">p. {i} · {escape(label)}</a></summary><p data-publisher-urls>{text_html}</p><a href="{BASE}/transit-publications/{key}.pdf#page={i}">Original PDF · p. {i}</a></details>')
        else:
            body+=['','## Publisher edition','',f'[Read the complete {name} publication]({source}).']

        write(root,route,name+' · '+title,'\n\n'.join(body))
        lookup[name+' transit guide']=[[name+' · '+title,url]]
        if key not in modes:modes[key]={'name':name,'roots':[],'home':url}
        modes[key]['roots'].append('/'+route+'/')
        (root/route/'index.md').open('a').write(f'\n<span hidden data-pagefind-filter="agency:{key}"></span>\n')
        if key!='octa':(root/route/'index.md').open('a').write(f'\n<button data-set-mode="{key}">Use {name} mode</button>\n')
        reg=root/'regions/index.md';s=reg.read_text();marker='id="county-'+slug(county)+'"';start=s.index(marker);end=s.index('</div>',start);reg.write_text(s[:end]+f'<a href="{url}">{name} transit guidance →</a>'+s[end:])
    write(root,'transit','Transit agency design guides','<div class="operator-directory">'+''.join(intro)+'</div>')
    save(Path('public/data/agency-modes.json'),modes)
    for topic in ('transit','accessibility','bikeways','curb-parking-loading','striping-intersections'):
        path=root/'topics'/(topic+'.md')
        s=path.read_text();position=s.find('\n## ')
        if position<0:position=len(s)
        path.write_text(s[:position]+f'\n\n[Transit operator guidance · stops, boarding and operations]({BASE}/transit/)\n\n'+s[position:])
    geo=json.loads(Path('data/reference/regional/counties.geojson').read_text())
    reg=(root/'regions/index.md').read_text()
    for f in geo['features']:
        county=f['properties']['name'];block=reg.split('id="county-'+slug(county)+'"',1)[1].split('</section>')[0]
        f['properties']['issuers']=[{'name':re.sub(r'<.*?>','',' '.join(label.split())).replace('→','').strip(),'url':u} for u,label in re.findall(r'<a href="([^"]+)">(.*?)</a>',block)]
    save(api/'counties.geojson',geo);save(api/'agencies.json',modes)
    books={}
    for f in sorted(Path('data/docs').glob('*.json')):
        data=json.loads(f.read_text())
        if not isinstance(data,dict):continue
        key=data.get('slug','');chapters=data.get('chapters',[])
        if chapters and (root/key/'index.md').exists():
            books[key]=[[c['title'],key+'/'+c['slug']] for c in chapters if (root/key/(c['slug']+'.md')).is_file()]
    for key in ('mutcd','ca-mutcd'):
        books[key]=[[c['code']+' · '+c['title'],key+'/'+c['code'].lower()] for c in json.loads(Path('data',key,'chapters.json').read_text()) if (root/key/(c['code'].lower()+'.md')).is_file()]
    boe=json.loads(Path('.standards/boe-navigation.json').read_text())
    books['boe/street-design']=[[v['label'],u.removeprefix(BASE+'/').rstrip('/')] for u,v in boe.items()]
    for key,items in books.items():
        if not items:continue
        for loc in [root/key/'index.md',*[root/(c+'.md') for _,c in items]]:
            s=loc.read_text();header,sep,body=s.partition('\n---\n')
            tool=f'<div class="book-reader" data-book="{key}"><a href="{BASE}/{key}/?read=1">Read continuous guide</a></div>'
            loc.write_text(header+sep+tool+'\n\n'+body)
    save(api/'guides.json',books)
    save(api/'index.json',{'version':1,'counties':'counties.geojson','agencies':'agencies.json','guides':'guides.json','coordinates':'WGS84 longitude, latitude','source':'US Census county boundaries, Plotly US counties GeoJSON distribution'})
    home=root/'index.mdx';old=home.read_text()
    search=old[old.index('<div class="home-search-wrap">'):old.index('<div class="ql-samples"')].strip()+'</div>'
    from project_photos import field_card
    from atlas_places import home_map_card
    def column(title, path, destinations, photo):
        links=''.join(f'<a href="{BASE}/{url}/">{name}</a>' for name,url in destinations)
        return (f'<section class="home-column home-lane"><h2><a href="{BASE}/{path}/">{title}</a></h2>'+
                '<nav aria-label="'+title+'">'+links+'</nav>'+field_card(photo,home=True)+'</section>')
    cols=[
        column('Guides','guides',[('California MUTCD','ca-mutcd'),('Federal MUTCD','mutcd'),
                ('Transit agency guides','transit'),('LADOT manuals','ladot')],'redondo'),
        column('Topics','topics',[('Bikeways','topics/bikeways'),('Crossings','topics/crosswalks'),
                ('Transit and boarding','topics/transit'),('Striping and intersections','topics/striping-intersections')],'venice'),
    ]
    # Where the project is comes before anything else a designer picks: the city, then the agencies that review it.
    place=('<div class="home-place">'+home_map_card(BASE,Path('public/api/v2'))+'<!--home-agencies--></div>')
    home.write_text('---\ntitle: Southern California transportation standards\ntemplate: splash\n---\n\n' +
                    search + '\n\n' + home_tasks() + '\n\n' + place + '\n\n' + home_cad() + '\n\n' +
                    '<div class="home-columns two">' + ''.join(cols) + '</div>\n')


def _count(path, key=None):
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return 0
    if key:
        data = data.get(key, [])
    return len(data)


def home_tasks():
    """The four things people come to do, each with what it answers."""
    tasks = [('Look up a sign', 'signs/', 'California and federal codes, faces, sizes and DWGs'),
             ('Pavement markings', 'markings/', 'Striping details, arrows, words, crosswalks and curb paint'),
             ('Find a drawing', 'details/', 'Standard plans and agency details, filtered by agency and type'),
             ('Design by topic', 'topics/', 'Bikeways, crossings, signals and curbs with the rules that govern them')]
    cards = ''.join(f'<a href="{BASE}/{url}"><strong>{escape(t)}</strong><span>{escape(d)}</span></a>' for t, url, d in tasks)
    more = ''.join(f'<a href="{BASE}/{url}">{escape(t)}</a>' for t, url in
                   [('California MUTCD', 'ca-mutcd/'), ('Caltrans line types', 'markings/line-types/'),
                    ('Sign legend from plan sheets', 'signs/?import=1'), ('Jurisdiction map', 'map/'), ('Calculators', 'tools/#calculators')])
    return (f'<nav class="home-tasks" aria-label="Start here">{cards}</nav>'
            f'<nav class="home-more" aria-label="More tools">{more}</nav>')


def home_cad():
    """The three CAD libraries, each with a picture of a typical block."""
    cards = [('Sign blocks', 'signs/cad/', 'signs/R1-1.svg',
              'Legend-cell sign blocks in FHWA lettering, a legend builder and a PDF sign chart'),
             ('Pavement markings', 'markings/cad/', 'block-previews/markings/cad/CT-A24C-BIKE-SYMBOL.svg',
              'Caltrans arrows, words, symbols and crosswalks at true size, striping details, LA plan blocks'),
             ('Signals and survey', 'signals/cad/', 'block-previews/signals/cad/SG-VEHICLE-HEAD-RYG-DYN.svg',
              'Caltrans electrical symbols, LA signal plan blocks and survey symbols'),
             ('Make a block', 'cad/#make', 'block-previews/markings/cad/CT-A24E-ONLY.svg',
              'Pavement text, crosswalks and bike crossings to your dimensions, as DWG')]
    body = ''.join(f'<a href="{BASE}/{url}"><img src="{BASE}/{img}" alt="" loading="lazy" /><strong>{escape(t)}</strong><span>{escape(d)}</span></a>'
                   for t, url, img, d in cards)
    return ('<section class="home-cad" aria-labelledby="home-cad-title"><h2 id="home-cad-title"><a href="'+BASE+'/cad/">CAD Store</a></h2>'
            '<p>Blocks, line types and setup files as DWG, ready to insert.</p>'
            f'<div class="home-cad-grid">{body}</div></section>')


