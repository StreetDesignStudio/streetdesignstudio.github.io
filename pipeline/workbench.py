"""Guide hierarchy, operator library, geographic API and homepage."""
import json,re,io,zipfile
from pathlib import Path
from html import escape
from current_catalog import BASE,save
from regional_reader import write,slug
from publisher_urls import transcript
from agency_names import names_for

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
        short, full = names_for(key, name)
        route='transit/'+key;url=BASE+'/'+route+'/';pdf=folder/(key+'.pdf')
        countyurl=BASE+'/regions/#county-'+slug(county)
        intro.append(f'<a class="operator-entry" href="{url}"><strong>{escape(short)}</strong><span>{escape(title)}</span><small>{escape(county)} County</small></a>')
        publisher=f'[Publisher edition]({source})'
        if key=='riverside-transit':
            publisher=f'[August 2015 publisher PDF]({source}) · [RTA publications catalog](https://www.riversidetransit.com/index.php/news-a-publications/publications)'
        body=[instructions[key],f'{publisher} · [{county} County references]({countyurl})','']
        if pdf.is_file():
            import pymupdf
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

        write(root,route,full+' · '+title,'\n\n'.join(body))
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
    """Start with the deliverable; keep the source directories one step away."""
    paths = [
        ('standards', 'Compare design criteria', 'bulletins/lane-widths/', 'Find an applicable width',
         'Compare lane and bikeway widths by agency, with measurement diagrams and source links.', 'Open the comparison'),
        ('cad', 'Prepare a drawing', 'signs/', 'Assemble a sign set',
         'Find the signs, add them to the cart, and download the legend as DWG, ZIP or PDF.', 'Choose signs'),
        ('map', 'Find the local requirement', 'regions/', 'Get a local detail',
         'Choose the city or agency, find the drawing, and get its sheets and available CAD.', 'Choose the project location'),
    ]
    cards = ''.join(
        f'<a class="studio-journey studio-journey-{key}" href="{BASE}/{url}">'
        f'<span class="studio-journey-icon" aria-hidden="true">{home_icon(key)}</span>'
        f'<span class="studio-journey-label">{name}</span><strong>{title}</strong><span class="studio-journey-description">{description}</span>'
        f'<span class="studio-journey-link">{action}</span></a>'
        for key,name,url,title,description,action in paths)
    shortcuts = ''.join(f'<a href="{BASE}/{url}">{escape(name)}</a>' for name,url in [
        ('Map & DWG export','map/'), ('Engineering checks','tools/#calculators'),
        ('West Coast states','states/'), ('AutoLISP','cad/autolisp/'), ('Burbank CAD','cad/burbank/'),
        ('CA MUTCD','ca-mutcd/'), ('Assignment walkthroughs','guide/')])
    return (f'<nav class="studio-journeys" aria-label="Start a design task">{cards}</nav>'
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
            f'<a href="{BASE}/cad/autolisp/">AutoLISP commands</a><a href="{BASE}/cad/burbank/">Burbank details</a>'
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
    """Engineering workbench homepage. Keeps home-agencies, recent-standards, and check_inline_examples hooks."""
    place = place.replace('Where is the project?', 'Jurisdiction & local standards').replace(
        'Browse the municipal standards map →', 'Open municipal map').replace('>Select city</option>', '>Choose a city</option>')
    examples = ''.join(f'<button type="button" data-q="{escape(query)}">{escape(label)}</button>' for label,query in [
        ('R2-1','R2-1'), ('Bike lane width','bike lane width'), ('Continental crosswalk','continental crosswalk'),
        ('Caltrans','Caltrans'), ('WSDOT','WSDOT'), ('ODOT','ODOT'), ('AutoLISP','AutoLISP')])
    utilities = [
        ('01','BlockLab','Configure dynamic blocks & download DWGs','blocklab/'),
        ('02','AutoLISP','Automate striping, callouts & layer cleanup','cad/autolisp/'),
        ('03','LineLab','Build custom .LIN pavement marking linetypes','cad/linelab/'),
        ('04','CTB Studio','Inspect & adjust AutoCAD plot style tables','cad/ctb/'),
        ('05','Standard Drawings','Browse agency standard plans & detail sheets','details/'),
        ('06','Engineering Checks','Taper, sight distance, ADA & bikeway calculators','tools/#calculators'),
    ]
    utility_links = ''.join(f'<a href="{BASE}/{route}"><span class="sds-utility-no">{n}</span><span><strong>{escape(title)}</strong><small>{escape(description)}</small></span><span aria-hidden="true">↗</span></a>'
                            for n,title,description,route in utilities)
    topics = ''.join(f'<a href="{BASE}/topics/{slug}/">{escape(name)}</a>' for name,slug in [
        ('Bikeways','bikeways'), ('Crosswalks','crosswalks'), ('Signals','signals'),
        ('Accessibility','accessibility'), ('Striping','striping-intersections'),
        ('Parking & curb','curb-parking-loading'), ('Transit','transit'),
        ('Work zones','temporary-traffic-control')])
    return f'''---
title: Street Design Studio
description: "Find street design details, agency standards, sign drawings and CAD files across nine states and the District of Columbia. Check the issuer and edition for each project."
template: splash
---

<div class="studio-home home-columns sds-workbench-home">
  <div class="sds-hero">
    <div class="sds-hero-copy">
      <p class="sds-eyebrow"><span class="sds-status-dot"></span>STREET DESIGN LIBRARY · 9 STATES AND DC</p>
      <p class="sds-hero-lede">Search for a detail or sign. Choose a jurisdiction to narrow the results and open the original drawing.</p>
      <div class="studio-search sds-search" aria-label="Search all standards">
        <label class="studio-search-label" for="studio-search-query">Find a detail by name, drawing number, sign code or agency</label>
        <div class="home-search-wrap">
          <div class="quick-lookup big" data-mode="unified">
            <form class="ql-box" action="{BASE}/search/" method="get" role="search">
              {home_icon('search')}<input id="studio-search-query" name="q" type="search" placeholder="Try curb ramp, R2-1 or bus stop" autocomplete="off" aria-label="Search standards and drawing resources"/>
              <button type="button" class="ql-clear" aria-label="Clear search" hidden>&times;</button>
              <button type="submit" class="ql-full" data-open-search>Search</button>
            </form><div class="ql-res" role="listbox" aria-label="Suggested results"></div>
          </div>
          <div class="ql-samples" aria-label="Example searches"><span>Try</span>{examples}<span class="studio-search-hint">Press <kbd>/</kbd></span></div>
        </div>
      </div>
      <div class="sds-hero-actions">
        <a class="sds-primary-action" href="{BASE}/blocklab/#workspace">Open CAD Workspace <span aria-hidden="true">↗</span></a>
        <a class="sds-secondary-action" href="{BASE}/map/">Open Street Map</a>
        <a class="sds-secondary-action" href="{BASE}/signs/">Sign Catalog</a>
        <a class="sds-secondary-action" href="{BASE}/states/">States and DC</a>
      </div>
      <p class="sds-coverage-strip"><span>Issuer sign drawings</span> · <span>CA · WA · OR · CO · FL · AZ · ID · TX · UT · DC</span> · <span>43 published map layers</span> · <span>DWG / DXF / PDF exports</span></p>
    </div>
    <aside class="sds-desk-panel" aria-label="Interactive engineering workbench">
      <div class="sds-desk-head"><span class="sds-desk-title">QUICK WORKBENCH</span><a class="sds-desk-mini-link" href="{BASE}/signs/">Find a sign ↗</a></div>
      <div class="sds-desk-fallback">
        <p>Quick lookup for MUTCD signs, state manuals, street-map locations, and taper/daylighting checks.</p>
        <div class="sds-loc-chips"><a href="{BASE}/signs/r2-1/">R2-1 Speed Limit</a><a href="{BASE}/signs/r1-1/">R1-1 Stop</a><a href="{BASE}/signs/r3-17/">R3-17 Bike Lane</a><a href="{BASE}/ca-mutcd/">California MUTCD</a><a href="{BASE}/wa-mutcd/">Washington MUTCD</a><a href="{BASE}/or-mutcd/">Oregon MUTCD</a><a href="{BASE}/map/">Street Map</a><a href="{BASE}/tools/#calculators">Calculators</a></div>
      </div>
    </aside>
  </div>

  <section class="sds-launch" aria-labelledby="sds-launch-title">
    <div class="sds-section-top"><div><span class="sds-index">01 / WORKFLOWS</span><h2 id="sds-launch-title">Direct entry by engineering task</h2></div></div>
    <nav class="sds-outcomes" aria-label="Start a work task">
      <a class="sds-outcome sds-outcome-featured" href="{BASE}/blocklab/#workspace"><span class="sds-outcome-meta">DRAFT / DWG + PDF</span><strong>Work on a drawing</strong><span>Draft with Polyline grips, AutoCAD commands, OSNAP/OTRACK, catalog blocks, and DWG/PDF export.</span><em>CAD Workspace <b>↗</b></em></a>
      <a class="sds-outcome" href="{BASE}/blocklab/"><span class="sds-outcome-meta">BLOCKS / DWG CATALOG</span><strong>Make a CAD block</strong><span>Browse catalog sign, marking and signal blocks, or configure parametric blocks in BlockLab.</span><em>Open BlockLab <b>↗</b></em></a>
      <a class="sds-outcome" href="{BASE}/bulletins/lane-widths/"><span class="sds-outcome-meta">STANDARDS / CITED CRITERIA</span><strong>Check a design value</strong><span>Compare lane, bikeway, and curb criteria across CA MUTCD, Caltrans DIB 94, LADOT, and LA BOE.</span><em>Compare standards <b>↗</b></em></a>
      <a class="sds-outcome" href="{BASE}/map/"><span class="sds-outcome-meta">GEOGRAPHIC / EXTRACT + DWG</span><strong>Get street data</strong><span>Inspect signals, speeds and curbs; extract control, lanes &amp; CAD from any map area into the shared DB.</span><em>Open map <b>↗</b></em></a>
    </nav>
  </section>

  <section id="tools" class="sds-utility-section" aria-labelledby="sds-utility-title">
    <div class="sds-section-top"><div><span class="sds-index">02 / CAD &amp; CALCULATION TOOLS</span><h2 id="sds-utility-title">Production utilities</h2></div><a href="{BASE}/tools/">All tools ↗</a></div>
    <nav class="sds-utility-grid" aria-label="Production utilities">{utility_links}</nav>
    <div class="sds-output-strip"><span>DIRECT EXPORTS</span><a href="{BASE}/signs/?import=1">PDF → sign legend DWG ↗</a><a href="{BASE}/cad/">CAD Store &amp; block cart ↗</a><a href="{BASE}/markings/cad/">Pavement marking DWGs ↗</a><a href="{BASE}/signals/cad/">Signal CAD blocks ↗</a><a href="{BASE}/cad/base-map/">Base map template ↗</a></div>
  </section>

  <section class="sds-reference-section" aria-labelledby="sds-reference-title">
    <div class="sds-section-top"><div><span class="sds-index">03 / GOVERNING STANDARDS</span><h2 id="sds-reference-title">Browse by jurisdiction or street element</h2></div><p>Check the issuer, edition and local requirements before using a drawing.</p></div>
    <div class="sds-reference-grid">
      <div class="sds-place-block"><h3>By state, municipality or county</h3><nav class="sds-loc-chips" aria-label="Find a detail by jurisdiction"><a href="{BASE}/engineering/?area=AZ">Arizona</a><a href="{BASE}/engineering/?area=CA">California</a><a href="{BASE}/engineering/?area=CO">Colorado</a><a href="{BASE}/engineering/?area=DC">District of Columbia</a><a href="{BASE}/engineering/?area=FL">Florida</a><a href="{BASE}/engineering/?area=ID">Idaho</a><a href="{BASE}/engineering/?area=OR">Oregon</a><a href="{BASE}/engineering/?area=TX">Texas</a><a href="{BASE}/engineering/?area=UT">Utah</a><a href="{BASE}/engineering/?area=WA">Washington</a></nav><div class="studio-place-grid">{place}<details class="studio-agency-directory"><summary>Issuing agencies &amp; supplements</summary><!--home-agencies--></details></div><a class="sds-text-link" href="{BASE}/regions/">All agencies and municipalities ↗</a></div>
      <div class="sds-topic-block"><h3>By street element</h3><nav class="sds-topic-grid" aria-label="Design subjects">{topics}</nav><a class="sds-text-link" href="{BASE}/guides/">Browse design guides ↗</a> <a class="sds-text-link" href="{BASE}/bulletins/standards-status/">Which standard governs? ↗</a></div>
    </div>
  </section>
  <section id="sds-saved-panel" class="studio-recent sds-saved-panel" hidden><h2>Saved workbench references</h2><div class="saved-entries"></div></section>
  <section id="recent-standards" class="studio-recent" hidden><h2>Recently viewed</h2><div class="recent-entries"></div></section>
  <footer class="sds-footer"><strong>STREET DESIGN STUDIO</strong><nav aria-label="About SDS"><a href="{BASE}/guide/">How SDS works</a><a href="{BASE}/sources/">Sources &amp; editions</a><a href="{BASE}/map/data/">Data provenance</a><a href="{BASE}/cad/">CAD library</a></nav></footer>
</div>
'''
