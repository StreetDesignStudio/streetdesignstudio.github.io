"""One sign, one block: the naming standard for sign CAD blocks and their files, and the rule that keeps
a single drawing of each sign.

  R1-1            the code as published, in capitals, no spaces: W4-2l -> W4-2L, R16-7P (R) -> R16-7P(R)
  R2-1(35)        posted speeds are R2-1 with the value in parentheses, however the source wrote them
  D1-1B(MOD)-BROADWAY   a legend that tells two signs of one code apart follows the code
  STOP-AHEAD      a sign with no code gets the words of its name

Only A-Z, 0-9, hyphen and parentheses; at most 20 characters. A name is never numbered: two records that
would share a name are either the same sign (one is kept, see `keepers`) or a mistake that stops the build.

The library was assembled from several source drawings (issued artwork, the MUTCD drawing library, the FP
sign library, two plan sets), and each source's drawing of a sign was published. `keepers` picks one drawing
per sign, in SOURCE_RANK order; the others are retired and their designations become aliases of the keeper.
"""
import json
import re
import unicodedata
import zipfile
from pathlib import Path

LIMIT = 20
FILLER = {'SIGN', 'SIGNS', 'CUSTOM', 'UNNUMBERED', 'THE', 'A', 'AN', 'OF', 'AND', 'FOR', 'SOURCE', 'CITYWIDE'}
CODE = re.compile(r'^\*?([A-Z]{0,6}\d[A-Z0-9.\-]*(?:\s?\([A-Z0-9 .\-]{1,8}\))*(?:-[A-Z0-9]+)*)')


OVERRIDES = Path('data/reference/sign-block-names.json')     # {record id: name} for signs the rule cannot tell apart


def words_within(name, words):
    for word in words:
        if len(name) + len(word) + (1 if name else 0) > LIMIT:
            break
        name += ('-' if name else '') + word
    return name


def base_name(code):
    plain = unicodedata.normalize('NFKD', code.replace('–', '-').replace('—', '-')).encode('ascii', 'ignore').decode().upper()
    plain = re.sub(r'\[.*?\]', ' ', plain)                       # source notes
    legend = re.findall(r'[A-Z0-9]+', ' '.join(re.findall(r'"([^"]*)"', plain)))
    text = re.sub(r'\s+', ' ', re.sub(r'"[^"]*"', ' ', plain).replace('( )', '').replace('()', '')).strip()
    hit = CODE.match(text.replace('.', '-'))
    if hit:
        name = words_within(re.sub(r'\s+', '', hit[1]), legend)
    else:
        text = plain.replace("'", '').replace('"', '').strip()
        if ' ' not in text:
            name = text                                          # a short native name: T-K(CA), XWALK
        else:
            every = re.findall(r'[A-Z0-9]+', text) or ['SIGN']
            words = [w for w in every if w not in FILLER]
            if len(''.join(words)) < 3 or not words:
                words = every
            name = words_within('', words) or words[0][:LIMIT]
    name = re.sub(r'-{2,}', '-', re.sub(r'[^A-Z0-9()\-]', '-', name)).strip('-')
    return name[:LIMIT].rstrip('-(') or 'SIGN'


def overrides():
    return json.loads(OVERRIDES.read_text()) if OVERRIDES.exists() else {}


def identity(rec):
    """What a record draws: two records with one identity are the same sign."""
    named = overrides().get(rec['id'])
    if named:
        return handed(named)                                 # told apart by hand (sign-block-names.json)
    raw = raw_identity(rec)
    return handed(renamed().get(raw, raw))                   # every drawing of a renamed sign takes its name


HAND = re.compile(r'\((L|R)T?\)|-(L|R)$|(?<=[0-9])-(L|R)(?=\()')


