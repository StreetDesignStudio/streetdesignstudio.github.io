"""The base map checker passes a clean approach and finds every planted fault in a bad one."""
import math
import sys
import tempfile
from pathlib import Path

import ezdxf

sys.path.insert(0, str(Path(__file__).parent))
import basemap_check  # noqa: E402

LAYERS = {spec['layer']: spec['color'] for spec in __import__('json').loads(
    (Path(__file__).resolve().parent.parent / 'data/reference/basemap/layer-map.json').read_text())['types'].values()}


def drawing():
    doc = ezdxf.new('R2000', setup=False)
    doc.appids.add(basemap_check.APP)
    for name, color in LAYERS.items():
        layer = doc.layers.add(name, color=color)
        if name.startswith('NOPLOT'):
            layer.dxf.plot = 0
    arrow = doc.blocks.new('ARROW-THRU')
    arrow.add_lwpolyline([(-0.5, 0), (0.5, 0), (0.5, 6), (1.5, 6), (0, 9), (-1.5, 6), (-0.5, 6)], close=True)
    rpm = doc.blocks.new('RPM-TYPE-D')
    rpm.add_lwpolyline([(-0.2, -0.2), (0.2, -0.2), (0.2, 0.2), (-0.2, 0.2)], close=True)
    return doc


def tag(e, confidence='H', source='as-built 2019'):
    e.set_xdata(basemap_check.APP, [(1000, f'source={source}'), (1000, f'confidence={confidence}')])
    return e


def approach(msp):
    """A northbound/southbound street: curbs at x=0 and x=44 ft turning into a cross street at y=200 with
    25 ft tangent returns, double yellow at x=22, lane lines at x=11 and x=33, stop bar, crosswalk, arrows."""
    r = 25.0
    bulge = math.tan(math.radians(90) / 4)
    # west curb: north along x=0, then a tangent 25 ft return turning west into the cross street
    tag(msp.add_lwpolyline([(0, 0, 0), (0, 175, bulge), (-25, 200, 0), (-120, 200, 0)], format='xyb',
                           dxfattribs={'layer': 'E-CURB'}))
    tag(msp.add_lwpolyline([(44, 0, 0), (44, 175, -bulge), (69, 200, 0), (160, 200, 0)], format='xyb',
                           dxfattribs={'layer': 'E-CURB'}))
    # crosswalk lines across the approach (15 ft wide crosswalk, lines at y=180 and y=195)
    def curb_x(y, west):                        # where a line at y meets the curb return
        off = r - math.sqrt(r * r - (y - 175) ** 2) if y > 175 else 0
        return -off if west else 44 + off
    tag(msp.add_lwpolyline([(curb_x(180, True), 180), (curb_x(180, False), 180)], dxfattribs={'layer': 'E-PMARK-XWLK'}))
    tag(msp.add_lwpolyline([(curb_x(195, True), 195), (curb_x(195, False), 195)], dxfattribs={'layer': 'E-PMARK-XWLK'}))
    # stop bar 4 ft before the crosswalk, from the double yellow to the curb
    tag(msp.add_lwpolyline([(22.17, 176), (curb_x(176, False), 176)], dxfattribs={'layer': 'E-PMARK-STOP'}))
    # double yellow (two lines 0.33 ft apart), lane lines, all ending on the stop bar or the crosswalk line
    tag(msp.add_lwpolyline([(21.83, 0), (21.83, 180)], dxfattribs={'layer': 'E-STRP-CNTR'}))
    tag(msp.add_lwpolyline([(22.17, 0), (22.17, 176)], dxfattribs={'layer': 'E-STRP-CNTR'}))
    tag(msp.add_lwpolyline([(11, 0), (11, 180)], dxfattribs={'layer': 'E-STRP-LANE'}))
    tag(msp.add_lwpolyline([(33, 0), (33, 176)], dxfattribs={'layer': 'E-STRP-LANE'}))
    # northbound through arrows centered in both lanes; southbound arrow pointing south
    tag(msp.add_blockref('ARROW-THRU', (27.5, 140), dxfattribs={'layer': 'E-PMARK', 'rotation': 0}))
    tag(msp.add_blockref('ARROW-THRU', (38.5, 140), dxfattribs={'layer': 'E-PMARK', 'rotation': 0}))
    tag(msp.add_blockref('ARROW-THRU', (5.5, 60), dxfattribs={'layer': 'E-PMARK', 'rotation': 180}))
    # a lane center guide on the no-plot layer
    msp.add_lwpolyline([(27.5, 0), (27.5, 176)], dxfattribs={'layer': 'NOPLOT'})


def run(doc):
    path = Path(tempfile.mkdtemp()) / 'basemap.dxf'
    doc.saveas(path)
    return basemap_check.check(path)


good = drawing()
approach(good.modelspace())
report = run(good)
# the untagged guide is the only Q1 finding allowed in the clean drawing
problems = [f for f in report['findings'] if not (f['rule'] == 'Q1' and f['layer'] == 'NOPLOT')]
assert not problems, problems

bad = drawing()
msp = bad.modelspace()
approach(msp)
tag(msp.add_line((0, 0), (10, 0), dxfattribs={'layer': 'E-STRP-LANE'}))                                 # G1
tag(msp.add_lwpolyline([(-3, 0), (-3, 100), (-6, 160)], dxfattribs={'layer': 'E-CURB'}))              # G3
tag(msp.add_lwpolyline([(16.5, 0), (16.5, 60), (16.6, 120)], dxfattribs={'layer': 'E-STRP-EDGE'}))      # G4
tag(msp.add_lwpolyline([(30, 10), (14, 60)], dxfattribs={'layer': 'E-STRP-LANE'}))                      # M4
tag(msp.add_blockref('ARROW-THRU', (29.0, 100), dxfattribs={'layer': 'E-PMARK'}))                  # M7
tag(msp.add_lwpolyline([(0, 120), (11, 123)], dxfattribs={'layer': 'E-PMARK-STOP'}))                     # I1
e = tag(msp.add_lwpolyline([(40, 0), (40, 50)], dxfattribs={'layer': 'E-STRP-EDGE'}))
e.dxf.elevation = 5                                                                                     # G2
msp.add_lwpolyline([(1, 1), (2, 2)], dxfattribs={'layer': '0'})                                         # L2, Q1
tag(msp.add_lwpolyline([(42, 0), (42, 50)], dxfattribs={'layer': 'E-STRP-EDGE'}), confidence='L')      # Q2
tag(msp.add_blockref('RPM-TYPE-D', (22, 50), dxfattribs={'layer': 'E-PMARK'}))                      # M2
tag(msp.add_lwpolyline([(11, 0), (11, 180)], dxfattribs={'layer': 'E-STRP-LANE'}))                     # G5
tag(msp.add_lwpolyline([(37.7, 10), (37.7, 175.7)], dxfattribs={'layer': 'E-STRP-BIKE'}))               # G6, G7
tag(msp.add_lwpolyline([(30, 170), (30, 200)], dxfattribs={'layer': 'E-STRP-LANE'}))                    # I4
report = run(bad)
rules = {f['rule'] for f in report['findings']}
expected = {'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'M2', 'M4', 'M7', 'I1', 'I4', 'L2', 'Q1', 'Q2'}
missing = expected - rules
assert not missing, (missing, report['findings'])
assert report['halts'] > 0
print(f"Base map checker: clean approach passes; {len(expected)} planted faults found "
      f"({report['halts']} HALT, {report['flags']} FLAG).")
