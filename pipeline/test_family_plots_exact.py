"""Check the dynamic-block preview plots drawn from the DWGs' true curves.

    python pipeline/test_family_plots_exact.py

Standard library only. Each rebuilt family must be version 2, match its DWG
digest and states, carry no legacy control-point outlines or approximate text,
and draw known circles as circles.
"""
import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLOTS = ROOT / 'public/js/family-plots'
families = {r['name']: r for r in json.loads((ROOT / 'public/js/block-families.json').read_text())}
rebuilt = sorted(p.stem for p in (ROOT / 'public/blocklab/dwg/previews').glob('*.json'))
assert len(rebuilt) == 32, len(rebuilt)


def load(name):
    return json.loads(gzip.decompress((PLOTS / (name + '.json.gz')).read_bytes()))


def ring_points(ring, steps=16):
    """Points along a ring of [x, y] and [x1, y1, x2, y2, x, y] items."""
    out, last = [], None
    for item in ring:
        if len(item) == 6 and last is not None:
            for k in range(1, steps + 1):
                t = k / steps
                u = 1 - t
                out.append((u ** 3 * last[0] + 3 * u * u * t * item[0] + 3 * u * t * t * item[2] + t ** 3 * item[4],
                            u ** 3 * last[1] + 3 * u * u * t * item[1] + 3 * u * t * t * item[3] + t ** 3 * item[5]))
            last = item[4:6]
        else:
            assert len(item) == 2, item
            last = item
            out.append(tuple(item))
    return out


curves = 0
for name in rebuilt:
    data = load(name)
    row = families[name]
    assert data.get('version') == 2, name
    assert data['sha'] == row['sha'], name
    assert data['states'] == (row['states'] or ['Default']), name
    assert len(data['plots']) == len(data['states']) and all(data['plots']), name
    for state, items in zip(data['states'], data['plots']):
        for e in items:
            assert e['type'] != 'TEXT', (name, state, 'text not converted to outlines')
            if e['type'] == 'HATCH':
                assert 'boundary' not in e and 'holes' not in e, (name, state, 'legacy hatch outline')
                assert e.get('pattern') == 'NONE' or e['rings'], (name, state)
                rings = e['rings']
            elif e['type'] == 'LWPOLYLINE':
                rings = [e['points']]
            else:
                continue
            for ring in rings:
                assert len(ring[0]) == 2 and len(ring) >= 2, (name, state)
                for item in ring:
                    assert len(item) in (2, 6) and all(math.isfinite(v) for v in item), (name, state)
                    curves += len(item) == 6

# The reported W10-1 railroad crossing: its 36 in face must be a true circle.
data = load('DYNBLK-SIGN-W5-W10')
items = data['plots'][data['states'].index('W10-1')]
best = None
for e in items:
    for ring in e.get('rings', []):
        pts = ring_points(ring)
        cx = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2
        cy = (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
        radii = [math.hypot(x - cx, y - cy) for x, y in pts]
        # The face outline: the ring whose nearest point is still far from its center.
        if min(radii) > 1.3 and (best is None or max(radii) > best[1]):
            best = (min(radii), max(radii))
assert best and best[1] - best[0] < 0.012 and abs(best[1] - 1.5) < 0.012, best

# R1-1 stop sign letters and R3-1 circle are curves, not control polygons.
for family, state in [('DYNBLK-SIGN-R1-R2', 'R1-1'), ('DYNBLK-SIGN-R3', 'R3-1')]:
    data = load(family)
    plot = data['plots'][data['states'].index(state)]
    assert any(len(item) == 6 for e in plot for r in e.get('rings', []) for item in r), (family, state)

print('PASS family plots: %d families, version 2, DWG digests and states match, %d Bezier segments, '
      'no legacy outlines or approximate text, W10-1 face is a circle of radius %.3f to %.3f ft.'
      % (len(rebuilt), curves, best[0], best[1]))
