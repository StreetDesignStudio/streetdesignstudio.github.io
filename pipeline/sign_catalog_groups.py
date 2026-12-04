"""One browse entry per canonical sign page, retaining every source and drawing."""
import json
import re
from collections import defaultdict
from copy import deepcopy
from html import escape
from html.parser import HTMLParser


CARD = re.compile(r'<a\b[^>]*\bclass="[^"]*\bscard\b[^"]*"[^>]*>.*?</a>', re.S)


class Anchor(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.attrs = None
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        if tag == 'a' and self.attrs is None:
            self.attrs = dict(attrs)


def coalesce_truck_cards(page):
    """Merge R5-2 plan cards into its official card, including built cart tiles.

    Only the chart changes. Existing variant anchors, exact faces, and source
    records on the R5-2 detail page remain available and searchable by alias.
    Other official truck restrictions (R5-2b, R12, etc.) keep their own cards.
    """
    found = []
    for match in CARD.finditer(page):
        attrs = Anchor(match.group()).attrs
        href = attrs.get('href', '')
        if re.search(r'/signs/r5-2/(?:#.*)?$', href):
            found.append((match, attrs))
    canonical = [(match, attrs) for match, attrs in found
                 if attrs.get('data-code') == 'R5-2' and '#' not in attrs.get('href', '')]
    if len(found) <= 1:
        return page
    if len(canonical) != 1:
        raise ValueError('Truck sign grouping requires exactly one canonical R5-2 card')
    match, attrs = canonical[0]
    aliases = dict.fromkeys(alias for _, item in found
                            for alias in [item.get('data-code', ''),
                                          *item.get('data-aliases', '').split('|')]
                            if alias)
    attrs['data-aliases'] = '|'.join(aliases)
    attrs['data-name'] = ' '.join(dict.fromkeys(
        word for _, item in found for word in item.get('data-name', '').split()))
    for flag in ('data-cad', 'data-plan', 'data-mod'):
        attrs[flag] = str(int(any(item.get(flag) == '1' for _, item in found)))
    start_tag = '<a ' + ' '.join(
        key if value is None else f'{key}="{escape(value, quote=True)}"'
        for key, value in attrs.items()) + '>'
    changes = [(match.start(), match.start() + match.group().index('>') + 1, start_tag)]
    for duplicate, _ in found:
        if duplicate.start() == match.start():
            continue
        start, end = duplicate.span()
        wrapper = re.search(r'<div class="sign-tile">\s*$', page[max(0, start - 80):start])
        if wrapper:
            controls = re.match(r'\s*<div class="sign-tile-pick">.*?</div>\s*</div>', page[end:], re.S)
            if not controls:
                raise ValueError('Unexpected truck card cart controls')
            start = max(0, start - 80) + wrapper.start()
            end += controls.end()
        changes.append((start, end, ''))
    for start, end, replacement in sorted(changes, reverse=True):
        page = page[:start] + replacement + page[end:]
    # Keep the static category counts correct before the search script starts.
    def recount(match):
        heading, content = match.groups()
        count = len(CARD.findall(content))
        return re.sub(r'(<span class="count">)\d+(</span>)',
                      lambda value: value[1] + str(count) + value[2], heading) + content
    return re.sub(r'(<h2\b[^>]*\bclass="sgroup"[^>]*>.*?</h2>)(.*?)(?=<h2\b[^>]*\bclass="sgroup"|<script|$)',
                  recount, page, flags=re.S)


class MarkdownContentRange(HTMLParser):
    """Find the inner reader HTML while retaining the surrounding built page."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.lines = [0, *(match.end() for match in re.finditer('\n', source))]
        self.depth = 0
        self.target = None
        self.start = self.end = None
        self.feed(source)

    def position(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag == 'div':
            self.depth += 1
            if self.target is None and 'sl-markdown-content' in dict(attrs).get('class', '').split():
                self.target = self.depth
                self.start = self.position() + len(self.get_starttag_text())

    def handle_endtag(self, tag):
        if tag == 'div':
            if self.depth == self.target and self.end is None:
                self.end = self.position()
            self.depth -= 1


def collapse_truck_versions(page):
    """Keep R5-2 source versions available in one closed native details group.

    The caller restricts this to the canonical R5-2 page. Its cart, scripts,
    styles and canonical CAD files stay outside the collapsed source versions.
    Accepts either the generated Markdown source or the already-built reader.
    """
    if 'id="plan-versions"' in page:
        return page
    from lxml import etree, html
    bounds = MarkdownContentRange(page)
    if bounds.start is not None and bounds.end is not None:
        start, end = bounds.start, bounds.end
        body = page[start:end]
    else:
        heading = re.search(r'^## Sign variants\s*$', page, re.M)
        if not heading:
            return page
        start, end = heading.start(), len(page)
        body = '<h2 id="sign-variants">Sign variants</h2>' + page[heading.end():]
    root = html.fragment_fromstring(body, create_parent='div')
    headings = root.xpath('./h2[@id="sign-variants"]')
    if not headings:
        return page
    heading = headings[0]
    children = list(root)
    following = children[children.index(heading):]
    variants = []
    for child in following:
        global_control = (child.tag in ('script', 'link', 'style')
                          or child.get('id') == 'cad-files'
                          or 'sign-cart-shell' in child.get('class', '').split())
        if not global_control:
            variants.append(child)
    if len(variants) < 2:
        return page
    details = etree.Element('details', {'id': 'plan-versions', 'class': 'sign-guidance'})
    etree.SubElement(details, 'summary').text = 'Plan versions and source records'
    group = details
    for child in variants:
        if child.tag == 'h3' and (child.get('id') or '').startswith('plan-'):
            group = etree.SubElement(details, 'section', {'class': 'sign-plan-version'})
        elif child.tag in ('h2', 'h3'):
            group = details
        group.append(child)
    # Put the canonical CAD section and shared cart before the optional versions.
    root.append(details)
    rendered = escape(root.text or '', quote=False) + ''.join(
        etree.tostring(child, encoding='unicode', method='html') for child in root)
    return page[:start] + rendered + page[end:]


def coalesce_truck_cad_rows(page):
    """Show one R5-2 CAD browse row; retain its exact downloads under details."""
    if 'data-truck-versions="1"' in page:
        return page
    from lxml import html
    pattern = re.compile(r'<li\b[^>]*\bid="block-[^"]+"[^>]*>.*?</li>', re.S)
    found = []
    for match in pattern.finditer(page):
        row = html.fromstring(match.group())
        links = row.xpath('.//a/@href')
        if any(re.search(r'/signs/r5-2/(?:#.*)?$', href) for href in links):
            found.append((match, row))
    if len(found) <= 1:
        return page
    canonical = [(match, row) for match, row in found if row.get('data-code') == 'R5-2'
                 and any(re.search(r'/signs/r5-2/$', href) for href in row.xpath('.//a/@href'))]
    if len(canonical) != 1:
        raise ValueError('Truck CAD grouping requires exactly one canonical R5-2 row')
    match, row = canonical[0]
    attrs = dict(row.attrib)
    attrs['data-keys'] = '|'.join(dict.fromkeys(
        key for _, item in found for key in item.get('data-keys', '').split('|') if key))
    attrs['data-query'] = ' '.join(dict.fromkeys(
        word for _, item in found for word in item.get('data-query', '').split()))
    attrs['data-sources'] = '|'.join(dict.fromkeys(
        source for _, item in found for source in item.get('data-sources', '').split('|') if source))
    versions = []
    changes = []
    for other, item in found:
        if other.start() == match.start():
            continue
        text = other.group()
        # These existing classes already style native CAD rows and disclosures.
        old_class = item.get('class')
        if old_class:
            text = text.replace('class="' + escape(old_class, quote=True) + '"',
                                'class="' + escape(old_class + ' cad-local-row', quote=True) + '"', 1)
            text = text.replace('<li ', '<li data-cad-version="1" ', 1)
        else:
            text = text.replace('<li ', '<li class="cad-local-row" data-cad-version="1" ', 1)
        versions.append(text)
        changes.append((other.start(), other.end(), ''))
    details = ('<details class="cad-more-local" data-truck-versions="1" style="grid-column:1/-1">'
               '<summary>Plan versions and source records (' + str(len(versions)) + ')</summary>'
               '<ul role="list" style="list-style:none;margin:0;padding:0">' + ''.join(versions) + '</ul></details>')
    start_tag = '<li ' + ' '.join(f'{key}="{escape(value, quote=True)}"' for key, value in attrs.items()) + '>'
    original = match.group()
    replacement = start_tag + original[original.index('>') + 1:-5] + details + '</li>'
    changes.append((match.start(), match.end(), replacement))
    for start, end, replacement in sorted(changes, reverse=True):
        page = page[:start] + replacement + page[end:]
    return page


def _class(node, name):
    return name in node.get('class', '').split()


def _edit_reader(page, edit):
    """Change only the reader body, retaining the document shell/front matter."""
    from lxml import etree, html
    bounds = MarkdownContentRange(page)
    if bounds.start is not None and bounds.end is not None:
        start, end = bounds.start, bounds.end
    else:
        front = re.match(r'\A---\n.*?\n---\s*\n', page, re.S)
        start, end = (front.end() if front else 0), len(page)
    root = html.fragment_fromstring(page[start:end], create_parent='div')
    if not edit(root):
        return page
    body = escape(root.text or '', quote=False) + ''.join(
        etree.tostring(child, encoding='unicode', method='html') for child in root)
    return page[:start] + body + page[end:]


def canonical_page(url):
    """Use the existing source-backed route, never infer identity from a suffix."""
    return url.split('#', 1)[0]


def coalesce_sign_cards(page, canonical_codes=None, drawing_options=None, canonical_names=None):
    """Group every canonical page; keep real drawings selectable and callouts linked.

    A shared page is a browse family, not a declaration that its hands, legends,
    posted values, dimensions, or historical drawings are interchangeable.
    """
    from lxml import etree
    canonical_codes = canonical_codes or {}
    canonical_names = canonical_names or {}
    drawing_options = {row['id']: row for row in drawing_options or []}

    def edit(root):
        cards = [a for a in root.iter('a') if _class(a, 'scard')]
        if not cards or all(a.get('data-sign-grouped') == '1' for a in cards):
            return False
        groups = defaultdict(list)
        for card in cards:
            groups[canonical_page(card.get('href', ''))].append(card)
        omitted = []
        for url, members in groups.items():
            real = [card for card in members if card.xpath('.//img[@src]')]
            units = {card: card.getparent() if _class(card.getparent(), 'sign-tile') else card
                     for card in members}
            controls = {}
            for card in members:
                for label in units[card].xpath('.//label[.//input[@data-cart-select]]'):
                    ids = label.xpath('.//input/@data-cart-select')
                    if len(ids) == 1:
                        choice = deepcopy(label)
                        option = drawing_options.get(ids[0])
                        if option:
                            text = ' · '.join(dict.fromkeys(str(value) for value in
                                (option['blockName'], option.get('sizeLabel'), option.get('variant')) if value))
                            spans = choice.xpath('./span')
                            if spans:
                                spans[0].clear()
                                spans[0].text = text
                            choice.xpath('.//input')[0].set('aria-label', 'Select ' + text)
                        controls.setdefault(ids[0], choice)
            if not real:
                if controls:
                    raise ValueError('Native drawing has no primary face: ' + url)
                omitted.extend((card.get('href'), card.get('data-code') or card.text_content())
                               for card in members)
                for unit in dict.fromkeys(units.values()):
                    unit.getparent().remove(unit)
                continue
            primary = min(real, key=lambda a: (a.get('href') != url, a.get('data-ca') == 'plan'))
            # Keep the actual modified face and destination available when the
            # chart filter selects it instead of the family's issued design.
            modified = []
            for card in real:
                if card.get('data-mod') != '1':
                    continue
                image = card.xpath('.//img[@src]')[0]
                labels = {name: next((span.text_content() for span in card.iter('span')
                                    if _class(span, name)), '') for name in ('scode', 'sname')}
                modified.append(dict(href=card.get('href'), code=card.get('data-code', ''),
                                     label=labels['scode'], name=labels['sname'],
                                     image=image.get('src'), alt=image.get('alt', '')))
            if modified:
                primary.set('data-mod-records', json.dumps(modified, ensure_ascii=False, separators=(',', ':')))
            aliases = dict.fromkeys(value for card in members
                                    for value in [card.get('data-code', ''),
                                                  *card.get('data-aliases', '').split('|')] if value)
            primary.set('data-aliases', '|'.join(aliases))
            primary.set('data-name', ' '.join(dict.fromkeys(
                word for card in members for word in card.get('data-name', '').split())))
            for flag in ('data-cad', 'data-plan', 'data-mod', 'data-dwg'):
                if any(card.get(flag) == '1' for card in members):
                    primary.set(flag, '1')
            if any(card.get('data-ca') == 'ca' for card in members):
                primary.set('data-ca', 'ca')
            old_links = list(dict.fromkeys((card.get('href'), card.get('data-code', 'Source record'))
                                          for card in members if card.get('href') != url))
            primary.set('href', url)
            primary.set('data-sign-grouped', '1')
            primary.attrib.pop('data-variant', None)
            if url in canonical_codes:
                primary.set('data-code', canonical_codes[url])
                labels = [span for span in primary.iter('span') if _class(span, 'scode')]
                if labels:
                    labels[0].clear()
                    labels[0].set('class', 'scode')
                    labels[0].text = canonical_codes[url]
            if canonical_names.get(url):
                labels = [span for span in primary.iter('span') if _class(span, 'sname')]
                label = labels[0] if labels else etree.SubElement(primary, 'span')
                label.clear()
                label.set('class', 'sname')
                label.text = canonical_names[url]
            unit = units[primary]
            parent, at = unit.getparent(), unit.getparent().index(unit)
            fresh = etree.Element('div', {'class': 'sign-tile'})
            fresh.append(deepcopy(primary))
            if controls:
                pick = etree.SubElement(fresh, 'div', {'class': 'sign-tile-pick'})
                labels = list(controls.values())
                pick.append(labels[0])
                if len(labels) > 1:
                    details = etree.SubElement(pick, 'details', {'class': 'sign-variants'})
                    etree.SubElement(details, 'summary').text = f'{len(labels) - 1} more drawing choices'
                    for label in labels[1:]:
                        details.append(label)
            if old_links:
                details = etree.SubElement(fresh, 'details', {'class': 'sign-variants'})
                etree.SubElement(details, 'summary').text = f'{len(old_links)} source records'
                listing = etree.SubElement(details, 'ul')
                for href, code in old_links:
                    etree.SubElement(etree.SubElement(listing, 'li'), 'a', {'href': href}).text = code
            parent.insert(at, fresh)
            for old in dict.fromkeys(units.values()):
                if old.getparent() is not None:
                    old.getparent().remove(old)
        if omitted:
            details = etree.SubElement(root, 'details', {'class': 'sign-guidance', 'id': 'sign-source-records'})
            etree.SubElement(details, 'summary').text = f'Source drawing references ({len(omitted)})'
            listing = etree.SubElement(details, 'ul')
            for href, code in dict.fromkeys(omitted):
                etree.SubElement(etree.SubElement(listing, 'li'), 'a', {'href': href}).text = code
        for heading in root.iter('h2'):
            if not _class(heading, 'sgroup'):
                continue
            count = 0
            for sibling in heading.itersiblings():
                if sibling.tag == 'h2' and _class(sibling, 'sgroup'):
                    break
                count += sum(_class(a, 'scard') for a in sibling.iter('a'))
            for span in heading.iter('span'):
                if _class(span, 'count'):
                    span.text = str(count)
        return True
    return _edit_reader(page, edit)


def coalesce_cad_rows(page):
    """One top-level CAD row per canonical page; all native rows remain intact."""
    from lxml import etree

    def edit(root):
        rows = root.xpath('.//li[starts-with(@id,"block-")]')
        top = [row for row in rows if not row.xpath('ancestor::li[starts-with(@id,"block-")]')]
        if not rows or all(row.get('data-sign-family') for row in top):
            return False
        groups = defaultdict(list)
        for row in rows:
            links = row.xpath('.//a[starts-with(@href,"/signs/")]/@href')
            if not links:
                raise ValueError('CAD record has no canonical sign link: ' + row.get('id', ''))
            groups[canonical_page(links[0])].append(row)
        for url, members in groups.items():
            primary = min(members, key=lambda row: (
                not any(href == url for href in row.xpath('.//a/@href')),
                row.get('data-face') != 'standard'))
            copies = []
            for row in members:
                copy = deepcopy(row)
                for old in copy.xpath('.//details[@data-truck-versions or @data-sign-versions]'):
                    old.getparent().remove(old)
                copies.append((row, copy))
            fresh = next(copy for row, copy in copies if row is primary)
            fresh.set('data-sign-family', url)
            fresh.attrib.pop('data-cad-version', None)
            for key in ('query', 'keys', 'sources'):
                fresh.set('data-own-' + key, primary.get('data-' + key,
                          primary.get('data-source', '') if key == 'sources' else ''))
            for key in ('data-keys', 'data-sources'):
                fresh.set(key, '|'.join(dict.fromkeys(value for row in members
                           for value in row.get(key, row.get('data-source', '') if key == 'data-sources' else '').split('|') if value)))
            fresh.set('data-query', ' '.join(dict.fromkeys(
                word for row in members for word in row.get('data-query', '').split())))
            variants = [copy for row, copy in copies if row is not primary]
            if variants:
                details = etree.SubElement(fresh, 'details', {'class': 'cad-more-local',
                    'data-sign-versions': '1', 'style': 'grid-column:1/-1'})
                etree.SubElement(details, 'summary').text = f'{len(variants)} more drawing choices'
                listing = etree.SubElement(details, 'ul', {'role': 'list', 'style': 'list-style:none;margin:0;padding:0'})
                for row in variants:
                    row.set('data-cad-version', '1')
                    row.set('class', (row.get('class', '') + ' cad-local-row').strip())
                    listing.append(row)
            parent, at = primary.getparent(), primary.getparent().index(primary)
            parent.insert(at, fresh)
            for row in members:
                if row.getparent() is not None:
                    row.getparent().remove(row)
        return True
    return _edit_reader(page, edit)


def collapse_sign_versions(page):
    """Use the same optional source-record group on every canonical sign page."""
    return collapse_truck_versions(page)
