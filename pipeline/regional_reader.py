"""Build the geographic directory, agency workspaces and local sheet readers."""
from collections import defaultdict
from html import escape
from pathlib import Path
import json,re
from current_catalog import BASE
from render_regionals import prepare
from municipal_scope import active_sheets, publication_title

def slug(name): return re.sub('[^a-z0-9]+','-',name.lower()).strip('-')
def write(root,route,title,body,description=None):
    path=root/route/'index.md'
    path.parent.mkdir(exist_ok=True,parents=True)
    meta='description: '+json.dumps(description[:300],ensure_ascii=False)+'\n' if description else ''
    path.write_text('---\ntitle: '+json.dumps(title,ensure_ascii=False)+'\n'+meta+'template: splash\ntableOfContents: false\n---\n\n'+body+'\n')

JUNK=re.compile(r'^(untitled|layout\s*\d*|model|sheet\s*\d*|page\s*\d*|drawing\s*\d*|pdf|\d+|title sheet)$',re.I)

def sheet_label(label):
    """A sheet's own title, or '' when the PDF only carried a placeholder (Layout1, Page 1, Untitled)."""
    label=(label or '').strip()
    return '' if not label or len(label)<4 or JUNK.match(label) else label

TOPIC_WORDS=[('typical street sections',r'typical (street |road )?section|arterial|collector|local street|cross section'),
    ('curbs and gutters',r'curb|gutter'),('curb ramps',r'curb ramp|\bramps?\b'),('driveways',r'driveway'),
    ('sidewalks',r'sidewalk|parkway'),('medians',r'median'),('intersections',r'intersection|corner|cul-de-sac'),
    ('street lights',r'street ?light|luminaire|electrolier'),('traffic signals',r'signal|loop|detector'),
    ('signs and striping',r'striping|pavement marking|\bsigns?\b'),('curb and sidewalk drainage',r'curb outlet|curb drain|gutter depression|sidewalk drain'),
    ('street utility coordination',r'utility location|utility placement|manhole.*curb.*conflict'),('pavement and street restoration',r'pavement|asphalt|street trench|trench.*repair|trench.*resurfac|pothole'),
    ('bikeways',r'bike|bicycle'),('trees and landscaping',r'\btrees?\b|landscap|planting'),('roadside barriers',r'guardrail|protective railing|barrier'),
    ('traffic control',r'traffic control|detour|barricade|\bcones?\b|\btcp')]

def summary(name,title,labels):
    """One plain sentence on what a publication holds, from the subjects its sheet titles name."""
    text=' '.join(l.lower() for l in labels if l and l!='Blank page')
    hits=sorted(((len(re.findall(rx,text)),topic) for topic,rx in TOPIC_WORDS),reverse=True)
    topics=[t for n,t in hits if n][:5]
    body=f'{title} from {name}'
    return body+(', covering '+', '.join(topics[:-1])+(' and ' if len(topics)>1 else '')+topics[-1]+'.' if topics else '.')

def subject(record):
    title=record['title'].lower()
    groups=[
        ('Signals and detection',r'signal|detection|traffic loop|cctv'),
        ('Crossings and accessibility',r'crosswalk|pedestrian|curb ramp|accessible'),
        ('Bikeways and transit',r'bikeway|bicycle|bike lane|transit|bus stop'),
        ('Signs and markings',r'sign|striping|marking|lane line|center ?line|turn pocket|turn lane|legend|stop bar|pavement marker'),
        ('Parking and access',r'parking|driveway|loading|truck dock'),
    ]
    return next((label for label,pattern in groups if re.search(pattern,title)), 'Street design and construction')

NUMBER=re.compile(r'^(?:Std\.? )?([A-Z]{0,3}-?\d[\w.\-]*)\s*(?:·|-)\s+(.+)$')


def thumb(key, page=1):
    """A small preview of a publication's first sheet for the drawing index."""
    src=Path('public/regional-sheets')/key/(str(page)+'.avif')
    filename=key+(f'-p{page}' if page != 1 else '')+'.webp'
    out=Path('public/thumbs/regional')/filename
    if src.exists() and not out.exists():
        from PIL import Image
        out.parent.mkdir(parents=True,exist_ok=True)
        with Image.open(src) as im:
            im.thumbnail((360,360))
            im.convert('RGB').save(out,'WEBP',quality=78)
    return f'{BASE}/thumbs/regional/{filename}' if out.exists() else ''


