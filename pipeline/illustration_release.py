"""Plan a hash-bound replacement of generated illustration assets and wrappers.

The caller writes the returned bytes into an isolated Pages artifact. This module
never publishes, generates artwork, serializes publisher HTML, or removes a path
that was not an exact asset in the previous generated illustration catalog.
"""
from __future__ import annotations

from collections import defaultdict
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import io
import json
from pathlib import Path, PurePosixPath
import re
import stat
from urllib.parse import quote, urlsplit
import zipfile


CATALOG_PATH = 'data/design-illustrations.json'
COVERAGE_PATH = 'data/illustration-release-coverage.json'
ASSET_FIELDS = ('src', 'thumb', 'vector')
MAX_ASSET_BYTES = 25_000_000
MAX_ARCHIVE_BYTES = 250_000_000
GENERATED_ID = re.compile(r'\bdata-illustration-id=["\']([^"\']+)["\']')
ASSET_REFERENCE = re.compile(r'/illustrations/[^\s"\'<>?&#),]+')
AUTOMATIC_CARD = re.compile(r'<figure class="type-example reading-example">.*?</figure>', re.S)


class ReleaseError(ValueError):
    """A reviewed illustration refresh does not match the deployed baseline."""


def require(condition, message):
    if not condition:
        raise ReleaseError(message)


def digest(data):
    return sha256(data).hexdigest()


def safe_path(value):
    require(isinstance(value, str) and value and '\\' not in value and
            not any(ord(char) < 32 for char in value), 'Invalid release path')
    path = PurePosixPath(value)
    require(not path.is_absolute() and '..' not in path.parts and
            str(path) == value and value != '.', 'Unsafe release path: ' + value)
    return value


def asset_path(value):
    require(isinstance(value, str) and value.startswith('/illustrations/'),
            'Asset is outside the generated illustration directory')
    parsed = urlsplit(value)
    require(not parsed.query and not parsed.fragment and '%' not in value,
            'Catalog asset paths must be canonical')
    path = safe_path(value[1:])
    require(Path(path).suffix.lower() in {'.webp', '.svg', '.png', '.jpg', '.jpeg', '.avif'},
            'Unsupported generated illustration asset')
    return path


def page_path(value):
    require(isinstance(value, str) and value.startswith('/') and not value.startswith('//'),
            'Illustration target must be a local page')
    parsed = urlsplit(value)
    require(not parsed.netloc and not parsed.scheme and not parsed.query and '%' not in value,
            'Illustration target is not a canonical local route')
    route = parsed.path.strip('/')
    require(not route or not PurePosixPath(route).suffix, 'Illustration route is not a reader page')
    return safe_path((route + '/' if route else '') + 'index.html')


def route_for(path):
    require(path == 'index.html' or path.endswith('/index.html'), 'Unexpected reader filename')
    return '/' if path == 'index.html' else '/' + path[:-10]


def catalog_rows(catalog):
    require(isinstance(catalog, dict) and isinstance(catalog.get('images'), list),
            'Illustration catalog has no images')
    rows = catalog['images']
    require(catalog.get('count') == len(rows), 'Illustration catalog count differs')
    ids = [row.get('id') for row in rows]
    require(all(isinstance(value, str) and re.fullmatch(r'[a-z0-9][a-z0-9-]*', value)
                for value in ids) and len(ids) == len(set(ids)),
            'Illustration IDs are missing or duplicated')
    return rows


def catalog_assets(rows):
    result = set()
    for row in rows:
        for field in ASSET_FIELDS:
            if field in ('src', 'thumb') or row.get(field):
                result.add(asset_path(row.get(field)))
    return result


def required_pages(old_rows, rows, studio):
    paths = {'illustrations/index.html'}
    for row in old_rows:
        paths.update(page_path(route) for route in row.get('placements', []))
    for row in rows:
        targets = studio.explicit_targets(row)
        paths.update(page_path(target['page']) for target in targets)
        if not targets:
            paths.add(page_path('/topics/' + studio.home_topic(row) + '/'))
    return paths


