"""Small regression checks for sourced traffic arrows and annotation separation.

Run with ``python pipeline/test_mutcd_arrows.py``. No artwork is written.
Approved contour hashes are pinned here so a fresh checkout needs no generated
assets. When available, the original filled SVG contour is also checked.
"""
from __future__ import annotations

import ast
import hashlib
import json
import math
import re
from types import SimpleNamespace
import unittest
from unittest import mock
import xml.etree.ElementTree as ET

from PIL import Image, ImageFont

if __package__:
    from . import dimensioned_common as common
    from .mutcd_arrows import ROOT, SOURCE, arrow_points, draw_arrow, straight_arrow, symbols
else:
    import dimensioned_common as common
    from mutcd_arrows import ROOT, SOURCE, arrow_points, draw_arrow, straight_arrow, symbols


# Visually verified against CA MUTCD 2026 Figure 3B-21(CA), Sheets 1 and 2 of 9.
# A new or revised approved symbol requires source review and an explicit update
# to these independent pins; catalog edits alone cannot approve new geometry.
# Points use compact JSON numeric pairs; contour hashes use original SVG path d.
APPROVED = {
    'through': {
        'id': 'CT-A24A-TYPE-I-10FT',
        'contour': 'adcbd56998ff01dffdd3366cee63eae4e28e48b265fbcfde391603c5df9416af',
        'points': 'cdc6173b899adb4a2cc242b8230d96cc44c7460e1cf3bad15f993615b05cf196',
    },
    'left': {
        'id': 'CT-A24A-TYPE-IV-L',
        'contour': '7ba3f8ed1ddff820057a70c970e50e5764f032a97081b19e6acae34743f5b7e3',
        'points': '9401872caac61cc0b4767bfc051bd7f0ffe26c9ca3fa311bd6f64adb7f5a0326',
    },
    'through-left': {
        'id': 'CT-A24A-TYPE-VII-L',
        'contour': '847959848fba75fcd084583b4055e2e133b687e2dca46d3132b2803757671410',
        'points': '446607bad405fb2802d6b7f162da2af0e8763b886b6feebe253614d8814419d3',
    },
}


def filled_source_path(path):
    """Find the fill, never the export's expanded preview outline."""
    tree = ET.parse(path)
    ns = {'svg': 'http://www.w3.org/2000/svg'}
    css = ''.join(e.text or '' for e in tree.findall('.//svg:style', ns))
    filled_classes = set()
    for name, rules in re.findall(r'\.([\w-]+)\s*\{([^}]+)\}', css):
        properties = dict(re.findall(r'([\w-]+)\s*:\s*([^;]+)', rules))
        if properties.get('fill', '').strip().lower() in {'#000000', '#000', 'black'} and properties.get('stroke', '').strip() == 'none':
            filled_classes.add(name)
    paths = [e.attrib['d'] for e in tree.findall('.//svg:path', ns)
             if set(e.attrib.get('class', '').split()) & filled_classes]
    if len(paths) != 1:
        raise AssertionError(f'Expected one unexpanded filled source contour in {path}')
    return paths[0]


def source_vertices(path_data):
    """Read the tessellated M/L source paths; unsupported curves require review."""
    tokens = re.findall(r'[A-Za-z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?', path_data)
    points = []
    cursor = (0.0, 0.0)
    command = None
    index = 0
    while index < len(tokens):
        if tokens[index].isalpha():
            command = tokens[index]
            index += 1
            if command not in {'M', 'm', 'L', 'l', 'Z', 'z'}:
                raise AssertionError('Source path command needs explicit review: ' + command)
            if command in {'Z', 'z'}:
                continue
        if command not in {'M', 'm', 'L', 'l'} or index + 1 >= len(tokens):
            raise AssertionError('Invalid source path coordinate pair')
        x, y = float(tokens[index]), float(tokens[index + 1])
        index += 2
        if command.islower():
            x, y = cursor[0] + x, cursor[1] + y
        cursor = (x, y)
        points.append([x, y])
        if command == 'M':
            command = 'L'
        elif command == 'm':
            command = 'l'
    if points[-1] == points[0]:
        points.pop()
    return points


