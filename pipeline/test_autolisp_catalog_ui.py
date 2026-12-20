"""Check native catalog grouping and browser filtering without a site rebuild."""
from copy import deepcopy
from pathlib import Path
import json
import os
import shutil
import unittest

from lxml import html
from autolisp_catalog_ui import ALTERNATE_OF, ASSET, catalog_region, group_catalog, version_assets

ROOT = Path(__file__).resolve().parents[1]
PATCH = json.loads((ROOT / 'data/reference/ux-search-lisp-patches.json').read_text())[0]


def cards(fragment):
    tree = html.fromstring(fragment)
    return {card.get('id'): card for card in tree.xpath('//*[@data-lisp-row]')}


def own_content(card):
    clone = deepcopy(card)
    for alternate in clone.xpath('.//details[@class="lisp-alternates"]'):
        alternate.getparent().remove(alternate)
    for settings in clone.xpath('.//details[@class="lisp-settings"]'):
        summary = settings.find('summary')
        settings.remove(summary)
    return ' '.join(clone.text_content().split())


class CatalogStructure(unittest.TestCase):
    def test_exact_transform_and_source_parity(self):
        self.assertIn('data-lisp-catalog="tasks-v1"', PATCH['before'])
        self.assertEqual(len(cards(PATCH['before'])), 129)
        self.assertNotIn('cmd-vbuf', cards(PATCH['before']))
        self.assertEqual(group_catalog(PATCH['after']), PATCH['after'])
        self.assertEqual(len(cards(PATCH['after'])), 130)
        self.assertIn('cmd-vbuf', cards(PATCH['after']))
        source = (ROOT / 'src/content/docs/cad/autolisp.md').read_text()
        deployed_region = catalog_region(source).replace(
            'href="/downloads/autolisp/',
            'href="/streetdesign-media-2/downloads/autolisp/',
        )
        self.assertEqual(deployed_region, PATCH['after'])

    def test_asset_versions_follow_the_published_source_bytes(self):
        source = (ROOT / 'src/content/docs/cad/autolisp.md').read_text()
        self.assertEqual(version_assets(source, ROOT), source)
        self.assertEqual(len(ASSET.findall(source)), 2)
        self.assertTrue(all('?v=' in reference for reference in ASSET.findall(source)))

    def test_all_command_text_links_and_images_are_preserved(self):
        before, after = cards(PATCH['before']), cards(PATCH['after'])
        self.assertEqual(len(before), 129)
        self.assertEqual(len(after), 130)
        self.assertEqual(set(before), set(after) - {'cmd-vbuf'})
        for key in before:
            with self.subTest(command=key):
                self.assertEqual(own_content(before[key]), own_content(after[key]))
                for tag, attr in [('a','href'), ('img','src')]:
                    previous = deepcopy(before[key])
                    for nested in previous.xpath('.//details[@class="lisp-alternates"]'):
                        nested.getparent().remove(nested)
                    own = deepcopy(after[key])
                    for nested in own.xpath('.//details[@class="lisp-alternates"]'):
                        nested.getparent().remove(nested)
                    self.assertEqual(previous.xpath(f'.//{tag}/@{attr}'), own.xpath(f'.//{tag}/@{attr}'))

    def test_main_tasks_alternates_and_settings_have_native_disclosures(self):
        tree = html.fromstring(PATCH['after'])
        self.assertEqual(len(tree.xpath('//*[@data-lisp-role="task"]')), 105)
        self.assertEqual(len(tree.xpath('//*[@data-lisp-role="mode"]')), 25)
        for mode, task in ALTERNATE_OF.items():
            row = tree.get_element_by_id('cmd-' + mode)
            self.assertEqual(row.get('data-lisp-parent'), 'cmd-' + task)
            self.assertEqual(row.xpath('ancestor::article[@data-lisp-role="task"]')[0].get('id'), 'cmd-' + task)
            self.assertTrue(row.xpath('ancestor::details[@class="lisp-alternates"]/summary'))
        self.assertEqual(len(tree.xpath('//p[@class="lisp-set"]')), 20)
        self.assertEqual(len(tree.xpath('//details[@class="lisp-settings"]/p[@class="lisp-set"]')), 20)
        self.assertFalse(tree.xpath('//details[@class="lisp-alternates" or @class="lisp-settings"][@open]'))


