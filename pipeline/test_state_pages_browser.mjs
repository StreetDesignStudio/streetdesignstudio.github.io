// Playwright + Chrome end-to-end test for West Coast state pages, sidebar States group,
// all-state regions directory, search discovery, and desktop (1440px) + mobile (390px) QA.
// Usage: PLAYWRIGHT_MODULE=... CHROME_BIN=... node pipeline/test_state_pages_browser.mjs <dist-dir> [--screenshots <dir>]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const distArg = args.find(a => !a.startsWith('--'));
assert.ok(distArg, 'Pass the built site directory as the first argument');
const distDir = resolve(distArg);
const shotIdx = args.indexOf('--screenshots');
const shotDir = shotIdx >= 0 ? resolve(args[shotIdx + 1]) : '';
if (shotDir) mkdirSync(shotDir, { recursive: true });

const moduleName = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(
  moduleName ? (moduleName.startsWith('file:') ? moduleName : pathToFileURL(resolve(moduleName)).href) : 'playwright'
);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_filter': 'application/octet-stream',
  '.pagefind': 'application/octet-stream',
};

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  let target = join(distDir, rel);
  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
  if (!existsSync(target) && existsSync(target + '.html')) target += '.html';
  if (!existsSync(target) || statSync(target).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const type = MIME[extname(target).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  res.end(readFileSync(target));
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return route.continue();
    return route.abort();
  });

  async function checkLayout(routePath, width, height, shotName = '') {
    await page.setViewportSize({ width, height });
    await page.goto(base + routePath, { waitUntil: 'networkidle' });
    const metrics = await page.evaluate(() => {
      const h1s = [...document.querySelectorAll('main h1')];
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        scrollHeight: document.documentElement.scrollHeight,
        h1Count: h1s.length,
        h1Text: h1s[0]?.textContent?.trim() || '',
      };
    });
    assert.equal(metrics.h1Count, 1, `${routePath} (${width}px) must have exactly one h1`);
    assert.ok(
      metrics.scrollWidth <= metrics.innerWidth + 1,
      `${routePath} (${width}px) overflows horizontally: ${metrics.scrollWidth} > ${metrics.innerWidth}`
    );
    if (shotDir && shotName) {
      await page.screenshot({ path: join(shotDir, shotName), fullPage: false });
    }
    return metrics;
  }

  // 1a. Default focus mode: verify Header Browse dropdown exposes West Coast states.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + '/ca-mutcd/3b/', { waitUntil: 'networkidle' });
  await page.locator('header .studio-browse > summary').click();
  await page.waitForSelector('header .studio-browse a[href="/states/"]', { state: 'visible' });
  await page.keyboard.press('Escape');

  // 1b. Show sidebars via Settings (same control tested by test_site_navigation.py) and verify the top-level States sidebar group.
  await page.locator('header .settings-menu > summary').click();
  await page.locator('header select[data-pref="panels"]').selectOption('auto');
  await page.keyboard.press('Escape');
  await page.waitForSelector('nav.sidebar [data-sds-states-nav] a[href="/states/washington/"]', { state: 'visible' });
  const statesLinks = await page.locator('nav.sidebar [data-sds-states-nav] a').allTextContents();
  assert.deepEqual(statesLinks, ['All states', 'California', 'Washington', 'Oregon']);

  // Click 1: Washington from sidebar
  await page.locator('nav.sidebar [data-sds-states-nav] a[href="/states/washington/"]').click();
  await page.waitForURL('**/states/washington/');
  await checkLayout('/states/washington/', 1440, 900, 'desktop1440-states-washington.png');

  // Click 2: City of Seattle from Washington page
  await page.locator('a.state-agency-card[href="/states/washington/city-of-seattle/"]').click();
  await page.waitForURL('**/states/washington/city-of-seattle/');
  await checkLayout('/states/washington/city-of-seattle/', 1440, 900, 'desktop1440-seattle.png');

  // Verify instant filter and direct PDF link (Click 3 target)
  await page.fill('#state-record-filter', '422');
  const seattleFiltered = await page.locator('table.state-records tbody tr:not([hidden])').count();
  assert.ok(seattleFiltered >= 1, 'Seattle filter for 422 must show matching drawing');
  const seattlePdf = await page.locator('table.state-records tbody tr:not([hidden]) a.state-file-link').first().getAttribute('href');
  assert.ok(seattlePdf && seattlePdf.startsWith('https://'), 'Seattle drawing must expose direct HTTPS PDF link');

  // 2. Portland (OR) 3-click journey: sidebar Oregon -> PBOT -> PDF link, plus ODOT DGN link.
  await page.locator('nav.sidebar [data-sds-states-nav] a[href="/states/oregon/"]').click();
  await page.waitForURL('**/states/oregon/');
  await checkLayout('/states/oregon/', 1440, 900, 'desktop1440-states-oregon.png');
  await page.locator('a.state-agency-card[href="/states/oregon/pbot/"]').click();
  await page.waitForURL('**/states/oregon/pbot/');
  await checkLayout('/states/oregon/pbot/', 1440, 900, 'desktop1440-portland-pbot.png');
  assert.ok(await page.locator('table.state-records tbody tr a.state-file-link').count() > 200, 'PBOT must list 200+ drawings');

  await page.goto(base + '/states/oregon/odot/', { waitUntil: 'networkidle' });
  await page.fill('#state-record-filter', 'TM200');
  const odotRow = page.locator('table.state-records tbody tr:not([hidden])').first();
  assert.ok((await odotRow.textContent()).includes('TM200'));
  assert.ok(await odotRow.locator('a.state-file-link', { hasText: 'PDF' }).count() >= 1);
  assert.ok(await odotRow.locator('a.state-file-link', { hasText: 'DGN' }).count() >= 1);

  // 3. California 3-click journeys: Oakland, Sacramento, and preserved LA links.
  await page.locator('nav.sidebar [data-sds-states-nav] a[href="/states/california/"]').click();
  await page.waitForURL('**/states/california/');
  await checkLayout('/states/california/', 1440, 900, 'desktop1440-states-california.png');
  for (const laHref of ['/regions/ladot/', '/regions/la-boe/', '/boe/street-design/', '/cities/']) {
    assert.ok(await page.locator(`main a[href="${laHref}"]`).count() >= 1, `California page must link ${laHref}`);
  }
  await page.locator('a.state-agency-card[href="/states/california/oakland/"]').click();
  await page.waitForURL('**/states/california/oakland/');
  assert.ok(await page.locator('table.state-records tbody tr a.state-file-link').count() >= 149);
  await checkLayout('/states/california/oakland/', 1440, 900, 'desktop1440-oakland.png');

  await page.goto(base + '/states/california/city-of-sacramento/', { waitUntil: 'networkidle' });
  assert.ok(await page.locator('table.state-records tbody tr a.state-file-link').count() >= 200);
  await checkLayout('/states/california/city-of-sacramento/', 1440, 900, 'desktop1440-sacramento.png');

  // 4. States hub + /regions/ all-state directory (desktop + mobile budget).
  await checkLayout('/states/', 1440, 900, 'desktop1440-states-hub.png');
  await checkLayout('/regions/', 1440, 900, 'desktop1440-regions.png');
  for (const href of ['/states/', '/states/california/', '/states/washington/', '/states/oregon/', '/regions/ladot/', '/regions/la-boe/']) {
    assert.ok(await page.locator(`main a[href="${href}"]`).count() >= 1, `/regions/ must link ${href}`);
  }

  // 5. Search discovery via /search/ (direct catalog + reindexed Pagefind).
  for (const [q, expectedRoute] of [
    ['Seattle', '/states/washington/city-of-seattle/'],
    ['Portland PBOT', '/states/oregon/pbot/'],
    ['Oakland', '/states/california/oakland/'],
    ['Sacramento', '/states/california/city-of-sacramento/'],
    ['ODOT TM200', '/states/oregon/odot/'],
  ]) {
    await page.goto(base + '/search/?q=' + encodeURIComponent(q), { waitUntil: 'networkidle' });
    await page.waitForFunction(
      route => [...document.querySelectorAll('#standards-results a')].some(a => {
        const href = a.getAttribute('href') || '';
        return href === route || href.startsWith(route + '#');
      }),
      expectedRoute,
      { timeout: 10000 }
    );
  }
  await checkLayout('/search/?q=ODOT+TM200', 1440, 900, 'desktop1440-search-odot.png');

  // 6. Mobile 390px visual QA across state hub, state list, agency table, and regions directory.
  await checkLayout('/states/', 390, 844, 'mobile390-states-hub.png');
  await checkLayout('/states/washington/', 390, 844, 'mobile390-states-washington.png');
  await checkLayout('/states/washington/city-of-seattle/', 390, 844, 'mobile390-seattle.png');
  await checkLayout('/states/oregon/pbot/', 390, 844, 'mobile390-portland-pbot.png');
  const regionsMobile = await checkLayout('/regions/', 390, 844, 'mobile390-regions.png');
  assert.ok(
    regionsMobile.scrollHeight <= 5 * 844,
    `/regions/ mobile height ${regionsMobile.scrollHeight}px exceeds 5-screen budget (${5 * 844}px)`
  );

  // Verify mobile sidebar menu opens and exposes States links.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/states/washington/city-of-seattle/', { waitUntil: 'networkidle' });
  await page.locator('button.sl-menu-button').click();
  await page.waitForSelector('nav.sidebar [data-sds-states-nav] a[href="/states/oregon/"]', { state: 'visible' });
  if (shotDir) {
    await page.screenshot({ path: join(shotDir, 'mobile390-sidebar-states.png'), fullPage: false });
  }

  assert.deepEqual(errors, [], `Browser page errors: ${errors.join('; ')}`);
  console.log('PASS: West Coast state pages, States sidebar group, /regions/ all-state directory, search (Seattle/Portland/Oakland/Sacramento/ODOT TM200), and 1440px/390px responsive QA.');
} finally {
  await browser.close();
  server.close();
}