def handed(code):
    """One spelling for a left- or right-hand sign: the hand is a plain L or R right after the sign number,
    before any (CA) or (MOD) tag. W1-4(LT), W1-4(L) and W1-4L are all W1-4L; SW24-2(CA)(L) is SW24-2L(CA);
    R3-7(LT)(MOD) is R3-7L(MOD); OM3-L is OM3L."""
    hit = HAND.search(code)
    if not hit:
        return code
    hand = next(g for g in hit.groups() if g)
    rest = code[:hit.start()] + code[hit.end():]
    head, paren, tail = rest.partition('(')
    return head + hand + paren + tail


_renamed = None


def renamed():
    """{source identity: standard name} where every hand-named drawing of that identity got one name."""
    global _renamed
    if _renamed is None:
        names, by_id = {}, {r['id']: r for r in catalog()}
        for rid, name in overrides().items():
            if rid in by_id:
                names.setdefault(raw_identity(by_id[rid]), set()).add(name)
        _renamed = {raw: next(iter(n)) for raw, n in names.items() if len(n) == 1}
    return _renamed


def raw_identity(rec):
    import speed_faces
    speed = speed_faces.value(rec)                       # every R2-1 is its posted value; the plain code draws 50
    if speed:
        return f'R2-1({speed})'
    code = re.sub(r'^UNNUMBERED\s+|\s*\(CUSTOM\)', '', unicodedata.normalize('NFKD', rec['code']).upper())
    return re.sub(r'\s+', '', code).replace('–', '-')


SOURCE_RANK = ['official-standard', 'mutcd-standard-signs', 'fp-signs', '3346-signs-1-13', '3346-title-details',
               'pico', 'geo', 'Plan legend']
DRAWN_RANK = ['current issued sign artwork', None, 'issued handed face for plan callout', 'matching issued sign artwork',
              'block', 'source-window']


def rank(rec):
    """Lower is better: issued artwork, then the national drawing library, then the sign library, then plan sets."""
    source = rec.get('sourceDrawing')
    kind = rec.get('sourceKind')
    # a drawing given a sign's code by hand never displaces a drawing that already carries that code
    renamed_here = int(identity(rec) != raw_identity(rec))
    return (renamed_here,
            SOURCE_RANK.index(source) if source in SOURCE_RANK else len(SOURCE_RANK),
            DRAWN_RANK.index(kind) if kind in DRAWN_RANK else len(DRAWN_RANK),
            0 if rec.get('sizeStatus') == 'published reference size' else 1)


SOURCES = ('data/reference/cad-block-downloads/manifest.json', 'data/reference/plan-face-blocks.zip',
           'data/reference/additional-sign-blocks.zip')
_catalog = None


def catalog():
    """Every sign block record of the three sources, in a fixed order."""
    global _catalog
    if _catalog is None:
        _catalog = []
        for source in SOURCES:
            if source.endswith('.zip'):
                with zipfile.ZipFile(source) as pack:
                    _catalog += json.loads(pack.read('records.json'))
            else:
                _catalog += json.loads(Path(source).read_text())['records']
    return _catalog


_keep = None


def keepers():
    """{record id: id of the one drawing published for its sign}; a record that maps to itself is published."""
    global _keep
    if _keep is None:
        groups = {}
        for rec in catalog():
            groups.setdefault(identity(rec), []).append(rec)
        _keep = {}
        for group in groups.values():
            best = min(group, key=rank)          # min keeps catalog order among equals
            for rec in group:
                _keep[rec['id']] = best['id']
    return _keep


_names = None


def all_names():
    """{record id: block name} for every published sign block. No two signs share a name."""
    global _names
    if _names is None:
        named = overrides()
        keep = keepers()
        by_id = {r['id']: r for r in catalog()}
        _names, owner = {}, {}
        for key in dict.fromkeys(keep.values()):
            rec = by_id[key]
            name = handed(named.get(key) or (identity(rec) if identity(rec).startswith('R2-1(') else base_name(rec['code'])))
            if name in owner:
                raise ValueError(f'Sign blocks {owner[name]} and {key} are different signs named {name}: '
                                 f'add a name for one of them to {OVERRIDES}')
            owner[name] = key
            _names[key] = name
    return _names


