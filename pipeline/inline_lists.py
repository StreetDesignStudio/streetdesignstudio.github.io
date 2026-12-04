"""Restore lists flattened by PDF extraction without changing their source labels.

The source can contain inserted labels (31a., 31b.), three-digit definitions and
parenthesized subparagraphs. Work in text coordinates, then copy each fragment's
inline ancestors so California additions, deletions and links remain well formed.
"""
import re
from dataclasses import dataclass
from html import escape
from html.parser import HTMLParser
from pathlib import Path

from lxml import etree, html


PARA = re.compile(r'(<p\b[^>]*>)(.*?)(</p>)', re.S)
DOT_NUMBER = re.compile(r'''(?<![\w./-])(?P<label>\d+[a-z]?)\s*\.(?=\s*[A-Za-z“"(']|\s+\d|\d{2,}[-–][A-Za-z])''')
DOT_UPPER = re.compile(r'''(?<![\w./-])(?P<label>[A-Z]\d*)\.(?=\s*[A-Za-z0-9“"('])''')
DOT_LOWER = re.compile(r'''(?<![\w./-])(?P<label>[a-z])\.(?=\s*[A-Za-z0-9“"('])''')
PAREN_NUMBER = re.compile(r'''(?<!\w)\(\s*(?P<label>\d+)\s*\)(?=\s*[A-Za-z0-9“"'])''')
PAREN_LOWER = re.compile(r'''(?<!\w)\(\s*(?P<label>[a-z])\s*\)(?=\s*[A-Za-z0-9“"'])''')
PAREN_UPPER = re.compile(r'''(?<!\w)\(\s*(?P<label>[A-Z])\s*\)(?=\s*[A-Za-z0-9“"'])''')
CLOSE_NUMBER = re.compile(r'''(?<![\w./(\-–—‑])(?P<label>\d+)\)(?=\s*[A-Za-z0-9“"'])''')
CLOSE_LOWER = re.compile(r'''(?<![\w./(\-–—‑])(?P<label>[a-z])\)(?=\s*[A-Za-z0-9“"'])''')
CLOSE_UPPER = re.compile(r'''(?<![\w./(\-–—‑])(?P<label>[A-Z])\)(?=\s*[A-Za-z0-9“"'])''')
FAMILIES = (
    (DOT_NUMBER, 'number', 'dot'), (DOT_UPPER, 'upper', 'dot'),
    (DOT_LOWER, 'lower', 'dot'), (PAREN_NUMBER, 'number', 'paren'),
    (PAREN_LOWER, 'lower', 'paren'), (PAREN_UPPER, 'upper', 'paren'),
    (CLOSE_NUMBER, 'number', 'close'), (CLOSE_LOWER, 'lower', 'close'),
    (CLOSE_UPPER, 'upper', 'close'),
)
REFERENCE = re.compile(r'(?:\bsections?|\bsubsections?|\bsubdivisions?|\bparagraphs?|\bfigures?|\btables?|\bnotes?|\bsheets?|\bmethods?|\bitems?|§+)\s*(?:\d+(?:\.\d+)?\s*(?:,|and|or|through|to|–|-)\s*)*$', re.I)