def index_row(name,d,url,about,labels):
    """The publication as a row of the Detail and Drawing Index, so every agency sheet is found from one place."""
    display_title=publication_title(d)
    m=NUMBER.match(display_title)
    num,title=(m[1],m[2]) if m else ('',display_title)
    return dict(src=name+' Std. Plans' if m else name+' publications',sg=name,type='Standard drawing' if m else 'Publication',
                num=num,title=title,url=url,img=thumb(d['key'],d['active_pages'][0]),sheets=d['active_page_count'],topics=[],
                sum=about,description=about,kw=' '.join(l for l in labels if l)[:400])


def source_menu(root,names):
    """Add the regional agencies to the index's source filter."""
    page=root/'details/index.md'
    text=page.read_text()
    options=''.join(f'<option value="{escape(n,quote=True)}">{escape(n)}</option>' for n in names if f'value="{escape(n,quote=True)}"' not in text)
    page.write_text(text.replace('<option value="FHWA">',options+'<option value="FHWA">',1))


def build(root,lookup,details=None):
    docs=prepare()
    from topic_reader import PATTERNS
    notes_path=Path('data/reference/atlas/regional-sheet-notes.json')
    notes=json.loads(notes_path.read_text()) if notes_path.exists() else {}
    patterns={k:re.compile(v,re.I) for k,v in PATTERNS.items()}
    by=defaultdict(list)
    for d in docs:by[d['agency']].append(d)
    la=['Burbank','Pasadena','Long Beach','Palmdale','Torrance','Gardena','Glendora','Santa Monica','West Hollywood','Culver City']
    counties={'Ventura':['Ventura County','Oxnard'],'Los Angeles':['Los Angeles County Public Works','LADOT','LA BOE',*la],
      'Orange':['Orange County Public Works','Anaheim','Irvine','Santa Ana','Huntington Beach','OCTA'],
      'San Bernardino':['San Bernardino County','City of San Bernardino','Ontario','Fontana'],
      'Riverside':['Riverside County','City of Riverside','Moreno Valley'],
      'San Diego':['San Diego Regional Standards','San Diego County','City of San Diego','Chula Vista','Escondido','SANDAG'],
      'Imperial':['Imperial County']}
    agencies={}
    for name in ['Caltrans','FHWA','U.S. Access Board','LADOT','LA BOE',*la,*sorted(by)]:
        key=slug(name)
        base={'la-boe':'boe','u-s-access-board':'ada'}.get(key,key)
        prefix=['/'+base+'/','/details/'+base+'/'] if name not in by else []
        if name=='Caltrans':prefix+=['/ca-mutcd/','/bulletins/caltrans-','/markings/line-types/']
        if name=='FHWA':prefix+=['/mutcd/']
        agencies[key]={'name':name,'roots':prefix+['/regions/'+key+'/'],'home':BASE+'/regions/'+key+'/'}
    Path('public/data/agency-modes.json').write_text(json.dumps(agencies))
    for key,mode in agencies.items():
        name=mode['name'];items=by.get(name,[])
        lines=[f'<button class="mode-action" data-set-mode="{key}">Use {escape(name)} mode</button>']
        if items: lines+=['','## Publications','']
        last_subject=None
        for d in sorted(items,key=lambda row:(subject(row),row['title'])):
            if subject(d)!=last_subject and len(items)>3:
                last_subject=subject(d)
                lines+=['','### '+last_subject,'']
            route='regions/'+key+'/'+d['key'];url=BASE+'/'+route+'/'
            title=publication_title(d)
            lines.append(f'- [{escape(title)}]({url})')
            sheets=list(active_sheets(d))
            labels=[label for _,label,_ in sheets]
            about=summary(name,title,labels)
            body=[f'<header class="reg-head"><p class="reg-about detail-description">{escape(about)}</p></header>',
                  f'<p class="reg-credit">{escape(name)} · {len(sheets)} street-design sheets · <a href="{escape(d["source"])}">Complete publisher PDF</a></p>',
                  '<div class="reg-controls" hidden><button type="button" data-step="-1">← Previous</button><label>Sheet <select aria-label="Select sheet"></select></label><button type="button" data-step="1">Next →</button><button type="button" class="reg-overview" aria-expanded="false">Sheet grid</button></div><div class="reg-contact" hidden></div>']
            for i,label,txt in sheets:
                note=notes.get(d['key'],{}).get(str(i),'')
                img=f'{BASE}/regional-sheets/{d["key"]}/{i}.avif'
                heading=label+f' · PDF page {i}'
                body.append(f'<section class="reg-page" id="p-{i}" data-label="{escape(heading,quote=True)}" data-sheet-title="{escape(label,quote=True)}" data-pdf-page="{i}"><h2>{escape(heading)}</h2>'+(f'<p class="reg-desc">{escape(note)}</p>' if note else '')+f'<a href="{img}" class="reg-scan" data-title="{escape(label,quote=True)}, PDF page {i}">Open full sheet image</a><p><a href="{url}#p-{i}">Link to this sheet</a> · <a href="{escape(d["source"])}#page={i}">Publisher PDF, page {i}</a></p>')
                if txt:body.append('<div class="search-text" hidden>'+escape(txt)+'</div>')
                body.append('</section>')
                ref=url+'#p-'+str(i)
                listing=[name+' · '+heading,ref]
                lookup.setdefault(name+' '+label,[]).append(listing)
                for topic,pattern in patterns.items():
                    if pattern.search(txt):lookup.setdefault(name+' · '+topic,[]).append(listing)
            write(root,route,name+' · '+title,'\n'.join(body),about)
            if details is not None:
                details.append(index_row(name,d,url,about,labels))
        lines+=['','## Search this collection','','<div class="agency-browser" data-agency="'+key+'"><input aria-label="Filter collection" placeholder="Filter by title or identifier"><div role="status"></div><ul></ul><button hidden>More results</button></div>']
        write(root,'regions/'+key,name,'\n'.join(lines))
    shapes=json.loads(Path('data/reference/regional/county-paths.json').read_text())
    centers={'Ventura':(63,148),'Los Angeles':(133,157),'Orange':(158,227),'San Diego':(236,302),'Imperial':(366,303),'Riverside':(308,226),'San Bernardino':(301,133)}
    maplinks=[]
    for county,ds in shapes.items():
        x,y=centers[county]
        maplinks.append(f'<a href="#county-{slug(county)}" aria-label="Browse {county} County"><path d="{ds}"/><text x="{x}" y="{y}">{county}</text></a>')
    static_svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -20 460 380"><style>path{fill:#b5cec1;stroke:#fff;stroke-width:1.4}text{font:600 10px sans-serif;fill:#214b48;text-anchor:middle}</style>'+''.join(maplinks)+'</svg>'
    Path('public/data/region-map.svg').write_text(static_svg)
    if details is not None:
        source_menu(root,[n for n in [*sorted(by)] if by.get(n)])
    body=['<div class="geobrowse"><svg viewBox="0 -20 460 380" role="group" aria-label="Southern California counties">' + ''.join(maplinks) + '</svg><p>Choose a county on the map or browse the directory below.</p></div>']
    for county,choices in [('State and federal',['Caltrans','FHWA','U.S. Access Board']),*counties.items()]:
        body+=['<section class="county-group" id="county-'+slug(county)+'"><h2>'+escape(county+(' County' if county in counties else ''))+'</h2><div class="juris-list">']
        for name in choices:
            mode=agencies[slug(name)];body+=['<a href="'+mode['home']+'">'+escape(name)+' <span aria-hidden="true">→</span></a>']
        body+=['</div></section>']
    write(root,'regions','Agencies by county','\n'.join(body))
    # Pagefind and the direct search catalog share the same ownership definitions.
    for p in root.rglob('*'):
        if p.suffix not in ('.md','.mdx'):continue
        path='/'+p.relative_to(root).with_suffix('').as_posix().removesuffix('/index')+'/'
        owners=[key for key,mode in agencies.items() if any(path.startswith(prefix) for prefix in mode['roots'])]
        if owners:
            content=p.read_text()
            content+='\n' + ''.join(f'<span hidden data-pagefind-filter="agency:{key}"></span>' for key in owners)+'\n'
            p.write_text(content)
