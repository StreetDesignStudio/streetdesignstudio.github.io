"""Census of list repair coverage, source preservation and remaining marker runs.

Run against all source pages (including the BOE snapshot) or a complete built
artifact. Candidate runs are reported separately from confirmed grammar misses;
citations, source callout prose and spelled-out quantities are not list failures.
"""
import argparse
from collections import Counter
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from zipfile import ZipFile

from lxml import html

from inline_lists import Fragment, find_run, listify, visible_text, original_page_extract


VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
REFERENCE = re.compile(r'(?:\b(?:sections?|subsections?|subdivisions?|paragraphs?|figures?|tables?|notes?|sheets?|methods?|items?)|§+)\s*(?:\d+(?:\.\d+)?\s*(?:,|and|or|through|to|–|-)\s*)*$', re.I)
MARKERS = [
    ('numeric-dot', re.compile(r'(?<![\w./\-–—‑])(\d+[a-z]?)\s*\.(?=\s*[A-Za-z]|\s+\d|\d{2,}-[A-Za-z])')),
    ('numeric-paren', re.compile(r'(?<!\w)\(\s*(\d+)\s*\)(?=\s*\w)')),
    ('numeric-close', re.compile(r'(?<![\w(./\-–—‑])(\d+)\)(?=\s*\w)')),
    ('alpha-paren', re.compile(r'(?<!\w)\(\s*([a-z])\s*\)(?=\s*\w)', re.I)),
    ('alpha-dot', re.compile(r'(?<![\w./\-–—‑])([a-z])\.(?=\s*\w)', re.I)),
    ('alpha-close', re.compile(r'(?<![\w(./\-–—‑])([a-z])\)(?=\s*\w)', re.I)),
]
QUANTITY = re.compile(r'\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*$', re.I)


