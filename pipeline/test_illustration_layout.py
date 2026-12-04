"""Regressions for physical facility ordering and sourced pavement markings.

No generated image bundles are required. Source contours, widths and actual
draw calls are checked from the same methods used by all SDS figure generators.
"""
import unittest
from unittest.mock import patch
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from illustrations_plans import Plan


class LayoutAndMarkingTests(unittest.TestCase):
    def test_topic_routing_accepts_named_and_structured_figure_recipes(self):
        from studio_illustrations import family_key, home_topic, recipe_metadata

        row = {'title': 'Lane width: stripe centers and clear pavement differ',
               'keywords': ['lane width', 'measurement'],
               'topics': ['striping-intersections'],
               'recipe': 'orthographic-measurement-detail'}
        self.assertEqual(family_key(row), 'lane width')
        self.assertEqual(home_topic(row), 'striping-intersections')
        self.assertEqual(family_key({**row, 'recipe': {'family': 'plan-boarding-island'}}),
                         'boarding island')
        self.assertEqual(family_key({**row, 'family_label': 'Roadway width'}), 'roadway width')
        geometry = [{'kind': 'pavement_arrow'}]
        self.assertEqual(recipe_metadata({'recipe': {'geometry': geometry}})['geometry'], geometry)
        self.assertEqual(recipe_metadata(row), {})
        with self.assertRaises(ValueError):
            recipe_metadata({'id': 'malformed', 'recipe': []})

    def plan(self):
        p=Plan({'id':'test-source-geometry'})
        p.frontage=lambda *a,**kw:None
        p.bicycle=lambda *a,**kw:None
        return p

    def test_back_in_parking_order_and_dimensions(self):
        p=self.plan()
        p.street(1,11,parking=11,bike=6,bike_before_parking=True,trees=False)
        entry=p.geometry[0]
        self.assertEqual(entry['facility_order'],'travel-bike-parking')
        self.assertEqual(entry['lane_width_ft'],11)
        self.assertEqual(entry['bike_ft'],6)
        self.assertEqual(entry['parking_ft'],11)
        self.assertEqual(entry['curb_to_curb_ft'],56)
        self.assertAlmostEqual(p.half,28)
        with patch.object(p,'car') as car:
            p.parked(side=1,count=1)
            self.assertEqual(car.call_args.args[1], 22.5)

    def test_invalid_inner_lane_fail_closed(self):
        for kw in (dict(parking=11,bike=0),dict(parking=0,bike=6),dict(parking=11,bike=6,buffer=2)):
            p=self.plan()
            with self.subTest(case=kw), self.assertRaises(ValueError):
                p.street(1,11,trees=False,bike_before_parking=True,**kw)
            self.assertEqual(p.geometry,[])

    def test_existing_default_facility_order_is_unchanged(self):
        p=self.plan()
        p.street(1,11,parking=8,bike=6,buffer=3,trees=False)
        self.assertEqual(p.geometry[0]['facility_order'],'travel-parking-buffer-bike')
        self.assertEqual(p.geometry[0]['curb_to_curb_ft'],56)

    def test_all_traffic_arrows_use_approved_contours(self):
        from mutcd_arrows import symbols
        keys={'straight':'through','left':'left','right':'right',
              'both-left':'through-left','both-right':'through-right'}
        for original,approved in keys.items():
            for direction in (-1,1):
                p=self.plan()
                with self.subTest(kind=original,direction=direction):
                    p.mark(original,0,0,direction,8)
                    item=p.geometry[-1]
                    self.assertEqual(item['kind'],'pavement_arrow')
                    self.assertEqual(item['symbol'],
                                     symbols()[approved.replace('right','left')]['id']
                                     if approved in ('right','through-right') else symbols()[approved]['id'])
                    self.assertEqual(item['source_contour_sha256'],
                                     symbols()[approved.replace('right','left') if approved in ('right','through-right') else approved]['source_contour_sha256'])
                    self.assertEqual(item['geometry_transform'],
                                     'uniform scale, rotation, optional mirror')

    def test_reject_unknown_turn_shapes_without_drawing(self):
        p=self.plan()
        with self.assertRaises(ValueError):
            p.mark('freestyle-turn',0,0)
        self.assertEqual(p.geometry,[])


    def test_figure_notes_are_readable_text_not_pixels(self):
        from studio_illustrations import figure_readable_notes
        example={'dimension_rules':[{'label':'6 ft bike lane','status':'guidance'},
                                    {'label':'11 ft adjacent lane','status':'illustrative'}]}
        markup=figure_readable_notes(example)
        self.assertIn('6 ft bike lane',markup)
        self.assertIn('(guidance)',markup)
        self.assertIn('11 ft adjacent lane',markup)
        self.assertIn('studio-figure-readable',markup)
        annotations={'annotations':[{'number':1,'title':'Stall edge',
                                    'text':'Bicycle operating space outside parked envelope.'}]}
        self.assertIn('Stall edge',figure_readable_notes(annotations))
        sections={'id':'section-test','dimensions':{'total_ft':29,'bands':[
            {'label':'Walk','width_ft':8},{'label':'Bike zone','width_ft':11},
            {'label':'Travel lane','width_ft':10}]}}
        sheet=figure_readable_notes(sections)
        self.assertIn('Facility widths from left to right'.lower(),sheet)
        self.assertIn('29 ft',sheet)
        self.assertIn('11 ft Bike zone',sheet)
        self.assertIn('10 ft Travel lane',sheet)
        measurements={'dimensions':{'measurements':[
            {'label':'8 ft minimum','statuses':['Standard'],'source_ids':['4d07-p03']},
            {'label':'10 ft illustrated clearance'}]}}
        markup=figure_readable_notes(measurements)
        self.assertIn('8 ft minimum',markup)
        self.assertIn('Standard',markup)
        self.assertIn('4d07-p03',markup)
        self.assertIn('10 ft illustrated clearance',markup)
        self.assertIn('check source conditions',markup)
        self.assertIn('diagram dimensions and rule status',markup)
        combined={'dimension_rules':[{'label':'7 ft minimum','status':'Standard'}],
                  'dimensions':{'measurements':[{'label':'7 ft minimum'},
                                                {'label':'3 ft lateral offset'}]}}
        combined_text=figure_readable_notes(combined)
        self.assertIn('7 ft minimum',combined_text)
        self.assertIn('3 ft lateral offset',combined_text)
        self.assertEqual(combined_text.count('7 ft minimum'),1)
        self.assertEqual(figure_readable_notes({}),'')


if __name__=='__main__':
    unittest.main()
