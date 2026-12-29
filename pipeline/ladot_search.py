"""SDS editorial search terms, bound to the issued MPP 531 drawing and its page set."""
from functools import lru_cache
from html import escape
import json
from pathlib import Path
import re

SOURCE = 'data/reference/ladot-mpp-531-search.json'
PREFIX = '/details/ladot/mpp-531-'
MANUAL = '/ladot/mpp-531/'
# Source pages for decisions that precede the drawing itself.
GUIDANCE = {
    9: ('Curve warning and advisory speed signs', [
        'advance curve warning signs', 'advisory speed plaque', 'curve advisory speed',
        'W13-1', 'W13-1 advisory speed', 'curve design speed', 'W1-1a', 'W1-2a']),
    10: ('Curve sign selection and striping transitions', [
        'reverse curve warning signs', 'reverse curve sign selection', 'W1-4 reverse curve',
        'W1-3', 'W1-4', 'W1-3 reverse turn', 'curve warning sign selection', 'curve speed table',
        'centerline radius', 'reverse curve cat tracking', 'curve tangent curve',
        'C-T-C transition', 'minimum taper rates', 'taper rate by speed']),
    16: ('Table 1 · Reversals and pavement marking applications', [
        'reverse curve travel path', 'painted reversal', 'reversal striping', '2WLTL',
        'two way left turn lane', 'cigar nose', 'striped median']),
}


@lru_cache(maxsize=1)
def drawings():
    records = json.loads((Path(__file__).resolve().parents[1] / SOURCE).read_text())
    return {PREFIX + code.lower().replace('.', '-') + '/': dict(item, code=code)
            for code, item in records.items()}


def update_details(details):
    seen = set()
    for row in details:
        url = row['url']
        if not url.startswith(PREFIX):
            continue
        item = drawings()[url]
        if (url in seen or row['num'] != item['code'] or row['src'] != 'MPP 531'
                or row['sheets'] != len(item['pages'])):
            raise ValueError('Wrong MPP 531 drawing or sheet count: ' + url)
        seen.add(url)
        # Discard misleading legacy tags. The jog is specifically covered by
        # "reverse curve cat tracks". S-405.0 covers the general practice.
        old = [s.strip() for s in row.get('kw', '').split(',') if s.strip()]
        ignore = {'S-100.0': ['cat tracks'], 'S-440.0': ['back-in angle parking'], 'S-444.0': ['S-485.0'],
                  'S-473.0': ['R6-1'], 'S-517.0': ['stop here for pedestrians']}
        terms = {s.casefold(): s for s in item['keywords']}
        for s in old:
            if s not in ignore.get(row['num'], ()):
                terms.setdefault(s.casefold(), s)
        row.update(kw=', '.join(terms.values()), sum=item['description'],
                   description=item['description'])
    if seen != drawings().keys():
        raise ValueError('Incomplete MPP 531 catalog: ' + str(drawings().keys() - seen))


def search_note(item):
    links = {
        'S-501.0': [(9, 'Advance curve warning and advisory speed'), (10, 'Sign selection by radius')],
        'S-100.0': [(10, 'Reverse curve cat tracking at a jog')],
        'S-401.0': [(10, 'Taper rates by speed'), (16, 'Reversals and channelization')],
        'S-401.1': [(10, 'Taper rates by speed'), (16, 'Reversals and channelization')],
        'S-414.4': [(10, 'Curve transitions'), (16, 'Reversals and channelization')],
    }
    related = ' · '.join(f'<a href="{MANUAL}#p{p}">{label} (p. {p})</a>'
                         for p, label in links.get(item['code'], []))
    keywords = ' · '.join(map(escape, item['keywords']))
    return (f'<p>{related}</p>' if related else '') + (
        '<details class="drawing-terms"><summary>Search terms</summary>'
        f'<p>{keywords}</p></details>')


def identifiers(item):
    code = item['code']
    short = code.removesuffix('.0')
    return list(dict.fromkeys((code, short, short.replace('-', ''), 'MPP 531 ' + code, 'MPP 531 ' + short)))


def index_rows(rows):
    seen = set()
    for row in rows:
        item = drawings().get(row[0])
        if not item:
            continue
        seen.add(row[0])
        # The first lookup label sometimes comes from a Red Book reprint.
        row[1] = re.sub(r'^Red Book ', 'MPP 531 ', row[1])
        row[3] = list(dict.fromkeys([*row[3], *identifiers(item), *item['keywords']]))
    if seen != drawings().keys():
        raise ValueError('MPP 531 drawing missing from direct search')
    existing = {r[0] for r in rows}
    for page, (label, terms) in GUIDANCE.items():
        url = MANUAL + '#p' + str(page)
        if url not in existing:
            rows.append([url, f'MPP 531 p. {page} · {label}', 'LADOT', terms])


