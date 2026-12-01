"""Show a truck sign once in the chart while retaining its source aliases."""
import re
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
    for child in variants:
        details.append(child)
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
