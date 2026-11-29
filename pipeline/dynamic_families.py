"""Dynamic block families, plan revision 2 (data/reference/dynamic-plan.json, cad/dynamic-blocks.md).

  - A family whose master is a dynamic block from the LA plan drawings (-DYN) keeps the master as drawn;
    AutoCAD adds the other members as new visibility states (DYNBUILD.lsp, "extend").
  - Every other family is built new: its members as visibility states, a rotation grip at the base point.
  - Crosswalks and the green bike crossing are array blocks: a length grip repeats the bars or dashes and a
    width grip sets the crosswalk or lane width. Continental is the default crosswalk (2 ft bar, 3 ft gap).
  - Markings carry their condition by layer (proposed, existing, remove), so they get no condition states.

  python3 pipeline/dynamic_families.py      # write the build list (data/reference/dynamic-families.json)
  python3 pipeline/dynamic_source.py ...    # write DYNAMIC-SOURCE.dwg (needs ODA File Converter)
"""
import json
import re
import zipfile
from collections import OrderedDict
from pathlib import Path

OUT = Path('data/reference/dynamic-families.json')
PLAN = Path('data/reference/dynamic-plan.json')
MASTERS = Path('data/reference/dynamic-masters.json')   # visibility states and parameters read from each -DYN master (LibreDWG)
PACKAGE = Path('public/downloads/cad-tools/DYNBUILD.zip')
LISP = Path('public/downloads/cad-tools/DYNBUILD.lsp')
# Array blocks: drawn by dynamic_source.py from these dimensions (Caltrans Std. Plan A24F; the LA
# plan crossing dash). Elements are (x0, y0, x1, y1) in feet. 'unit' repeats along the length grip at
# 'spacing'; 'lines' run the full length and stretch with it; 'width' adds a width grip.
ARRAYS = [
    dict(name='CROSSWALK CONTINENTAL', description='Continental crosswalk, 2 ft bars with 3 ft gaps (5 ft on center), first bar one gap from the curb; 10 ft wide',
         axis='x', length=40.0, unit=[(3, 0, 5, 10)], spacing=5.0, width=10.0),
    dict(name='CROSSWALK LADDER', description='Ladder crosswalk, 1 ft lines and bars (Caltrans A24F)',
         axis='x', length=40.0, lines=[(0, 0, None, 1), (0, 7, None, 8)], unit=[(1, 1, 2, 7)], spacing=2.0, width=8.0),
    dict(name='CROSSWALK STANDARD', description='Standard crosswalk, two 1 ft lines 6 ft apart (Caltrans A24F)',
         axis='x', length=40.0, lines=[(0, 0, None, 1), (0, 7, None, 8)], width=8.0),
    dict(name='CROSSWALK TRIPLE FOUR', description='Triple four crosswalk, 2 x 4 ft blocks (Caltrans A24F)',
         axis='x', length=40.0, unit=[(2, 0, 4, 4), (2, 8, 4, 12)], spacing=4.0),
    dict(name='BIKE XING GREEN', description='Green bike crossing: 2 ft dash every 8 ft with the bike lane line on each edge; width grip 5 to 8 ft',
         axis='y', length=48.0, width=5.0, unit=[(0, 0, None, 2)], spacing=8.0, green=True, edges=True),
]
CROSSWALK_PLACE = ('Base at the curb corner on the near crosswalk edge; drag the length grip to the far curb. '
                   'Bars start one gap from the curb')
XING_PLACE = ('Base at the upstream corner on the bike lane line, where the crossing begins; the width grip sets '
              'the lane width, the length grip runs across the intersection. The first dash starts at the line')


def slug(text):
    return re.sub(r'[^A-Z0-9]+', '-', text.upper()).strip('-')


def block_name(text):
    """'Loop detector, single' -> 'LOOP DETECTOR SINGLE': a plain block name."""
    text = re.sub(r'\([^)]*\)', '', text)
    return re.sub(r'[^A-Z0-9]+', ' ', text.upper()).strip()


def dwg_files():
    return {p.stem: p.relative_to('public/downloads').as_posix() for p in Path('public/downloads').glob('*/cad/*.dwg')}


def units_of(code):
    # Caltrans electrical cells (ES-1A to ES-1C) are drawn at plotted size in inches; everything else in feet
    return 'in' if code.startswith('CT-ES') else 'ft'


def array_family(a, default=False):
    desc = a['description']
    green = a.get('green')
    return dict(name=a['name'], route='markings/cad', label=desc, description=desc, kind='array', units='ft',
                flip_x=None, radius=2.0, conditions=['PROPOSED'], placement=XING_PLACE if green else CROSSWALK_PLACE,
                axis=a['axis'], length=a['length'], width=a.get('width'), default=default,
                states=[dict(state=a['name'], **{k: a[k] for k in ('unit', 'lines', 'spacing', 'green', 'edges', 'width')
                                                 if k in a})])