class ListStructure(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.stack, self.errors = [], []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        parent = self.stack[-1] if self.stack else None
        if tag == 'li' and parent not in ('ol', 'ul', 'menu'):
            self.errors.append('li outside list')
        if parent in ('ol', 'ul') and tag not in ('li', 'script', 'template'):
            self.errors.append(tag + ' directly inside list')
        if tag in ('ol', 'ul') and parent == 'p':
            self.errors.append('list inside paragraph')
        if tag not in VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in self.stack:
            index = len(self.stack) - 1 - self.stack[::-1].index(tag)
            del self.stack[index:]

    def handle_data(self, data):
        if data.strip() and self.stack and self.stack[-1] in ('ol', 'ul'):
            self.errors.append('text directly inside list')


def normalized(text):
    return re.sub(r'[\s\x00-\x08\x0b\x0c\x0e-\x1f]+', '', text)


def inline_only(node):
    clone = html.fromstring(html.tostring(node, encoding='unicode'))
    for child in clone.xpath('.//ol|.//ul|.//*[@class="ilist-label"]|.//*[@class="pn"]'):
        if child.getparent() is not None:
            child.drop_tree()
    return clone


def residual_candidates(tree):
    candidates, known = [], []
    for node in tree.xpath('.//p|.//li'):
        inline = inline_only(node)
        text = inline.text_content()
        ocr = bool(node.xpath('ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ocr ")]'))
        original_extract = any(original_page_extract(parent) for parent in node.iterancestors('details'))
        contents_extract = bool(re.search(r'\.{6,}', text))
        fragment = Fragment(html.tostring(inline, encoding='unicode'))
        if node.tag == 'li' and node.get('data-marker'):
            # Include this printed counter in sequence checks: item 7 plus a
            # lone raw "8." is already a two-item continuation regression.
            text = node.get('data-marker') + ' ' + text
            fragment = Fragment(escape(node.get('data-marker')) + ' ' + html.tostring(inline, encoding='unicode'))
        if not (ocr or contents_extract or original_extract) and find_run(fragment.text, fragment.content_start, len(fragment.text)):
            known.append(dict(tag=node.tag, id=node.get('id'), text=text[:500]))
        for family, regex in MARKERS:
            matches = [match for match in regex.finditer(text)
                       if not REFERENCE.search(text[max(0, match.start()-90):match.start()])
                       and not (family == 'alpha-dot' and re.match(r'[A-Za-z]\.(?:[A-Za-z]\.)', text[match.start():]))]
            for index, match in enumerate(matches[:-1]):
                label = match[1]
                following = str(int(label)+1) if label.isdigit() else chr(ord(label)+1) if len(label) == 1 else None
                other = next((n for n in matches[index+1:] if n[1] == following), None) if following else None
                if not other or len(re.findall(r'\b\w+\b', text[match.end():other.start()])) < 4:
                    continue
                status = 'needs_review'
                if original_extract:
                    status = 'linked_original_pdf_text_layer'
                elif ocr:
                    status = 'ocr_layout_interleaved'
                elif contents_extract:
                    status = 'contents_extract_page_leaders'
                elif family == 'alpha-dot' and label.lower() != 'a' and (
                        re.search(r'\b(?:Report|Journal|Research|Zegeer|Harkey|Commissioner|President)\b', text)
                        or re.search(r'\b[A-Z][a-z]+,\s*[A-Z]\.', text)):
                    status = 'names_or_bibliography_initials'
                elif family == 'numeric-paren' and QUANTITY.search(text[max(0, match.start()-25):match.start()]):
                    status = 'spelled_quantity'
                elif 'Callouts on the sheet.' in text or 'Drawing labels:' in text:
                    status = 'drawing_callout_references'
                candidates.append(dict(tag=node.tag, id=node.get('id'), family=family, status=status,
                                       text=text[max(0, match.start()-100):other.end()+230]))
                break
    return candidates, known


def audit_document(path, source, transform=True):
    output = listify(source) if transform else source
    before = html.fragment_fromstring(source, create_parent='div')
    after = html.fragment_fromstring(output, create_parent='div')
    errors = []
    if transform:
        if normalized(visible_text(source)) != normalized(visible_text(output)):
            errors.append('visible wording changed')
        for attr in ('id', 'href'):
            if Counter(before.xpath('.//@'+attr)) != Counter(after.xpath('.//@'+attr)):
                errors.append(attr + ' inventory changed')
    if listify(output) != output:
        errors.append('not idempotent')
    structure = Counter(ListStructure(output).errors)
    introduced = structure - Counter(ListStructure(source).errors)
    errors.extend('introduced structure: ' + name for name in introduced)
    candidates, known = residual_candidates(after)
    if known:
        errors.append('recognized list runs remain flat')
    if any(candidate['status'] == 'needs_review' for candidate in candidates):
        errors.append('unclassified marker runs remain')
    return dict(path=path, changed=source != output, errors=errors, structure=dict(structure),
                paragraphs=len(after.xpath('.//p')), items=len(after.xpath('.//li')),
                candidates=candidates, known=known)


def documents(root):
    root = Path(root)
    pages = {}
    for path in root.rglob('*'):
        if path.suffix not in ('.md', '.html'):
            continue
        source = path.read_text()
        if path.suffix == '.html':
            from sign_catalog_groups import MarkdownContentRange
            region = MarkdownContentRange(source)
            if region.start is None or region.end is None:
                continue
            source = source[region.start:region.end]
        pages[str(path.relative_to(root))] = source
    snapshot = Path('data/reference/boe-street-design.zip')
    if root.as_posix().rstrip('/') == 'src/content/docs' and snapshot.exists():
        with ZipFile(snapshot) as archive:
            for name in archive.namelist():
                if name.startswith('src/content/docs/boe/street-design/') and name.endswith('.md'):
                    pages[name.removeprefix('src/content/docs/')] = archive.read(name).decode()
    return pages.items()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', nargs='?', default='src/content/docs')
    parser.add_argument('--report', required=True)
    parser.add_argument('--already-rendered', action='store_true')
    args = parser.parse_args()
    rows = []
    for path, source in documents(args.root):
        try:
            rows.append(audit_document(path, source, not args.already_rendered))
        except Exception as error:
            rows.append(dict(path=path, errors=['exception: '+str(error)], candidates=[], known=[]))
    report = dict(root=str(Path(args.root).resolve()), pages=len(rows),
                  coverage=dict(Counter(row['path'].split('/')[0] for row in rows)),
                  changedPages=sum(row.get('changed', False) for row in rows),
                  paragraphs=sum(row.get('paragraphs', 0) for row in rows),
                  listItems=sum(row.get('items', 0) for row in rows),
                  failures=[row for row in rows if row['errors']],
                  candidateClasses=dict(Counter(c['status'] for row in rows for c in row['candidates'])),
                  candidatePages=[row for row in rows if row['candidates']],
                  preexistingStructure=[dict(path=row['path'], structure=row['structure']) for row in rows if row.get('structure')])
    report_path = Path(args.report)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k not in ('failures','candidatePages','preexistingStructure')}, indent=2))
    print(f"{len(report['failures'])} failing pages; {len(report['preexistingStructure'])} pages with existing structural findings.")
    raise SystemExit(bool(report['failures']) or not rows)


if __name__ == '__main__':
    main()