def retired(rec):
    """True for a second drawing of a sign that already has its block."""
    return keepers()[rec['id']] != rec['id']


def absorbed(rec):
    """Designations of the retired drawings of this record's sign, for search and aliases."""
    keep = keepers()
    out = []
    for other in catalog():
        if keep[other['id']] == rec['id'] and other['id'] != rec['id']:
            out += [other['code'], *other.get('aliases', [])]
    others = {identity(r) for r in catalog() if keep[r['id']] == r['id'] and r['id'] != rec['id']}
    plain = lambda text: re.sub(r'\s+', '', text.upper())
    return [a for a in dict.fromkeys(out) if a not in rec.get('aliases', []) and a != rec['code'] and plain(a) not in others]


def rename(rec):
    """Give a published record its standard block name; the name from its source drawing is kept beside it."""
    name = all_names()[rec['id']]
    if rec['blockName'] != name:
        rec.setdefault('sourceBlockName', rec['blockName'])
        rec['blockName'] = name
    return name


GROUPS = ['Regulatory', 'Warning', 'School', 'Temporary traffic control', 'Guide and route markers', 'Object markers']
_WORDS = [
    ('Temporary traffic control', r'WORK|LANE-CLOSED|SHOULDER-CLOSED|SIDEWALK-CLOS|DETOUR|BRIDGE-CONSTRUCTION|TRAFFIC-CHANGE|FLAGGER|PCMS|ON SIDEWALK'),
    ('School', r'SCHOOL|ASSEMBLY-'),
    ('Object markers', r'CHEVRON|DOT-MARKER'),
    ('Guide and route markers', r'CITY-HALL|MALIBU|COMMUNITY|ELWERT|STEAD-BLVD|ADOPT-A|SPONSOR|NEIGHBORHOOD|NEVADA|FLORIDA|'
                                r'ROUTE-SHIELD|TRANSIT-STOP|GUIDE|WAYFINDING|DISTRICT|SQUARE|NEIGHBORHOOD WATCH|COURTYARD|TYPE G MARKER'),
    ('Warning', r'ABRUPT|CONGESTION|^SLOW$|^TRUCKS$|CALMED|MERGE|STAY-IN|DIVIDED|BIKE-RAIL|LANE-SHIFT|LIGHT-RAIL|^XING$|'
                r'DIAMOND|-AHEAD$|^HILL$|SLIPPERY|ON-ROADWAY|SHARE-THE-ROAD'),
]


def group(name):
    """The sign type a designer looks for, from the sign's name. Every sign has one; there is no catch-all."""
    n = name.upper()
    if re.match(r'(W2[0-3]|CW|G20)', n):
        return 'Temporary traffic control'
    for prefix, kind in [('OM', 'Object markers'), ('SR', 'School'), ('SW', 'School'), ('SC', 'School'), ('S', 'School'),
                         ('EM', 'Guide and route markers'), ('R', 'Regulatory'), ('W', 'Warning'),
                         ('M', 'Guide and route markers'), ('D', 'Guide and route markers'), ('G', 'Guide and route markers'),
                         ('I', 'Guide and route markers'), ('E', 'Guide and route markers')]:
        if re.match(prefix + r'-?\d', n):
            return kind
    for kind, pattern in _WORDS:
        if re.search(pattern, n):
            return kind
    return 'Regulatory'                       # parking, turn, lane, yield-to-pedestrian and plaque legends


def file_path(file, name):
    """The download path of a record: its sign type folder, any size folder, then the block name."""
    from pathlib import PurePosixPath
    parts = list(PurePosixPath(file).parts[:-1])
    if len(parts) > 1:
        parts[1] = re.sub(r'[^a-z0-9]+', '-', group(name).lower()).strip('-')
    return '/'.join([*parts, name + '.dwg'])