def area(points):
    return sum(a[0] * b[1] - b[0] * a[1]
               for a, b in zip(points, points[1:] + points[:1])) / 2


def blank_canvas():
    return SimpleNamespace(im=Image.new('RGB', (800, 800), '#FFFFFF'), svg=[])


class MUTCDArrowTests(unittest.TestCase):
    def test_catalog_is_exact_filled_source_geometry(self):
        catalog = json.loads(SOURCE.read_text())
        self.assertEqual(set(catalog['symbols']), set(APPROVED), 'Catalog additions need an explicit source review')
        for kind, source in catalog['symbols'].items():
            with self.subTest(kind=kind):
                approved = APPROVED[kind]
                self.assertEqual(source['id'], approved['id'])
                self.assertEqual(source['source_contour_sha256'], approved['contour'])
                normalized_points = json.dumps(source['points'], separators=(',', ':')).encode()
                self.assertEqual(hashlib.sha256(normalized_points).hexdigest(), approved['points'])
                path = ROOT / source['source_svg']
                if path.is_file():
                    self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), source['source_sha256'])
                    contour = filled_source_path(path)
                    self.assertEqual(hashlib.sha256(contour.encode()).hexdigest(), approved['contour'])
                    self.assertEqual(source_vertices(contour), source['points'])
                points = source['points']
                self.assertEqual([min(p[0] for p in points), min(p[1] for p in points),
                                  max(p[0] for p in points), max(p[1] for p in points)], source['source_bounds'])
                for field in ('standard', 'figure', 'official_url', 'verification', 'verified'):
                    self.assertTrue(source[field], field)
                self.assertTrue(source['official_url'].startswith('https://dot.ca.gov/'))

    def test_uniform_scaling_preserves_all_distances_and_area(self):
        for kind in ('through', 'left', 'right', 'through-left', 'through-right'):
            for length in (49, 120, 180):
                for heading in (0, 37, 90, 180, 270):
                    with self.subTest(kind=kind, length=length, heading=heading):
                        transformed, source = arrow_points(331, 279, kind=kind, length=length, heading=heading)
                        original = source['points']
                        scale = length / (source['source_bounds'][3] - source['source_bounds'][1])
                        self.assertEqual(len(transformed), len(original))
                        for i in range(len(original)):
                            for j in range(i):
                                self.assertAlmostEqual(math.dist(transformed[i], transformed[j]),
                                                       math.dist(original[i], original[j]) * scale, places=7)
                        mirror = -1 if kind in ('right', 'through-right') else 1
                        self.assertAlmostEqual(area(transformed), area(original) * scale * scale * mirror, places=6)

    def test_left_and_right_are_relative_to_approaching_driver(self):
        for base_kind in ('left', 'through-left'):
            source = symbols()[base_kind]
            original = source['points']
            tip_index = min(range(len(original)), key=lambda i: original[i][0])
            tail_indices = [i for i, p in enumerate(original) if p[1] == source['source_bounds'][3]]
            for heading in (0, 90, 180, 270):
                for kind, side in ((base_kind, 1), (base_kind.replace('left', 'right'), -1)):
                    with self.subTest(kind=kind, heading=heading):
                        points, _ = arrow_points(0, 0, kind=kind, length=120, heading=heading)
                        tail = tuple(sum(points[i][axis] for i in tail_indices) / len(tail_indices) for axis in (0, 1))
                        offset = (points[tip_index][0] - tail[0], points[tip_index][1] - tail[1])
                        angle = math.radians(heading)
                        driver_left = (-math.cos(angle), -math.sin(angle))
                        forward = (math.sin(angle), -math.cos(angle))
                        self.assertGreater(side * sum(a*b for a, b in zip(offset, driver_left)), 0)
                        self.assertGreater(sum(a*b for a, b in zip(offset, forward)), 0)

    def test_straight_cue_orientation_center_and_length_cap(self):
        for b, expected_heading in (((300, 50), 0), ((550, 300), 90),
                                    ((300, 550), 180), ((50, 300), 270)):
            with self.subTest(destination=b):
                canvas = blank_canvas()
                straight_arrow(canvas, (300, 300), b)
                arrow = canvas.traffic_arrows[0]
                self.assertEqual(arrow['center'], [(300+b[0])/2, (300+b[1])/2])
                self.assertEqual(arrow['length'], 180)
                self.assertAlmostEqual(arrow['heading'], expected_heading)
                self.assertEqual(arrow['kind'], 'through')
        short = blank_canvas()
        straight_arrow(short, (300, 300), (300, 251))
        self.assertEqual(short.traffic_arrows[0]['length'], 49)
        explicit = blank_canvas()
        straight_arrow(explicit, (300, 300), (300, 50), max_length=100)
        self.assertEqual(explicit.traffic_arrows[0]['length'], 100)

    def test_rendered_polygon_keeps_source_provenance(self):
        for kind in ('through', 'left', 'right', 'through-left', 'through-right'):
            with self.subTest(kind=kind):
                canvas = blank_canvas()
                draw_arrow(canvas, 300, 300, kind=kind, length=120, heading=90)
                self.assertEqual(len(canvas.svg), 1)
                polygon = ET.fromstring(canvas.svg[0])
                self.assertEqual(polygon.tag, 'polygon')
                points, source = arrow_points(300, 300, kind=kind, length=120, heading=90)
                rendered = [[float(n) for n in pair.split(',')] for pair in polygon.attrib['points'].split()]
                self.assertEqual(len(rendered), len(points))
                for actual, expected in zip(rendered, points):
                    for a, b in zip(actual, expected):
                        self.assertAlmostEqual(a, b, places=5)
                self.assertEqual(polygon.attrib['data-mutcd-arrow'], source['id'])
                self.assertEqual(canvas.traffic_arrows[0]['source_contour_sha256'], source['source_contour_sha256'])

    def test_unsupported_shapes_and_invalid_lengths_fail_closed(self):
        for kind in ('u-turn', 'custom', 'curved', ''):
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                arrow_points(0, 0, kind=kind)
        for length in (0, -1, float('nan'), float('inf')):
            with self.subTest(length=length), self.assertRaises(ValueError):
                arrow_points(0, 0, length=length)
        with self.assertRaises(ValueError):
            straight_arrow(blank_canvas(), (300, 300), (300, 300))

    def test_generic_arrow_requires_technical_purpose(self):
        # The gate needs no production font bundle; keep this test runnable in a
        # fresh checkout before the generated illustration sources are restored.
        font_patch = mock.patch.object(common, 'font', return_value=ImageFont.load_default())
        font_patch.start()
        self.addCleanup(font_patch.stop)
        canvas = common.Canvas('Annotation gate regression check')
        for purpose in (None, 'traffic', 'turn', 'lane-use', ''):
            before = len(canvas.svg)
            with self.subTest(purpose=purpose), self.assertRaises(ValueError):
                canvas.arrow((100, 300), (200, 300), purpose=purpose)
            self.assertEqual(len(canvas.svg), before, 'Rejected arrow must not leave a partial drawing')
        for purpose in ('dimension', 'leader', 'drainage', 'measurement'):
            canvas.arrow((100, 300), (200, 300), purpose=purpose)
        canvas.dim_h(100, 200, 400, '10 ft', ref_y=450)
        canvas.dim_v(500, 600, 300, '5 ft', ref_x=250)
        self.assertEqual(len(canvas.dimensions), 2)
        self.assertFalse(getattr(canvas, 'traffic_arrows', []))

    def test_active_canvas_calls_declare_technical_purpose(self):
        failures = []
        for path in (ROOT / 'pipeline').glob('dimensioned*.py'):
            tree = ast.parse(path.read_text())
            for node in ast.walk(tree):
                if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute) or node.func.attr != 'arrow':
                    continue
                purpose = next((keyword.value for keyword in node.keywords if keyword.arg == 'purpose'), None)
                if not isinstance(purpose, ast.Constant) or purpose.value not in {'dimension', 'leader', 'drainage', 'measurement'}:
                    failures.append(f'{path.name}:{node.lineno}')
        self.assertEqual(failures, [], 'Generic arrow call must declare its technical purpose; traffic symbols use mutcd_arrows')


if __name__ == '__main__':
    unittest.main(verbosity=2)