def index_sheets(sets):
    for row in sets:
        item = drawings().get(row['route'])
        if not item:
            continue
        if [p for _, p in row['sheets']] != item['pages']:
            raise ValueError('MPP 531 source pages changed for ' + item['code'])
        row['keys'] = list(dict.fromkeys([*row['keys'], *identifiers(item), *item['keywords']]))
        row['label'] = re.sub(r'^Red Book ', 'MPP 531 ', row['label'])


def index_pages(rows):
    by_page = {page: item for item in drawings().values() for page in item['pages']}
    for row in rows:
        page = row['page']
        if page in GUIDANCE:
            terms = GUIDANCE[page][1]
        elif page in by_page:
            item = by_page[page]
            if row['drawings'] != [[item['code'], item['pages'].index(page)+1, len(item['pages'])]]:
                raise ValueError(f'MPP 531 page {page} no longer belongs to {item["code"]}')
            terms = item['keywords']
        else:
            continue
        row['lookup'] = [*identifiers(item), *terms] if page in by_page else terms


def manual_terms(text):
    def attach(match):
        item = drawings()[match[2]]
        return '<li data-terms="' + escape('|'.join(item['keywords'])) + '">' + match[1]
    text, count = re.subn(r'<li>(<a href="(/details/ladot/mpp-531-s-[\d-]+/)#sheet-1">)', attach, text)
    if count != len(drawings()):
        raise ValueError(f'Unexpected MPP 531 manual index size {count}')
    return text.replace('placeholder="Drawing number or title"', 'placeholder="Drawing number, title or topic"')


def marking_terms(text):
    def attach(match):
        item = drawings()[match[3]]
        return match[1] + ' ' + escape(' '.join(item['keywords']).lower()) + match[2]
    return re.sub(r'(<div class="mcard" data-q="[^"]*)("><a class="mimg" href="(/details/ladot/mpp-531-s-[\d-]+/)")',
                  attach, text)


def publish(destination, write):
    """Apply the same transformations to an already rendered Pages snapshot."""
    from hashlib import sha256

    def update(path, transform):
        data = json.loads((destination / path).read_bytes())
        transform(data)
        write(path, json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode())

    update('data/details.json', update_details)
    update('data/search-catalog.json', index_rows)
    update('data/collections/ladot.json', index_rows)
    update('data/search-sheets.json', index_sheets)
    update('data/publications/ladot/mpp-531.json', index_pages)
    versions = {name: sha256((destination / f'js/{name}.js').read_bytes()).hexdigest()[:12]
                for name in ('search', 'site', 'reference-tools', 'jurisdiction')}
    changed = set()
    for path in destination.rglob('*.html'):
        raw = path.read_bytes()
        if b'src="/js/site.js?' not in raw:
            continue
        name = path.relative_to(destination).as_posix()
        url = '/' + name.removesuffix('index.html')
        text = raw.decode()
        if url in drawings():
            item = drawings()[url]
            pages = ','.join(map(str, item['pages']))
            if f'data-native-pages="{pages}"' not in text or f'class="dwg-num">{item["code"]}</span>' not in text:
                raise ValueError('Drawing identity or source changed: ' + name)
            desc = escape(item['description'])
            # Retain the site's links for the sign or drawing codes still in the prose.
            def note(match):
                links = {code: anchor for anchor, code in
                         re.findall(r'(<a class="source-ref" href="[^"]+">([^<>]+)</a>)', match[0])}
                linked = desc
                if links:
                    pattern = r'(?<![\w-])(?:' + '|'.join(map(re.escape, links)) + r')(?![\w-])'
                    linked = re.sub(pattern, lambda m: links[m[0]], desc)
                return '<p class="detail-description">' + linked + '</p>' + search_note(item)
            text, n = re.subn(r'<p class="detail-description">.*?</p>', note, text, flags=re.S)
            if n != 1:
                raise ValueError('Ambiguous drawing description: ' + name)
            text = re.sub(r'(<meta (?:name="description"|property="og:description") content=")[^"]*"',
                          lambda m: m[1] + desc + '"', text)
            changed.add(url)
        elif url == MANUAL:
            text = manual_terms(text)
        elif url == '/markings/':
            text = marking_terms(text)
        text = re.sub(r'(src="/js/(search|site|reference-tools|jurisdiction)\.js\?v=)[0-9a-f]+(?=")',
                      lambda m: m[1] + versions[m[2]], text)
        if text.encode() != raw:
            write(name, text.encode())
    if changed != drawings().keys():
        raise ValueError('Incomplete drawing pages: ' + str(drawings().keys() - changed))
