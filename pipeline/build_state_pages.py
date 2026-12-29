"""Generate Starlight pages and targeted HTML for California, Washington, and Oregon standards.

Source of truth: public/js/west-index.json plus bounded evidence replacement
shards beside it (read-only; never mutates source records or invents URLs,
editions, or sheets). Keeps Los Angeles collections at their existing canonical
URLs and links them under California.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
from html import escape
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import quote, urldefrag, urlencode

from state_parity import apply as apply_state_parity

BASE = ''
ORIGIN = 'https://streetdesignstudio.github.io'
INDEX_PATH = Path('public/js/west-index.json')
SUPPLEMENT_NAMES = (
    'west-wsdot-m201004.json', 'west-wsdot-k801002.json', 'west-beaverton-2086.json',
    'west-beaverton-2303.json', 'west-beaverton-2304.json',
    'west-seattle-600-2023.json', 'west-seattle-700-2023.json', 'west-portland-sw304.json',
    'west-portland-sw300-series.json',
)
ADDITIVE_NAMES = (
    'west-portland-sw302.json',
    'west-oak-lodge.json',
    'west-sfpuc-rwh.json',
    'west-washington-county-6111.json',
    'west-pierce-pcg11.json',
    'west-seattle-400-2023.json',
    'west-seattle-500-2023.json',
    'west-pierce-pcg12.json',
    'west-oregon-city.json',
    'west-dublin-cd805.json',
    'west-sbmwd-w63.json',
    'west-washington-county-6801.json',
    'west-medford-cd972.json',
    'west-lidi-curb-120.json',
    'west-sherwood-s3.json',
    'west-oakland-gi-8.json',
    'west-pierce-pcg13-15.json',
    'west-pierce-section-g-supports.json',
)
CSS_PATH = Path('public/css/state-pages.css')
JS_PATH = Path('public/js/state-pages.js')

STATE_DEFS = (
    {
        'code': 'CA',
        'slug': 'california',
        'name': 'California',
        'dot': 'Caltrans',
        'summary': 'Caltrans and municipal standard plans, sign drawings, manuals, and CAD files across California, alongside Los Angeles and Southern California collections.',
        'featured': ('Caltrans', 'Oakland', 'City of Sacramento', 'SFMTA', 'San José', 'City of San Diego', 'Fresno'),
    },
    {
        'code': 'WA',
        'slug': 'washington',
        'name': 'Washington',
        'dot': 'WSDOT',
        'summary': 'WSDOT, Seattle, Bellevue, Tacoma, Vancouver, Sound Transit, King County, and municipal standard plans, sign drawings, manuals, and CAD files across Washington.',
        'featured': ('WSDOT', 'City of Seattle', 'Seattle Department of Transportation (SDOT)', 'City of Bellevue', 'City of Tacoma', 'City of Vancouver', 'Sound Transit', 'King County'),
    },
    {
        'code': 'OR',
        'slug': 'oregon',
        'name': 'Oregon',
        'dot': 'ODOT',
        'summary': 'ODOT, Portland (PBOT and Bureau of Environmental Services), Washington County, Beaverton, Bend, Eugene, Oak Lodge, and Rogue Valley standard plans, sign drawings, manuals, and CAD files across Oregon.',
        'featured': ('ODOT', 'Washington County', 'PBOT', 'Portland Bureau of Environmental Services', 'City of Beaverton', 'City of Bend', 'City of Eugene'),
    },
)

STATE_BY_CODE = {state['code']: state for state in STATE_DEFS}

CATEGORY_ORDER = (
    'Standard plan',
    'Sign drawing',
    'Manual',
    'Supplement',
    'CAD template',
    'CAD archive',
    'Catalog',
)

# Existing canonical SDS collections kept at their current routes and linked under California.
CA_EXISTING_COLLECTIONS = (
    ('Caltrans 2026 Standard Plans', '/caltrans/standard-plans-2026/', 'Caltrans A, B, ES, RSP, and T series standard plan drawings.'),
    ('Caltrans agency profile', '/regions/caltrans/', 'Caltrans manuals, Design Information Bulletins, HDM Chapter 1000, and plans.'),
    ('LADOT manuals and drawings', '/regions/ladot/', 'City of Los Angeles MPP 531, MPP 521, Red Book, and standard drawings.'),
    ('LA BOE Street Design Manual', '/boe/street-design/', 'City of Los Angeles Bureau of Engineering roadway geometry and standard sections.'),
    ('LA BOE agency profile', '/regions/la-boe/', 'Bureau of Engineering publications, curb geometry, and project coordination.'),
    ('LA County Public Works', '/regions/los-angeles-county-public-works/', 'Unincorporated Los Angeles County roadway and traffic publications.'),
    ('LA County cities directory', '/cities/', 'Standard plan collections for ten LA County cities and 88-city directory.'),
    ('Southern California counties & transit', '/regions/', 'County-by-county Southern California agency profiles and transit design guides.'),
)

# State MUTCD readers, linked from the state page of the state that adopts them.
STATE_MANUALS = {
    'CA': (
        ('California MUTCD 2026', '/ca-mutcd/', 'Statewide California manual, parts 1 through 9 and appendices, effective January 18, 2026.'),
        ('Federal MUTCD, California view', '/mutcd/?state=ca', 'The federal text, with the matching California sections for comparison.'),
    ),
    'WA': (
        ('Washington MUTCD', '/wa-mutcd/', 'Chapter 468-95 WAC modifications to the MUTCD 11th Edition, effective October 27, 2025.'),
        ('Federal MUTCD, Washington view', '/mutcd/?state=wa', 'Each Washington modification shown under the federal section it changes.'),
    ),
    'OR': (
        ('Oregon MUTCD Supplement', '/or-mutcd/', 'Oregon Supplement to the MUTCD 11th Edition with Revision 1, effective June 1, 2026.'),
        ('Federal MUTCD, Oregon view', '/mutcd/?state=or', 'Each Oregon change and figure shown under the federal section it changes.'),
    ),
}

# Verified existing /regions/<slug>/ profiles for CA agencies also present in west-index.json.
EXISTING_CA_PROFILES = {
    'Caltrans': '/regions/caltrans/',
    'City of San Diego': '/regions/city-of-san-diego/',
    'San Diego': '/regions/city-of-san-diego/',
    'Pasadena': '/regions/pasadena/',
    'Long Beach': '/regions/long-beach/',
    'Torrance': '/regions/torrance/',
    'Santa Monica': '/regions/santa-monica/',
    'Burbank': '/regions/burbank/',
    'Anaheim': '/regions/anaheim/',
    'Riverside': '/regions/city-of-riverside/',
}

# Agencies whose street sheets already have one canonical SDS home. The state page links to it
# instead of duplicating the sheets in the catalog.
AGENCY_SDS_SHEETS = {
    ('CA', 'Long Beach'): {
        'title': '22 Long Beach sheets are embedded once, on the SDS Long Beach page.',
        'text': 'Bikeway, crosswalk, striping, speed hump, signing, curb ramp, driveway and bus pad sheets (LB 302-311, 313, 315, 317, 318, 105, 107, 112, 113, 122-1, 133) are not repeated below. Record 312 is parking-lot striping only.',
        'links': (
            ('All 22 sheets', '/long-beach/standard-plans/'),
            ('LB 302 Bike Lane Markings', '/long-beach/standard-plans/#lb-302'),
            ('LB 308 Traffic Striping and Arrow Markings', '/long-beach/standard-plans/#lb-308'),
            ('Detail index', '/details/?sg=Long+Beach'),
        ),
    },
}
REGION_LABELS = {
    'bay': 'Bay Area',
    'sf': 'San Francisco',
    'ca': 'California',
    'sea': 'Seattle',
    'nw': 'Pacific Northwest',
    'other': '',
}

STATES_MARKER = 'data-sds-states-nav="1"'
REGIONS_STATES_START = '<!-- sds-states-directory:start -->'
REGIONS_STATES_END = '<!-- sds-states-directory:end -->'


def slugify(value: str) -> str:
    ascii_text = unicodedata.normalize('NFKD', value).encode('ascii', 'ignore').decode('ascii')
    return re.sub(r'[^a-z0-9]+', '-', ascii_text.lower()).strip('-')


def natural_code_key(record: dict) -> tuple:
    code = (record.get('code') or '').strip()
    title = (record.get('title') or '').strip().lower()
    if not code:
        return (1, (), title)
    parts = re.split(r'(\d+)', code.lower())
    key = tuple((0, int(p)) if p.isdigit() else (1, p) for p in parts if p)
    return (0, key, title)


def category_sort_key(name: str) -> tuple[int, str]:
    try:
        return (CATEGORY_ORDER.index(name), name.lower())
    except ValueError:
        return (len(CATEGORY_ORDER), name.lower())


def asset_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def record_files(record: dict) -> list[dict]:
    """Extract only real, existing file links from a west-index.json record."""
    files = []
    fmt = (record.get('format') or '').strip()
    url = (record.get('url') or '').strip()
    pdf = (record.get('pdf') or '').strip()

    if pdf:
        files.append({'kind': 'pdf', 'label': 'PDF', 'url': pdf, 'is_cad': False})
    elif fmt == 'PDF' and url:
        files.append({'kind': 'pdf', 'label': 'PDF', 'url': url, 'is_cad': False})
    elif url:
        label = 'Web page' if fmt == 'HTML' else ('Source index' if fmt == 'Index' else (fmt or 'Source'))
        files.append({'kind': fmt.lower() or 'source', 'label': label, 'url': url, 'is_cad': False})

    cad = record.get('cad')
    if isinstance(cad, dict) and cad.get('url'):
        cad_fmt = (cad.get('format') or 'CAD').strip().upper()
        cad_label = f'{cad_fmt} (SDS)' if cad.get('sds') else ('ZIP archive' if cad_fmt == 'ZIP' else cad_fmt)
        files.append({
            'kind': cad_fmt.lower(),
            'label': cad_label,
            'url': cad['url'].strip(),
            'is_cad': True,
        })
    return files


def common_place_keywords(records: list[dict], agency_name: str, state_name: str) -> list[str]:
    """Return short place/acronym terms actually repeated in this agency's records."""
    counts: Counter[str] = Counter()
    threshold = max(1, (len(records) + 1) // 2)
    skip = {agency_name.lower(), state_name.lower(), 'standard plan', 'standard plans', 'sign drawing'}
    for rec in records:
        seen = set()
        for kw in rec.get('keywords') or []:
            if not isinstance(kw, str):
                continue
            cleaned = kw.strip()
            low = cleaned.lower()
            if not cleaned or len(cleaned) > 36 or low in skip or low in seen:
                continue
            seen.add(low)
            counts[cleaned] += 1
    out = []
    for term, cnt in counts.most_common(12):
        if cnt >= threshold and len(out) < 6:
            out.append(term)
    return out


def load_index(index_path: Path = INDEX_PATH) -> dict:
    """Load west-index.json, exact replacement shards, and structure the records."""
    raw = json.loads(Path(index_path).read_text(encoding='utf-8'))
    if not isinstance(raw, list) or not raw:
        raise ValueError(f'Expected non-empty JSON list in {index_path}')

    seen = set()
    for name in SUPPLEMENT_NAMES:
        supplement_path = Path(index_path).with_name(name)
        if not supplement_path.is_file():
            continue
        payload = json.loads(supplement_path.read_text(encoding='utf-8'))
        replacements = payload if isinstance(payload, list) else [payload]
        if not replacements or not all(isinstance(rec, dict) for rec in replacements):
            raise ValueError(f'Expected one JSON object or a list of objects in {supplement_path}')
        for replacement in replacements:
            key = replacement.get('agency'), replacement.get('code')
            if key in seen:
                raise ValueError(f'Duplicate replacement {key!r} in {supplement_path}')
            seen.add(key)
            matches = [i for i, rec in enumerate(raw) if (rec.get('agency'), rec.get('code')) == key]
            if len(matches) != 1:
                raise ValueError(f'Replacement {key!r} matched {len(matches)} rows in {index_path}; expected exactly one')
            raw[matches[0]] = replacement

    for name in ADDITIVE_NAMES:
        additive_path = Path(index_path).with_name(name)
        if not additive_path.is_file():
            continue
        payload = json.loads(additive_path.read_text(encoding='utf-8'))
        additions = payload if isinstance(payload, list) else [payload]
        if not additions or not all(isinstance(rec, dict) for rec in additions):
            raise ValueError(f'Expected one JSON object or a list of objects in {additive_path}')
        for addition in additions:
            key = addition.get('agency'), addition.get('code')
            matches = [rec for rec in raw if (rec.get('agency'), rec.get('code')) == key]
            if matches:
                raise ValueError(f'Additive record {key!r} already matched {len(matches)} rows in {index_path}')
            raw.append(addition)

    record_index: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for rec in raw:
        record_index[(rec.get('agency'), rec.get('code'))].append(rec)
    for rec in raw:
        dependencies = rec.get('sheetDependencies')
        if dependencies is None:
            continue
        if not isinstance(dependencies, list) or not dependencies:
            raise ValueError(f'Invalid sheetDependencies for {(rec.get("agency"), rec.get("code"))!r}')
        resolved = []
        for dep in dependencies:
            if not isinstance(dep, dict) or dep.get('agency') != rec.get('agency') or not dep.get('code') or not dep.get('role'):
                raise ValueError(f'Invalid sheet dependency for {(rec.get("agency"), rec.get("code"))!r}: {dep!r}')
            matches = record_index[(dep['agency'], dep['code'])]
            if len(matches) != 1:
                raise ValueError(f'Sheet dependency {(dep["agency"], dep["code"])!r} matched {len(matches)} rows')
            resolved.append({'role': dep['role'], 'record': matches[0]})
        rec['_resolvedSheetDependencies'] = resolved

    by_state_agency: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for rec in raw:
        st = rec.get('state')
        ag = rec.get('agency')
        if st not in STATE_BY_CODE or not ag:
            raise ValueError(f'Unexpected state or agency in record: {rec!r}')
        by_state_agency[st][ag].append(rec)

    states = []
    total_agencies = 0
    for st_def in STATE_DEFS:
        code = st_def['code']
        agency_map = by_state_agency.get(code, {})
        seen_slugs: dict[str, str] = {}
        agencies = []
        dot_name = st_def['dot']

        def agency_order(name: str) -> tuple[int, str]:
            return (0 if name == dot_name else 1, slugify(name))

        for ag_name in sorted(agency_map, key=agency_order):
            ag_slug = slugify(ag_name)
            if ag_slug in seen_slugs:
                raise ValueError(f'Duplicate agency slug {ag_slug!r} in {code}: {seen_slugs[ag_slug]!r} vs {ag_name!r}')
            seen_slugs[ag_slug] = ag_name
            recs = agency_map[ag_name]
            by_cat: dict[str, list[dict]] = defaultdict(list)
            formats: set[str] = set()
            editions: list[str] = []
            seen_editions: set[str] = set()
            sources: list[str] = []
            seen_sources: set[str] = set()
            regions: set[str] = set()
            cad_count = 0
            pdf_count = 0

            for rec in recs:
                cat = (rec.get('category') or 'Standards').strip()
                by_cat[cat].append(rec)
                for f in record_files(rec):
                    if f['kind'] == 'pdf':
                        formats.add('PDF')
                        pdf_count += 1
                    elif f['is_cad']:
                        formats.add(f['kind'].upper())
                        cad_count += 1
                    else:
                        formats.add(f['label'])
                ed = (rec.get('edition') or '').strip()
                if ed and ed not in seen_editions:
                    seen_editions.add(ed)
                    editions.append(ed)
                src = (rec.get('sourceUrl') or '').strip()
                if src and src not in seen_sources:
                    seen_sources.add(src)
                    sources.append(src)
                reg = REGION_LABELS.get(rec.get('region', ''), '')
                if reg and reg != st_def['name']:
                    regions.add(reg)

            categories = []
            for cat_name in sorted(by_cat, key=category_sort_key):
                sorted_recs = sorted(by_cat[cat_name], key=natural_code_key)
                categories.append({
                    'name': cat_name,
                    'slug': slugify(cat_name),
                    'records': sorted_recs,
                })

            fmt_order = ('PDF', 'DWG', 'DGN', 'ZIP', 'Web page', 'Source index')
            ordered_formats = [f for f in fmt_order if f in formats] + sorted(formats - set(fmt_order))
            route = f'/states/{st_def["slug"]}/{ag_slug}/'
            agencies.append({
                'name': ag_name,
                'slug': ag_slug,
                'route': route,
                'state_code': code,
                'state_slug': st_def['slug'],
                'state_name': st_def['name'],
                'record_count': len(recs),
                'pdf_count': pdf_count,
                'cad_count': cad_count,
                'formats': ordered_formats,
                'editions': editions,
                'sources': sources,
                'regions': sorted(regions),
                'keywords': common_place_keywords(recs, ag_name, st_def['name']),
                'categories': categories,
                'existing_profile': EXISTING_CA_PROFILES.get(ag_name) if code == 'CA' else None,
            })

        total_agencies += len(agencies)
        states.append({
            **st_def,
            'route': f'/states/{st_def["slug"]}/',
            'agencies': agencies,
            'agency_count': len(agencies),
            'record_count': sum(a['record_count'] for a in agencies),
            'cad_count': sum(a['cad_count'] for a in agencies),
            'pdf_count': sum(a['pdf_count'] for a in agencies),
        })

    return {
        'states': states,
        'total_records': len(raw),
        'total_agencies': total_agencies,
        'total_pages': 1 + len(states) + total_agencies,
    }


def _external_link(url: str, label: str, css_class: str = '') -> str:
    cls = f' class="{css_class}"' if css_class else ''
    if url.startswith(('http://', 'https://')):
        return f'<a{cls} href="{escape(url, quote=True)}" target="_blank" rel="noopener noreferrer">{escape(label)}</a>'
    return f'<a{cls} href="{escape(url, quote=True)}">{escape(label)}</a>'


def render_states_index_body(model: dict) -> str:
    parts = [
        '<p>Browse West Coast transportation standard plans, sign drawings, design manuals, and CAD files by state and issuing agency. Open a state to choose an agency, or jump directly to the <a href="/guides/?west=1">interactive West Coast filter</a> and <a href="/regions/">agency directory</a>.</p>',
        '<div class="state-hub-grid">',
    ]
    for st in model['states']:
        by_name = {a['name']: a for a in st['agencies']}
        featured_links = []
        for fname in st['featured']:
            ag = by_name.get(fname)
            if ag:
                featured_links.append(f'<a href="{ag["route"]}">{escape(ag["name"])}</a>')
        if st['code'] == 'CA':
            featured_links.extend([
                '<a href="/regions/ladot/">LADOT</a>',
                '<a href="/regions/la-boe/">LA BOE</a>',
            ])
        cad_part = f' · {st["cad_count"]:,} CAD files' if st['cad_count'] else ''
        parts.append(
            f'<section class="state-hub-card" aria-labelledby="state-{st["slug"]}">'
            f'<h2 id="state-{st["slug"]}"><a href="{st["route"]}">{escape(st["name"])}</a></h2>'
            f'<p>{escape(st["summary"])}</p>'
            f'<div class="state-hub-stats">{st["agency_count"]} agencies · {st["record_count"]:,} records{cad_part}</div>'
            f'<a class="state-hub-cta" href="{st["route"]}">Browse {escape(st["name"])} agencies →</a>'
            f'<div class="state-hub-links">{"".join(featured_links)}</div>'
            f'</section>'
        )
    parts.append('</div>')
    parts.append(
        '<h2>Related directories</h2>'
        '<ul>'
        '<li><a href="/regions/">All-state and county agency directory</a> — state, regional, county, municipal, and transit agency listings.</li>'
        '<li><a href="/guides/?west=1">Interactive West Coast standards index</a> — filter across states by file format (PDF, DWG, DGN, ZIP), check DWG header units, and export CSV lists.</li>'
        '<li><a href="/search/">Search all standards</a> — search by drawing number, sign code, city, or agency name.</li>'
        '</ul>'
    )
    return '\n'.join(parts)


def render_state_body(state: dict) -> str:
    west_url = f'/guides/?west=1&state={state["code"]}'
    parts = [
        f'<nav class="state-breadcrumb" aria-label="Breadcrumb"><a href="/states/">West Coast states</a><span aria-hidden="true">/</span><span>{escape(state["name"])}</span></nav>',
        f'<p>{escape(state["summary"])} Select an issuing agency below to browse its standards by category and open direct PDF or CAD links, or <a href="{escape(west_url, quote=True)}">filter {escape(state["name"])} in the interactive index</a>.</p>',
    ]
    if state['code'] in STATE_MANUALS:
        parts.append('<h2>Statewide traffic control manual</h2>')
        parts.append('<div class="state-ca-collections">')
        for label, href, desc in STATE_MANUALS[state['code']]:
            parts.append(f'<a href="{href}"><strong>{escape(label)}</strong><span>{escape(desc)}</span></a>')
        parts.append('</div>')
    if state['code'] == 'CA':
        parts.append('<h2>Caltrans and Los Angeles collections</h2>')
        parts.append('<p>Caltrans Standard Plans, LADOT, LA Bureau of Engineering, and Southern California county collections remain at their established Street Design Studio pages:</p>')
        parts.append('<div class="state-ca-collections">')
        for label, href, desc in CA_EXISTING_COLLECTIONS:
            parts.append(f'<a href="{href}"><strong>{escape(label)}</strong><span>{escape(desc)}</span></a>')
        parts.append('</div>')

    parts.append(f'<h2>Agencies in {escape(state["name"])}</h2>')
    parts.append(
        '<div class="state-toolbar not-content">'
        f'<label for="state-agency-filter">Filter agencies<input id="state-agency-filter" type="search" placeholder="Search {escape(state["name"])} agencies (e.g. {escape(state["featured"][1] if len(state["featured"]) > 1 else state["dot"])})"></label>'
        f'<span id="state-agency-status" class="state-filter-status" role="status">{state["agency_count"]} agencies</span>'
        '<button type="button" id="state-agency-reset" hidden>Reset</button>'
        '</div>'
    )
    parts.append('<div class="state-agency-grid">')
    for ag in state['agencies']:
        cats = ' · '.join(c['name'] for c in ag['categories'])
        badges = ''.join(
            f'<span class="state-badge{" state-badge-cad" if f in ("DWG", "DGN", "ZIP") else ""}">{escape(f)}</span>'
            for f in ag['formats']
        )
        search_terms = ' '.join([ag['name'], *ag['regions'], *ag['keywords'], cats, *ag['formats']])
        rec_label = '1 record' if ag['record_count'] == 1 else f'{ag["record_count"]:,} records'
        region_suffix = f' · {", ".join(ag["regions"])}' if ag['regions'] else ''
        parts.append(
            f'<a class="state-agency-card" href="{ag["route"]}" data-search="{escape(search_terms, quote=True)}">'
            f'<strong>{escape(ag["name"])}</strong>'
            f'<span class="state-agency-meta-line">{rec_label}{escape(region_suffix)}</span>'
            f'<span class="state-agency-meta-line">{escape(cats)}</span>'
            f'<span class="state-agency-formats">{badges}</span>'
            f'</a>'
        )
    parts.append('</div>')
    return '\n'.join(parts)


def render_agency_body(state: dict, agency: dict) -> str:
    west_query = urlencode({'west': '1', 'state': state['code'], 'agency': agency['name']})
    west_url = f'/guides/?{west_query}'
    parts = [
        f'<nav class="state-breadcrumb" aria-label="Breadcrumb">'
        f'<a href="/states/">West Coast states</a><span aria-hidden="true">/</span>'
        f'<a href="{state["route"]}">{escape(state["name"])}</a><span aria-hidden="true">/</span>'
        f'<span>{escape(agency["name"])}</span></nav>',
    ]

    meta_bits = [f'{state["name"]}']
    if agency['regions']:
        meta_bits.append(', '.join(agency['regions']))
    meta_bits.append('1 record' if agency['record_count'] == 1 else f'{agency["record_count"]:,} records')
    if agency['cad_count']:
        meta_bits.append('1 CAD file' if agency['cad_count'] == 1 else f'{agency["cad_count"]:,} CAD files')

    editions_html = ''
    if agency['editions']:
        shown_eds = agency['editions'][:4]
        ed_text = ', '.join(shown_eds)
        if len(agency['editions']) > 4:
            ed_text += f' (+{len(agency["editions"]) - 4} more listed below)'
        editions_html = f'<p><strong>Editions listed:</strong> {escape(ed_text)}</p>'

    source_links = []
    for idx, src in enumerate(agency['sources'], 1):
        label = 'Official agency source' if len(agency['sources']) == 1 else f'Official agency source {idx}'
        source_links.append(_external_link(src, label))
    if agency['existing_profile']:
        source_links.append(f'<a href="{agency["existing_profile"]}">SDS agency profile</a>')
    source_links.append(f'<a href="{escape(west_url, quote=True)}">Filter and export in interactive index</a>')

    parts.append(
        '<section class="state-agency-summary" aria-label="Agency summary">'
        f'<p><strong>{escape(agency["name"])}</strong> · {escape(" · ".join(meta_bits))}</p>'
        f'{editions_html}'
        f'<p class="state-source-links">{"".join(source_links)}</p>'
        '<p>Links open the issuing agency\'s published files. Confirm current edition, units, and project applicability before placing details in a plan set.</p>'
        '</section>'
    )

    sheet_home = AGENCY_SDS_SHEETS.get((state['code'], agency['name']))
    if sheet_home:
        links = ' · '.join(f'<a href="{escape(href, quote=True)}">{escape(label)}</a>' for label, href in sheet_home['links'])
        parts.append(
            '<section class="state-agency-summary state-sds-sheets" aria-label="Sheets embedded in Street Design Studio">'
            f'<p><strong>{escape(sheet_home["title"])}</strong> {escape(sheet_home["text"])}</p>'
            f'<p class="state-source-links">{links}</p></section>'
        )
    if len(agency['categories']) > 1:
        nav_links = ''.join(
            f'<a href="#cat-{c["slug"]}">{escape(c["name"])} ({len(c["records"]):,})</a>'
            for c in agency['categories']
        )
        parts.append(f'<nav class="state-cat-nav" aria-label="Categories">{nav_links}</nav>')

    # File-type filter only includes formats present for this agency.
    file_options = ['<option value="">All files</option>']
    for fmt_key, fmt_label in (('pdf', 'PDF'), ('dwg', 'DWG'), ('dgn', 'DGN'), ('zip', 'ZIP archive')):
        if fmt_key.upper() in agency['formats']:
            file_options.append(f'<option value="{fmt_key}">{fmt_label}</option>')

    select_html = (
        f'<select id="state-file-filter" aria-label="Filter by file format">{"".join(file_options)}</select>'
        if len(file_options) > 2 else ''
    )
    parts.append(
        '<div class="state-toolbar not-content">'
        f'<label for="state-record-filter">Filter drawings<input id="state-record-filter" type="search" placeholder="Search {escape(agency["name"])} by code, title, or edition"></label>'
        f'{select_html}'
        f'<span id="state-record-status" class="state-filter-status" role="status">{agency["record_count"]:,} records</span>'
        '<button type="button" id="state-record-reset" hidden>Reset</button>'
        '</div>'
    )

    for cat in agency['categories']:
        parts.append(f'<section class="state-category-section" aria-labelledby="cat-{cat["slug"]}">')
        parts.append(f'<h2 id="cat-{cat["slug"]}">{escape(cat["name"])}</h2>')
        parts.append('<div class="state-table-wrap"><table class="state-records">')
        parts.append('<thead><tr><th scope="col">Code</th><th scope="col">Title</th><th scope="col">Edition</th><th scope="col">Files</th></tr></thead>')
        parts.append('<tbody>')
        for rec in cat['records']:
            code = (rec.get('code') or '').strip()
            title = (rec.get('title') or '').strip()
            edition = (rec.get('edition') or '').strip()
            files = record_files(rec)
            fmt_tokens = ' '.join(sorted({f['kind'] for f in files}))
            members = rec.get('members')
            member_terms = (' '.join((m.get('code') or '', m.get('title') or ''))
                            for m in (members if isinstance(members, list) else ()))
            search_hay = ' '.join(filter(None, [code, title, edition, cat['name'], *member_terms]))

            title_parts = [escape(title)]
            extras = []
            if rec.get('localUrl'):
                extras.append(f'<a href="{escape(rec["localUrl"], quote=True)}">SDS sheet</a>')
            if rec.get('guide'):
                extras.append(_external_link(rec['guide'], 'Design guide'))
            if rec.get('amendments'):
                extras.append(_external_link(rec['amendments'], 'Amendment summary'))
            for source in rec.get('sourceLinks', []):
                extras.append(_external_link(source['url'], source['label']))
            if extras:
                title_parts.append(f'<div class="state-extra-links">{" · ".join(extras)}</div>')
            if rec.get('contextNote'):
                title_parts.append(f'<div class="state-note">{escape(rec["contextNote"])}</div>')
            reference_hold = rec.get('referenceHold')
            if isinstance(reference_hold, dict):
                links = reference_hold.get('links')
                if (reference_hold.get('status') != 'COORDINATION REQUIRED' or
                        not reference_hold.get('title') or not reference_hold.get('text') or
                        not isinstance(links, list) or not links):
                    raise ValueError(f'Invalid referenceHold for {(rec.get("agency"), rec.get("code"))!r}')
                rendered_links = []
                for item in links:
                    if not isinstance(item, dict) or not item.get('label') or not item.get('url'):
                        raise ValueError(f'Invalid reference link for {(rec.get("agency"), rec.get("code"))!r}: {item!r}')
                    rendered_links.append(_external_link(item['url'], item['label']))
                title_parts.append(
                    '<details class="state-members state-reference-hold">'
                    f'<summary>{escape(reference_hold["status"])} · {escape(reference_hold["title"])}</summary>'
                    f'<p>{escape(reference_hold["text"])}</p>'
                    f'<div class="state-extra-links">{" · ".join(rendered_links)}</div></details>'
                )
            dependencies = rec.get('_resolvedSheetDependencies')
            if isinstance(dependencies, list) and dependencies:
                dep_items = []
                for dep in dependencies:
                    target = dep['record']
                    target_files = record_files(target)
                    target_query = urlencode({'west': '1', 'state': target['state'], 'agency': target['agency'], 'q': target['code']})
                    links = [f'<a href="/guides/?{escape(target_query, quote=True)}">View in SDS</a>']
                    for target_file in target_files:
                        if target_file['kind'] == 'pdf':
                            links.append(_external_link(target_file['url'], 'Official PDF'))
                        elif target_file['kind'] == 'dwg':
                            links.append(_external_link(target_file['url'], 'Official DWG'))
                    dep_items.append(
                        f'<li><strong>{escape(target["code"])} — {escape(target["title"])}</strong>'
                        f'<span>{escape(dep["role"])}</span><span class="state-extra-links">{" · ".join(links)}</span></li>'
                    )
                title_parts.append(
                    f'<details class="state-members state-sheet-dependencies"><summary>Cited drawings ({len(dep_items)})</summary>'
                    f'<ul>{"".join(dep_items)}</ul></details>'
                )
            if isinstance(members, list) and members:
                member_items = []
                parent_pdf = urldefrag(rec.get('pdf') or '').url
                for member in members:
                    m_code = (member.get('code') or '').strip()
                    m_title = (member.get('title') or '').strip()
                    m_label = f'{m_code} — {m_title}' if m_code and m_title else (m_code or m_title)
                    if m_label:
                        names = member.get('member') if isinstance(member.get('member'), list) else []
                        filenames = ' / '.join(str(name).strip() for name in names if str(name).strip())
                        suffix = f' <code>{escape(filenames)}</code>' if filenames else ''
                        sheet_names = member.get('sheetMember')
                        if isinstance(sheet_names, list) and sheet_names:
                            suffix += f' · Issued PDF in ZIP <code>{escape(" / ".join(sheet_names))}</code>'
                        page = member.get('page')
                        label = (_external_link(f'{parent_pdf}#page={page}', m_label)
                                 if parent_pdf and not sheet_names and type(page) is int and page > 0 else escape(m_label))
                        member_items.append(f'<li>{label}{suffix}</li>')
                if member_items:
                    title_parts.append(
                        f'<details class="state-members"><summary>Archive contents ({len(member_items)} drawings)</summary>'
                        f'<ul>{"".join(member_items)}</ul></details>'
                    )
            cad = rec.get('cad') if isinstance(rec.get('cad'), dict) else {}
            separate_files = cad.get('separateFiles')
            if isinstance(separate_files, list) and separate_files:
                separate_items = []
                formats = []
                for file in separate_files:
                    if not isinstance(file, dict):
                        continue
                    fmt = str(file.get('format') or '').strip()
                    if fmt and fmt not in formats:
                        formats.append(fmt)
                    member = str(file.get('member') or 'Separate native file').strip()
                    size = file.get('bytes')
                    sha256 = str(file.get('sha256') or '').strip()
                    note = str(file.get('note') or '').strip()
                    meta = ' · '.join(filter(None, [fmt, f'{size:,} bytes' if isinstance(size, int) else '']))
                    separate_items.append(
                        '<li>'
                        f'<strong>{escape(member)}</strong>'
                        f'{f" <span>{escape(meta)}</span>" if meta else ""}'
                        f'{f" <code>{escape(sha256)}</code>" if sha256 else ""}'
                        f'{f" <div>{escape(note)}</div>" if note else ""}'
                        '</li>'
                    )
                if separate_items:
                    format_label = f' · {" + ".join(formats)}' if formats else ''
                    title_parts.append(
                        f'<details class="state-members state-separate-cad"><summary>{len(separate_items)} separate native file'
                        f'{"" if len(separate_items) == 1 else "s"}{escape(format_label)}</summary>'
                        f'<ul>{"".join(separate_items)}</ul></details>'
                    )

            file_links = ''.join(
                _external_link(
                    f['url'],
                    f['label'],
                    'state-file-link state-file-link-cad' if f['is_cad'] else 'state-file-link',
                )
                for f in files
            )
            parts.append(
                f'<tr data-search="{escape(search_hay, quote=True)}" data-formats="{escape(fmt_tokens, quote=True)}">'
                f'<td class="col-code">{escape(code) if code else "—"}</td>'
                f'<td class="col-title">{"".join(title_parts)}</td>'
                f'<td class="col-edition">{escape(edition) if edition else "—"}</td>'
                f'<td class="col-files"><div class="state-file-links">{file_links}</div></td>'
                f'</tr>'
            )
        parts.append('</tbody></table></div></section>')

    return '\n'.join(parts)


def render_regions_states_section(model: dict) -> str:
    """Compact all-state agency directory for /regions/, preserving mobile height budgets."""
    cols = []
    for st in model['states']:
        by_name = {a['name']: a for a in st['agencies']}
        featured = []
        for fname in st['featured'][:5]:
            ag = by_name.get(fname)
            if ag:
                featured.append(f'<a href="{ag["route"]}">{escape(ag["name"])}</a>')
        all_items = ''.join(
            f'<li><a href="{a["route"]}">{escape(a["name"])}</a> ({a["record_count"]:,})</li>'
            for a in st['agencies']
        )
        cols.append(
            f'<div class="state-directory-col" id="state-{st["slug"]}">'
            f'<h3><a href="{st["route"]}">{escape(st["name"])} <span aria-hidden="true">→</span></a></h3>'
            f'<div class="juris-list">{"".join(featured)}</div>'
            f'<details><summary>All {st["agency_count"]} {escape(st["name"])} agencies</summary>'
            f'<ul>{all_items}</ul></details>'
            f'</div>'
        )
    return (
        f'{REGIONS_STATES_START}\n'
        '<section class="state-directory-overview" aria-labelledby="west-coast-states">'
        '<h2 id="west-coast-states">West Coast states</h2>'
        '<p>Browse California, Washington, and Oregon state DOT and municipal standard plans, or open <a href="/states/">all West Coast states</a> and the <a href="/guides/?west=1">interactive West Coast index</a>.</p>'
        f'<div class="state-directory-grid">{"".join(cols)}</div>'
        '</section>\n'
        f'{REGIONS_STATES_END}'
    )


def state_search_catalog_rows(model: dict) -> list[list]:
    """Build search-catalog.json entries for /states/ and every state and agency page."""
    rows = [
        [
            '/states/',
            'West Coast states · California, Washington and Oregon standards',
            'Regional standards',
            ['states', 'West Coast', 'West Coast states', 'California', 'Washington', 'Oregon'],
        ]
    ]
    for st in model['states']:
        rows.append([
            st['route'],
            f'{st["name"]} standards · {st["dot"]} and municipal plans',
            'Regional standards',
            list(dict.fromkeys([st['name'], st['code'], f'{st["name"]} standards', f'{st["name"]} agencies', st['dot']])),
        ])
        for ag in st['agencies']:
            cats = ', '.join(c['name'].lower() for c in ag['categories'][:3])
            short_city = ag['name'].removeprefix('City of ') if ag['name'].startswith('City of ') else ''
            keys = list(dict.fromkeys(filter(None, [
                ag['name'],
                short_city,
                f'{ag["name"]} {st["name"]}',
                f'{ag["name"]} {st["code"]}',
                f'{ag["name"]} standard plans',
                *ag['keywords'],
            ])))
            rows.append([
                ag['route'],
                f'{ag["name"]} · {st["name"]} ({cats})',
                'Regional standards',
                keys,
            ])
    return rows


def _write_md(path: Path, title: str, description: str, body: str, state_filter: str | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    filters = ['<span hidden data-pagefind-filter="source:Regional standards"></span>']
    if state_filter:
        filters.append(f'<span hidden data-pagefind-filter="state:{escape(state_filter, quote=True)}"></span>')
    content = (
        '---\n'
        f'title: {json.dumps(title, ensure_ascii=False)}\n'
        f'description: {json.dumps(description[:300], ensure_ascii=False)}\n'
        'tableOfContents: false\n'
        '---\n\n'
        + ''.join(filters) + '\n\n'
        + body + '\n'
    )
    path.write_text(content, encoding='utf-8')


def build_markdown(docs_root: Path, index_path: Path = INDEX_PATH, lookup: dict | None = None) -> dict:
    """Generate Starlight Markdown pages under docs_root/states/ for full Astro builds."""
    model = load_index(index_path)
    states_root = Path(docs_root) / 'states'
    _write_md(
        states_root / 'index.md',
        'West Coast states',
        'California, Washington, and Oregon state DOT and municipal street design standards, standard plans, sign drawings, and CAD files.',
        render_states_index_body(model),
    )
    if lookup is not None:
        lookup.setdefault('West Coast states', []).append(['West Coast states · California, Washington, Oregon', f'{BASE}/states/'])

    for st in model['states']:
        _write_md(
            states_root / st['slug'] / 'index.md',
            f'{st["name"]} standards',
            st['summary'],
            render_state_body(st),
            state_filter=st['name'],
        )
        if lookup is not None:
            lookup.setdefault(f'{st["name"]} standards', []).append([f'{st["name"]} standards', f'{BASE}{st["route"]}'])
        for ag in st['agencies']:
            cats = ', '.join(c['name'] for c in ag['categories'])
            desc = f'{ag["name"]} ({st["name"]}): {cats}. Direct agency PDF and CAD links.'
            _write_md(
                states_root / st['slug'] / ag['slug'] / 'index.md',
                ag['name'],
                desc,
                render_agency_body(st, ag),
                state_filter=st['name'],
            )
            if lookup is not None:
                lookup.setdefault(ag['name'], []).append([f'{ag["name"]} · {st["name"]}', f'{BASE}{ag["route"]}'])
    apply_state_parity(Path(docs_root), model, record_files)
    return model


def states_sidebar_item(cid_list: str, cid_icon: str, current_path: str = '') -> str:
    """Render the top-level Starlight sidebar States group matching Astro's scoped CID."""
    li_attr = f' {cid_list}' if cid_list else ''
    icon_attr = f' {cid_icon}' if cid_icon else ''
    caret = (
        f'<svg class="caret"{li_attr}="true" aria-hidden="true" width="16" height="16" '
        f'viewBox="0 0 24 24" fill="currentColor" style="--sl-icon-size: 1.25rem;"{icon_attr}>'
        '<path d="m14.83 11.29-4.24-4.24a1 1 0 1 0-1.42 1.41L12.71 12l-3.54 3.54a1 1 0 0 0 0 1.41 '
        '1 1 0 0 0 .71.29 1 1 0 0 0 .71-.29l4.24-4.24a1.002 1.002 0 0 0 0-1.42Z"/></svg>'
    )
    links = [
        ('All states', '/states/'),
        ('California', '/states/california/'),
        ('Washington', '/states/washington/'),
        ('Oregon', '/states/oregon/'),
    ]
    items_html = []
    for label, href in links:
        is_current = current_path == href or (href != '/states/' and current_path.startswith(href))
        curr = ' aria-current="page"' if is_current else ''
        items_html.append(f'<li{li_attr}><a href="{href}"{curr}{li_attr}><span{li_attr}>{escape(label)}</span></a></li>')
    return (
        f'<li{li_attr} {STATES_MARKER}><details open{li_attr}>'
        f'<summary{li_attr}><span class="group-label"{li_attr}><span class="large"{li_attr}>States</span></span>{caret}</summary>'
        f'<ul{li_attr}>{"".join(items_html)}</ul>'
        '</details></li>'
    )


def inject_states_sidebar(html_text: str, current_path: str = '') -> str:
    """Idempotently prepend the top-level States group into a Starlight sidebar."""
    if STATES_MARKER in html_text:
        return html_text
    ul_match = re.search(r'<ul class="top-level"([^>]*)>', html_text)
    if not ul_match:
        return html_text
    cid_list_match = re.search(r'data-astro-cid-[a-z0-9]+', ul_match.group(1))
    cid_list = cid_list_match.group(0) if cid_list_match else ''
    icon_match = re.search(r'<svg class="caret"[^>]*?(data-astro-cid-[a-z0-9]+)(?=[>\s])', html_text[ul_match.start():ul_match.start() + 2000])
    # Starlight sets both the list CID (with ="true") and the icon CID (bare attribute) on the caret SVG.
    caret_tag = re.search(r'<svg class="caret"[^>]*>', html_text[ul_match.start():ul_match.start() + 2000])
    cid_icon = ''
    if caret_tag:
        cids = re.findall(r'data-astro-cid-[a-z0-9]+', caret_tag.group(0))
        cid_icon = next((c for c in cids if c != cid_list), cids[-1] if cids else '')
    elif icon_match:
        cid_icon = icon_match.group(1)
    item = states_sidebar_item(cid_list, cid_icon, current_path=current_path)
    pos = ul_match.end()
    return html_text[:pos] + item + html_text[pos:]


def inject_header_states_link(html_text: str) -> str:
    """Idempotently add West Coast states to the header Browse dropdown."""
    marker = '<a href="/states/">West Coast states</a>'
    if marker in html_text:
        return html_text
    target = '<a href="/regions/">City and agency directory</a>'
    if target in html_text:
        return html_text.replace(target, marker + target, 1)
    return html_text


def _render_starlight_html(
    shell_html: str,
    route: str,
    title: str,
    subtitle: str,
    description: str,
    identity: str,
    body_html: str,
    css_href: str,
    js_href: str,
    state_filter: str | None = None,
) -> str:
    """Render a Starlight HTML page using the deployed baseline shell's exact chrome and asset hashes."""
    page = shell_html
    canonical = f'{ORIGIN}{route}'
    page = re.sub(r'<title>.*?</title>', f'<title>{escape(title)} | Street Design Studio</title>', page, count=1, flags=re.S)
    page = re.sub(r'<link rel="canonical" href="[^"]*"\s*/?>', f'<link rel="canonical" href="{escape(canonical, quote=True)}"/>', page, count=1)
    page = re.sub(r'<meta property="og:title" content="[^"]*"\s*/?>', f'<meta property="og:title" content="{escape(title, quote=True)}"/>', page, count=1)
    page = re.sub(r'<meta property="og:url" content="[^"]*"\s*/?>', f'<meta property="og:url" content="{escape(canonical, quote=True)}"/>', page, count=1)
    page = re.sub(r'<meta property="og:description" content="[^"]*"\s*/?>', f'<meta property="og:description" content="{escape(description[:300], quote=True)}"/>', page, count=1)
    page = re.sub(r'<meta name="description" content="[^"]*"\s*/?>', f'<meta name="description" content="{escape(description[:300], quote=True)}"/>', page, count=1)
    # Remove data-has-toc so the wide reading layout matches tableOfContents: false pages.
    page = page.replace(' data-has-toc', '', 1)
    page = re.sub(r'<aside class="right-sidebar-container[^>]*>.*?</aside>', '', page, count=1, flags=re.S)
    page = re.sub(r'<mobile-starlight-toc[^>]*>.*?</mobile-starlight-toc>', '', page, count=1, flags=re.S)

    extra_head = f'<link rel="stylesheet" href="{escape(css_href, quote=True)}"/><script src="{escape(js_href, quote=True)}" defer></script>'
    if '</head>' not in page:
        raise ValueError('Baseline Starlight shell lacks </head>')
    page = page.replace('</head>', extra_head + '</head>', 1)

    # Replace the first local section group ("How to use this site") with the States group while keeping "Browse standards".
    ul_match = re.search(r'(<ul class="top-level"([^>]*)>)(.*?)(</ul>\s*<script aria-hidden="true">)', page, flags=re.S)
    if not ul_match:
        raise ValueError('Baseline Starlight shell lacks top-level sidebar')
    cid_list_match = re.search(r'data-astro-cid-[a-z0-9]+', ul_match.group(2))
    cid_list = cid_list_match.group(0) if cid_list_match else ''
    caret_tag = re.search(r'<svg class="caret"[^>]*>', ul_match.group(3))
    cid_icon = ''
    if caret_tag:
        cids = re.findall(r'data-astro-cid-[a-z0-9]+', caret_tag.group(0))
        cid_icon = next((c for c in cids if c != cid_list), cids[-1] if cids else '')
    # Keep the "Browse standards" <li> from the shell; replace the first <li> with States.
    inner = ul_match.group(3)
    browse_idx = inner.find('Browse standards')
    if browse_idx < 0:
        raise ValueError('Baseline Starlight shell lacks Browse standards group')
    browse_li_start = inner.rfind('<li', 0, browse_idx)
    browse_li = inner[browse_li_start:]
    # Strip any aria-current="page" from Browse standards links.
    browse_li = browse_li.replace(' aria-current="page"', '')
    new_sidebar_inner = states_sidebar_item(cid_list, cid_icon, current_path=route) + browse_li
    page = page[:ul_match.start(3)] + new_sidebar_inner + page[ul_match.end(3):]

    page = inject_header_states_link(page)

    # Replace <main> content while keeping Starlight's exact content-panel wrapper and footer structure.
    main_match = re.search(r'(<main\b[^>]*>)(.*?)(</main>)', page, flags=re.S)
    if not main_match:
        raise ValueError('Baseline Starlight shell lacks <main>')
    panel_match = re.search(r'<div class="content-panel"([^>]*)><div class="sl-container"([^>]*)>', main_match.group(2))
    h1_match = re.search(r'<h1 id="_top"([^>]*)>', main_match.group(2))
    footer_match = re.search(r'(<footer\b.*?</footer>)', main_match.group(2), flags=re.S)
    p_attr = panel_match.group(1) if panel_match else ''
    c_attr = panel_match.group(2) if panel_match else ''
    h1_attr = h1_match.group(1) if h1_match else ''
    footer_html = footer_match.group(1) if footer_match else '<footer class="sl-flex"><div class="meta sl-flex"></div></footer>'

    filters = ['<span hidden data-pagefind-filter="source:Regional standards"></span>']
    if state_filter:
        filters.append(f'<span hidden data-pagefind-filter="state:{escape(state_filter, quote=True)}"></span>')

    main_inner = (
        f'<div class="content-panel"{p_attr}><div class="sl-container"{c_attr}>'
        f'<header class="section-heading" data-section-identity="{escape(identity, quote=True)}" data-tone="green">'
        f'<div class="page-title-row"><h1 id="_top"{h1_attr}>{escape(title)}</h1></div>'
        f'<p>{escape(subtitle)}</p>'
        '</header></div></div>'
        f'<div class="content-panel"{p_attr}><div class="sl-container"{c_attr}>'
        f'<div class="sl-markdown-content"><p>{"".join(filters)}</p>\n{body_html}\n</div>'
        f'{footer_html}</div></div>'
    )
    page = page[:main_match.start(2)] + main_inner + page[main_match.end(2):]
    return page


def update_regions_html(regions_html: str, model: dict, css_href: str) -> str:
    """Insert the all-state agency directory into /regions/index.html without losing any existing link."""
    html_text = regions_html
    if css_href not in html_text and '</head>' in html_text:
        html_text = html_text.replace('</head>', f'<link rel="stylesheet" href="{escape(css_href, quote=True)}"/></head>', 1)
    html_text = inject_header_states_link(html_text)
    section = render_regions_states_section(model)
    if REGIONS_STATES_START in html_text and REGIONS_STATES_END in html_text:
        a = html_text.index(REGIONS_STATES_START)
        b = html_text.index(REGIONS_STATES_END) + len(REGIONS_STATES_END)
        html_text = html_text[:a] + section + html_text[b:]
    else:
        marker = '<p class="jurisdiction-intro">'
        if marker in html_text:
            html_text = html_text.replace(marker, section + '\n' + marker, 1)
        elif '<div class="county-directory">' in html_text:
            html_text = html_text.replace('<div class="county-directory">', section + '\n<div class="county-directory">', 1)
        else:
            raise ValueError('regions/index.html lacks expected directory insertion point')
    html_text = html_text.replace(
        '<p>State, federal, county, city and transit agencies, by county.</p>',
        '<p>California, Washington, and Oregon state, county, municipal, and transit agencies.</p>',
    )
    return html_text


def publish_targeted(
    repo: Path,
    destination: Path,
    write,
    *,
    index_path: Path = INDEX_PATH,
    css_path: Path = CSS_PATH,
    js_path: Path = JS_PATH,
) -> dict:
    """Publish /states/** pages, sidebar States group, /regions/ directory, and search catalog to a targeted dist."""
    repo = Path(repo)
    destination = Path(destination)
    model = load_index(repo / index_path)

    css_file = repo / css_path
    js_file = repo / js_path
    css_bytes = css_file.read_bytes()
    js_bytes = js_file.read_bytes()
    write('css/state-pages.css', css_bytes)
    write('js/state-pages.js', js_bytes)
    css_href = f'/css/state-pages.css?v={hashlib.sha256(css_bytes).hexdigest()[:12]}'
    js_href = f'/js/state-pages.js?v={hashlib.sha256(js_bytes).hexdigest()[:12]}'

    shell_path = destination / 'guide/index.html'
    if not shell_path.is_file():
        raise ValueError('Baseline Pages artifact lacks guide/index.html shell template')
    shell_html = shell_path.read_text(encoding='utf-8')

    # 1. Update existing Starlight sidebar pages and header Browse dropdowns.
    sidebar_updated = 0
    for html_file in sorted(destination.rglob('*.html')):
        rel = html_file.relative_to(destination).as_posix()
        if rel.startswith('states/'):
            continue
        raw = html_file.read_text(encoding='utf-8', errors='ignore')
        updated = raw
        if '<ul class="top-level"' in updated:
            current_route = '/' + rel.removesuffix('index.html')
            updated = inject_states_sidebar(updated, current_path=current_route)
        if '<a href="/regions/">City and agency directory</a>' in updated:
            updated = inject_header_states_link(updated)
        if updated != raw:
            if '<ul class="top-level"' in raw and STATES_MARKER in updated and STATES_MARKER not in raw:
                sidebar_updated += 1
            write(rel, updated.encode('utf-8'))

    # 2. Update /regions/index.html with the all-state agency directory.
    regions_path = destination / 'regions/index.html'
    if not regions_path.is_file():
        raise ValueError('Baseline Pages artifact lacks regions/index.html')
    updated_regions = update_regions_html(regions_path.read_text(encoding='utf-8'), model, css_href)
    write('regions/index.html', updated_regions.encode('utf-8'))

    # 3. Render /states/, /states/<state>/, and /states/<state>/<agency>/ HTML pages.
    pages_written = 0
    index_html = _render_starlight_html(
        shell_html,
        route='/states/',
        title='West Coast states',
        subtitle='California, Washington, and Oregon state DOT and municipal street design standards.',
        description='California, Washington, and Oregon state DOT and municipal street design standards, standard plans, sign drawings, and CAD files.',
        identity='Section index',
        body_html=render_states_index_body(model),
        css_href=css_href,
        js_href=js_href,
    )
    write('states/index.html', index_html.encode('utf-8'))
    pages_written += 1

    for st in model['states']:
        st_html = _render_starlight_html(
            shell_html,
            route=st['route'],
            title=f'{st["name"]} standards',
            subtitle=f'{st["agency_count"]} agencies · {st["record_count"]:,} standard plans, sign drawings, and manuals.',
            description=st['summary'],
            identity='State directory',
            body_html=render_state_body(st),
            css_href=css_href,
            js_href=js_href,
            state_filter=st['name'],
        )
        write(f'states/{st["slug"]}/index.html', st_html.encode('utf-8'))
        pages_written += 1

        for ag in st['agencies']:
            cats = ', '.join(c['name'] for c in ag['categories'])
            ag_html = _render_starlight_html(
                shell_html,
                route=ag['route'],
                title=ag['name'],
                subtitle=f'{st["name"]} · {cats}',
                description=f'{ag["name"]} ({st["name"]}): {cats}. Direct agency PDF and CAD links.',
                identity='Agency standards',
                body_html=render_agency_body(st, ag),
                css_href=css_href,
                js_href=js_href,
                state_filter=st['name'],
            )
            write(f'states/{st["slug"]}/{ag["slug"]}/index.html', ag_html.encode('utf-8'))
            pages_written += 1

    # 4. Append state and agency entries to data/search-catalog.json while preserving existing indices.
    catalog_path = destination / 'data/search-catalog.json'
    if catalog_path.is_file():
        existing_rows = json.loads(catalog_path.read_text(encoding='utf-8'))
        kept = [row for row in existing_rows if not (isinstance(row, list) and row and str(row[0]).startswith('/states/'))]
        merged = kept + state_search_catalog_rows(model)
        write('data/search-catalog.json', (json.dumps(merged, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8'))

    return {
        'pages_written': pages_written,
        'sidebar_updated': sidebar_updated,
        'total_records': model['total_records'],
        'by_state': {st['code']: {'agencies': st['agency_count'], 'records': st['record_count']} for st in model['states']},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--index', default=str(INDEX_PATH), help='Path to west-index.json')
    parser.add_argument('--output-dir', default='.standards/docs', help='Starlight docs root to write states/ pages into')
    parser.add_argument('--check', action='store_true', help='Validate index and print summary counts without writing')
    args = parser.parse_args()
    if args.check:
        model = load_index(Path(args.index))
        print(json.dumps({
            'total_records': model['total_records'],
            'total_agencies': model['total_agencies'],
            'total_pages': model['total_pages'],
            'states': {st['code']: {'agencies': st['agency_count'], 'records': st['record_count']} for st in model['states']},
        }, indent=2))
        return
    model = build_markdown(Path(args.output_dir), Path(args.index))
    print(f'Built {model["total_pages"]} Starlight state pages ({model["total_agencies"]} agencies, {model["total_records"]} records) into {args.output_dir}/states/')


if __name__ == '__main__':
    main()
