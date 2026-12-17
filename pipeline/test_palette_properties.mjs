// Offline browser check using a matching, already-built page and palette ZIP.
// node pipeline/test_palette_properties.mjs page.html TOOL-PALETTES-ONLY.zip fflate.js
// Set CHROME_BIN and PLAYWRIGHT_MODULE (path to playwright-core/index.mjs) if needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const [pageFile, zipFile, fflateFile] = process.argv.slice(2);
const pageHTML = readFileSync(pageFile, 'utf8');
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Isolate only the generated palette article. No remote requests or OS clipboard.
  const archive = readFileSync(zipFile);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('TOOL-PALETTES-ONLY.zip')) return route.fulfill({body:archive});
    if (url.pathname === '/cad/tool-palettes/') return route.fulfill({
      contentType:'text/html',body:'<!doctype html><main></main>'
    });
    return route.abort();
  });
  await page.goto('https://sds.test/cad/tool-palettes/');
  await page.evaluate(html => {
    const article = new DOMParser().parseFromString(html,'text/html').querySelector('main .sl-markdown-content');
    article.querySelectorAll('script').forEach(node => node.remove());
    document.querySelector('main').append(article);
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text => {window.copied = text;}}});
  },pageHTML);
  await page.addScriptTag({path:fflateFile});
  const contents = name => readFileSync(new URL('../public/js/' + name, import.meta.url),'utf8');
  await page.addStyleTag({content:contents('sds-palettes.css')});
  await page.addScriptTag({content:contents('sds-palettes.js')});
  const selector = page.locator('.tp-search input');
  const text = key => page.locator('[data-' + key + ']').textContent();
  const directory = page.locator('#tp-folder');
  await page.locator('.tp-properties').waitFor({timeout:15000});
  assert.equal(await text('kind'), 'Static');
  assert.equal(await text('rotation'), 'Fixed at 0°');
  assert.equal(await text('scale'), '1');
  assert.equal(await text('layer'), 'Current');
  assert.equal(await text('path'), 'C:\\CAD\\BLOCK-LIBRARIES\\SOCAL-SIGN-CATALOG.dwg');
  await selector.fill('CT-A24A-TYPE-I-10FT');
  assert.equal(await page.locator('.tp-detail strong').textContent(), 'Through arrow, 10 ft');
  assert.doesNotMatch(await page.locator('.tp-detail').innerHTML(), /A24A/);
  await selector.fill('PM-ARROW-SET-DYN');
  assert.equal(await page.locator('.tp-dynamic[aria-selected=true]').textContent(), 'Arrow set');
  assert.doesNotMatch(await page.locator('.tp-tools').innerHTML(), /PM-ARROW/);
  assert.equal(await text('kind'), 'Dynamic');
  assert.equal(await text('rotation'), 'Prompt on insert');
  await directory.fill('D:/Project & CAD/');
  assert.equal(await text('path'), 'D:\\Project & CAD\\STRIPING-PLAN-LIBRARY.dwg');
  await directory.fill('\\\\server\\share\\Project & CAD\\' + 'a'.repeat(60));
  await selector.fill('SV-GAS-METER-DYN');
  assert.equal(await text('path'), (await directory.inputValue()) + '\\SURVEY-LIBRARY.dwg');
  const copy = page.locator('[data-copy]');
  await copy.click();
  assert.equal(await page.evaluate(() => window.copied), await text('path'));
  for (const width of [320,390,768,900,1440,1920]) {
    await page.setViewportSize({width,height:850});
    assert.ok(await page.locator('.tp-properties').evaluate(el =>
      el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), 'overflow at ' + width);
  }
  await directory.fill('relative');
  assert.ok(await copy.isDisabled());
  await selector.fill('R99-123 & test');
  assert.equal(await page.locator('.tp-detail a').getAttribute('href'), '/signs/cad/?palette=1&q=R99-123+%26+test');
  assert.ok(await page.locator('.tp-properties').isHidden());
  await page.getByRole('button',{name:'Clear search'}).click();
  await directory.fill('');
  assert.ok(await copy.isEnabled());
  assert.equal(await text('path'), 'C:\\CAD\\BLOCK-LIBRARIES\\SOCAL-SIGN-CATALOG.dwg');
  assert.deepEqual(errors,[]);
  console.log('PASS ATC properties, dynamic markers, folder and copy, invalid and empty states, 320–1920 px');
} finally {
  await browser.close();
}
