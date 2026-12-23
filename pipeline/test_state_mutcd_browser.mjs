// Offline Playwright + Chrome verification for Washington and Oregon MUTCD pages.
// Tests state-choice control, cross-page persistence, shareable ?state= URLs,
// no-JS fallback, Oregon Table I-1 diff styling, CA badge preservation,
// figure loading/legibility, and responsive light/dark layout at 390, 768, 1440 px.
//
// Usage:
//   PLAYWRIGHT_MODULE=... CHROME_BIN=... node pipeline/test_state_mutcd_browser.mjs [--screenshots <dir>] [--dist <dir>]
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const shotIdx = args.indexOf('--screenshots');
const shotDir = shotIdx >= 0 ? resolve(args[shotIdx + 1]) : '';
if (shotDir) mkdirSync(shotDir, { recursive: true });
const distIdx = args.indexOf('--dist');
const distDir = distIdx >= 0 ? resolve(args[distIdx + 1]) : '';

const moduleName = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(
  moduleName ? (moduleName.startsWith('file:') ? moduleName : pathToFileURL(resolve(moduleName)).href) : 'playwright'
);

const ROOT = process.cwd();
const SITE_CSS = readFileSync(join(ROOT, 'src/styles/site.css'), 'utf8')
  .replace(/^@import\s+['"][^'"]+['"];\s*/m, '');
const LEGAL_LISTS_CSS = readFileSync(join(ROOT, 'public/css/legal-lists.css'), 'utf8');
const READING_CSS = existsSync(join(ROOT, 'src/styles/reading.css'))
  ? readFileSync(join(ROOT, 'src/styles/reading.css'), 'utf8')
  : '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

