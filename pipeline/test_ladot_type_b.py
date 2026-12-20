"""Static acceptance checks for the LADOT S-438.0 Type B editor template."""
from hashlib import sha256
from pathlib import Path
import importlib.util


ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / 'pipeline/build_official_sign_templates.py'
SPEC = importlib.util.spec_from_file_location('official_sign_templates', MODULE)
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


assert digest(ROOT / 'public/figs/ladot/mpp-531/p0091.webp') == 'f79c2623ebf3f2699858919920033073558b38e94381dd83054d4f02845a7e0e'
assert digest(ROOT / 'public/figs/ladot/mpp-531/p0092.webp') == '187765e5df5e65445eadf99a805a7de2f9bbf33fdcc64e6d7a54e6ad1d275dc0'
assert digest(ROOT / 'public/figs/ladot/mpp-531/p0093.webp') == '46efec9bd1df4a6539924ea8b143a643a72d8ab45602e95ac0b69401e0f69e13'
assert digest(ROOT / 'data/reference/fhwa-alphabets/SeriesB-2000.pfa') == 'c2fc66cfa5c75b1283d13212666121bc77e35fd6826aee1a85bb6bbaf3f1690c'

t = builder.ladot_type_b_template()
assert t['sourceSha256'] == '68a77f604f7fd583bb973260f97d5cfd466588f4f65ea39d420dde026637cfa2'
assert t['sourcePages'] == [91, 92, 93]
assert t['faceLabel'] == 'Dimensioned reproduction, not publisher vector artwork'
assert t['nativeAutoCAD'] == 'NOT RUN'
assert (t['w'], t['h'], t['viewBox']) == (30, 10, [0, 0, 2160, 720])
assert t['geometry'] == {
    'mainHeight': 6,
    'pendantHeight': 4,
    'pendantSpan': 24,
    'halfSegments': [4, 4, 4],
    'flatWidth': 8,
    'outerRadius': .5,
    'transitionRadii': [5, 3.5],
    'transitionBreak': [4, 2],
    'symmetric': True,
}
# The official drawing has three 4-inch half-width segments. This deliberately
# rejects the superseded 12-inch-flat interpretation.
assert t['geometry']['flatWidth'] == 8
assert t['geometry']['flatWidth'] != 12
assert [(r['maxCharacters'], r['width']) for r in t['widthTable']] == [
    (12, 30), (16, 36), (18, 42), (20, 48), (24, 54), (26, 60)
]
assert [(f['street'], f['block'], f['characters'], f['width']) for f in t['fixtures']] == [
    ('Avenue 59', '500', 9, 30),
    ('Sierra Bonita Av', '1100 S', 16, 36),
    ('Beverly Estate Dr', '1100', 17, 42),
    ('Calle Pedro Infante', '2900', 19, 48),
    ('Paseo de las Lomas Altas', '1300', 24, 54),
    ('Gabriel Garcia Marquez St', '100 N', 25, 60),
]
assert [(s['id'], s['series'], s['cap'], s['spacingMode'], s['wordSpaceGlyph']) for s in t['slots']] == [
    ('street', 'B', 4, 'ladot45', 'O'),
    ('block', 'B', 3, 'ladot45', 'O'),
]

editor = (ROOT / 'public/js/sign-editor.js').read_text()
assert 'standardGap=prior.advance-prior.x1+x0' in editor
assert 'origin=prior.origin+prior.x1-x0+.45*standardGap' in editor
assert "wordWidth=word[3]-word[1]" in editor
assert 'Accents and tildes need verified LADOT outlines; export is blocked.' in editor
assert 'ladot-s438-type-b' in editor

print('PASS LADOT S-438.0 Type B static source, geometry, fixtures, spacing and unsupported-accent checks')
