"""Compare unlettered SHS and Texas marker schedules before assembling review sheets.

Compare nominal design geometry, never regulatory equivalence, sheeting materials
or manufacturing tolerances. Issuer IDs and page citations are kept outside DWG.
"""
from hashlib import sha256
import json

# TxDOT SHSD Sep 2026. Sheet, PDF page, blank, corner, installed angle,
# background, reflector color, diameter and clear gap. Type 2 is vertical here.
TEXAS = {
    'OM1-1': ('10-1', 4, 18, 18, 1.5, 45, 'yellow', 'yellow', 3, .800),
    'OM1-2': ('10-1', 4, 18, 18, 1.5, 45, 'black', 'yellow', 3, .800),
    'OM1-3': ('10-1', 4, 18, 18, 1.5, 45, 'yellow', None, 0, 0),
    'OM2-1V': ('10-2', 5, 6, 12, 1, 0, 'white', 'yellow', 3, .75),
    'OM2-2V': ('10-2', 5, 6, 12, 1, 0, 'yellow', None, 0, 0),
    'OM4-1': ('10-5', 8, 18, 18, 1.5, 45, 'red', 'red', 3, .800),
    'OM4-2': ('10-5', 8, 18, 18, 1.5, 45, 'black', 'red', 3, .800),
    'OM4-3': ('10-5', 8, 18, 18, 1.5, 45, 'red', None, 0, 0),
}
# FHWA 2024 Release 3. PDF page, Appendix B3 page, printed columns and colors.
SHS = {
    'OM1-1': (397, 166, '18 3 0.800 1.5', 'yellow', 'yellow'),
    'OM1-2': (398, 167, '18 3 0.800 1.5', 'black', 'yellow'),
    'OM1-3': (399, 168, '18 1.5', 'yellow', None),
    'OM2-1V': (400, 169, '6 12 0.75 3 1.5 1', 'white', 'yellow'),
    'OM2-1H': (401, 170, '12 6 0.75 3 1.5 1', 'white', 'yellow'),
    'OM2-2V': (402, 171, '6 12 1', 'yellow', None),
    'OM2-2H': (403, 172, '12 6 1', 'yellow', None),
    'OM4-1': (407, 176, '18 3 0.800 1.5', 'red', 'red'),
    'OM4-2': (408, 177, '18 3 0.800 1.5', 'black', 'red'),
    'OM4-3': (409, 178, '18 1.5', 'red', None),
}
COLORS = {1:'red', 2:'yellow', 7:'black', 255:'white'}


def federal_source(pdf, appendix):
    """Called after the complete, corresponding source PDF passed its hash pin."""
    for code, (page, desc, columns, color, spots) in SHS.items():
        n = desc if appendix else page
        words = ' '.join(pdf[n-1].get_text().split())
        assert code in words, (code, n)
        if not appendix:
            assert 'NO BORDER' in words and columns in words, (code, words[:300])
            assert '— '+color.upper() in words
            assert ('REFLECTORS' in words) == bool(spots)
            if spots:
                assert 'REFLECTORS — '+spots.upper() in words
        print('MARKER_PAGE', code, n, words[:225])


def texas_source(sheet, page):
    texas_terms(' '.join(sheet.get_text().split()), page)


def texas_terms(words, page):
    for code, (number, pdf, w, h, radius, angle, color, spots, diameter, gap) in TEXAS.items():
        if pdf != page:
            continue
        assert number in words and code in words
        assert str(w) in words.split() and str(h) in words.split() and str(radius) in words.split()
        prefix = (code[:-1] if code.endswith('V') else code)+' COLORS: '
        if spots:
            prefix += 'REFLECTORS - '+spots.upper()+' BACKGROUND - '
            assert str(diameter) in words.split() and ('.800' if gap == .8 else '.75') in words.split()
        else:
            prefix += 'SIGN PANEL - '
        assert prefix+color.upper() in words
        if code.endswith('V'):
            assert code[:-1]+'H' in words


