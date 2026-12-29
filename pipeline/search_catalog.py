"""Build one searchable identifier and title catalog and tag the full-text index by source."""
from html import escape, unescape
from pathlib import Path
import json
import re

from current_catalog import BASE, PUBLIC, save
from municipal_scope import is_active_url

CITIES = {'burbank','pasadena','long-beach','palmdale','torrance','gardena','glendora','santa-monica','west-hollywood','culver-city'}
SCOPES = {'boe':'LA BOE','ladot':'LADOT','ca-mutcd':'CA MUTCD','mutcd':'Federal MUTCD',
          'wa-mutcd':'WA MUTCD','or-mutcd':'OR MUTCD',
          'caltrans':'Caltrans','signs':'Signs','markings':'Markings','topics':'Topics and tools','tools':'Topics and tools'}

# Task language belongs to the applicable page, so scoped collections keep their boundaries.
TASK_ALIASES = {
    '/bulletins/lane-widths/': (
        'Lane width comparison (DIB 94, MPP 531, BOE)',
        ['lane width', 'lane widths', 'bike lane width', 'bicycle lane width',
         'minimum bike lane width', 'minimum bicycle lane width', 'minimum lane width',
         'travel lane width', 'traffic lane width', 'motor vehicle lane width']),
    '/bulletins/bikeway-design-comparison/': (
        'Bikeway Design Comparison (CA vs. AASHTO GBF-5)',
        ['bikeway design', 'bicycle facility selection', 'bike facility selection',
         'bikeway selection', 'bike lane width', 'bicycle lane width',
         'minimum bike lane width', 'protected bike lane width',
         'separated bike lane width', 'cycle track width', 'bike lane buffer',
         'shared use path width']),
    '/bulletins/caltrans-dib-94/': (
        'Caltrans DIB 94: Complete Streets: Contextual Design Guidance',
        ['lane width', 'bike lane width', 'bicycle lane width',
         'minimum bike lane width', 'travel lane width', 'traffic lane width']),
    '/bulletins/caltrans-dib-89-02/': (
        'Caltrans DIB 89-02: Class IV Bikeway Guidance (Separated Bikeways/Cycle Tracks)',
        ['protected bike lane width', 'separated bike lane width', 'cycle track width',
         'bike lane buffer']),
    '/bulletins/caltrans-hdm-ch1000/': (
        'Caltrans HDM Ch. 1000: Bicycle Transportation Design (Caltrans Highway Design Manual)',
        ['bike lane width', 'bicycle lane width', 'minimum bike lane width',
         'bike path width', 'shared use path width', 'bicycle facility selection']),
    '/ladot/mpp-531/': (
        'LADOT MPP 531: Application and Design for Striping, Channelization and Special Signing',
        ['lane width', 'bike lane width', 'bicycle lane width', 'minimum bike lane width',
         'travel lane width', 'traffic lane width']),
}


def task_alias_edits(rows):
    """Exact-value edits for an existing catalog; shared by incremental release preparation."""
    edits = []
    for index, row in enumerate(rows):
        item = TASK_ALIASES.get(row[0])
        if item:
            keys = list(dict.fromkeys([*row[3], *item[1]]))
            if keys != row[3]:
                edits.append({'pointer': f'/{index}/3', 'route': row[0], 'before': row[3], 'after': keys})
    return edits