class LeafItemRanges(HTMLParser):
    """Locate list items with inline content, leaving existing nested lists alone."""
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.lines = [0, *(m.end() for m in re.finditer('\n', source))]
        self.stack, self.ranges = [], []
        self.feed(source)

    def position(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag in ('ol', 'ul'):
            for item in self.stack:
                item['nested'] = True
                item.setdefault('inline_end', self.position())
        if tag == 'li':
            self.stack.append(dict(start=self.position(), body=self.position() + len(self.get_starttag_text()),
                                   attrs=dict(attrs), nested=False))

    def handle_endtag(self, tag):
        if tag == 'li' and self.stack:
            item = self.stack.pop()
            body_end = item.get('inline_end', self.position())
            end = body_end if item['nested'] else self.source.find('>', self.position()) + 1
            self.ranges.append((item['start'], item['body'], body_end, end, item['attrs'], item['nested']))


class LegacyListRanges(HTMLParser):
    """Locate complete legacy list fragments without rewriting the full page."""

    def __init__(self, source, include_explicit=False):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.include_explicit = include_explicit
        self.lines = [0]
        self.lines.extend(match.end() for match in re.finditer('\n', source))
        self.stack = []
        self.ranges = []
        self.feed(source)

    def position(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag == 'ol':
            classes = dict(attrs).get('class', '').split()
            legacy = 'ilist' in classes and ('ilist-explicit' not in classes or self.include_explicit)
            self.stack.append((self.position(), legacy))

    def handle_endtag(self, tag):
        if tag == 'ol' and self.stack:
            start, legacy = self.stack.pop()
            if legacy and not any(is_legacy for _, is_legacy in self.stack):
                end = self.source.find('>', self.position()) + 1
                self.ranges.append((start, end))


def flatten_legacy_list(source):
    """Recover text represented by old native counters, including nested lists."""
    root = html.fromstring(source)

    def contents(node):
        out = escape(node.text or '', quote=False)
        for child in node:
            classes = child.get('class', '').split()
            if child.tag == 'ol' and 'ilist' in classes and 'ilist-explicit' not in classes:
                out += listing(child)
            else:
                out += etree.tostring(child, encoding='unicode', method='html', with_tail=False)
            out += escape(child.tail or '', quote=False)
        return out

    def listing(node):
        count = int(node.get('start', '1'))
        kind = node.get('type', '1')
        out = escape(node.text or '', quote=False)
        for item in node:
            if item.tag != 'li':
                continue
            count = int(item.get('value', count))
            label = str(count) if kind == '1' else chr(ord('A' if kind == 'A' else 'a') + count - 1)
            out += label + '.' + contents(item) + escape(item.tail or '', quote=False) + ' '
            count += 1
        return out

    return listing(root)


def visible_text(source):
    """Text including the visible native counters on legacy formatter lists."""
    for start, end in reversed(LegacyListRanges(source).ranges):
        source = source[:start] + flatten_legacy_list(source[start:end]) + source[end:]
    return html.fromstring('<div>' + source + '</div>').text_content()


class Fragment:
    """Slice visible text, retaining balanced inline markup around each slice."""

    def __init__(self, source):
        # PDF extraction can leave invisible C0 controls (e.g. U+0008 after
        # ACTIVITY LOG in LADOT's guide). lxml rejects these when copying text
        # into XML nodes; retain printable text and valid tab/newline spacing.
        source = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', source)
        self.root = html.fragment_fromstring(source, create_parent='div')
        self.ranges = {}
        self.text_ranges = {}
        self.tail_ranges = {}
        pieces = []
        position = 0

        def text_range(value):
            nonlocal position
            start = position
            pieces.append(value or '')
            position += len(value or '')
            return start, position

        def walk(node):
            start = position
            self.text_ranges[node] = text_range(node.text)
            for child in node:
                if isinstance(child.tag, str):
                    walk(child)
                else:
                    self.ranges[child] = (position, position)
                self.tail_ranges[child] = text_range(child.tail)
            self.ranges[node] = start, position

        walk(self.root)
        self.text = ''.join(pieces)
        self.content_start = 0
        for node in self.root.xpath('.//*[contains(concat(" ",normalize-space(@class)," ")," pn ") or @class="ilist-label"]'):
            lo, hi = self.ranges[node]
            if not self.text[:lo].strip():
                self.content_start = hi

    def slice(self, start, end):
        def clip(value, bounds):
            lo, hi = bounds
            return (value or '')[max(0, start - lo):max(0, min(hi, end) - lo)]

        def copy(node):
            clone = etree.Element(node.tag, dict(node.attrib))
            clone.text = clip(node.text, self.text_ranges[node])
            for child in node:
                lo, hi = self.ranges[child]
                tail = clip(child.tail, self.tail_ranges[child])
                if isinstance(child.tag, str) and (lo < end and hi > start or lo == hi and start <= lo < end):
                    item = copy(child)
                    item.tail = tail
                    clone.append(item)
                elif tail:
                    if len(clone):
                        clone[-1].tail = (clone[-1].tail or '') + tail
                    else:
                        clone.text = (clone.text or '') + tail
            return clone

        result = copy(self.root)
        return escape(result.text or '', quote=False) + ''.join(
            etree.tostring(child, encoding='unicode', method='html') for child in result
        )


@dataclass(frozen=True)
class Marker:
    start: int
    end: int
    label: str
    number: int
    suffix: str


def find_run(text, start, end):
    """Find an actual sequential run, not citations such as '(1) to (4)'."""
    choices = []
    for regex, kind, style in FAMILIES:
        matches = list(regex.finditer(text, start, end))
        matches = [match for match in matches if not REFERENCE.search(text[max(start, match.start() - 90):match.start()])]
        if kind == 'number' and style == 'paren':
            matches = [match for match in matches if not re.search(
                r'\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*$',
                text[max(start, match.start()-25):match.start()], re.I)]
        first = '1' if kind == 'number' else 'A' if kind == 'upper' else 'a'
        for index, match in enumerate(matches):
            prefix = text[start:match.start()].rstrip()
            colon_led = not prefix.strip() or prefix.endswith((':', ';', '—', '–', '-'))
            sentence_led = prefix.endswith('.')
            title = re.split(r'[.!?:]\s+', prefix.strip())[-1]
            heading_led = (bool(re.fullmatch(r'[A-Z][A-Z0-9 .()/&-]{1,80}', title))
                           or bool(re.fullmatch(r'(?:[A-Z][a-z]+|\d+)(?:\s+(?:[A-Z][a-z]+|\d+|for|of|and|the|in|to)){1,9}', title))
                           or ':' in prefix and bool(re.fullmatch(r'[A-Z][a-z]+', title)))
            conjunction_led = bool(re.search(r'[.;]\s*(?:and|or)\s*$', prefix))
            if match['label'] != first and not (kind != 'number' and match['label'].startswith(first)) and prefix.strip() and not (colon_led or sentence_led):
                continue
            # PDF legal clauses also use compact '(a)upon ... (b)upon ...'
            # without a colon. Spaced prose references '(a) of Section ...'
            # do not qualify for this additional entry point.
            compact_clause = style == 'paren'
            if not (colon_led or compact_clause or sentence_led or heading_led or conjunction_led):
                continue
            run = []
            current = (int(re.match(r'\d+', match['label'])[0]) - 1 if kind == 'number'
                       else ord(match['label'][0].lower()) - ord('a'))
            seen = set()
            for candidate in matches[index:]:
                label = candidate['label']
                if kind == 'number':
                    parts = re.fullmatch(r'(\d+)([a-z]?)', label)
                    number, suffix = int(parts[1]), parts[2]
                else:
                    number, suffix = ord(label[0].lower()) - ord('a') + 1, label[1:]
                # An earlier reference to '(1)' must not absorb the real '(1)'.
                previous_text = text[run[-1].end:candidate.start()].strip() if run else ''
                repeated_printed_letter = (kind != 'number' and style == 'dot' and run
                                           and number == current and len(previous_text) > 2
                                           and previous_text.endswith((';', '.')))
                if run and len(run) == 1 and candidate.group() == run[0].label and not repeated_printed_letter:
                    break
                sequential = number == current + 1
                inserted = (style == 'dot'
                            and number == current and (number, suffix) not in seen)
                if not (sequential or inserted or repeated_printed_letter):
                    continue
                if run:
                    content = text[run[-1].end:candidate.start()].strip()
                    if not content or re.fullmatch(r'(?:to|through|and|or|,|[-–—])', content):
                        break
                run.append(Marker(candidate.start(), candidate.end(), candidate.group(), number, suffix))
                current = max(current, number)
                seen.add((number, suffix))
            if len(run) >= 2:
                choices.append((run[0].start, run, kind, style))
                break
    return min(choices, key=lambda choice: choice[0])[1:] if choices else None


def render_run(fragment, start, end, found):
    run, kind, style = found
    intro = fragment.slice(start, run[0].start)
    items = []
    for index, marker in enumerate(run):
        item_end = run[index + 1].start if index + 1 < len(run) else end
        nested = find_run(fragment.text, marker.end, item_end)
        if nested:
            before, listing = render_run(fragment, marker.end, item_end, nested)
            content = before + listing
        else:
            content = fragment.slice(marker.end, item_end)
        # Labels remain text, including 31a./31b. and parentheses; native ol
        # counters cannot express those source identifiers. Do not strip legal
        # conjunctions or punctuation at an item boundary.
        label = fragment.slice(marker.start, marker.end)
        items.append(f'<li data-marker="{escape(marker.label, quote=True)}" value="{marker.number}">'
                     f'<span class="ilist-label">{label}</span> {content}</li>')
    return intro, '<ol class="ilist ilist-explicit" role="list">' + ''.join(items) + '</ol>'


def repair_leaf_items(source):
    """Repair missed runs inside published explicit list items without double labels."""
    for start, body_start, body_end, end, attrs, nested in sorted(LeafItemRanges(source).ranges, reverse=True):
        fragment = Fragment(source[body_start:body_end])
        offset = fragment.content_start
        text_end = len(fragment.text)
        trailing_intro = re.search(r'[.!?]\s+([^.!?]+:\s*)$', fragment.text) if nested else None
        if trailing_intro:
            text_end = trailing_intro.start(1)
        suffix = fragment.slice(text_end, len(fragment.text))
        # A partially published numbered list can hold later definitions inside
        # one item. Promote an unambiguous continuation to sibling items.
        number = re.fullmatch(r'(\d+)([a-z]?)\s*\.', attrs.get('data-marker', ''))
        letter = re.fullmatch(r'([A-Za-z])\.', attrs.get('data-marker', ''))
        continuation = None
        if (number or letter) and not nested:
            regex = DOT_NUMBER if number else DOT_UPPER if letter[1].isupper() else DOT_LOWER
            for marker in regex.finditer(fragment.text, offset):
                if number:
                    parts = re.fullmatch(r'(\d+)([a-z]?)', marker['label'])
                    adjacent = int(parts[1]) == int(number[1]) + 1 or (parts[1] == number[1] and parts[2] > number[2])
                else:
                    adjacent = len(marker['label']) == 1 and ord(marker['label']) == ord(letter[1]) + 1
                if adjacent and not REFERENCE.search(fragment.text[max(offset, marker.start()-32):marker.start()]):
                    found = find_run(fragment.text, marker.start(), len(fragment.text))
                    # The current printed item plus its immediate successor
                    # already establishes a sequence (e.g. published 7 → 8).
                    if not found:
                        value = int(parts[1]) if number else ord(marker['label'].lower()) - ord('a') + 1
                        suffix = parts[2] if number else ''
                        found = ([Marker(marker.start(), marker.end(), marker.group(), value, suffix)],
                                 'number' if number else 'upper' if letter[1].isupper() else 'lower', 'dot')
                    if found:
                        continuation = marker.start(), found
                        break
        if continuation:
            pos, found = continuation
            _, listing = render_run(fragment, pos, len(fragment.text), found)
            siblings = listing[listing.index('>') + 1:-5]
            replacement = source[start:body_start] + fragment.slice(0, pos) + '</li>' + siblings
        else:
            found = find_run(fragment.text, offset, text_end)
            if not found:
                continue
            intro, listing = render_run(fragment, 0, text_end, found)
            replacement = source[start:body_start] + intro + listing + suffix + ('' if nested else '</li>')
        source = source[:start] + replacement + source[end:]
    return source


def join_paragraph_items(source):
    """Adjacent item paragraphs are one semantic list; keep each paragraph's ID."""
    paragraphs = list(PARA.finditer(source))
    changes = []
    i = 0
    while i < len(paragraphs):
        group = []
        family = None
        current = None
        j = i
        while j < len(paragraphs):
            match = paragraphs[j]
            if group and source[paragraphs[j-1].end():match.start()].strip():
                break
            fragment = Fragment(match[2])
            start = fragment.content_start
            while start < len(fragment.text) and fragment.text[start].isspace():
                start += 1
            marker = next(((regex.match(fragment.text, start), kind, style)
                           for regex, kind, style in FAMILIES if regex.match(fragment.text, start)), None)
            if not marker:
                break
            item, kind, style = marker
            value = int(item['label']) if item['label'].isdigit() else ord(item['label'].lower())-ord('a')+1 if len(item['label']) == 1 else None
            if value is None or family is not None and ((kind, style) != family or value != current + 1):
                break
            group.append((match, fragment, item, value))
            family, current = (kind, style), value
            j += 1
        if len(group) >= 2:
            items = []
            for match, fragment, marker, value in group:
                label = fragment.slice(marker.start(), marker.end())
                body = fragment.slice(0, marker.start()) + fragment.slice(marker.end(), len(fragment.text))
                items.append(f'<li data-marker="{escape(marker.group(), quote=True)}" value="{value}"><span class="ilist-label">{label}</span>'
                             + match[1] + body + match[3] + '</li>')
            changes.append((group[0][0].start(), group[-1][0].end(), '<ol class="ilist ilist-explicit" role="list">' + ''.join(items) + '</ol>'))
            i = j
        else:
            i += 1
    for start, end, replacement in reversed(changes):
        source = source[:start] + replacement + source[end:]
    return source


def original_page_extract(node):
    """An explicitly linked original PDF text layer, not ordinary reader prose."""
    identifier = node.get('id', '')
    if node.tag != 'details' or not re.fullmatch(r'page-\d+', identifier):
        return False
    number = identifier[5:]
    return bool(node.xpath('./p[@data-publisher-urls]') and any(
        'Original PDF' in link.text_content() and link.get('href', '').endswith('#page=' + number)
        for link in node.xpath('./a[@href]')))


def repair_misnested_explicit(source):
    """Recover a lettered list swallowed by an earlier numeric-list conversion.

    A printed B. paragraph directly before a numeric list containing raw C./D.
    identifies the lost outer sequence. Reparse those printed labels together;
    leave lists carrying structural IDs alone rather than losing anchor identity.
    """
    for start, end in reversed(LegacyListRanges(source, include_explicit=True).ranges):
        if 'ilist-explicit' not in source[start:source.find('>', start)]:
            continue
        previous = next((p for p in reversed(list(PARA.finditer(source, 0, start)))
                         if not source[p.end():start].strip()), None)
        if not previous:
            continue
        prefix = Fragment(previous[2])
        marker = DOT_UPPER.match(prefix.text.lstrip())
        if not marker or len(marker['label']) != 1 or marker['label'] == 'Z':
            continue
        root = html.fragment_fromstring(source[start:end], create_parent='div')
        if root.xpath('.//ol[@id]|.//li[@id]') or any(len(group.xpath('./li')) < 2 for group in root.xpath('.//ol')):
            continue
        for label in root.xpath('.//span[@class="ilist-label"]'):
            label.drop_tag()
        expected = chr(ord(marker['label'])+1)
        # Require two actual following outer labels, not one incidental initial.
        plain = root.text_content()
        if not (re.search(r'(?<![\w.])'+re.escape(expected)+r'\.\s*[A-Z]', plain)
                and re.search(r'(?<![\w.])'+re.escape(chr(ord(expected)+1))+r'\.\s*[A-Z]', plain)):
            continue
        for node in reversed(root.xpath('.//ol|.//li')):
            node.tail = ' ' + (node.tail or '')
            node.drop_tag()
        flattened = escape(root.text or '', quote=False) + ''.join(
            etree.tostring(child, encoding='unicode', method='html') for child in root)
        fragment = Fragment(previous[2] + ' ' + flattened)
        found = find_run(fragment.text, fragment.content_start, len(fragment.text))
        if not found or found[1] != 'upper':
            continue
        intro, listing = render_run(fragment, 0, len(fragment.text), found)
        source = source[:previous.start()] + previous[1] + intro + previous[3] + listing + source[end:]
    return source


def listify(source):
    """Pure, idempotent transformer for source Markdown or rendered HTML."""
    # OCR panels mix drawing labels, table columns and notes in reading-order
    # guesses. Dot-leader contents extracts carry page references. Preserve both
    # verbatim; their markers do not establish reliable prose list boundaries.
    protected = []
    def protect(match):
        protected.append(match[0])
        return f'<!--sds-protected-list-source-{len(protected)-1}-->'
    source = re.sub(r'<details\b[^>]*class="[^"]*\bocr\b[^"]*"[^>]*>.*?</details>', protect, source, flags=re.S)
    source = re.sub(r'<details\b[^>]*\bid="page-\d+"[^>]*>.*?</details>',
                    lambda match: protect(match) if original_page_extract(html.fromstring(match[0])) else match[0], source, flags=re.S)
    source = PARA.sub(lambda match: protect(match) if re.search(r'\.{6,}', match[2]) else match[0], source)
    source = repair_misnested_explicit(source)
    # Previously published lists can stop at 99 and bury 31a./31b. inside
    # another li. Recover their printed counters before parsing the full run.
    for start, end in reversed(LegacyListRanges(source).ranges):
        fragment = Fragment(flatten_legacy_list(source[start:end]))
        found = find_run(fragment.text, 0, len(fragment.text))
        if found:
            intro, listing = render_run(fragment, 0, len(fragment.text), found)
            source = source[:start] + intro + listing + source[end:]

    source = join_paragraph_items(source)
    def paragraph(match):
        open_tag, body, close = match.groups()
        # Source spans often divide a marker from its first word: 1.<span>Term.
        # Only screen for punctuation here; actual markers use parsed text.
        if not re.search(r'\d+[a-z]?[.)]|\([a-zA-Z]\)|\b[A-Za-z][.)]', body):
            return match[0]
        fragment = Fragment(body)
        found = find_run(fragment.text, fragment.content_start, len(fragment.text))
        if not found:
            return match[0]
        intro, listing = render_run(fragment, 0, len(fragment.text), found)
        return f'{open_tag}{intro}{close}{listing}'

    source = repair_leaf_items(PARA.sub(paragraph, source))
    for index, original in enumerate(protected):
        source = source.replace(f'<!--sds-protected-list-source-{index}-->', original)
    return source


# Compound words broken across a PDF line keep a stray space; preserve
# intentional shared suffixes such as "pre- and post-".
BROKEN = re.compile(r'\b([A-Za-z]{2,})- (?!(?:and|or|to|through|nor)\b)([a-z]{2,})\b')


def build(root):
    changed = 0
    for page in Path(root).rglob('*.md'):
        text = page.read_text()
        new = listify(BROKEN.sub(r'\1-\2', text)) if '<p' in text else text
        if new != text:
            page.write_text(new)
            changed += 1
    return changed
