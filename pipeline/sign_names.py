"""One naming standard for sign CAD blocks and their files: the sign code, short, in capitals.

  R1-1            the code as published, in capitals, no spaces: W4-2l -> W4-2L, R16-7P (R) -> R16-7P(R)
  R2-1(35)        values and hands stay in their parentheses
  D1-1B(MOD)      legend text, quotes and notes after the code are dropped
  R4-11-2         a second drawing of the same code gets a number
  NO-PARKING      a sign with no code gets up to three words of its name

Only A-Z, 0-9, hyphen and parentheses; at most 20 characters; unique without regard to case.
"""
import re
import unicodedata

LIMIT = 20
FILLER = {'SIGN', 'SIGNS', 'CUSTOM', 'UNNUMBERED', 'THE', 'A', 'AN', 'OF', 'AND', 'FOR', 'SOURCE', 'CITYWIDE'}
CODE = re.compile(r'^\*?([A-Z]{0,6}\d[A-Z0-9.\-]*(?:\s?\([A-Z0-9 .\-]{1,8}\))*)')


def base_name(code):
    text = unicodedata.normalize('NFKD', code).encode('ascii', 'ignore').decode().upper()
    text = re.sub(r'\[.*?\]', ' ', text)                         # source notes
    text = re.sub(r'"[^"]*"|\([^)]*"[^)]*\)', ' ', text)         # quoted legend text
    text = re.sub(r'\s+', ' ', text).strip()
    hit = CODE.match(text.replace('.', '-'))
    if hit:
        name = re.sub(r'\s+', '', hit[1])
    else:
        text = unicodedata.normalize('NFKD', code).encode('ascii', 'ignore').decode().upper().replace("'", '').replace('"', '')
        text = re.sub(r'\[.*?\]', ' ', text).strip()
        if ' ' not in text:
            name = text                                          # a short native name: T-K(CA), XWALK
        else:
            every = re.findall(r'[A-Z0-9]+', text) or ['SIGN']
            words = [w for w in every if w not in FILLER]
            if len(''.join(words)) < 3 or not words:
                words = every
            name = ''
            for word in words[:3]:
                if len(name) + len(word) + (1 if name else 0) > LIMIT:
                    break
                name += ('-' if name else '') + word
            name = name or words[0][:LIMIT]
    name = re.sub(r'-{2,}', '-', re.sub(r'[^A-Z0-9()\-]', '-', name)).strip('-')
    return name[:LIMIT].rstrip('-(') or 'SIGN'


def assign(records, taken=None):
    """Name every record, in order; returns {id: name}."""
    taken = set() if taken is None else taken
    names = {}
    for rec in records:
        base = base_name(rec['code'])
        name, n = base, 1
        while name in taken:
            n += 1
            tail = f'-{n}'
            name = base[:LIMIT - len(tail)].rstrip('-') + tail
        taken.add(name)
        names[rec['id']] = name
        rec['blockName'] = name
    return names


SOURCES = ('data/reference/cad-block-downloads/manifest.json', 'data/reference/plan-face-blocks.zip',
           'data/reference/additional-sign-blocks.zip')
_names = None


def all_names():
    """{record id: block name} for every published sign block, assigned in one fixed order."""
    global _names
    if _names is None:
        import json
        import zipfile
        from pathlib import Path
        taken, _names = set(), {}
        for source in SOURCES:
            if source.endswith('.zip'):
                with zipfile.ZipFile(source) as pack:
                    records = json.loads(pack.read('records.json'))
            else:
                records = json.loads(Path(source).read_text())['records']
            _names.update(assign([dict(id=r['id'], code=r['code'], blockName=r['blockName']) for r in records], taken))
    return _names


def rename(rec):
    """Give a record its standard block name; the name it had in its source drawing is kept beside it."""
    name = all_names()[rec['id']]
    if rec['blockName'] != name:
        rec.setdefault('sourceBlockName', rec['blockName'])
        rec['blockName'] = name
    return name


def file_path(file, name):
    """The download path of a record: its folders, then the block name."""
    from pathlib import PurePosixPath
    return '/'.join([*PurePosixPath(file).parts[:-1], name + '.dwg'])