@unittest.skipUnless(os.environ.get('SSS_BROWSER_TESTS') == '1', 'Set SSS_BROWSER_TESTS=1 to run local Chromium interactions')
class CatalogBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=['--no-sandbox'])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.page = self.browser.new_page(viewport={'width': 1100, 'height': 800})
        css = (ROOT / 'public/js/autolisp.css').read_text()
        js = (ROOT / 'public/js/autolisp.js').read_text()
        self.document = '<!doctype html><meta charset="utf-8"><style>:root{--sl-color-gray-5:#ccc;--sl-color-bg:#fff;--sl-color-bg-nav:#fafafa;--sl-color-text:#111}body{font-family:Arial}</style><style>' + css + '</style><main class="sl-markdown-content">' + PATCH['after'] + '</main><script>' + js + '</script>'
        self.page.route('**/*', lambda route: route.fulfill(status=200, content_type='text/html', body=self.document) if route.request.resource_type == 'document' else route.fulfill(status=204, body=''))
        self.page.goto('http://catalog.test/cad/autolisp/')

    def tearDown(self):
        self.page.close()

    def test_alternate_filter_opens_its_task_and_restores_disclosures(self):
        self.page.locator('[data-lisp-filter]').fill('BQSELA')
        self.assertTrue(self.page.locator('#cmd-bqsela').is_visible())
        self.assertTrue(self.page.locator('#cmd-bqsel').is_visible())
        self.assertFalse(self.page.locator('#cmd-tqsel').is_visible())
        self.assertTrue(self.page.locator('#g-select').evaluate('(node)=>node.open'))
        self.assertTrue(self.page.locator('#cmd-bqsel .lisp-alternates').evaluate('(node)=>node.open'))
        self.page.locator('[data-lisp-filter]').fill('')
        self.assertFalse(self.page.locator('#g-select').evaluate('(node)=>node.open'))
        self.assertEqual(self.page.locator('[data-lisp-count]').inner_text(), '105 main tasks · 25 alternate modes')

    def test_settings_query_and_nested_hash_are_reachable(self):
        self.page.locator('[data-lisp-filter]').fill('TXTMRGCFG')
        self.assertTrue(self.page.locator('#cmd-txtmrg > .lisp-body > .lisp-settings').evaluate('(node)=>node.open'))
        self.page.evaluate("location.hash='cmd-bqsela'")
        self.page.wait_for_function("document.querySelector('#cmd-bqsela').classList.contains('lisp-target')")
        self.assertEqual(self.page.locator('[data-lisp-filter]').input_value(), '')
        self.assertTrue(self.page.locator('#cmd-bqsela').is_visible())
        self.assertTrue(self.page.locator('#cmd-bqsel .lisp-alternates').evaluate('(node)=>node.open'))
        self.assertTrue(self.page.locator('#g-select').evaluate('(node)=>node.open'))

    def test_empty_result_and_mobile_native_disclosure(self):
        self.page.locator('[data-lisp-filter]').fill('command-does-not-exist')
        self.assertEqual(self.page.locator('[data-lisp-count]').inner_text(), '0 of 105 main tasks · 0 of 25 alternate modes')
        self.page.locator('[data-lisp-filter]').fill('')
        self.page.set_viewport_size({'width': 360, 'height': 800})
        self.page.locator('#g-select > summary').click()
        self.page.locator('#cmd-bqsel .lisp-alternates > summary').click()
        self.assertTrue(self.page.locator('#cmd-bqsela').is_visible())
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 360)


if __name__ == '__main__':
    unittest.main()
