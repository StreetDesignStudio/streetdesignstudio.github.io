"""Heading order: on every page a heading sits one level below the heading it belongs to, never two or three.

The page title is the only h1. Generated pages sometimes jump from the title straight to h3, h4 or h5, which breaks
the page outline, screen-reader navigation and the open and close sections. This pass lifts each heading to at most
one level below the heading before it, keeping the relative order of everything under it.

Page-by-page readings of a publication (a heading per printed page) keep every page open: they are marked
`reading-pages`, and the page tools do not fold them into sections.
"""
import re
from pathlib import Path

FENCE = re.compile(r'^(```|~~~)', re.M)
TOKEN = re.compile(r'(?P<md>^(?P<hashes>#{2,6})[ \t]+(?=\S))|(?P<open><h(?P<lv>[2-6])(?P<attrs>[\s>]))|(?P<close></h(?P<cl>[2-6])>)', re.M)
PAGED = re.compile(r'^#{2,6} Page \d+', re.M)


# Headings written by data in title case, shown in sentence case
DISPLAY = {'Regulatory Signs': 'Regulatory signs', 'Warning Signs and Object Markers': 'Warning signs and object markers',
           'School Signs': 'School signs', 'Temporary Traffic Control Signs': 'Temporary traffic control signs',
           'Guide Signs': 'Guide signs', 'Caltrans Design Information Bulletins &amp; HDM standards': 'Caltrans design bulletins and HDM',
           'Related Topics &amp; Tools': 'Related topics and tools', 'Federal Guidance (FHWA, U.S. Access Board)': 'Federal guidance (FHWA, U.S. Access Board)',
           'National Design Guides (AASHTO, NACTO, CPBS)': 'National design guides (AASHTO, NACTO, CPBS)'}
DISPLAY_TAG = re.compile('>(' + '|'.join(re.escape(k) for k in DISPLAY) + ')</(h[2-6]|summary)>')
DISPLAY_LINE = re.compile(r'^(#{2,3} )(' + '|'.join(re.escape(k) for k in DISPLAY) + r')[ \t]*$', re.M)


def fix(text):
    if FENCE.search(text):
        return text                                   # code samples keep their literal headings
    out, last, prev, stack = [], 0, 1, []
    for m in TOKEN.finditer(text):
        out.append(text[last:m.start()])
        last = m.end()
        if m['md']:
            level = len(m['hashes'])
            new = min(level, prev + 1)
            prev = new
            out.append('#' * new + m[0][len(m['hashes']):])
        elif m['open']:
            level = int(m['lv'])
            new = min(level, prev + 1)
            prev = new
            stack.append(new)
            out.append(f'<h{new}{m["attrs"]}')
        else:
            new = stack.pop() if stack else int(m['cl'])
            out.append(f'</h{new}>')
    out.append(text[last:])
    return ''.join(out)


def build(root):
    changed = 0
    for page in Path(root).rglob('*.md*'):
        text = page.read_text()
        new = DISPLAY_LINE.sub(lambda m: m[1] + DISPLAY[m[2]], fix(text))
        new = DISPLAY_TAG.sub(lambda m: '>' + DISPLAY[m[1]] + '</' + m[2] + '>', new)
        if len(PAGED.findall(new)) >= 3 and 'reading-pages' not in new:
            new = new.rstrip() + '\n\n<span class="reading-pages" hidden></span>\n'
        if new != text:
            page.write_text(new)
            changed += 1
    return changed