function mdToHtmlBody(mdPath) {
  let raw = readFileSync(mdPath, 'utf8');
  let title = '';
  if (raw.startsWith('---\n')) {
    const end = raw.indexOf('\n---\n', 4);
    if (end !== -1) {
      const fm = raw.slice(4, end);
      const tm = fm.match(/^title:\s*(.+)$/m);
      if (tm) title = tm[1].trim().replace(/^["']|["']$/g, '');
      raw = raw.slice(end + 5);
    }
  }
  // Convert markdown ## headings to semantic <h2> tags with Starlight-style slug IDs
  const html = raw.replace(/^## (.+)$/gm, (_, heading) => {
    const slug = heading.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-');
    return `<h2 id="${slug}">${heading}</h2>`;
  });
  return { title, html };
}

function wrapPage(title, bodyHtml) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Street Design Studio</title>
<style>
:root[data-theme='light'], :root:not([data-theme]) {
  --sl-color-gray-1: #1c2429;
  --sl-color-gray-2: #394850;
  --sl-color-gray-3: #576870;
  --sl-color-gray-4: #99a7ae;
  --sl-color-gray-5: #d2d9dc;
  --sl-color-gray-6: #edf1f2;
  --sl-color-black: #ffffff;
  --sl-nav-height: 3.5rem;
}
:root[data-theme='dark'] {
  --sl-color-text: #e5eef2;
  --sl-color-white: #f4f8fa;
  --sl-color-gray-1: #e5eef2;
  --sl-color-gray-2: #c5d4db;
  --sl-color-gray-3: #9cb2bc;
  --sl-color-gray-4: #56707c;
  --sl-color-gray-5: #294652;
  --sl-color-gray-6: #0d2f3a;
  --sl-color-black: #001b23;
  --sl-nav-height: 3.5rem;
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: var(--sl-color-bg, #fff);
  color: var(--sl-color-text, #00242E);
  line-height: 1.55;
}
.page-wrap { max-width: 56rem; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
.page-wrap h1 { margin: 0 0 .8rem; font-size: clamp(1.4rem, 3vw, 2rem); line-height: 1.2; }
.sl-markdown-content { min-width: 0; overflow-wrap: break-word; }
.sl-markdown-content a { color: var(--sl-color-accent); }
.sl-markdown-content h2 { margin: 1.75rem 0 .6rem; font-size: 1.28rem; line-height: 1.3; }
${LEGAL_LISTS_CSS}
${SITE_CSS}
${READING_CSS}
</style>
<script src="/js/mutcd-state.js"></script>
</head>
<body>
<main class="page-wrap">
  <h1>${title}</h1>
  <div class="sl-markdown-content">${bodyHtml}</div>
</main>
</body>
</html>`;
}

const DOC_ROUTES = {
  '/mutcd/1a/': 'src/content/docs/mutcd/1a.md',
  '/mutcd/2b/': 'src/content/docs/mutcd/2b.md',
  '/mutcd/3b/': 'src/content/docs/mutcd/3b.md',
  '/mutcd/6b/': 'src/content/docs/mutcd/6b.md',
  '/mutcd/8b/': 'src/content/docs/mutcd/8b.md',
  '/mutcd/9e/': 'src/content/docs/mutcd/9e.md',
  '/wa-mutcd/': 'src/content/docs/wa-mutcd/index.md',
  '/or-mutcd/': 'src/content/docs/or-mutcd/index.md',
};

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);

  if (distDir) {
    let target = join(distDir, pathname.replace(/^\/+/, ''));
    if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
    if (existsSync(target) && !statSync(target).isDirectory()) {
      res.writeHead(200, { 'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream' });
      res.end(readFileSync(target));
      return;
    }
  }

  if (DOC_ROUTES[pathname]) {
    const { title, html } = mdToHtmlBody(join(ROOT, DOC_ROUTES[pathname]));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(wrapPage(title, html));
    return;
  }

  const pubPath = join(ROOT, 'public', pathname.replace(/^\/+/, ''));
  if (existsSync(pubPath) && !statSync(pubPath).isDirectory()) {
    res.writeHead(200, { 'Content-Type': MIME[extname(pubPath).toLowerCase()] || 'application/octet-stream' });
    res.end(readFileSync(pubPath));
    return;
  }

  // Return lightweight transparent 1x1 SVG placeholder for unrelated federal page scans/signs not bundled in git
  if (pathname.startsWith('/figs/mutcd/') || pathname.startsWith('/signs/')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/>');
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const FORBIDDEN_RE = /\b(?:sha-?256|checksum|pipeline|verif(?:ied|y|ication)|provenance|archive[sd]?|build\s+notes?|TODO|TBD|QA)\b/i;

try {
  // 1. Interactive state-choice control, cross-page persistence, URL sync, CA badges, Table I-1 styling
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${base}/mutcd/2b/`, { waitUntil: 'networkidle' });

  // Fresh visit (no URL param, no localStorage): both WA and OR blocks visible
  assert.equal(await page.locator('#wa-2b21').isVisible(), true, 'WA 2B.21 visible on fresh load');
  assert.equal(await page.locator('#or-2b21').isVisible(), true, 'OR 2B.21 visible on fresh load');
  assert.equal(await page.locator('#wa-2b60').isVisible(), true, 'WA 2B.60 visible on fresh load');
  assert.equal(await page.locator('#or-2b60').isVisible(), true, 'OR 2B.60 visible on fresh load');

  // Existing CA badge sits directly beside WA and OR badges
  const meta2b21 = await page.locator('[id="2b21"] ~ .secmeta').first().innerText();
  assert.ok(meta2b21.includes('CA amended') || meta2b21.includes('CA MUTCD'), 'CA badge present on 2B.21');
  assert.ok(meta2b21.includes('WA: WAC 468-95-045'), 'WA badge present on 2B.21');
  assert.ok(meta2b21.includes('OR Supplement'), 'OR badge present on 2B.21');

  // Switch to Federal only -> all WA and OR blocks hidden, URL synced, localStorage saved
  await page.getByRole('button', { name: 'Federal only' }).click();
  assert.equal(await page.locator('#wa-2b21').isVisible(), false, 'WA hidden in Federal only');
  assert.equal(await page.locator('#or-2b21').isVisible(), false, 'OR hidden in Federal only');
  assert.equal(new URL(page.url()).searchParams.get('state'), 'fed');
  assert.equal(await page.evaluate(() => localStorage.getItem('sds-mutcd-state')), 'fed');
  assert.equal(await page.getByRole('button', { name: 'Federal only' }).getAttribute('aria-pressed'), 'true');

  // Clicking WA badge while in Federal-only mode auto-reveals Washington view
  await page.locator('a.badge.wa-amend[href="#wa-2b21"]').click();
  assert.equal(await page.locator('#wa-2b21').isVisible(), true, 'WA badge reveals WA block');
  assert.equal(await page.locator('#or-2b21').isVisible(), false, 'OR stays hidden in WA view');
  assert.equal(new URL(page.url()).searchParams.get('state'), 'wa');

  // Switch to Oregon -> OR visible, WA hidden, Oregon Table I-1 del/ins styling verified
  await page.getByRole('button', { name: 'Oregon' }).click();
  assert.equal(await page.locator('#or-2b60').isVisible(), true, 'OR 2B.60 visible in Oregon view');
  assert.equal(await page.locator('#wa-2b60').isVisible(), false, 'WA 2B.60 hidden in Oregon view');
  assert.equal(new URL(page.url()).searchParams.get('state'), 'or');

  const diffStyle = await page.locator('#or-2b60').evaluate((el) => {
    const del = el.querySelector('del.or-del');
    const ins = el.querySelector('ins.or-ins');
    return {
      delLine: getComputedStyle(del).textDecorationLine,
      delColor: getComputedStyle(del).color,
      insLine: getComputedStyle(ins).textDecorationLine,
      insColor: getComputedStyle(ins).color,
    };
  });
  assert.ok(diffStyle.delLine.includes('line-through'), `OR del must be struck through: ${diffStyle.delLine}`);
  assert.ok(diffStyle.insLine.includes('underline'), `OR ins must be underlined: ${diffStyle.insLine}`);
  assert.notEqual(diffStyle.delColor, diffStyle.insColor, 'OR del and ins colors must differ');

  // Remembered across pages: navigate to /mutcd/3b/ without ?state= -> restores Oregon and syncs URL
  await page.goto(`${base}/mutcd/3b/`, { waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).searchParams.get('state'), 'or', 'State choice persisted across pages into URL');
  assert.equal(await page.locator('#or-3b19').isVisible(), true, 'OR 3B.19 visible after page change');
  assert.equal(await page.locator('#wa-3b19').isVisible(), false, 'WA 3B.19 hidden in persisted OR view');

  // Chapter without OR amendments (1A) shows calm chapter note; Part 6 (6B) shows OTTCH note
  await page.goto(`${base}/mutcd/1a/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.state-ch-note[data-ch-note="or"]').isVisible(), true, 'Empty OR note visible on 1A');
  await page.goto(`${base}/mutcd/6b/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.state-ch-note[data-ch-note="or"]').isVisible(), true, 'OTTCH note visible on 6B');
  await page.getByRole('button', { name: 'Washington' }).click();
  assert.equal(await page.locator('#wa-6b04 table.wa-table').isVisible(), true, 'WA Table 6B-1 visible on 6B');

  // 2. Shared URL (?state=or on 8B) in a clean browser context
  const freshOr = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageOr = await freshOr.newPage();
  pageOr.on('pageerror', (e) => errors.push(e.message));
  await pageOr.goto(`${base}/mutcd/8b/?state=or`, { waitUntil: 'networkidle' });
  assert.equal(await pageOr.locator('#or-8b28').isVisible(), true, 'New Oregon Section 8B.28 visible on ?state=or');
  assert.equal(await pageOr.locator('.state-toc-item[data-state="or"]').isVisible(), true, '8B.28 TOC item visible on ?state=or');
  await pageOr.getByRole('button', { name: 'Federal only' }).click();
  assert.equal(await pageOr.locator('#or-8b28').isVisible(), false, '8B.28 hidden in Federal only');
  assert.equal(await pageOr.locator('.state-toc-item[data-state="or"]').isVisible(), false, '8B.28 TOC hidden in Federal only');
  await freshOr.close();

  // 3. No-JavaScript readability: all WA and OR blocks visible when JS is disabled
  const noJsCtx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const noJsPage = await noJsCtx.newPage();
  await noJsPage.goto(`${base}/mutcd/2b/`, { waitUntil: 'load' });
  assert.equal(await noJsPage.locator('#wa-2b21').isVisible(), true, 'WA block visible without JS');
  assert.equal(await noJsPage.locator('#or-2b21').isVisible(), true, 'OR block visible without JS');
  assert.equal(await noJsPage.locator('#wa-2b60').isVisible(), true, 'WA 2B.60 visible without JS');
  assert.equal(await noJsPage.locator('#or-2b60').isVisible(), true, 'OR 2B.60 visible without JS');
  await noJsPage.goto(`${base}/mutcd/8b/`, { waitUntil: 'load' });
  assert.equal(await noJsPage.locator('#or-8b28').isVisible(), true, 'OR 8B.28 visible without JS');
  await noJsCtx.close();

  // 4. Responsive (390, 768, 1440 px) + Light & Dark checks + Oregon figure loading & legibility
  const checkPages = [
    { path: '/mutcd/2b/?state=or', name: 'mutcd-2b-or', hasFigs: true },
    { path: '/mutcd/2b/?state=wa', name: 'mutcd-2b-wa', hasFigs: false },
    { path: '/mutcd/8b/?state=or', name: 'mutcd-8b-or', hasFigs: true },
    { path: '/mutcd/6b/?state=wa', name: 'mutcd-6b-wa', hasFigs: false },
    { path: '/wa-mutcd/', name: 'wa-mutcd', hasFigs: false },
    { path: '/or-mutcd/', name: 'or-mutcd', hasFigs: true },
  ];

  for (const theme of ['light', 'dark']) {
    for (const width of [390, 768, 1440]) {
      const height = width === 390 ? 844 : 900;
      await page.setViewportSize({ width, height });
      for (const spec of checkPages) {
        await page.goto(`${base}${spec.path}`, { waitUntil: 'networkidle' });
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        // Ensure all lazy Oregon images are scrolled/eager-loaded for real pixel verification
        if (spec.hasFigs) {
          await page.evaluate(async () => {
            const imgs = [...document.querySelectorAll('.state-fig img')];
            for (const img of imgs) {
              img.loading = 'eager';
              if (!img.complete) {
                await new Promise((res) => { img.onload = res; img.onerror = res; });
              }
            }
          });
        }
        const metrics = await page.evaluate((minFigW) => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const figs = [...document.querySelectorAll('.state-fig img')].filter((i) => i.offsetParent !== null);
          const badFigs = figs
            .map((i) => ({ src: i.getAttribute('src'), complete: i.complete, nw: i.naturalWidth, rw: Math.round(i.getBoundingClientRect().width) }))
            .filter((f) => !f.complete || f.nw <= 0 || f.rw < minFigW);
          const bodyText = document.querySelector('main')?.innerText || '';
          return { overflow, figCount: figs.length, badFigs, bodyText };
        }, width === 390 ? 280 : 480);

        assert.ok(
          metrics.overflow <= 1,
          `${spec.path} (${width}px, ${theme}) horizontal overflow: +${metrics.overflow}px`
        );
        if (spec.hasFigs) {
          assert.ok(metrics.figCount > 0, `${spec.path} expected visible Oregon figures`);
          assert.deepEqual(metrics.badFigs, [], `${spec.path} (${width}px) unloaded or undersized figures`);
        }
        if (spec.name === 'wa-mutcd' || spec.name === 'or-mutcd') {
          const m = metrics.bodyText.match(FORBIDDEN_RE);
          assert.equal(m, null, `${spec.path} contains forbidden copy token: ${m?.[0]}`);
        }
        // Check WA small-caps style on /wa-mutcd/
        if (spec.name === 'wa-mutcd' && width === 1440 && theme === 'light') {
          const sc = await page.locator('.sc').first().evaluate((el) => getComputedStyle(el).fontVariantCaps);
          assert.equal(sc, 'small-caps', 'WA .sc spans must render as small-caps');
        }
        // Save visual inspection screenshots for key views
        if (shotDir && (spec.name === 'mutcd-2b-or' || spec.name === 'mutcd-2b-wa' || spec.name === 'mutcd-8b-or' || spec.name === 'wa-mutcd' || spec.name === 'or-mutcd')) {
          if (spec.name === 'mutcd-2b-or') {
            await page.locator('[id="2b20"]').scrollIntoViewIfNeeded();
          } else if (spec.name === 'mutcd-8b-or') {
            await page.locator('#or-8b28').scrollIntoViewIfNeeded();
          } else {
            await page.evaluate(() => window.scrollTo(0, 0));
          }
          await page.screenshot({ path: join(shotDir, `${spec.name}-${width}-${theme}.png`), fullPage: false });
        }
      }
    }
  }

  // Verify all 15 Oregon figure sheets load on /or-mutcd/
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/or-mutcd/`, { waitUntil: 'networkidle' });
  const allOrFigs = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('.state-fig img')];
    for (const img of imgs) {
      img.loading = 'eager';
      if (!img.complete) await new Promise((res) => { img.onload = res; img.onerror = res; });
    }
    return imgs.map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width) }));
  });
  assert.equal(allOrFigs.length, 15, 'All 15 Oregon figure sheets must be rendered on /or-mutcd/');
  assert.ok(allOrFigs.every((f) => f.ok && f.w >= 500), `All 15 OR figures must load cleanly at readable size: ${JSON.stringify(allOrFigs.filter((f) => !f.ok || f.w < 500))}`);

  assert.deepEqual(errors, [], `Uncaught page errors: ${errors.join('; ')}`);
  console.log('PASS: WA/OR MUTCD browser test (state switcher, persistence, URL sync, no-JS, Table I-1, CA badges, 15 figures, 390/768/1440 light & dark)');
  await context.close();
} finally {
  await browser.close();
  server.close();
}