def families():
    """Dynamic block plan revision 2 (data/reference/dynamic-plan.json) as build records.

    A family whose master is already a dynamic block (-DYN, from the LA plan drawings) is extended: AutoCAD
    opens the master as drawn and adds the members as new visibility states. Any other family is built new,
    master first. Crosswalks and the green bike crossing are array blocks, one per pattern, because one
    array action holds one spacing."""
    plan = json.loads(PLAN.read_text())
    masters = json.loads(MASTERS.read_text())
    files = dwg_files()
    out, seen = [], set()
    for f in plan['families']:
        if f['id'] == 'CROSSWALK':
            out += [array_family(a, a['name'] == 'CROSSWALK CONTINENTAL') for a in ARRAYS if a['name'].startswith('CROSSWALK')]
            members = [m for m in f['members'] if m['block'] == 'CT-A24F-DIAGONAL']
            f = dict(f, master='CT-A24F-DIAGONAL', members=members, name='Crosswalk diagonal', actions=['Rotation'])
        elif f['id'] == 'BIKE-XING':
            out.append(array_family(next(a for a in ARRAYS if a['name'] == 'BIKE XING GREEN'), True))
            continue
        master = f['master']
        extend = master in masters
        unit = units_of(master)
        states = []
        for m in f['members']:
            if extend and (m['block'] == master or m['state'] in masters[master]['states']):
                continue      # the master already draws this state
            code = m['block']
            scale = 20.0 if unit == 'ft' and units_of(code) == 'in' else 1.0   # plotted inches at 1 in = 20 ft
            states.append(dict(state=m['state'], code=code, file=files[code], scale=scale))
        if not extend:
            states.sort(key=lambda st: st['code'] != master)
        name = block_name(f['name'])
        if name in seen:
            name = block_name(f['name'].replace('(', ' ').replace(')', ' '))
        seen.add(name)
        desc = f['name'] + '. ' + '; '.join(f['actions'])
        out.append(dict(name=name, id=f['id'], route=f['library'].lower() + '/cad' if f['library'] != 'Survey' else 'signals/cad',
                        label=f['name'], description=desc[:250], kind='vis', units=unit, flip_x=None,
                        radius=2.0 if unit == 'ft' else 0.15, conditions=None, placement=f.get('base'),
                        master=master if extend else None, master_file=files[master] if extend else None,
                        master_states=masters.get(master, {}).get('states', []),
                        master_params=masters.get(master, {}).get('params', []),
                        default=f.get('default'), states=states))
    for f in out:
        for s in f['states']:
            s['block'] = f['name'] + '$' + slug(s['state'] + '-' + s.get('code', ''))
    return out


MAP = Path('public/downloads/cad-tools/DYNAMIC-FAMILY-MAP.csv')


def swap_rows(fams):
    """Static block -> dynamic block, state, flip, scale: what DYNSWAP replaces in a drawing."""
    plan = json.loads(PLAN.read_text())
    masters = json.loads(MASTERS.read_text())
    by_id = {f.get('id'): f for f in fams if f.get('id')}
    rows = []
    for pf in plan['families']:
        for m in pf['members']:
            code = m['block']
            if pf['id'] in ('CROSSWALK', 'BIKE-XING'):
                name = next((f['name'] for f in fams if f['kind'] == 'array' and code.endswith(f['name'].split()[-1])), None)
                if pf['id'] == 'BIKE-XING':
                    name = 'BIKE XING GREEN'
                if code == 'CT-A24F-DIAGONAL':
                    name = 'CROSSWALK DIAGONAL'
                if code == 'CT-A24F-BASIC':
                    name = 'CROSSWALK STANDARD'
                rows.append((code, name, '', 0, 1.0))
                continue
            f = by_id[pf['id']]
            state = '' if code == f.get('master') else m['state']
            flip = int(state.endswith('L/R') and bool(re.search(r'-R$|-MIRROR$', code)))
            scale = next((st.get('scale', 1.0) for st in f['states'] if st['code'] == code), 1.0)
            rows.append((code, f['name'], state, flip, scale))
    for r in plan['retired']:
        rows.append((r['block'], 'line type ' + r['replaced_by'], '', 0, 1.0))
    return rows


def write():
    fams = families()
    import csv, io
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator='\n')
    w.writerow(['block', 'dynamic_block', 'state', 'flip', 'scale'])
    w.writerows(swap_rows(fams))
    MAP.write_text(buf.getvalue())
    OUT.write_text(json.dumps(dict(
        note='Each family: one visibility state per variant (and per condition: proposed, existing, remove), a rotation '
             'about the shared base point; array families add a length grip. Lane arrows also flip about the lane center. '
             'Text, symbols and signs never flip, because a flip mirrors them.',
        families=fams), indent=1) + '\n')
    return fams


SOURCE = Path('public/downloads/cad-tools/DYNAMIC-SOURCE.dwg')
README = """Dynamic blocks (v6, plan revision 2)

Build the library (once):
1. Unzip everything into one folder (keep the masters folder beside the drawing).
2. Open DYNAMIC-SOURCE.dwg in AutoCAD 2018 or later. APPLOAD DYNBUILD.lsp.
3. Run DYNTEST (four sample families) or DYNBUILD (every family).
4. DYNBUILD.log beside the drawing has a PASS or FAIL line per family.
5. Save as DYNAMIC-LIBRARY.dwg and send it back with the log.

Swap a plan drawing:
1. APPLOAD DYNBUILD.lsp in the plan drawing.
2. Run DYNSWAP and pick DYNAMIC-LIBRARY.dwg once. Static blocks listed in DYNAMIC-FAMILY-MAP.csv
   become the dynamic block at the same point, rotation, scale and layer, in the matching state.
3. DYNSWAP.log lists anything not replaced. UNDO reverses the swap.
"""


def package(root=None):
    """Zip the source drawing, the masters it extends, the routine, the family map and the steps."""
    fams = json.loads(OUT.read_text())['families']
    masters = sorted({f['master_file'] for f in fams if f.get('master') and f['states']})
    with zipfile.ZipFile(PACKAGE, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(SOURCE, SOURCE.name)
        z.write(LISP, LISP.name)
        z.write(MAP, MAP.name)
        for m in masters:
            z.write(Path('public/downloads') / m, 'masters/' + m.split('/')[-1])
        z.writestr('README.txt', README.replace('\n', '\r\n'))
    return len(fams)


if __name__ == '__main__':
    fams = write()
    print(len(fams), 'families,', sum(len(f['states']) for f in fams), 'states')