class ElementRanges(HTMLParser):
    """Find exact source ranges without reserializing the surrounding HTML."""

    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
            'meta', 'param', 'source', 'track', 'wbr'}

    def __init__(self, text):
        super().__init__(convert_charrefs=False)
        self.text, self.nodes, self.stack = text, [], []
        self.lines = [0]
        self.lines.extend(match.end() for match in re.finditer('\n', text))
        self.feed(text)
        self.close()

    def absolute_offset(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def start(self, tag, attrs, closed=False):
        start = self.absolute_offset()
        node = {'tag': tag, 'attrs': dict(attrs), 'start': start,
                'inner_start': start + len(self.get_starttag_text()),
                'end': None, 'inner_end': None,
                'parents': list(self.stack)}
        self.nodes.append(node)
        if closed or tag in self.VOID:
            node['inner_end'] = node['end'] = node['inner_start']
        else:
            self.stack.append(len(self.nodes) - 1)

    def handle_starttag(self, tag, attrs):
        self.start(tag, attrs)

    def handle_startendtag(self, tag, attrs):
        self.start(tag, attrs, closed=True)

    def handle_endtag(self, tag):
        matches = [i for i, index in enumerate(self.stack) if self.nodes[index]['tag'] == tag]
        if not matches:
            return
        position = matches[-1]
        node = self.nodes[self.stack[position]]
        node['inner_end'] = self.absolute_offset()
        node['end'] = self.text.find('>', self.absolute_offset()) + 1
        self.stack = self.stack[:position]

    def by_class(self, class_name, tag=None):
        return [node for node in self.nodes if (tag is None or node['tag'] == tag)
                and class_name in node['attrs'].get('class', '').split()]


def reader_bounds(text):
    parser = ElementRanges(text)
    readers = parser.by_class('sl-markdown-content', 'div')
    require(len(readers) == 1 and readers[0]['end'] is not None,
            'Reader HTML container is missing or ambiguous')
    return readers[0]['inner_start'], readers[0]['inner_end']


def strip_generated(reader, allowed_ids, assets, studio, *, home=False):
    """Remove only recognized generated blocks and the retired home hero."""
    require(reader.count(studio.START) == reader.count(studio.END),
            'Generated illustration marker count differs')
    pattern = re.compile(re.escape(studio.START) + r'.*?' + re.escape(studio.END), re.S)
    removed = []

    def remove(match):
        block = match.group()
        require(block.count(studio.START) == block.count(studio.END) == 1,
                'Nested generated illustration markers')
        ids = set(GENERATED_ID.findall(block))
        require(ids and ids <= allowed_ids, 'Generated wrapper contains an unknown illustration')
        require({reference[1:] for reference in ASSET_REFERENCE.findall(block)} <= assets,
                'Generated wrapper contains an uncataloged artwork reference')
        parser = ElementRanges(block)
        require(all(node['attrs'].get('data-illustration-id') in allowed_ids
                    for node in parser.nodes if node['tag'] == 'figure'),
                'Generated wrapper contains a publisher figure')
        removed.append({'kind': 'studio-wrapper', 'sha256': digest(block.encode()),
                        'ids': sorted(ids)})
        return ''

    clean = pattern.sub(remove, reader)
    require(studio.START not in clean and studio.END not in clean and
            not GENERATED_ID.search(clean), 'Unmarked generated illustration remains')
    parser = ElementRanges(clean)
    heroes = parser.by_class('studio-visual-home')
    require(not heroes or home, 'Retired home hero appears outside the home page')
    require(len(heroes) <= 1, 'Retired home hero is duplicated')
    for node in heroes:
        require(node['tag'] == 'a' and node['end'] is not None,
                'Retired home hero is malformed')
        block = clean[node['start']:node['end']]
        refs = {reference[1:] for reference in ASSET_REFERENCE.findall(block)}
        require(refs and refs <= assets, 'Retired hero contains uncataloged artwork')
        removed.append({'kind': 'home-hero', 'sha256': digest(block.encode()), 'ids': []})
        clean = clean[:node['start']] + clean[node['end']:]
    return clean, removed


def remove_automatic(reader, target, studio):
    """Permit only the shared renderer's exact legacy editorial-card removal."""
    candidate = studio.replace_automatic_comparison(reader, target)
    if candidate == reader:
        return reader, []
    bounds = studio.target_bounds(reader, target)
    require(bounds is not None, 'Automatic card removal has no source bounds')
    start, end = bounds
    passage = reader[start:end]
    removed = AUTOMATIC_CARD.findall(passage)
    expected = reader[:start] + AUTOMATIC_CARD.sub('', passage) + reader[end:]
    require(candidate == expected and removed, 'Automatic card removal changed publisher content')
    return candidate, [{'kind': 'legacy-editorial-card', 'sha256': digest(value.encode())}
                       for value in removed]


def topic_boundary(reader):
    parser = ElementRanges(reader)
    headings = [node for node in parser.nodes if node['tag'] == 'h2' and
                node['attrs'].get('id') == 'drawings-by-agency']
    require(len(headings) <= 1, 'Topic drawings heading is ambiguous')
    if not headings:
        return len(reader)
    node = headings[0]
    for index in reversed(node['parents']):
        parent = parser.nodes[index]
        if 'sl-heading-wrapper' in parent['attrs'].get('class', '').split():
            return parent['start']
    return node['start']


def zip_assets(archive_bytes, expected):
    assets, total = {}, 0
    for packed in archive_bytes:
        with zipfile.ZipFile(io.BytesIO(packed)) as archive:
            for member in archive.infolist():
                name = safe_path(member.filename)
                mode = member.external_attr >> 16
                require(not member.is_dir() and not stat.S_ISLNK(mode) and
                        (not stat.S_IFMT(mode) or stat.S_ISREG(mode)),
                        'Illustration archive contains a non-regular file')
                require(name in expected and name not in assets,
                        'Illustration archive member is unexpected or duplicated: ' + name)
                require(member.file_size <= MAX_ASSET_BYTES, 'Illustration archive member is too large')
                total += member.file_size
                require(total <= MAX_ARCHIVE_BYTES, 'Illustration archives exceed their size budget')
                value = archive.read(member)
                require(digest(value) == expected[name]['sha256'],
                        'Illustration asset checksum differs: ' + name)
                assets[name] = value
    require(set(assets) == set(expected), 'Illustration archives do not cover the active catalog')
    return assets


def build_config(baseline, catalog_source, catalog_bytes, curation_source,
                 archive_sources, asset_root, studio, retired_asset_root=None):
    """Create reviewable hashes from a downloaded baseline and prepared artwork."""
    baseline, asset_root = Path(baseline), Path(asset_root)
    retired_asset_root = Path(retired_asset_root or baseline)
    old_bytes = (baseline / CATALOG_PATH).read_bytes()
    old_rows, rows = catalog_rows(json.loads(old_bytes)), catalog_rows(json.loads(catalog_bytes))
    old_assets, assets = catalog_assets(old_rows), catalog_assets(rows)
    paths = required_pages(old_rows, rows, studio)
    for page in baseline.rglob('*.html'):
        text = page.read_text()
        if studio.START in text or 'studio-visual-home' in text or GENERATED_ID.search(text):
            paths.add(page.relative_to(baseline).as_posix())
    return {
        'version': 1, 'catalog_source': safe_path(catalog_source),
        'curation_source': safe_path(curation_source),
        'archives': [{'source': safe_path(source)} for source in archive_sources],
        'expected_count': len(rows), 'baseline_catalog_sha256': digest(old_bytes),
        'pages': {path: {'before_sha256': digest((baseline / path).read_bytes())}
                  for path in sorted(paths)},
        'assets': {path: {'sha256': digest((asset_root / path).read_bytes())}
                   for path in sorted(assets)},
        'retired_assets': {path: digest((retired_asset_root / path).read_bytes())
                           for path in sorted(old_assets - assets)},
    }


def prepare_release(destination, config, read_source, studio):
    """Return validated writes/removals; no mutation occurs during preparation."""
    destination = Path(destination)
    require(config.get('version') == 1, 'Unsupported illustration release version')
    old_bytes = (destination / CATALOG_PATH).read_bytes()
    require(digest(old_bytes) == config['baseline_catalog_sha256'],
            'Illustration catalog baseline checksum differs')
    old_rows = catalog_rows(json.loads(old_bytes))
    catalog = json.loads(read_source(safe_path(config['catalog_source'])))
    rows = catalog_rows(catalog)
    require(len(rows) == config['expected_count'] and rows, 'Active illustration count differs')
    old_ids, ids = {row['id'] for row in old_rows}, {row['id'] for row in rows}
    audit = json.loads(read_source(safe_path(config['curation_source'])))
    retained, retired = set(audit['retained_ids']), set(audit['retired_ids'])
    require(not retained & retired and retained | retired == old_ids,
            'Curation audit does not partition the previous catalog')
    require(ids & old_ids <= retained and not ids & retired,
            'Active catalog contains a retired illustration')
    require(all(row.get('view') in studio.VIEW_NAMES and
                row.get('view') not in {'axonometric', 'perspective'} for row in rows),
            'Active catalog contains a retired projection')
    require(all(row.get('dimensioned') and row.get('source_clause')
                for row in rows if row['id'] not in old_ids),
            'New illustration lacks dimensioned source evidence')
    old_assets, assets = catalog_assets(old_rows), catalog_assets(rows)
    require(set(config['assets']) == assets, 'Active asset whitelist differs from the catalog')
    require(set(config['retired_assets']) == old_assets - assets,
            'Retired asset whitelist differs from the previous catalog')
    for path, expected in config['retired_assets'].items():
        target = destination / safe_path(path)
        require(path in old_assets and path.startswith('illustrations/') and
                target.is_file() and not target.is_symlink() and digest(target.read_bytes()) == expected,
                'Retired artwork baseline checksum differs: ' + path)
    for path in assets:
        target = destination / path
        require(not target.exists() or (target.is_file() and not target.is_symlink() and path in old_assets),
                'Active artwork would overwrite an uncataloged file: ' + path)
    packed = [read_source(safe_path(item['source'])) for item in config['archives']]
    writes = zip_assets(packed, config['assets'])
    for row in rows:
        require(digest(writes[asset_path(row['src'])]) == row.get('sha256'),
                'Catalog full-image checksum differs: ' + row['id'])
        for field in ('src', 'thumb'):
            path = asset_path(row[field])
            cached = row.get(field + '_url')
            if cached:
                require(cached == row[field] + '?v=' + digest(writes[path])[:12],
                        'Catalog cached asset URL differs: ' + row['id'])
    paths = required_pages(old_rows, rows, studio)
    require(set(config['pages']) == paths, 'Reader page whitelist differs from reviewed source routes')
    pages = {}
    retired_assets = set(config['retired_assets'])
    for page in sorted(destination.rglob('*.html')):
        path = page.relative_to(destination).as_posix()
        text = page.read_text()
        generated = studio.START in text or 'studio-visual-home' in text or GENERATED_ID.search(text)
        require(not generated or path in paths, 'Unlisted reader contains old generated artwork: ' + path)
        if path not in paths:
            require(not ({reference[1:] for reference in ASSET_REFERENCE.findall(text)} & retired_assets),
                    'Unchanged reader references retired artwork: ' + path)
            continue
        require(not page.is_symlink() and digest(page.read_bytes()) == config['pages'][path]['before_sha256'],
                'Reader baseline checksum differs: ' + path)
        start, end = reader_bounds(text)
        clean, removed = strip_generated(text[start:end], old_ids, old_assets, studio,
                                        home=path == 'index.html')
        pages[path] = {'text': text, 'start': start, 'end': end, 'clean': clean,
                       'removed': removed, 'inserts': defaultdict(list)}
    require(set(pages) == paths, 'A whitelisted reader page is missing')

    for row in rows:
        for target in studio.explicit_targets(row):
            page = pages[page_path(target['page'])]
            page['clean'], removed = remove_automatic(page['clean'], target, studio)
            page['removed'].extend(removed)

    placements = defaultdict(list)
    for row in rows:
        targets = defaultdict(list)
        for target in studio.explicit_targets(row):
            targets[page_path(target['page'])].append(target)
        for path, alternatives in targets.items():
            page = pages[path]
            matches = [(target, studio.find_target(page['clean'], target)) for target in alternatives]
            found = next(((target, point) for target, point in matches if point is not None), None)
            require(found is not None, 'Exact source placement failed: ' + row['id'] + ' on ' +
                    path + ' at ' + ', '.join(target.get('anchor', '') for target in alternatives))
            _, boundary = found
            page['inserts'][boundary].append(row)
            placements[row['id']].append(route_for(path))

    groups = defaultdict(list)
    for row in rows:
        if not studio.explicit_targets(row):
            groups[(studio.home_topic(row), studio.family_label(row))].append(row)
    for (topic, label), family_rows in sorted(groups.items()):
        path = page_path('/topics/' + topic + '/')
        page = pages[path]
        group_id = 'treatment-' + studio.normalized(label).replace(' ', '-')
        block = ('<h3 id="' + studio.attrs(group_id) + '-heading">' + escape(label) + '</h3>' +
                 '<p class="studio-treatment-explanation">' + escape(family_rows[0]['description']) +
                 '</p>' + studio.comparison(family_rows, group_id))
        page['inserts'][topic_boundary(page['clean'])].append(block)
        for row in family_rows:
            placements[row['id']].append(route_for(path))
    require(set(placements) == ids and all(placements.values()), 'An active illustration has no context')

    for row in rows:
        row['placements'] = list(dict.fromkeys(placements[row['id']]))
        row['context_url'] = row['placements'][0] + '?image=' + quote(row['id']) + '#illustration-' + row['id']
    encoded = json.dumps(catalog, ensure_ascii=False, separators=(',', ':'))
    revision = digest(encoded.encode())[:12]
    writes[CATALOG_PATH] = (encoded + '\n').encode()
    receipts = {}
    for path, page in pages.items():
        clean = page['clean']
        if path == 'illustrations/index.html':
            link = re.compile(r'(\bdata-manifest=["\'])/data/design-illustrations\.json(?:\?v=[a-f0-9]+)?(["\'])')
            clean, changed = link.subn(lambda match: match[1] + '/data/design-illustrations.json?v=' +
                                      revision + match[2], clean)
            require(changed == 1, 'Illustration redirect catalog URL is missing or ambiguous')
        new_reader = clean
        for boundary, content in sorted(page['inserts'].items(), reverse=True):
            diagrams = [value for value in content if isinstance(value, dict)]
            blocks = [value for value in content if isinstance(value, str)]
            if diagrams:
                blocks.append(studio.comparison(diagrams, 'passage-' + diagrams[0]['id']))
            marked = studio.START + '\n' + ''.join(blocks) + '\n' + studio.END
            new_reader = new_reader[:boundary] + marked + new_reader[boundary:]
        preserved, _ = strip_generated(new_reader, ids, assets, studio)
        require(preserved == clean, 'Illustration insertion changed publisher reader bytes: ' + path)
        new = page['text'][:page['start']] + new_reader + page['text'][page['end']:]
        require(not ({reference[1:] for reference in ASSET_REFERENCE.findall(new)} &
                     set(config['retired_assets'])), 'Reader still references retired artwork: ' + path)
        actual_ids = GENERATED_ID.findall(new)
        require(len(actual_ids) == len(set(actual_ids)), 'Reader contains duplicate illustration IDs: ' + path)
        expected_ids = {identifier for identifier, routes in placements.items() if route_for(path) in routes}
        require(set(actual_ids) == expected_ids,
                'Reader illustration IDs differ from exact placements: ' + path)
        if new != page['text']:
            writes[path] = new.encode()
        receipts[path] = {'before_sha256': config['pages'][path]['before_sha256'],
                          'after_sha256': digest(new.encode()),
                          'publisher_reader_sha256': digest(clean.encode()),
                          'publisher_bytes_preserved': True,
                          'removed': page['removed'], 'active_ids': actual_ids}
    coverage = {'version': 1, 'count': len(rows), 'retired_count': len(old_ids - ids),
                'retired_asset_count': len(config['retired_assets']), 'revision': revision,
                'active_ids': sorted(ids), 'retired_ids': sorted(old_ids - ids),
                'placements': dict(placements), 'pages': receipts,
                'checks': ['source and artifact hashes bound', 'exact reader route whitelist',
                           'publisher reader and shell bytes preserved',
                           'all active artwork placed beside exact guidance or topic comparison',
                           'all retired catalog assets removed', 'no retired references in HTML']}
    writes[COVERAGE_PATH] = (json.dumps(coverage, ensure_ascii=False, indent=2) + '\n').encode()
    return {'writes': writes, 'removals': dict(config['retired_assets']), 'coverage': coverage}
