"""Unit tests for statewide West Coast Starlight pages, sidebar States group, and regions directory."""
from __future__ import annotations

from html import unescape
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest
from urllib.parse import urldefrag

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'pipeline'))

import build_state_pages as bsp


DECLUTTER_BANNED = re.compile(
    r'\bmanual pages? \d|\bshort link\b|Also published as|sheet\(s\)|Every page of every|'
    r'\bindex entries\b|Searchable page text|Source and size evidence|checked by two independent|'
    r'\b\d[\d,]* documents\b|\bOCR text\b|Plain-language digest|\bValues checked\b|'
    r'Verified Digest|\bTODO\b|\bFIXME\b|\bsha-?256\b|\bchecksum\b|Site coverage'
)


def sample_starlight_shell() -> str:
    return (
        '<!DOCTYPE html><html lang="en" dir="ltr" data-theme="dark" data-has-toc data-has-sidebar data-astro-cid-g5ptsecz>'
        '<head><meta charset="utf-8"/><title>How to use this site | Street Design Studio</title>'
        '<link rel="canonical" href="https://streetdesignstudio.github.io/guide/"/>'
        '<meta property="og:title" content="How to use this site"/>'
        '<meta property="og:url" content="https://streetdesignstudio.github.io/guide/"/>'
        '<meta property="og:description" content="Guide"/>'
        '<meta name="description" content="Guide"/></head>'
        '<body><header class="header"><div class="sss-header"><nav class="sss-topnav">'
        '<details class="nav-menu studio-browse"><summary>Browse</summary><div class="nav-dropdown">'
        '<a href="/regions/">City and agency directory</a></div></details></nav></div></header>'
        '<nav class="sidebar" aria-label="Main"><sl-sidebar-pane id="starlight__sidebar">'
        '<div class="sidebar-content"><sl-sidebar-state-persist>'
        '<ul class="top-level" data-astro-cid-rmhv4bp6>'
        '<li data-astro-cid-rmhv4bp6><details open data-astro-cid-rmhv4bp6>'
        '<summary data-astro-cid-rmhv4bp6><span class="group-label" data-astro-cid-rmhv4bp6>'
        '<span class="large" data-astro-cid-rmhv4bp6>How to use this site</span></span>'
        '<svg class="caret" data-astro-cid-rmhv4bp6="true" data-astro-cid-hkc32dio><path d="M0 0"/></svg>'
        '</summary><ul data-astro-cid-rmhv4bp6><li data-astro-cid-rmhv4bp6>'
        '<a href="/guide/" aria-current="page" data-astro-cid-rmhv4bp6><span data-astro-cid-rmhv4bp6>How to use this site</span></a>'
        '</li></ul></details></li>'
        '<li data-astro-cid-rmhv4bp6><details data-astro-cid-rmhv4bp6>'
        '<summary data-astro-cid-rmhv4bp6><span class="group-label" data-astro-cid-rmhv4bp6>'
        '<span class="large" data-astro-cid-rmhv4bp6>Browse standards</span></span>'
        '<svg class="caret" data-astro-cid-rmhv4bp6="true" data-astro-cid-hkc32dio><path d="M0 0"/></svg>'
        '</summary><ul data-astro-cid-rmhv4bp6><li data-astro-cid-rmhv4bp6>'
        '<a href="/regions/" data-astro-cid-rmhv4bp6><span data-astro-cid-rmhv4bp6>Agencies</span></a>'
        '</li></ul></details></li>'
        '</ul><script aria-hidden="true"></script></sl-sidebar-state-persist></div></sl-sidebar-pane></nav>'
        '<aside class="right-sidebar-container"></aside>'
        '<main data-pagefind-body lang="en" dir="ltr">'
        '<div class="content-panel" data-astro-cid-p><div class="sl-container" data-astro-cid-c>'
        '<header class="section-heading" data-section-identity="Section index" data-tone="blue">'
        '<div class="page-title-row"><h1 id="_top" data-astro-cid-h>How to use this site</h1></div>'
        '<p>Guide intro.</p></header></div></div>'
        '<div class="content-panel" data-astro-cid-p><div class="sl-container" data-astro-cid-c>'
        '<div class="sl-markdown-content"><p>Body</p></div>'
        '<footer class="sl-flex"><div class="meta sl-flex"></div></footer></div></div>'
        '</main></body></html>'
    )


def sample_regions_html() -> str:
    return (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/>'
        '<title>Agencies by county | Street Design Studio</title></head>'
        '<body><header class="header"><a href="/regions/">City and agency directory</a></header>'
        '<main data-pagefind-body><div class="content-panel"><div class="sl-container">'
        '<header class="section-heading" data-section-identity="Section index" data-tone="green">'
        '<div class="page-title-row"><h1 id="_top">Agencies by county</h1></div>'
        '<p>State, federal, county, city and transit agencies, by county.</p></header>'
        '</div></div><div class="content-panel"><div class="sl-container"><div class="sl-markdown-content">'
        '<p class="jurisdiction-intro">Browse by county or <a href="/map/">choose a city on the map</a>.</p>'
        '<div class="county-directory"><section class="county-group" id="county-los-angeles">'
        '<h2>Los Angeles County</h2><div class="juris-list">'
        '<a href="/regions/ladot/">LADOT</a><a href="/regions/la-boe/">LA BOE</a>'
        '</div></section></div></div></div></div></main></body></html>'
    )


class StatePagesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = json.loads((ROOT / bsp.INDEX_PATH).read_text(encoding='utf-8'))
        cls.model = bsp.load_index(ROOT / bsp.INDEX_PATH)

    def test_beaverton_street_name_evidence_replaces_existing_records(self):
        agency_name = 'City of Beaverton'
        state = next(state for state in self.model['states'] if state['code'] == 'OR')
        agency = next(agency for agency in state['agencies'] if agency['name'] == agency_name)
        base = {record['code']: record for record in self.raw if record['agency'] == agency_name}
        records = [record for category in agency['categories'] for record in category['records']]
        page = bsp.render_agency_body(state, agency)
        expected = (
            ('2303', '410', 700855, '7ae1eacfba1126f7c8d570646de10d8adc69249157db4234400cf3a6f9e7fa20',
             1340, '54e9c924bcb156b25fa2194c0053558d0aa4636c4279484a8f75e72131ff296e'),
            ('2304', '411', 863670, 'a21c8710f02f1118af5ecde3ed3e2734889569725ca19182473156ccdd17c6e7',
             1355, '6abd5c57b9481902075dfa3b7e1395b84fb63358087402cb2c785ed6eabb4bd4'),
        )
        for code, previous, pdf_bytes, pdf_hash, png_bytes, png_hash in expected:
            [record] = [record for record in records if record['code'] == code]
            self.assertEqual((record['sheetBytes'], record['sheetHash']), (pdf_bytes, pdf_hash))
            self.assertEqual(record['previousDrawingNumber'], previous)
            self.assertEqual(record['sourceUrl'], 'https://beavertonoregon.gov/2025-amended-engineering-standard-drawings')
            self.assertEqual(record['pdf'], base[code]['pdf'])
            cad = record['cad']
            self.assertEqual({key: cad[key] for key in ('url', 'sha256', 'bytes', 'version', 'insunits', 'insbase')},
                             {key: base[code]['cad'][key] for key in ('url', 'sha256', 'bytes', 'version', 'insunits', 'insbase')})
            self.assertEqual(cad['qa']['embeddedPreview'], {
                'format': 'PNG', 'width': 256, 'height': 118, 'bytes': png_bytes,
                'sha256': png_hash, 'nonblank': True, 'status': 'NAVIGATION_ONLY',
            })
            self.assertEqual(set(cad['qa']['nativeAutoCAD'].values()), {'NOT RUN'})
            self.assertIn('Working DXF withheld.', cad['exportHold'])
            self.assertEqual([d['record']['code'] for d in record['_resolvedSheetDependencies']], ['2300'])
            self.assertEqual(page.count(f'<td class="col-code">{code}</td>'), 1)
            self.assertIn(record['pdf'], page)
            self.assertIn(cad['url'], page)
        self.assertIn(base['2300']['pdf'], page)
        self.assertIn(base['2300']['cad']['url'], page)
        self.assertIn('Post mounting assembly cited in note 7', page)

    def test_index_counts_and_unique_agency_routes(self):
        self.assertEqual(self.model['total_records'], 7537)
        by_code = {s['code']: s for s in self.model['states']}
        self.assertEqual(set(by_code), {'CA', 'WA', 'OR'})
        self.assertEqual(by_code['CA']['agency_count'], 61)
        self.assertEqual(by_code['CA']['record_count'], 2910)
        self.assertEqual(by_code['WA']['agency_count'], 14)
        self.assertEqual(by_code['WA']['record_count'], 3196)
        self.assertEqual(by_code['OR']['agency_count'], 12)
        self.assertEqual(by_code['OR']['record_count'], 1431)
        self.assertEqual(self.model['total_agencies'], 87)
        self.assertEqual(self.model['total_pages'], 91)

        routes = [a['route'] for s in self.model['states'] for a in s['agencies']]
        self.assertEqual(len(routes), len(set(routes)))
        for expected in (
            '/states/california/monterey-stormwater-education-alliance/',
            '/states/washington/city-of-seattle/',
            '/states/washington/pierce-county/',
            '/states/oregon/pbot/',
            '/states/oregon/portland-bureau-of-environmental-services/',
            '/states/oregon/odot/',
            '/states/oregon/oak-lodge-water-services/',
            '/states/oregon/washington-county/',
            '/states/oregon/oregon-city/',
            '/states/oregon/city-of-medford/',
            '/states/oregon/city-of-sherwood/',
            '/states/california/oakland/',
            '/states/california/city-of-sacramento/',
            '/states/california/city-of-san-bernardino-municipal-water-department/',
            '/states/california/caltrans/',
            '/states/california/stanford-university/',
        ):
            self.assertIn(expected, routes)

        beaverton = next(a for a in by_code['OR']['agencies'] if a['name'] == 'City of Beaverton')
        drawing_2086 = next(r for c in beaverton['categories'] for r in c['records'] if r['code'] == '2086')
        self.assertEqual(drawing_2086['sheetHash'], '401f042af1815b6842ba68d42de278defff3457e64e05ebe07ac70be3f39fc35')
        self.assertEqual(drawing_2086['cad']['sha256'], '3c37b60ddf0966c5221db0152d579006aaad72237be7d281eeb5fc7ca831d6e5')
        self.assertEqual(drawing_2086['cad']['qa']['modelRecords'], 527)
        self.assertNotIn('layers', drawing_2086['cad']['qa'])
        self.assertEqual([d['record']['code'] for d in drawing_2086['_resolvedSheetDependencies']], ['2085', '2308'])

        wsdot = next(a for a in by_code['WA']['agencies'] if a['name'] == 'WSDOT')
        drawing_k80 = next(r for c in wsdot['categories'] for r in c['records'] if r['code'] == 'K-80.10-02')
        self.assertEqual(drawing_k80['sheetHash'], '190d74a5044d8945e13a4658aab509726a226543f9cb74e680d968e1727f6ea9')
        self.assertEqual(drawing_k80['cad']['sha256'], 'aaddbd0ffb4bedb97878f4417b5d21cfc6c3712baa3270508426daf388582449')
        self.assertEqual(drawing_k80['members'][0]['sha256'], '20651ae9ad9e001fee97b80a795eca368faa443337f9b75cf7a9e8d99686d3d9')
        self.assertEqual(drawing_k80['members'][0]['qa']['modelRecords'], 1843)
        self.assertEqual(drawing_k80['members'][0]['qa']['paperLayouts'], {'Layout1': {}})
        self.assertEqual(drawing_k80['members'][0]['qa']['dependencies']['xrefs'], [])
        self.assertEqual(drawing_k80['cad']['separateFiles'][0]['sha256Status'], 'NOT OBSERVED')
        self.assertNotIn('sha256', drawing_k80['cad']['separateFiles'][0])

        oak_lodge = next(a for a in by_code['OR']['agencies'] if a['name'] == 'Oak Lodge Water Services')
        self.assertEqual(sorted(r['code'] for c in oak_lodge['categories'] for r in c['records']),
                         ['200', '202', '204', '206', '207', '208', '209', '210'])
        self.assertEqual((oak_lodge['pdf_count'], oak_lodge['cad_count']), (8, 8))
        sfpuc = next(a for a in by_code['CA']['agencies'] if a['name'] == 'San Francisco Public Utilities Commission')
        self.assertIn('RWH', [r['code'] for c in sfpuc['categories'] for r in c['records']])

        # The state pages and the West Coast catalog read the same record files.
        catalog = set(re.findall(r"fetch\('/js/(west-[a-z0-9-]+\.json)", (ROOT / 'public/js/west.js').read_text(encoding='utf-8')))
        state_files = {bsp.INDEX_PATH.name, *bsp.SUPPLEMENT_NAMES, *bsp.ADDITIVE_NAMES}
        # Detail for records the index already holds; these add no record.
        detail_only = {'west-seattle-underlays.json', 'west-portland-sw305.json'}
        self.assertEqual(catalog - detail_only, state_files)

        washco = next(a for a in by_code['OR']['agencies'] if a['name'] == 'Washington County')
        drawing_6111 = next(r for c in washco['categories'] for r in c['records'] if r['code'] == '6111')
        self.assertEqual(drawing_6111['sheetHash'], '2e75d6b8eef4fd577f6bbd7ac7ff3cfddb612407ecef4941dc611913ac63fe7e')
        self.assertEqual(drawing_6111['cad']['sha256'], 'b320df67506377cf2ac9370222e3eeeb81c061770a3378433cd2b35bd9aeaec8')
        self.assertEqual(drawing_6111['cad']['qa']['modelRecords'], 57)
        self.assertEqual(drawing_6111['cad']['qa']['paperLayouts'], {'Layout1': {'VIEWPORT': 2}})
        self.assertEqual(drawing_6111['cad']['qa']['dependencies']['images'][0]['status'], 'MISSING_EXTERNAL')
        self.assertEqual(drawing_6111['referenceHold']['status'], 'COORDINATION REQUIRED')

        washington_county = {r['code']: r for c in washco['categories'] for r in c['records']}
        self.assertEqual(set(washington_county), {'6111', '6801'})
        drawing_6801 = washington_county['6801']
        self.assertEqual((drawing_6801['sheetBytes'], drawing_6801['cad']['bytes']), (228394, 596522))
        self.assertEqual(drawing_6801['cad']['qa']['sheetContext']['control']['status'], 'SCALE_HELD')
        html = bsp.render_agency_body(by_code['OR'], washco)
        self.assertIn(drawing_6801['pdf'], html)
        self.assertIn(drawing_6801['cad']['url'], html)
        for related in drawing_6801['referenceHold']['links']:
            self.assertIn(related['url'], html)
        self.assertIn('Insertion scale remains unverified.', html)

        pierce = next(a for a in by_code['WA']['agencies'] if a['name'] == 'Pierce County')
        pierce_drawings = {r['code']: r for c in pierce['categories'] for r in c['records']}
        self.assertEqual(pierce['record_count'], 9)
        self.assertEqual(set(pierce_drawings), {f'PC.G1.{sheet}' for sheet in range(1, 6)} |
                         {'PC.G2.1', 'PC.G2.2', 'PC.G3', 'PC.G4'})
        html = bsp.render_agency_body(by_code['WA'], pierce)
        for code, page, cad_path in (
            ('PC.G1.1', 1, '/83957/PCG11'),
            ('PC.G1.2', 2, '/83958/PCG12'),
            ('PC.G1.3', 3, '/83959/PCG13'),
            ('PC.G1.4', 4, '/83960/PCG14'),
            ('PC.G1.5', 5, '/83961/PCG15'),
            ('PC.G2.1', 6, '/83962/PCG21'),
            ('PC.G2.2', 7, '/83963/PCG22'),
            ('PC.G3', 8, '/83964/PCG3'),
            ('PC.G4', 9, '/83965/PCG4'),
        ):
            drawing = pierce_drawings[code]
            self.assertEqual(drawing['category'], 'Sign drawing')
            self.assertTrue(drawing['pdf'].endswith(f'/6422#page={page}'))
            self.assertTrue(drawing['cad']['url'].endswith(cad_path))
            self.assertIn(drawing['pdf'], html)
            self.assertIn(drawing['cad']['url'], html)
            if 3 <= page <= 5:
                self.assertEqual(
                    [dep['code'] for dep in drawing['sheetDependencies']],
                    [f'PC.G1.{sheet}' for sheet in range(1, 6) if sheet != page],
                )
                self.assertIn('Working DXF and full plot withheld', drawing['cad']['exportHold'])
                self.assertFalse(drawing['cad']['qa']['sheetContext']['insertionReadyDetail'])
        self.assertEqual(pierce_drawings['PC.G2.2']['sheetDependencies'][0]['code'], 'PC.G2.1')
        self.assertTrue(pierce_drawings['PC.G2.1']['sourceLinks'][0]['url'].endswith('#page=7'))
        self.assertNotIn('sheetDependencies', pierce_drawings['PC.G3'])
        self.assertNotIn('sheetDependencies', pierce_drawings['PC.G4'])
        first, overhead = (pierce_drawings[code] for code in ('PC.G1.1', 'PC.G1.2'))
        self.assertEqual(first['sheetHash'], overhead['sheetHash'])
        self.assertNotEqual(first['cad']['sha256'], overhead['cad']['sha256'])
        self.assertEqual(overhead['cad']['qa']['paperRecords'], 78)
        self.assertFalse(overhead['cad']['qa']['sheetContext']['insertionReadyDetail'])
        self.assertIn('PC.G1.2 through PC.G1.5', html)
        self.assertIn('Sheet 2 of 5 in the street-name sign series', html)

        oregon_city = next(a for a in by_code['OR']['agencies'] if a['name'] == 'Oregon City')
        records = {r['code']: r for c in oregon_city['categories'] for r in c['records']}
        self.assertEqual(set(records), {'OC500', 'OC508', 'OC510', 'OC521', 'OC522', 'OC523', 'OC524'})
        archive = records['OC500']
        self.assertEqual((archive['category'], archive['cad']['format']), ('CAD archive', 'ZIP'))
        self.assertEqual([m['page'] for m in archive['members']], [12, 14, 24, 25, 26, 27])
        self.assertEqual([m['member'] for m in archive['members']], [
            ['5 - STREET/OC508_R2.DWG'], ['5 - STREET/OC510_R2.DWG'],
            ['5 - STREET/OC521_R1.dwg'], ['5 - STREET/OC522_R1.dwg'],
            ['5 - STREET/OC523.dwg'], ['5 - STREET/OC524.dwg'],
        ])
        html = bsp.render_agency_body(by_code['OR'], oregon_city)
        self.assertIn(archive['pdf'], html)
        self.assertIn('Archive contents (6 drawings)', html)
        for member in archive['members']:
            sheet = records[member['code']]
            self.assertEqual(sheet['format'], 'PDF')
            self.assertNotIn('cad', sheet)
            self.assertEqual(sheet['sheetHash'], member['qa']['sheetContext']['publishedPdfSha256'])
            self.assertIn(sheet['pdf'], html)
            self.assertIn(member['member'][0], html)
            self.assertIn(f"OC500 page {member['page']}", html)
            self.assertEqual(sheet['category'], 'Sign drawing' if member['page'] >= 24 else 'Standard plan')
        self.assertEqual([d['record']['code'] for d in records['OC522']['_resolvedSheetDependencies']], [
            'OC500', 'OC523', 'OC524',
        ])
        self.assertIn('COORDINATION REQUIRED · Series B and speed applicability', html)
        self.assertIn('30 mph or greater', html)
        self.assertIn(archive['pdf'] + '#page=25', html)

    def test_portland_sw302_uses_verified_parent_page_and_original_dwg(self):
        oregon = next(s for s in self.model['states'] if s['code'] == 'OR')
        bes = next(a for a in oregon['agencies'] if a['name'] == 'Portland Bureau of Environmental Services')
        drawings = [r for c in bes['categories'] for r in c['records'] if r['code'] == 'SW-302']
        self.assertEqual(len(drawings), 1)
        drawing = drawings[0]
        self.assertEqual(drawing['pdf'], drawing['cad']['qa']['sheetContext']['publishedPdfUrl'])
        self.assertTrue(drawing['pdf'].endswith('/2025-green-street-typical-details-sw-300s/download#page=4'))
        self.assertEqual(drawing['cad']['sha256'], '79fe2d123d37835da490d4be6de81ef654d1d782ff153275e14728972e04cb07')
        html = bsp.render_agency_body(oregon, bes)
        self.assertIn(drawing['pdf'], html)
        self.assertIn(drawing['cad']['url'], html)
        self.assertNotIn(drawing['cad']['qa']['sheetContext']['rejectedStandalone']['url'], html)
        self.assertIn('SW-302 standalone link serves SW-301', html)
        self.assertIn('30 raw model units', html)

    def test_portland_sw304_preserves_identity_and_adds_source_evidence(self):
        oregon = next(state for state in self.model['states'] if state['code'] == 'OR')
        bes = next(agency for agency in oregon['agencies'] if agency['name'] == 'Portland Bureau of Environmental Services')
        drawing, = [record for category in bes['categories'] for record in category['records'] if record['code'] == 'SW-304']
        base, = [record for record in json.loads((ROOT / bsp.INDEX_PATH).read_text())
                 if (record['agency'], record['code']) == (drawing['agency'], drawing['code'])]
        for key in ('agency', 'code', 'title', 'format', 'edition', 'url', 'pdf', 'sheetHash', 'sheetBytes'):
            self.assertEqual(drawing[key], base[key])
        for key in ('url', 'sha256', 'bytes', 'version', 'insunits', 'insbase'):
            self.assertEqual(drawing['cad'][key], base['cad'][key])
        qa = drawing['cad']['qa']
        self.assertEqual(qa['sheetContext']['parentPdfPage'], 6)
        self.assertEqual(qa['sheetContext']['standaloneRasterMatchDpi'], 100)
        self.assertEqual(qa['paperLayouts'], {'SW-304': {'MTEXT': 4, 'VIEWPORT': 3, 'INSERT': 3}})
        self.assertEqual(qa['geometry']['scaleStatus'], 'HOLD_NATIVE_VERIFICATION')
        self.assertEqual([(item['sheetCalloutFeet'], item['diagnosticLinearMeasurement'])
                          for item in qa['geometry']['controls']], [(4, 48), (4, 48)])
        self.assertFalse(qa['inspectionDxf']['published'])
        self.assertEqual([item['record']['code'] for item in drawing['_resolvedSheetDependencies']], ['SW-309', 'SW-313'])
        html = bsp.render_agency_body(oregon, bes)
        self.assertIn(drawing['pdf'], html)
        self.assertIn(drawing['cad']['url'], html)
        self.assertIn(qa['sheetContext']['publishedPdfUrl'], html)
        self.assertIn('48 raw units', html)
        self.assertIn('Working DXF and full plot withheld.', html)

    def test_portland_sw300_series_preserves_source_and_specialized_records(self):
        agency = 'Portland Bureau of Environmental Services'
        oregon = next(state for state in self.model['states'] if state['code'] == 'OR')
        bes = next(item for item in oregon['agencies'] if item['name'] == agency)
        live = {row['code']: row for category in bes['categories'] for row in category['records']}
        package = ROOT / bsp.INDEX_PATH
        raw = {row['code']: row for row in json.loads(package.read_text()) if row['agency'] == agency}
        expected = {f'SW-{number}' for number in range(300, 325)} - {'SW-302', 'SW-304', 'SW-305'}
        series = {row['code']: row for row in live.values()
                  if row.get('cad', {}).get('qa', {}).get('profile') == 'portland-sw300-issued-v1'}
        self.assertEqual(set(series), expected)
        for code, row in series.items():
            for field in ('title', 'edition', 'pdf', 'sheetHash', 'sheetBytes'):
                self.assertEqual(row[field], raw[code][field])
            for field in ('url', 'sha256', 'bytes', 'version', 'insunits', 'insbase'):
                self.assertEqual(row['cad'][field], raw[code]['cad'][field])
            qa = row['cad']['qa']
            self.assertEqual(qa['sheetContext']['parentPdfPage'], int(code[-3:]) - 298)
            self.assertEqual(qa['sheetContext']['standaloneRasterMatchDpi'], 60)
            self.assertTrue(qa['embeddedPreview']['nonblank'])
            self.assertEqual(set(qa['nativeAutoCAD'].values()), {'NOT RUN'})
            self.assertIn('Working DXF and full plot withheld.', row['cad']['exportHold'])
        self.assertEqual(live['SW-302']['cad']['qa']['sheetContext']['parentPdfPage'], 4)
        self.assertEqual(live['SW-304']['cad']['qa']['sheetContext']['standaloneRasterMatchDpi'], 100)
        self.assertIn('cad', live['SW-305'])
        with tempfile.TemporaryDirectory() as test_root:
            folder = Path(test_root)
            index = folder / package.name
            index.write_text(json.dumps([raw['SW-300']]))
            replacements = json.loads(package.with_name('west-portland-sw300-series.json').read_text())
            replacement = next(row for row in replacements if row['code'] == 'SW-300')
            (folder / 'west-portland-sw300-series.json').write_text(json.dumps([replacement, replacement]))
            with self.assertRaisesRegex(ValueError, 'Duplicate replacement'):
                bsp.load_index(index)
            (folder / 'west-portland-sw300-series.json').write_text(json.dumps([replacement]))
            (folder / 'west-portland-sw304.json').write_text(json.dumps(replacement))
            with self.assertRaisesRegex(ValueError, 'Duplicate replacement'):
                bsp.load_index(index)

    def test_state_pages_link_their_own_mutcd_reader(self):
        states = {state['code']: state for state in self.model['states']}
        wa = bsp.render_state_body(states['WA'])
        oregon = bsp.render_state_body(states['OR'])
        california = bsp.render_state_body(states['CA'])
        self.assertIn('href="/wa-mutcd/"', wa)
        self.assertIn('href="/mutcd/?state=wa"', wa)
        self.assertNotIn('/or-mutcd/', wa)
        self.assertIn('href="/or-mutcd/"', oregon)
        self.assertIn('href="/mutcd/?state=or"', oregon)
        self.assertNotIn('/wa-mutcd/', oregon)
        self.assertNotIn('/wa-mutcd/', california)
        self.assertNotIn('/or-mutcd/', california)

    def test_markdown_generation_preserves_provenance_and_invents_no_urls(self):
        allowed_external = set()
        sources = list(self.raw)
        for name in (*bsp.SUPPLEMENT_NAMES, *bsp.ADDITIVE_NAMES):
            path = ROOT / bsp.INDEX_PATH.with_name(name)
            if path.is_file():
                payload = json.loads(path.read_text(encoding='utf-8'))
                sources.extend(payload if isinstance(payload, list) else [payload])
        for record in sources:
            candidates = [
                *(record.get(key) for key in ('url', 'pdf', 'sourceUrl', 'guide', 'amendments')),
                (record.get('cad') or {}).get('url'),
                *(link['url'] for link in record.get('sourceLinks', [])),
                *(link['url'] for link in (record.get('referenceHold') or {}).get('links', [])),
            ]
            pdf = record.get('pdf')
            if isinstance(pdf, str):
                for member in record.get('members', []):
                    page = member.get('page')
                    if type(page) is int and page > 0:
                        candidates.append(f'{urldefrag(pdf).url}#page={page}')
            allowed_external.update(val for val in candidates if isinstance(val, str) and
                                    val.startswith(('http://', 'https://')))

        with tempfile.TemporaryDirectory(prefix='sds-state-md-') as tmp:
            docs_root = Path(tmp)
            bsp.build_markdown(docs_root, ROOT / bsp.INDEX_PATH)
            md_files = sorted((docs_root / 'states').rglob('*.md'))
            self.assertEqual(len(md_files), 91)
            self.assertTrue((docs_root / 'states/index.md').is_file())
            self.assertTrue((docs_root / 'states/california/index.md').is_file())
            self.assertTrue((docs_root / 'states/washington/index.md').is_file())
            self.assertTrue((docs_root / 'states/oregon/index.md').is_file())

            # California links to preserved LA collections without moving them.
            ca_text = (docs_root / 'states/california/index.md').read_text(encoding='utf-8')
            for la_route in ('/regions/ladot/', '/regions/la-boe/', '/boe/street-design/', '/cities/', '/ca-mutcd/', '/caltrans/standard-plans-2026/'):
                self.assertIn(f'href="{la_route}"', ca_text)

            sbmwd = (docs_root / 'states/california/city-of-san-bernardino-municipal-water-department/index.md').read_text(encoding='utf-8')
            self.assertIn('W6.3-1', sbmwd)
            self.assertIn('W6.3-2', sbmwd)
            self.assertEqual(sbmwd.count('Working DXF and full plot withheld.'), 2)
            self.assertEqual(sbmwd.count('Cited drawings (1)'), 2)
            self.assertIn('Companion sheet 1 of 2', sbmwd)
            self.assertIn('Companion sheet 2 of 2', sbmwd)
            self.assertIn('/1030/W63--Sheet-1-of-2-Blue-Dot-Pavement-Markers-and-Fire-Hydrant-Marking-PDF#page=1', sbmwd)
            self.assertIn('/922/W63-Sheet-2-of-2--Blue-Dot-Pavement-Markers-and-Fire-Hydrant-Marking-PDF#page=1', sbmwd)
            self.assertIn('/1031/W63--Sheet-1-of-2-Blue-Dot-Pavement-Markers-and-Fire-Hydrant-Marking-DWG', sbmwd)
            self.assertIn('/923/W63--Sheet-2-of-2-Blue-Dot-Pavement-Markers-and-Fire-Hydrant-Marking-DWG', sbmwd)


            sherwood = (docs_root / 'states/oregon/city-of-sherwood/index.md').read_text(encoding='utf-8')
            self.assertEqual(sherwood.count('<td class="col-code">S-3</td>'), 1)
            self.assertIn('Archive contents (1 drawings)', sherwood)
            self.assertIn('Issued PDF in ZIP <code>Sign and Striping v_2024.10.29/S-3 Striping Details l_2016.pdf</code>', sherwood)
            self.assertIn('Sign and Striping v_2024.10.29/S-3 Striping Details l_2016.dwg', sherwood)
            self.assertIn('S-4 Striping Details ll_2016.pdf in the same ZIP folder', sherwood)
            self.assertIn('SW-Sunset-Pavement-Rehab-Bid-Plans.pdf#page=6', sherwood)
            self.assertIn('2026-ADA-Ramps-Bid-Plans.pdf#page=7', sherwood)
            self.assertIn('Working DXF withheld', sherwood)
            self.assertNotIn('S-2', sherwood)
            lidi = (docs_root / 'states/california/monterey-stormwater-education-alliance/index.md').read_text(encoding='utf-8')
            self.assertIn('Archive contents (1 drawings)', lidi)
            self.assertIn('120 — Curb Cut Inlet for Planters</a>', lidi)
            self.assertIn('LIDI-Details_V.2016-06-23.pdf#page=18', lidi)
            self.assertIn('Complete 29-page PDF', lidi)
            self.assertIn('LIDI-Details_V.2016-06-23.pdf#page=17', lidi)
            self.assertIn('LIDI-Details_V.2016-06-23.pdf#page=19', lidi)
            self.assertIn('LIDI-Details_2016.06.06.dwg', lidi)
            self.assertIn('The CAD evidence covers detail 120 only.', lidi)

            # Spot-check Des Moines contextNote, ODOT DGN, Seattle archive members & amendments, Oakland & Sacramento PDFs.
            dm = (docs_root / 'states/washington/city-of-des-moines/index.md').read_text(encoding='utf-8')
            self.assertIn('DM.E2.2', dm)
            self.assertIn('Native AutoCAD insertion, plot and save/reopen are NOT RUN.', dm)
            odot = (docs_root / 'states/oregon/odot/index.md').read_text(encoding='utf-8')
            self.assertIn('TM200', odot)
            self.assertIn('>DGN<', odot)
            seattle = (docs_root / 'states/washington/city-of-seattle/index.md').read_text(encoding='utf-8')
            self.assertIn('Amendment summary', seattle)
            self.assertIn('Archive contents (', seattle)
            self.assertIn('Archive contents (35 drawings)', seattle)
            self.assertIn('2023-Standard-Plans.pdf#page=251', seattle)
            self.assertIn('525 — RECTANGULAR RAPID FLASHING BEACON</a>', seattle)
            self.assertIn('421 — SIDEWALK WITH MONOLITHIC CURB</a>', seattle)
            self.assertIn('Archive contents (4 drawings)', seattle)
            self.assertIn('2023-Standard-Plans.pdf#page=202', seattle)
            for code, page, current in (('422a', 203, 209), ('422d', 206, 212), ('422e', 207, 213)):
                self.assertIn(f'{code} — CURB RAMP DETAILS</a>', seattle)
                self.assertIn(f'2023-Standard-Plans.pdf#page={page}', seattle)
                self.assertIn(f'2026-Standard-Plans.pdf#page={current}', seattle)
            self.assertIn('2026-Standard-Plans.pdf#page=208', seattle)
            self.assertIn('400 Series/421 SIDEWALK WITH MONOLITHIC CURB.dwg', seattle)
            self.assertIn('City ZIP source', seattle)
            wsdot = (docs_root / 'states/washington/wsdot/index.md').read_text(encoding='utf-8')
            self.assertIn('G-25.10-05', wsdot)
            self.assertIn('g25.10-05_e.dwg', wsdot)
            self.assertIn('1 separate native file · DGN', wsdot)
            self.assertIn('g25.10-05_e.dgn', wsdot)
            self.assertIn('118,272 bytes', wsdot)
            self.assertIn('53303f14d1c172e96347e87f875bf0f4828a7f5c59a18a3fb017923bb502e9db', wsdot)
            self.assertIn('not counted as DWG coverage', wsdot)
            self.assertIn('official one-page PDF remains the sheet-context artifact', wsdot)
            self.assertIn('DGN is a separate native source and is not counted as DWG coverage', wsdot)
            self.assertIn('repeat insertion after restart are NOT RUN', wsdot)
            self.assertIn('K-80.10-02', wsdot)
            self.assertIn('k80.10-02_e.dwg', wsdot)
            self.assertIn('k80.10-02_e.dgn (reported; identity blocked)', wsdot)
            self.assertIn('121,856 bytes', wsdot)
            self.assertIn('DGN SHA-256 identity were NOT OBSERVED', wsdot)
            self.assertIn('no regional or native-completion credit', wsdot)
            self.assertIn('M-20.10-04', wsdot)
            self.assertIn('m20.10-04_e.dwg', wsdot)
            self.assertIn('m20.10-04_e.dgn', wsdot)
            self.assertIn('117,248 bytes', wsdot)
            self.assertIn('761c8943f09d0db74d15a883500c74d66e6679e3f8c3d3a5f2fa19d32064b4e6', wsdot)
            self.assertIn('official four-page PDF', wsdot)
            self.assertIn('four model-space sheet compositions', wsdot)
            self.assertIn('lossy working DXF is WITHHELD', wsdot)
            self.assertIn('Native MicroStation open, display, edit, plot and save/reopen are NOT RUN', wsdot)
            oakland = (docs_root / 'states/california/oakland/index.md').read_text(encoding='utf-8')
            self.assertIn('>PDF<', oakland)
            self.assertEqual(oakland.count('<td class="col-code">GSI 2025</td>'), 1)
            for text in ('GI-8 — Bioretention Area: With Bike Lane Plan View',
                         'app-f-gsi-details_10242025_final.pdf#page=13',
                         'cad-files_final-gsi-details_10242025.zip',
                         'GI-8_Bioretention Bike Lane Plan View.dwg',
                         'Archive contents (19 drawings)', 'app-f-gsi-details_10242025_final.pdf#page=19',
                         '<div class="state-note">NOT FOR CONSTRUCTION.', 'posted Appendix F is an electronic duplicate',
                         'Engineering Design Manager approval line and revision date is blank',
                         'directs readers to Contract Administration for the signed City standards set'):
                self.assertIn(text, oakland)
            sacramento = (docs_root / 'states/california/city-of-sacramento/index.md').read_text(encoding='utf-8')
            self.assertIn('March 2025', sacramento)
            medford = (docs_root / 'states/oregon/city-of-medford/index.md').read_text(encoding='utf-8')
            self.assertEqual(medford.count('<td class="col-code">CD972</td>'), 1)
            for text in ('Archive contents (1 drawings)', '2022 CAD/CD972.dwg', 'cd972_1.pdf#page=1',
                         'standard-drawings-cad-1.zip', 'This record indexes only CD972', 'Working DXF withheld',
                         'declares feet and a 0, 0, 0 insertion base', 'issue on September 27, 2005',
                         'City Standard Drawings · revised January 2022'):
                self.assertIn(text, medford)
            self.assertNotIn('CD973', medford)
            dublin = (docs_root / 'states/california/city-of-dublin/index.md').read_text(encoding='utf-8')
            self.assertIn('GSI-2D', dublin)
            self.assertIn('metadata incorrectly names GSI-9', dublin)
            self.assertIn('Working DXF withheld.', dublin)
            self.assertIn('native AutoCAD insertion, scale, plot, save/reopen and round-trip are NOT RUN', dublin)
            self.assertEqual(dublin.count('<td class="col-code">CD-805</td>'), 1)
            for text in (
                '/20939/CD-805_Pothole-Detail#page=1', '/20938/CD-805_Pothole-Detail',
                'May 16, 2019', '6 in. diameter callout spans 20 model units',
                'separate CD-837 index entry', 'CD-XXX',
                'Working DXF, full plot and native AutoCAD acceptance remain open',
            ):
                self.assertIn(text, dublin)
            beaverton = (docs_root / 'states/oregon/city-of-beaverton/index.md').read_text(encoding='utf-8')
            self.assertEqual(beaverton.count('<td class="col-code">2086</td>'), 1)
            for text in (
                'SPEED TABLE WITH CROSSWALK AND MEDIAN ISLAND', 'navigation thumbnail only',
                '564 import fixes', 'Browser preview, export and download matching and every native AutoCAD gate are NOT RUN',
                'Cited drawings (2)', '2085 — Speed Table with Crosswalk', 'Speed-table details',
                '2308 — Crosswalk Closure Barricade', 'Barrier details', 'View in SDS', 'Official PDF', 'Official DWG',
            ):
                self.assertIn(text, beaverton)

            washco = (docs_root / 'states/oregon/washington-county/index.md').read_text(encoding='utf-8')
            self.assertEqual(washco.count('<td class="col-code">6111</td>'), 1)
            for text in (
                'BUFFERED BIKE LANE', 'effective July 1, 2026', 'unitless model space',
                'WashCo-Logo 2026.png', '553 fixes', '6,558 diagnostics',
                'Browser preview, export and download matching and every native AutoCAD gate are NOT RUN',
                'COORDINATION REQUIRED', 'ODOT stencil reference changed after County issuance',
                'SDS does not silently substitute TM504', 'Current ODOT traffic drawings',
                'ODOT July 2026 reorganization report',
            ):
                self.assertIn(text, washco)

            # Verify zero invented external URLs and zero declutter banned strings.
            for md in md_files:
                text = md.read_text(encoding='utf-8')
                body = text.split('---', 2)[2]
                visible = re.sub(r'<[^>]+>', ' ', body)
                self.assertIsNone(DECLUTTER_BANNED.search(visible), f'Declutter violation in {md}: {DECLUTTER_BANNED.search(visible)}')
                for href in re.findall(r'href="(https?://[^"]+)"', body):
                    self.assertIn(unescape(href), allowed_external, f'Unlisted external URL in {md}: {href}')

    def test_sidebar_config_and_regions_source(self):
        astro_cfg = (ROOT / 'astro.config.mjs').read_text(encoding='utf-8')
        self.assertIn("label: 'States'", astro_cfg)
        for link in ("'/states/'", "'/states/california/'", "'/states/washington/'", "'/states/oregon/'"):
            self.assertIn(link, astro_cfg)
        for existing in ("'/regions/'", "'/regions/ladot/'", "'/regions/la-boe/'", "'/cities/'"):
            self.assertIn(existing, astro_cfg)

        boe_nav = (ROOT / 'src/lib/boe-navigation.ts').read_text(encoding='utf-8')
        self.assertIn("group('States'", boe_nav)
        self.assertIn("'/states/california/'", boe_nav)
        self.assertIn("'/states/washington/'", boe_nav)
        self.assertIn("'/states/oregon/'", boe_nav)

        header = (ROOT / 'src/components/Header.astro').read_text(encoding='utf-8')
        self.assertIn("['West Coast states','states']", header)

        regions_md = (ROOT / 'src/content/docs/regions/index.md').read_text(encoding='utf-8')
        self.assertNotIn('Southern California standards by county', regions_md)
        for link in ('(/states/)', '(/states/california/)', '(/states/washington/)', '(/states/oregon/)', '(/regions/ladot/)', '(/regions/la-boe/)'):
            self.assertIn(link, regions_md)

    def test_targeted_html_publish_generates_valid_pages_and_sidebar(self):
        with tempfile.TemporaryDirectory(prefix='sds-state-html-') as tmp:
            dist = Path(tmp)
            (dist / 'guide').mkdir(parents=True)
            (dist / 'guide/index.html').write_text(sample_starlight_shell(), encoding='utf-8')
            (dist / 'regions').mkdir(parents=True)
            (dist / 'regions/index.html').write_text(sample_regions_html(), encoding='utf-8')
            (dist / 'data').mkdir(parents=True)
            baseline_catalog = [['/bulletins/lane-widths/', 'Lane width comparison', 'Guides and references', ['lane width']]]
            (dist / 'data/search-catalog.json').write_text(json.dumps(baseline_catalog), encoding='utf-8')

            written = {}

            def write(rel: str, data: bytes):
                target = dist / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                written[rel] = data

            result = bsp.publish_targeted(ROOT, dist, write)
            self.assertEqual(result['pages_written'], 91)
            self.assertEqual(result['total_records'], 7537)
            self.assertEqual(result['sidebar_updated'], 1)

            # Verify existing guide/index.html got the top-level States sidebar group.
            guide_html = (dist / 'guide/index.html').read_text(encoding='utf-8')
            self.assertIn(bsp.STATES_MARKER, guide_html)
            self.assertIn('>States<', guide_html)
            self.assertIn('href="/states/washington/"', guide_html)
            self.assertIn('href="/states/oregon/"', guide_html)
            self.assertIn('href="/states/california/"', guide_html)
            # Idempotent sidebar injection.
            self.assertEqual(bsp.inject_states_sidebar(guide_html, '/guide/'), guide_html)

            # Verify /regions/index.html keeps LA links and adds all-state directory.
            regions_html = (dist / 'regions/index.html').read_text(encoding='utf-8')
            self.assertIn('href="/regions/ladot/"', regions_html)
            self.assertIn('href="/regions/la-boe/"', regions_html)
            self.assertIn('href="/states/washington/"', regions_html)
            self.assertIn('href="/states/oregon/"', regions_html)
            self.assertIn('href="/states/california/"', regions_html)
            self.assertIn('href="/states/washington/city-of-seattle/"', regions_html)
            self.assertIn('href="/states/oregon/pbot/"', regions_html)

            # Verify heading hierarchy (exactly one h1, never skips heading levels) on all 91 state pages.
            for page in sorted((dist / 'states').rglob('index.html')):
                text = page.read_text(encoding='utf-8')
                main = re.search(r'<main.*?</main>', text, re.S)
                self.assertIsNotNone(main, str(page))
                levels = [int(n) for n in re.findall(r'<h([1-6])[\s>]', main.group(0))]
                self.assertEqual(levels.count(1), 1, f'Expected 1 h1 in {page}')
                prev = 1
                for lv in levels:
                    self.assertLessEqual(lv, prev + 1, f'Heading skip h{prev}->h{lv} in {page}')
                    prev = lv
                self.assertIn('data-pagefind-body', text)
                self.assertIn(bsp.STATES_MARKER, text)

            # Verify search-catalog.json preserved baseline index 0 and appended all 91 state/agency routes.
            merged = json.loads((dist / 'data/search-catalog.json').read_text(encoding='utf-8'))
            self.assertEqual(merged[0], baseline_catalog[0])
            self.assertEqual(len(merged), 1 + 91)
            urls = {row[0] for row in merged}
            self.assertIn('/states/washington/city-of-seattle/', urls)
            self.assertIn('/states/oregon/pbot/', urls)
            self.assertIn('/states/california/oakland/', urls)
            self.assertIn('/states/california/city-of-sacramento/', urls)
            self.assertIn('/states/california/monterey-stormwater-education-alliance/', urls)
            self.assertIn('/states/california/city-of-san-bernardino-municipal-water-department/', urls)
            self.assertIn('/states/california/stanford-university/', urls)


if __name__ == '__main__':
    unittest.main()
