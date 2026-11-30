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
    from atlas_places import home_map_card
    # Keep the static county/city picker and the agency marker used by later build passes.
    # The homepage has no map-engine dependency; the interactive workspace loads at /map/.
    (root/'index.mdx').write_text(home_page(home_map_card(BASE,Path('public/api/v2'))))


def _count(path, key=None):
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return 0
    if key:
        data = data.get(key, [])
    return len(data)


def home_tasks():
    """Three clear entry points, with a direct route to the tools used most often."""
    paths = [
        ('standards', 'Standards', 'guides/', 'Find the guidance that applies.',
         'Agency manuals, standard drawings and design topics, linked to their sources.', 'Browse standards'),
        ('map', 'Map', 'map/', 'Understand the street.',
         'Explore jurisdictions, street records and available base-map geometry in one workspace.', 'Open the map'),
        ('cad', 'CAD Store', 'cad/', 'Get it into the plan.',
         'Sign blocks, pavement markings, signal symbols and drafting setup files.', 'Browse CAD'),
    ]
    cards = ''.join(
        f'<a class="studio-journey studio-journey-{key}" href="{BASE}/{url}">'
        f'<span class="studio-journey-icon" aria-hidden="true">{home_icon(key)}</span>'
        f'<span class="studio-journey-label">{name}</span><strong>{title}</strong><span class="studio-journey-description">{description}</span>'
        f'<span class="studio-journey-link">{action}{home_icon("arrow")}</span></a>'
        for key,name,url,title,description,action in paths)
    shortcuts = ''.join(f'<a href="{BASE}/{url}">{escape(name)}</a>' for name,url in [
        ('Signs','signs/'), ('Drawings','details/'), ('Markings','markings/'),
        ('CA MUTCD','ca-mutcd/'), ('Calculators','tools/#calculators'), ('Sign legend builder','signs/?import=1')])
    return (f'<nav class="studio-journeys" aria-label="Choose a workspace">{cards}</nav>'
            f'<nav class="studio-shortcuts" aria-label="Quick references"><span>Go directly to</span>{shortcuts}</nav>')


def home_cad():
    """Keep CAD categories visible without duplicating the full store on the homepage."""
    cards = [
        ('Sign blocks','signs/cad/','signs/R1-1.svg','Codes, faces and legend cells'),
        ('Pavement markings','markings/cad/','block-previews/markings/cad/CT-A24C-BIKE-SYMBOL.svg','Arrows, words and symbols'),
        ('Signals & survey','signals/cad/','block-previews/signals/cad/SG-VEHICLE-HEAD-RYG-DYN.svg','Plan symbols and equipment'),
    ]
    body=''.join(f'<a href="{BASE}/{url}"><span class="studio-cad-image"><img src="{BASE}/{image}" alt="" loading="lazy" decoding="async" /></span>'
                 f'<span><strong>{escape(title)}</strong><small>{escape(description)}</small></span>{home_icon("arrow")}</a>'
                 for title,url,image,description in cards)
    return (f'<section class="studio-cad" aria-labelledby="studio-cad-title"><div class="studio-section-heading"><div>'
            f'<p class="studio-kicker">Drawing resources</p><h2 id="studio-cad-title">Put it in the plan.</h2></div>'
            f'<a href="{BASE}/cad/">Open CAD Store{home_icon("arrow")}</a></div><div class="studio-cad-links">{body}</div>'
            f'<nav class="studio-cad-extras" aria-label="More CAD resources"><a href="{BASE}/markings/line-types/">Line types</a>'
            f'<a href="{BASE}/cad/#setup">Setup files</a><a href="{BASE}/cad/#make">Make a block</a></nav></section>')


def home_icon(name):
    """Small interface icons are geometric paths, independent of font glyph coverage."""
    paths = {
        'arrow':'<path d="M4 12h15m-6-6 6 6-6 6"/>',
        'search':'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
        'standards':'<path d="M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1v15"/><path d="M5 8h4m-4 4h4m6-4h4m-4 4h4"/>',
        'map':'<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3V5Zm7-3v17m6-14v17"/>',
        'cad':'<path d="m12 2 10 5v10l-10 5-10-5V7l10-5Zm0 10 10-5M12 12 2 7m10 5v10M7 4.5l10 5"/>',
    }
    return ('<svg class="studio-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" '
            'stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>')