def profile(w, h, radius, angle, color, spots, diameter, points):
    assert color in COLORS.values() and (not spots or spots in COLORS.values())
    assert bool(spots) == bool(diameter) == bool(points)
    return dict(inches=[w, h], radius=radius, rotation=angle, background=color, border=None,
                glyphs=[], font=None, legend=None, stripe=None, reflector=spots, diameter=diameter,
                centers=sorted([round(x, 6), round(y, 6)] for x, y in points))


def state(row):
    _, _, w, h, radius, angle, color, spots, diameter, clear = row
    step = diameter+clear
    points = []
    if spots and angle:
        # Three by three rotated grid, projected onto the two face axes.
        points = [(step*(i+j), step*(j-i)) for i in (-1,0,1) for j in (-1,0,1)]
    elif spots:
        assert 3*diameter+4*clear == h
        points = [(0, -h/2+clear+diameter/2+i*step) for i in range(3)]
    return profile(w,h,radius,angle,color,spots,diameter,points)


def federal(row):
    _, _, columns, color, spots = row
    a, *values, radius = map(float, columns.split())
    points = []
    diameter = 0
    angle = 45 if a == 18 else 0
    if angle:
        w = h = a
        if spots:
            diameter, gap = values
            pitch = diameter+gap
            for y, count in zip(range(-2,3), (1,2,3,2,1)):
                points.extend((x*pitch,y*pitch) for x in range(1-count, count, 2))
    else:
        w, h = a, values[0]
        if spots:
            _, gap, diameter, margin = values
            assert 2*margin+diameter == min(w,h)
            points = [(0,t) if w < h else (t,0) for t in (-diameter-gap,0,diameter+gap)]
    return profile(w,h,radius,angle,color,spots,diameter,points)


def compare(designs):
    """Resolve by the complete profile, then check the resulting crosswalk against both publications."""
    from marker_review import centers
    inventory = {}
    for key, design in designs.items():
        if key.startswith('OM3-'):
            continue
        w,h,r,a,c,*dots = design
        item = profile(w,h,r,a,COLORS[c],COLORS[dots[0]] if dots else None,
                       3 if dots else 0, centers(w) if dots else [])
        assert item not in inventory.values(), 'duplicate canonical trial'
        inventory[key] = item
    assert len(inventory) == 8
    compared = {}
    for code, row in TEXAS.items():
        tx = state(row)
        federal_rows = [key for key, spec in SHS.items() if federal(spec) == tx]
        trials = [key for key, spec in inventory.items() if spec == tx]
        assert trials == federal_rows == [code], (code, trials, federal_rows)
        info = dict(sheet=row[0], page=row[1], shs=SHS[code][0], appendix=SHS[code][1], nominal=tx,
                    approved=False, status='Native overlay pending')
        if row[2] == 6:
            other = code[:-1]+'H'
            rotated = dict(tx, inches=[12,6], centers=sorted([-y,x] for x,y in tx['centers']))
            assert rotated == federal(SHS[other])
            info['rotationReview'] = dict(code=other, inches=[12,6], turn=90,
                                          shs=SHS[other][0], appendix=SHS[other][1], approved=False)
        compared[trials[0]] = info
    # Reject mismatches even if a code is identical. One controlled change per test.
    original = compared['OM1-1']['nominal']
    for field, value in [('background','red'),('reflector','red'),('radius',1),
                         ('centers',original['centers'][1:]),('diameter',2.99),
                         ('rotation',0),('inches',[18,19]),('border',.01),
                         ('glyphs',['X']),('font','C'),('legend','X'),('stripe',4)]:
        assert dict(original, **{field:value}) not in inventory.values()
    changed = list(TEXAS['OM1-1'])
    changed[-1] = .801
    assert state(changed) not in inventory.values()
    digest = sha256(json.dumps(compared, sort_keys=True).encode()).hexdigest()
    print('MARKER_NOMINAL', len(compared), '2 rotated, 13 negative controls', digest, 'native review pending')
    return compared
