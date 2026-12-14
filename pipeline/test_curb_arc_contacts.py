"""Regression tests for the ramp contacts in the LA intersection export."""
import math
import unittest

from pipeline.asset_inventory.cli import run_pipeline
from pipeline.asset_inventory.normalize import _fit_ramp_contacts, _sample_curb_xy
from pipeline.asset_inventory.standardized_curb_ramps import PolylineCurbIndex
from pipeline.test_asset_inventory import build_realistic_la_intersection_bundle


def curb_entities(dxf):
    # Read the serialized DXF group pairs, independent of the template metadata.
    fields = dxf.splitlines()
    record = []
    for code, value in zip(fields[::2], fields[1::2]):
        if code == "0":
            if record and record[0] == ("0", "LWPOLYLINE") and ("8", "E-CURB") in record:
                xs = [float(v) for c, v in record if c == "10"]
                ys = [float(v) for c, v in record if c == "20"]
                yield dict(record), list(zip(xs, ys))
            record = []
        record.append((code, value))


class RampContactTests(unittest.TestCase):
    def setUp(self):
        self.result = run_pipeline(build_realistic_la_intersection_bundle())

    def test_dxf_contacts_reach_actual_arc_and_stay_connected(self):
        entities = list(curb_entities(self.result["dxf"]))
        (tags, (a, b)), = [(t, xy) for t, xy in entities if "42" in t]
        # Construct the center using the included angle and perpendicular bisector.
        angle = 4.0 * math.atan(float(tags["42"]))
        chord = math.dist(a, b)
        radius = chord / (2 * abs(math.sin(angle / 2)))
        h = chord / (2 * math.tan(angle / 2))
        center = ((a[0] + b[0])/2 - h*(b[1] - a[1])/chord,
                  (a[1] + b[1])/2 + h*(b[0] - a[0])/chord)
        lip, outline, left, right = [xy for t, xy in entities if t["62"] == "7"]
        self.assertEqual(len(lip), 5)
        self.assertEqual((lip[0], lip[-1]), (outline[0], outline[-1]))
        self.assertEqual((lip[1], lip[3]), (left[0], right[0]))
        self.assertAlmostEqual(math.dist(left[0],right[0]), 4, delta=.001)
        for pt in lip:
            self.assertLess(abs(math.dist(pt, center)-radius), .0005)
        self.assertLess(abs(math.dist(*left)-math.dist(*right)), .01)

    def test_coincident_curb_faces_do_not_authorize_an_adjustment(self):
        arc, = [a for a in self.result["assets"] if a["normalized"].get("curb_return_arc")]
        lookup = {}
        curve = _sample_curb_xy(arc, lookup)
        index = PolylineCurbIndex()
        index.add_polyline_xy(curve)
        mid = len(curve)//2
        lip = curve[mid-2:mid+3]
        (cx, cy), radius = next(iter(lookup.values()))
        normal = ((lip[2][0]-cx)/radius, (lip[2][1]-cy)/radius)
        self.assertIsNotNone(_fit_ramp_contacts([lip], normal, index, lookup))
        index.add_polyline_xy(curve)
        self.assertIsNone(_fit_ramp_contacts([lip], normal, index, lookup))