def home_page(place):
    """Render only the homepage; retain the later agency and geographic build hooks."""
    # home-columns also tells the shared document controls not to turn this landing into accordions.
    place=place.replace('Where is the project?', 'Choose a city or county.').replace(
        'Browse the municipal standards map →', 'Explore the map').replace('>Select city</option>', '>Choose a city</option>')
    samples=''.join(f'<button type="button" data-q="{escape(query)}">{escape(label)}</button>' for label,query in [
        ('S-481.0','S-481.0'), ('R3-17','R3-17'), ('Bikeways','Bikeways'), ('Pasadena','Pasadena')])
    authorities=''.join(f'<a href="{BASE}/{url}"><strong>{name}</strong><span>{description}</span>{home_icon("arrow")}</a>' for name,url,description in [
        ('Caltrans','regions/caltrans/','State standards and California MUTCD'),
        ('LADOT','regions/ladot/','Signing, striping and traffic signals'),
        ('LA Bureau of Engineering','regions/la-boe/','Street geometry and public improvements'),
        ('Transit agencies','transit/','Stops, boarding and operations'),
    ])
    topics=''.join(f'<a href="{BASE}/topics/{slug}/">{name}{home_icon("arrow")}</a>' for name,slug in [
        ('Bikeways','bikeways'), ('Crosswalks','crosswalks'), ('Accessibility','accessibility'),
        ('Striping & intersections','striping-intersections'), ('Signals','signals'),
        ('Curb, parking & loading','curb-parking-loading'), ('Transit','transit'), ('Work zones','temporary-traffic-control')])
    return f'''---
title: Street standards. Maps. CAD.
description: A practical workspace for Southern California transportation design. Find standards, explore street data and get CAD resources.
template: splash
---

<div class="studio-home home-columns">
<div class="studio-intro"><p class="studio-kicker">Southern California</p><p class="studio-lead">Find the governing guidance, understand the street, and bring the right details into your plan.</p></div>
<section class="studio-search" aria-label="Search standards">
<div class="home-search-wrap">
<label class="studio-search-label" for="studio-search-query">What are you working on?</label>
<div class="quick-lookup big" data-mode="unified">
<form class="ql-box" action="{BASE}/search/" method="get" role="search" aria-label="Search all standards">
{home_icon('search')}<input id="studio-search-query" name="q" type="search" placeholder="Sign code, drawing, place or topic" autocomplete="off" aria-label="Sign code, drawing, place or topic" />
<button type="button" class="ql-clear" aria-label="Clear search" hidden>&times;</button><button type="submit" class="ql-full" data-open-search>Search</button>
</form><div class="ql-res" role="listbox" aria-label="Suggested references"></div></div>
<div class="ql-samples" aria-label="Example searches"><span>Try</span>{samples}<span class="studio-search-hint">Press <kbd>/</kbd> to search</span></div>
</div></section>
{home_tasks()}
<section class="studio-place" aria-labelledby="studio-place-title">
<div class="studio-section-heading"><div><p class="studio-kicker">Jurisdictions &amp; agencies</p><h2 id="studio-place-title">Start with the place.</h2></div><a href="{BASE}/regions/">All agencies{home_icon('arrow')}</a></div>
<div class="studio-place-grid">{place}<section class="studio-authorities" aria-label="Frequently used agency libraries">{authorities}</section></div>
<details class="studio-agency-directory"><summary>Browse agency libraries</summary><!--home-agencies--></details>
</section>
<div class="studio-resource-grid"><section class="studio-topics" aria-labelledby="studio-topics-title"><div class="studio-section-heading"><div><p class="studio-kicker">Design guidance</p><h2 id="studio-topics-title">Work through a design.</h2></div><a href="{BASE}/topics/">All topics{home_icon('arrow')}</a></div><nav aria-label="Design topics">{topics}</nav><a class="studio-governing-link" href="{BASE}/bulletins/standards-status/">Which standard governs?{home_icon('arrow')}</a></section>{home_cad()}</div>
<section id="recent-standards" class="studio-recent" hidden><h2>Pick up where you left off.</h2><div class="recent-entries"></div></section>
<footer class="studio-home-footer"><span>Street Design Studio</span><p>Standards, source documents and street data for practical transportation design.</p><nav aria-label="About this resource"><a href="{BASE}/guide/">How to use this site</a><a href="{BASE}/sources/">Sources &amp; editions</a><a href="{BASE}/map/data/">Map data &amp; downloads</a></nav></footer>
</div>
'''