def index_sign_blocks(rows, options, cad_page=None):
    """Index the same selectable DWGs in full builds and focused Pages releases.

    A raw source drawing code can differ from its published block name. Keep
    both, and point to the exact file control, including nested variants.
    """
    if cad_page is None:
        from cad_download_pages import mark
        anchors = {option['id']: mark(option) for option in options}
    else:
        from lxml import html
        catalog = html.parse(str(cad_page))
        anchors = {}
        for control in catalog.xpath('//li[@data-availability="dwg"]/div[@class="cad-file-action"]//input[@data-cart-select]'):
            key = control.get('data-cart-select')
            anchor = control.xpath('ancestor::li[1]/@id')
            if key in anchors or len(anchor) != 1 or not anchor[0].startswith('block-'):
                raise ValueError(f'Ambiguous CAD search destination for {key}')
            anchors[key] = anchor[0]
    if len(set(anchors.values())) != len(anchors) or set(anchors) != {row['id'] for row in options}:
        raise ValueError('CAD anchors and sign block options differ')
    by_url = {row[0]: row for row in rows}
    for option in options:
        url = '/signs/cad/#' + anchors[option['id']]
        block = option['blockName']
        codes = [block, option['code'], *option.get('aliases', [])]
        record = by_url.get(url)
        if record is None:
            record = [url, '', 'Signs', []]
            by_url[url] = record
            rows.append(record)
        issued = ' · CAD from issued artwork · ' in record[1] or option.get('variant') == 'Issued layout'
        kind = 'CAD from issued artwork' if issued else 'CAD block'
        name = option.get('name') or option['code']
        record[1] = ' · '.join(filter(None, [block, kind, name, option.get('sizeLabel')]))
        record[3] = list(dict.fromkeys([*('CAD ' + code.upper() for code in codes if code), *record[3]]))
    return rows


def scope_for(url):
    if url.startswith(BASE+'/map/?city='): return 'Local cities'
    path = url.removeprefix(BASE).strip('/').split('#')[0].split('/')
    if path[0] == 'details' and len(path)>1:
        path = path[1:]
    if path[0] == 'bulletins' and len(path)>1:
        if path[1].startswith('caltrans-'): return 'Caltrans'
        if path[1].startswith('ladot-'): return 'LADOT'
    if path[0] == 'transit': return 'Transit operators'
    if path[0] in ('regions', 'states'): return 'Regional standards'
    if path[0] in CITIES: return 'Local cities'
    return SCOPES.get(path[0], 'Guides and references')


