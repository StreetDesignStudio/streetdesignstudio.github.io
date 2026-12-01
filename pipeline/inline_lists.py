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
DOT_NUMBER = re.compile(r'''(?<![\w./])(?P<label>\d+[a-z]?)\.(?!\d)(?=\s*[A-Za-z0-9“"('])''')
DOT_UPPER = re.compile(r'''(?<![\w./])(?P<label>[A-Z])\.(?=\s*[A-Z0-9“"('])''')
DOT_LOWER = re.compile(r'''(?<![\w./])(?P<label>[a-z])\.(?=\s*[A-Z“"('])''')
PAREN_NUMBER = re.compile(r'''(?<!\w)\((?P<label>\d+)\)(?=\s*[A-Za-z0-9“"'])''')
PAREN_LOWER = re.compile(r'''(?<!\w)\((?P<label>[a-z])\)(?=\s*[A-Za-z0-9“"'])''')
PAREN_UPPER = re.compile(r'''(?<!\w)\((?P<label>[A-Z])\)(?=\s*[A-Za-z0-9“"'])''')
FAMILIES = (
    (DOT_NUMBER, 'number', 'dot'), (DOT_UPPER, 'upper', 'dot'),
    (DOT_LOWER, 'lower', 'dot'), (PAREN_NUMBER, 'number', 'paren'),
    (PAREN_LOWER, 'lower', 'paren'), (PAREN_UPPER, 'upper', 'paren'),
)


class LegacyListRanges(HTMLParser):
    """Locate complete legacy list fragments without rewriting the full page."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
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
            legacy = 'ilist' in classes and 'ilist-explicit' not in classes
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
        if kind == 'number' and style == 'dot':
            matches = [match for match in matches if not re.search(
                r'(?:\bsections?|\bparagraphs?|\bfigures?|\btables?|§+)\s*$',
                text[max(start, match.start() - 32):match.start()], re.I)]
        first = '1' if kind == 'number' else 'A' if kind == 'upper' else 'a'
        for index, match in enumerate(matches):
            if match['label'] != first:
                continue
            prefix = text[start:match.start()].rstrip()
            colon_led = not prefix or prefix.endswith(':')
            # PDF legal clauses also use compact '(a)upon ... (b)upon ...'
            # without a colon. Spaced prose references '(a) of Section ...'
            # do not qualify for this additional entry point.
            compact_clause = (style == 'paren' and kind != 'number'
                              and match.end() < end and not text[match.end()].isspace())
            if not colon_led and not compact_clause:
                continue
            run = []
            current = 0
            seen = set()
            for candidate in matches[index:]:
                label = candidate['label']
                if kind == 'number':
                    parts = re.fullmatch(r'(\d+)([a-z]?)', label)
                    number, suffix = int(parts[1]), parts[2]
                else:
                    number, suffix = ord(label.lower()) - ord('a') + 1, ''
                # An earlier reference to '(1)' must not absorb the real '(1)'.
                if run and len(run) == 1 and label == first:
                    break
                sequential = number == current + 1
                inserted = (kind == 'number' and style == 'dot'
                            and number == current and (number, suffix) not in seen)
                if not (sequential or inserted):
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


def listify(source):
    """Pure, idempotent transformer for source Markdown or rendered HTML."""
    # Previously published lists can stop at 99 and bury 31a./31b. inside
    # another li. Recover their printed counters before parsing the full run.
    for start, end in reversed(LegacyListRanges(source).ranges):
        fragment = Fragment(flatten_legacy_list(source[start:end]))
        found = find_run(fragment.text, 0, len(fragment.text))
        if found:
            intro, listing = render_run(fragment, 0, len(fragment.text), found)
            source = source[:start] + intro + listing + source[end:]

    def paragraph(match):
        open_tag, body, close = match.groups()
        # Source spans often divide a marker from its first word: 1.<span>Term.
        # Only screen for punctuation here; actual markers use parsed text.
        if not re.search(r'\d+[a-z]?[.)]|\([a-zA-Z]\)|\b[A-Za-z]\.', body):
            return match[0]
        fragment = Fragment(body)
        found = find_run(fragment.text, 0, len(fragment.text))
        if not found:
            return match[0]
        intro, listing = render_run(fragment, 0, len(fragment.text), found)
        return f'{open_tag}{intro}{close}{listing}'

    return PARA.sub(paragraph, source)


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