def build(root,lookup,details):
    from manual_art import ART, SHEET_COUNTS
    records = {}
    def add(url,title,key=''):
        if not url.startswith(BASE+'/') or '/s/' in url or not is_active_url(url):
            return
        record = records.setdefault(url,[unescape(title),scope_for(url),[]])
        if key and key not in record[2]: record[2].append(key)
    for key, entries in lookup.items():
        for label,url in entries:
            add(url,label,key)
    for route, (title, terms) in TASK_ALIASES.items():
        for term in terms: add(BASE+route,title,term)
    for route, title, terms in [
        ('/tools/sign-import/', 'Build a sign legend from plan sheets', ['import PDF','PDF sign import','plan sheet sign codes','sign legend from PDF','OCR signs']),
        ('/signs/', 'Sign chart and CAD legends', ['sign cart','sign legend','sign DWG','sign blocks']),
        ('/tools/#calculators', 'Engineering calculators', ['pedestrian timing calculator','taper calculator','design calculator']),
        ('/ladot/curb-paint/', 'Los Angeles curb colors and red curb design', ['curb color','curb colors','yellow curb','red curb','blue curb','loading zone']),
        ('/ladot/curb-paint/#rcalc', 'LADOT red curb sight distance calculator', ['red curb calculator','S-481.0 calculator'])
    ]:
        for term in terms: add(BASE+route,title,term)
    sheet_sets = []
    for item in details:
        path = item['url'].removeprefix(BASE)
        edition = path.strip('/').split('/')[0]
        key = item['type']+' '+item['num']
        count = SHEET_COUNTS.get(edition,{}).get(key)
        if count:
            route, anchor = path.split('#')
            first_page = ART[edition][key][1]
            sheets = [[anchor if i == 1 else f'{anchor}-sheet-{i}', first_page+i-1] for i in range(1, count+1)]
            sheet_sets.append({'keys':[key, item['num']], 'label':key+' · '+item['title'], 'tag':scope_for(item['url']),
                              'route':route, 'sheets':sheets})
        add(item['url'],(item['num']+' '+item['title']).strip(),item['num'])
    add(BASE+'/santa-monica/standard-plans/#ttcp','Santa Monica TTCP review and submission requirements','Santa Monica TTCP')
    chapter = re.compile(r'^## (\d[A-Z]\.\d+(?:\(CA\))?)\s+(.+)',re.M)
    for path in sorted(root.rglob('*')):
        if path.suffix not in ('.md','.mdx'):continue
        slug=path.relative_to(root).with_suffix('').as_posix().removesuffix('/index')
        if slug in ('index','search','ask'):continue
        url=f'{BASE}/{slug}/'
        if not is_active_url(url):
            raise ValueError(f'Excluded municipal publication remains in the active page tree: {slug}')
        body=path.read_text()
        title=re.search(r'^title:\s*(.+)$',body,re.M)
        if not title:continue
        value=title[1].strip().strip('"\'')
        # Prefer a real page title when the lookup text was only an alias.
        add(url,value)
        if slug.startswith('details/ladot/'):
            ids = re.findall(r'<figure id="(sheet-\d+)" class="dfig"><a href="[^"]*/p(\d+)\.webp"', body)
            drawing = re.search(r'<span class="dwg-num">([^<]+)</span>', body)
            if ids and drawing:
                code = unescape(drawing[1])
                keys = [code]
                publication = re.search(r'/mpp-(\d+)-', url)
                if publication: keys.append('MPP '+publication[1]+' '+code)
                sheet_sets.append({'keys':keys, 'label':records[url][0], 'tag':'LADOT', 'route':url.removeprefix(BASE),
                                   'sheets':[[anchor,int(page)] for anchor,page in ids]})
        if slug == 'santa-monica/standard-plans':
            for doc, name, keys in [
                ('requirements','TTCP Review & Submission Requirements',['Santa Monica TTCP','Santa Monica TTCP requirements']),
                ('supplement','Traffic Control Plan Supplement',['Santa Monica TCP supplement','Santa Monica TTCP supplement'])]:
                ids = re.findall(r'id="(sheet-ttcp-'+doc+r'-(\d+))"', body)
                if ids:
                    sheet_sets.append({'keys':keys, 'label':'Santa Monica · '+name, 'tag':'Local cities',
                                       'route':url.removeprefix(BASE), 'sheets':[[anchor,int(page)] for anchor,page in ids]})
        if slug.startswith(('ca-mutcd/','mutcd/')):
            for m in chapter.finditer(body):
                num,name=m.groups()
                anchor=re.sub(r'[^a-z0-9]','',num.lower())
                add(url+'#'+anchor,scope_for(url)+' '+num+' '+re.sub('<[^>]+>','',name),num)
        if slug == 'caltrans/standard-plans-2026':
            for code,name in re.findall(r'<span id="plan-t\w+">(T\w+)</span> \| ([^|]+) \|',body):
                add(url+'#plan-'+code.lower(),f'Caltrans {code} · {name.strip()}',code)
        # Pagefind reads explicit-value tags inside the article, including on deep municipal pages.
        marker='<span hidden data-pagefind-filter="source:'+escape(scope_for(url),quote=True)+'"></span>'
        head,sep,article=body.partition('\n---\n')
        if sep:path.write_text(head+sep+'\n'+marker+'\n'+article)
    import ladot_search
    ladot_search.index_sheets(sheet_sets)
    save(PUBLIC/'search-sheets.json',sheet_sets)

    rows=[[url.removeprefix(BASE),*fields] for url,fields in records.items()]
    options = PUBLIC/'sign-block-options.json'
    if options.is_file():
        index_sign_blocks(rows, json.loads(options.read_text()))
    from build_state_pages import INDEX_PATH as WEST_INDEX_PATH, load_index as load_west_states, state_search_catalog_rows
    existing_by_url = {row[0]: row for row in rows}
    if WEST_INDEX_PATH.is_file():
        for state_row in state_search_catalog_rows(load_west_states(WEST_INDEX_PATH)):
            if state_row[0] in existing_by_url:
                existing_by_url[state_row[0]][3] = list(dict.fromkeys([*existing_by_url[state_row[0]][3], *state_row[3]]))
            else:
                existing_by_url[state_row[0]] = state_row
                rows.append(state_row)
    def upsert_row(url, label, scope, keys):
        if url in existing_by_url:
            existing_by_url[url][3] = list(dict.fromkeys([*existing_by_url[url][3], *keys]))
        else:
            rec = [url, label, scope, list(dict.fromkeys(keys))]
            existing_by_url[url] = rec
            rows.append(rec)
    state_mutcd_dir = Path('data/state-mutcd')
    if (state_mutcd_dir / 'wa.json').is_file():
        wa_data = json.loads((state_mutcd_dir / 'wa.json').read_text(encoding='utf-8'))
        upsert_row('/wa-mutcd/', 'Washington MUTCD (Chapter 468-95 WAC)', 'WA MUTCD',
                   ['WAC 468-95', 'Chapter 468-95 WAC', 'WSR 25-20-055', 'Washington MUTCD', 'WA MUTCD'])
        for p in wa_data.get('provisions', []):
            keys = [p['state_citation'], p['wac_number'], f'WA {p["wac_number"]}']
            if p.get('federal_section'):
                keys.extend([p['federal_section'], f'WA {p["federal_section"]}', f'Washington {p["federal_section"]}'])
            for code in re.findall(r'\b(?:I7-701|W21-1701|W21-801|S3-201)\b', p.get('full_text', '')):
                keys.append(code)
            upsert_row(
                f'/wa-mutcd/#{p["id"]}',
                f'WA MUTCD {p["state_citation"]} · {p["title"].rstrip(".")}',
                'WA MUTCD',
                keys,
            )
    if (state_mutcd_dir / 'or.json').is_file():
        or_data = json.loads((state_mutcd_dir / 'or.json').read_text(encoding='utf-8'))
        upsert_row('/or-mutcd/', 'Oregon MUTCD Supplement (11th Edition with Revision 1)', 'OR MUTCD',
                   ['OAR 734-020-0005', 'Oregon MUTCD', 'OR MUTCD', 'Oregon Supplement', 'Oregon MUTCD Supplement'])
        for p in or_data.get('provisions', []):
            sec = p.get('federal_section')
            if sec:
                anc = re.sub(r'[^a-z0-9]', '', sec.lower())
                dest = f'/or-mutcd/#or-sec-{anc}'
                label = f'OR MUTCD Section {sec} · {p["section_title"]}'
                keys = [sec, f'OR {sec}', f'Oregon {sec}', f'Section {sec}']
            else:
                dest = f'/or-mutcd/#{p["id"]}'
                label = f'OR MUTCD · {p["section_title"]}'
                keys = ['OTTCH', 'Oregon Temporary Traffic Control Handbook', 'Oregon Part 6']
            for fid in p.get('figure_ids', []):
                if '(OR)' in fid or p.get('figures'):
                    keys.append(fid)
            for code in re.findall(r'\b(?:OBR1-1|OBR1-2|OBR4-19|OR4-19|OBD1-1c|OBD1-2c|OBD1-3c)\b', p.get('full_text', '')):
                keys.append(code)
            upsert_row(dest, label, 'OR MUTCD', keys)
    # TASK_ALIASES adds the MPP 531 URL even when only municipal material
    # was supplied. Require the full set if the manual or any drawing is included.
    manual = root / ladot_search.MANUAL.strip('/') / 'index.md'
    if manual.is_file() or any(u.startswith(ladot_search.PREFIX) for u in existing_by_url):
        ladot_search.index_rows(rows)
    save(PUBLIC/'search-catalog.json', rows)
    folder=PUBLIC/'collections'
    folder.mkdir(exist_ok=True)
    for key,agency in json.loads((PUBLIC/'agency-modes.json').read_text()).items():
        save(folder/(key+'.json'),[row for row in rows if row[0].startswith(tuple(agency['roots']))])
