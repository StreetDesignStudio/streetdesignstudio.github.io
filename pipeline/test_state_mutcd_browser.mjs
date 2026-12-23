// Offline Playwright + Chrome verification for California, Washington, and Oregon MUTCD layouts.
// Verifies:
// - 4-choice sticky view switch (Federal only / California / Washington / Oregon), visible after
//   scrolling 5,000 px, clearing fixed header + mobile TOC, never covering anchor targets
// - California, Washington, and Oregon change notices, changed sections list, and contents chips
// - Non-orphaned contents chips (glued to last word of section title)
// - Oregon Marked / Clean text toggle, pure-CSS Clean mode, official-presentation note, persistence,
//   and no-JS Marked default
// - Phone figure viewer reusing site.js .sss-lb: opens large with scroll/pan, visible >=40px close
//   button, Escape, focus return, and no-JS direct image link
// - Compact block headers (1 row at 1280, <=2 rows at 390, Official link on citation line)
// - Quiet WA Rule history disclosure (closed by default, opens on click) and WAC Table 6B-1
//   real caption + zero zebra striping
// - Grouped reader contents + Back to contents on /wa-mutcd/ and /or-mutcd/, and shared
//   'State and federal manuals' row on all 4 overviews (/mutcd/, /ca-mutcd/, /wa-mutcd/, /or-mutcd/)
// - Zero horizontal overflow and >=40px phone tap targets at 390, 768, and 1280 px (light & dark),
//   waiting for fonts, image decode, and double rAF paint before every screenshot.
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
const SHELL_CSS = existsSync(join(ROOT, 'src/styles/shell.css'))
  ? readFileSync(join(ROOT, 'src/styles/shell.css'), 'utf8')
  : '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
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
  --sl-nav-height: 3.25rem;
  --sl-mobile-toc-height: 0rem;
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
  --sl-nav-height: 3.25rem;
  --sl-mobile-toc-height: 0rem;
}
@media (max-width: 71.99rem) {
  :root[data-theme='light'], :root:not([data-theme]), :root[data-theme='dark'] {
    --sl-mobile-toc-height: 2.75rem;
  }
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  padding-top: calc(var(--sl-nav-height) + var(--sl-mobile-toc-height));
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: var(--sl-color-bg, #fff);
  color: var(--sl-color-text, #00242E);
  line-height: 1.55;
}
header.header {
  position: fixed;
  top: 0; left: 0; right: 0;
  height: var(--sl-nav-height);
  z-index: 20;
  display: flex;
  align-items: center;
  padding: 0 1rem;
  background: var(--sl-color-bg-nav, #fff);
}
mobile-starlight-toc nav {
  display: none;
  position: fixed;
  top: var(--sl-nav-height);
  left: 0; right: 0;
  height: var(--sl-mobile-toc-height);
  z-index: 15;
  align-items: center;
  padding: 0 1rem;
  font-size: .85rem;
  font-weight: 600;
  background: var(--sl-color-bg-nav, #fff);
  border-bottom: 1px solid var(--sl-color-gray-5);
}
@media (max-width: 71.99rem) {
  mobile-starlight-toc nav { display: flex; }
}
.page-wrap { max-width: 56rem; margin: 0 auto; padding: 1rem 1rem 3rem; }
.page-wrap h1 { margin: 0 0 .8rem; font-size: clamp(1.4rem, 3vw, 2rem); line-height: 1.2; }
.sl-markdown-content { min-width: 0; overflow-wrap: break-word; }
.sl-markdown-content > * + * { margin-top: 1rem; }
.sl-markdown-content a { color: var(--sl-color-accent); }
.sl-markdown-content h2 { margin: 1.75rem 0 .6rem; font-size: 1.28rem; line-height: 1.3; }
${LEGAL_LISTS_CSS}
${SITE_CSS}
${READING_CSS}
${SHELL_CSS}
</style>
<script src="/js/mutcd-state.js"></script>
<script src="/js/site.js" defer></script>
</head>
<body>
<header class="header"><div class="sss-header"><span class="site-title">Street Design Studio</span></div></header>
<mobile-starlight-toc><nav aria-label="On this page">On this page</nav></mobile-starlight-toc>
<main class="page-wrap">
  <h1>${title}</h1>
  <div class="sl-markdown-content">${bodyHtml}</div>
</main>
</body>
</html>`;
}

const DOC_ROUTES = {
  '/mutcd/': 'src/content/docs/mutcd/index.md',
  '/ca-mutcd/': 'src/content/docs/ca-mutcd/index.md',
  '/mutcd/1a/': 'src/content/docs/mutcd/1a.md',
  '/mutcd/2b/': 'src/content/docs/mutcd/2b.md',
  '/mutcd/3b/': 'src/content/docs/mutcd/3b.md',
  '/mutcd/6b/': 'src/content/docs/mutcd/6b.md',
  '/mutcd/8b/': 'src/content/docs/mutcd/8b.md',
  '/mutcd/9e/': 'src/content/docs/mutcd/9e.md',
  '/wa-mutcd/': 'src/content/docs/wa-mutcd/index.md',
  '/or-mutcd/': 'src/content/docs/or-mutcd/index.md',
};

async function waitForPaint(page, { loadFigs = false } = {}) {
  await page.evaluate(async (eagerFigs) => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    if (eagerFigs) {
      const imgs = [...document.querySelectorAll('.state-fig img')];
      for (const img of imgs) {
        img.loading = 'eager';
        if (!img.complete) {
          await new Promise((r) => {
            img.addEventListener('load', r, { once: true });
            img.addEventListener('error', r, { once: true });
          });
        }
        if (typeof img.decode === 'function') {
          try { await img.decode(); } catch {}
        }
      }
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, loadFigs);
}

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

  if (pathname.startsWith('/figs/mutcd/') || pathname.startsWith('/signs/') || pathname.startsWith('/thumbs/')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/>');
    return;
  }

  if (pathname === '/data/previews.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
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
  // 1. State switch (Federal / CA / WA / OR), notices, changed sections list, persistence, URL sync
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${base}/mutcd/2b/`, { waitUntil: 'networkidle' });
  await waitForPaint(page);

  // Fresh visit (no saved choice): all three states' notices, chips, and WA/OR blocks show equally
  const freshCheck = await page.evaluate(() => {
    const s2b21 = document.getElementById('2b21');
    // Walk to .state-notices for 2B.21
    let el = s2b21.nextElementSibling;
    while (el && !el.classList.contains('state-notices')) el = el.nextElementSibling;
    const visStates = [...el.querySelectorAll('.state-notice')]
      .filter((p) => getComputedStyle(p).display !== 'none')
      .map((p) => p.getAttribute('data-state'));
    const toc2b21 = document.querySelector('.sec-toc a[href="#2b21"]').closest('li');
    const visChips = [...toc2b21.querySelectorAll('.toc-chip')]
      .filter((c) => getComputedStyle(c).display !== 'none')
      .map((c) => c.getAttribute('data-state'));
    return { visStates, visChips };
  });
  assert.deepEqual(freshCheck.visStates, ['ca', 'wa', 'or'], 'All 3 change notices visible on fresh load');
  assert.deepEqual(freshCheck.visChips, ['ca', 'wa', 'or'], 'All 3 TOC chips visible on fresh load');
  assert.equal(await page.locator('#wa-2b21').isVisible(), true, 'WA 2B.21 visible on fresh load');
  assert.equal(await page.locator('#or-2b21').isVisible(), true, 'OR 2B.21 visible on fresh load');

  // Switch to Federal only -> all notices, chips, WA/OR blocks hidden; existing CA .secmeta badge stays visible!
  await page.getByRole('button', { name: 'Federal only' }).click();
  assert.equal(await page.locator('#wa-2b21').isVisible(), false, 'WA hidden in Federal only');
  assert.equal(await page.locator('#or-2b21').isVisible(), false, 'OR hidden in Federal only');
  assert.equal(await page.locator('.state-notice').first().isVisible(), false, 'Change notices hidden in Federal only');
  assert.equal(await page.locator('.sec-toc .toc-chip').first().isVisible(), false, 'TOC chips hidden in Federal only');
  assert.equal(await page.locator('.secmeta a.badge.ca-amend[href="/ca-mutcd/2b/#2b21"]').isVisible(), true, 'Existing CA badge stays visible in Federal only');
  assert.equal(new URL(page.url()).searchParams.get('state'), 'fed');
  assert.equal(await page.evaluate(() => localStorage.getItem('sds-mutcd-state')), 'fed');

  // Switch to California -> CA notices + CA changed list + CA TOC chips visible; WA/OR hidden; ca-same has NO notice
  await page.getByRole('button', { name: 'California' }).click();
  assert.equal(new URL(page.url()).searchParams.get('state'), 'ca');
  assert.equal(await page.evaluate(() => localStorage.getItem('sds-mutcd-state')), 'ca');
  assert.equal(await page.locator('.state-changed-strip[data-changed-for="ca"]').isVisible(), true, 'CA changed sections strip visible');
  assert.equal(await page.locator('.state-notice[data-state="ca"]').first().isVisible(), true, 'CA notice visible in CA view');
  assert.equal(await page.locator('.state-notice[data-state="wa"]').first().isVisible(), false, 'WA notice hidden in CA view');
  assert.equal(await page.locator('.state-notice[data-state="or"]').first().isVisible(), false, 'OR notice hidden in CA view');
  assert.equal(await page.locator('#wa-2b21').isVisible(), false, 'WA block hidden in CA view');
  assert.equal(await page.locator('#or-2b21').isVisible(), false, 'OR block hidden in CA view');
  const caNotice2b21 = await page.locator('.state-notice[data-state="ca"] a[href="/ca-mutcd/2b/#2b21"]').locator('..').innerText();
  assert.equal(caNotice2b21.trim(), 'California amends this section. Read CA MUTCD 2B.21.');

  // Verify ca-same section (2B.08 on 2b or 1A.02 on 1a) has NO CA notice
  await page.goto(`${base}/mutcd/1a/`, { waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).searchParams.get('state'), 'ca', 'California choice persists across chapters');
  const sameHasNotice = await page.evaluate(() => {
    const anc = document.getElementById('1a02');
    let el = anc.nextElementSibling;
    while (el && !el.classList.contains('anchor')) {
      if (el.classList.contains('state-notices')) return true;
      el = el.nextElementSibling;
    }
    return false;
  });
  assert.equal(sameHasNotice, false, 'CA-same section 1A.02 must not have a California change notice');

  // Switch to Washington on 2B -> WA notice/block/changed-list visible; CA & OR notices hidden
  await page.goto(`${base}/mutcd/2b/?state=wa`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.state-changed-strip[data-changed-for="wa"]').isVisible(), true, 'WA changed strip visible');
  assert.equal(await page.locator('.state-notice[data-state="wa"]').first().isVisible(), true, 'WA notice visible');
  assert.equal(await page.locator('.state-notice[data-state="ca"]').first().isVisible(), false, 'CA notice hidden in WA view');
  assert.equal(await page.locator('.state-notice[data-state="or"]').first().isVisible(), false, 'OR notice hidden in WA view');
  assert.equal(await page.locator('#wa-2b21').isVisible(), true);
  assert.equal(await page.locator('#or-2b21').isVisible(), false);

  // Switch to Oregon on 2B -> OR notice/block/changed-list visible; CA & WA notices hidden
  await page.getByRole('button', { name: 'Oregon' }).click();
  assert.equal(new URL(page.url()).searchParams.get('state'), 'or');
  assert.equal(await page.locator('.state-changed-strip[data-changed-for="or"]').isVisible(), true, 'OR changed strip visible');
  assert.equal(await page.locator('.state-notice[data-state="or"]').first().isVisible(), true, 'OR notice visible');
  assert.equal(await page.locator('.state-notice[data-state="ca"]').first().isVisible(), false, 'CA notice hidden in OR view');
  assert.equal(await page.locator('.state-notice[data-state="wa"]').first().isVisible(), false, 'WA notice hidden in OR view');
  const orNotice2b20 = await page.locator('#or-2b20').evaluate(() => {
    const a = document.querySelector('.state-notice[data-state="or"] a[href="#or-2b20"]');
    return a ? a.closest('.state-notice').innerText.trim() : '';
  });
  assert.ok(orNotice2b20.startsWith('Oregon changes Paragraphs 01 and 01A and Figure 2B-2.'), `Unexpected 2B.20 notice: ${orNotice2b20}`);

  // 2. Sticky switch stays visible after scrolling 5,000 px & anchor jumps are NOT covered (1280px & 390px)
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    await page.goto(`${base}/mutcd/2b/?state=or`, { waitUntil: 'networkidle' });
    await waitForPaint(page);

    await page.evaluate(() => window.scrollTo(0, 5000));
    await waitForPaint(page);
    const stickyMetrics = await page.evaluate(() => {
      const bar = document.querySelector('.mutcd-state-bar');
      const header = document.querySelector('header.header');
      const mtoc = document.querySelector('mobile-starlight-toc nav');
      const br = bar.getBoundingClientRect();
      const hr = header ? header.getBoundingClientRect() : { bottom: 0 };
      const mr = mtoc && getComputedStyle(mtoc).display !== 'none' ? mtoc.getBoundingClientRect() : { bottom: 0 };
      const chromeBottom = Math.max(hr.bottom, mr.bottom);
      return {
        scrollY: window.scrollY,
        top: Math.round(br.top),
        bottom: Math.round(br.bottom),
        height: Math.round(br.height),
        chromeBottom: Math.round(chromeBottom),
        vh: window.innerHeight,
      };
    });
    assert.ok(stickyMetrics.scrollY >= 4900, `Expected >=4900px scroll at ${vp.width}px`);
    assert.ok(stickyMetrics.top >= stickyMetrics.chromeBottom - 2, `Sticky bar covered by header/mobile TOC at ${vp.width}px: ${JSON.stringify(stickyMetrics)}`);
    assert.ok(stickyMetrics.bottom <= stickyMetrics.vh, `Sticky bar not visible after 5000px scroll at ${vp.width}px`);
    assert.ok(stickyMetrics.height <= 64, `Sticky bar taller than one compact row at ${vp.width}px: ${stickyMetrics.height}px`);

    // Click anchor in changed sections list (after scrolling back to top) and verify target heading clears sticky bar
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForPaint(page);
    await page.locator('.state-changed-strip[data-changed-for="or"] a[href="#2b21"]').click();
    await waitForPaint(page);
    const ancCheck = await page.evaluate(() => {
      const bar = document.querySelector('.mutcd-state-bar').getBoundingClientRect();
      const anc = document.getElementById('2b21');
      const h2 = anc.nextElementSibling;
      const hr = h2.getBoundingClientRect();
      return { barBottom: Math.round(bar.bottom), h2Top: Math.round(hr.top) };
    });
    assert.ok(ancCheck.h2Top >= ancCheck.barBottom - 2, `Anchor #2b21 covered by sticky bar at ${vp.width}px: ${JSON.stringify(ancCheck)}`);

    // Click top-of-section notice link (#or-2b21) and verify OR block clears sticky bar
    await page.locator('.state-notice[data-state="or"] a[href="#or-2b21"]').click();
    await waitForPaint(page);
    const orAncCheck = await page.evaluate(() => {
      const bar = document.querySelector('.mutcd-state-bar').getBoundingClientRect();
      const blk = document.getElementById('or-2b21').getBoundingClientRect();
      return { barBottom: Math.round(bar.bottom), blkTop: Math.round(blk.top) };
    });
    assert.ok(orAncCheck.blkTop >= orAncCheck.barBottom - 2, `Anchor #or-2b21 covered by sticky bar at ${vp.width}px: ${JSON.stringify(orAncCheck)}`);

    // Prev/Next changed-section stepping
    const nextBtn = page.locator('.mutcd-state-bar .msb-step-btn[data-step="1"]');
    assert.equal(await nextBtn.isVisible(), true, `Next changed section button visible at ${vp.width}px`);
    const yBefore = await page.evaluate(() => window.scrollY);
    await nextBtn.click();
    await page.waitForTimeout(250);
    const yAfter = await page.evaluate(() => window.scrollY);
    assert.notEqual(yAfter, yBefore, `Next changed section button must scroll at ${vp.width}px`);
  }

  // 3. Oregon Marked / Clean text mode, CSS-only deletions, official note, and persistence across pages
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/mutcd/3b/?state=or`, { waitUntil: 'networkidle' });
  await waitForPaint(page);

  // Marked default
  const markedCheck = await page.locator('#or-3b19').evaluate((el) => {
    const del = el.querySelector('del.or-del');
    const ins = el.querySelector('ins.or-ins');
    return {
      delDisplay: getComputedStyle(del).display,
      delLine: getComputedStyle(del).textDecorationLine,
      insLine: getComputedStyle(ins).textDecorationLine,
      noteText: el.querySelector('.or-mode-note')?.textContent?.trim() || '',
    };
  });
  assert.notEqual(markedCheck.delDisplay, 'none', 'Deletions visible in Marked mode');
  assert.ok(markedCheck.delLine.includes('line-through'), 'Deletions struck through in Marked mode');
  assert.ok(markedCheck.insLine.includes('underline'), 'Additions underlined in Marked mode');
  assert.ok(markedCheck.noteText.toLowerCase().includes('official'), 'Official presentation note present');

  // Switch to Clean text
  await page.locator('#or-3b19 .or-mode-btn[data-or-text-choice="clean"]').click();
  const cleanCheck = await page.locator('#or-3b19').evaluate((el) => {
    const del = el.querySelector('del.or-del');
    const ins = el.querySelector('ins.or-ins');
    const text = el.querySelector('[data-state-text]').innerText;
    return {
      delDisplay: getComputedStyle(del).display,
      insLine: getComputedStyle(ins).textDecorationLine,
      hasTheStop: text.includes('approach, the stop line'),
      hasThestopGlued: text.includes('thestop'),
    };
  });
  assert.equal(cleanCheck.delDisplay, 'none', 'Deletions hidden in Clean text mode');
  assert.equal(cleanCheck.insLine, 'none', 'Additions rendered as normal text in Clean text mode');
  assert.equal(cleanCheck.hasTheStop, true, 'Clean text renders "approach, the stop line" cleanly');
  assert.equal(cleanCheck.hasThestopGlued, false, 'Clean text must not glue "thestop"');
  assert.equal(await page.evaluate(() => localStorage.getItem('sds-mutcd-or-text')), 'clean');

  // Persists across reload and onto /or-mutcd/
  await page.goto(`${base}/or-mutcd/`, { waitUntil: 'networkidle' });
  await waitForPaint(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.orText), 'clean', 'Clean text persisted onto /or-mutcd/');
  assert.equal(await page.locator('#or-sec-8c02 .or-p-del').isVisible(), false, 'Wholly deleted 8C.02 P04 hidden in Clean text');
  // Table I-1 legend keeps red strikethrough & blue underline even in Clean mode
  assert.equal(await page.locator('.or-key del.or-del').isVisible(), true, 'Table I-1 key preserves del example');
  // Switch back to Marked -> persists
  await page.locator('.or-mode-sticky .or-mode-btn[data-or-text-choice="marked"]').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('sds-mutcd-or-text')), 'marked');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('#or-sec-8c02 .or-p-del').isVisible(), true, 'Marked choice persisted across reload');

  // 4. Phone figure viewer (390px): opens large with scroll/pan, >=40px close button, Escape, focus return
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/mutcd/2b/?state=or`, { waitUntil: 'networkidle' });
  await waitForPaint(page, { loadFigs: true });

  const figTrigger = page.locator('#or-2b20 .state-fig a.state-fig-link').first();
  await figTrigger.scrollIntoViewIfNeeded();
  await figTrigger.click();
  await waitForPaint(page);

  const lbOpen = await page.evaluate(() => {
    const lb = document.querySelector('.sss-lb');
    const stage = lb.querySelector('.sss-lb-stage');
    const img = lb.querySelector('.sss-lb-img');
    const close = lb.querySelector('[data-lb="close"]');
    const cr = close.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    return {
      visible: !lb.hidden && lb.classList.contains('open'),
      sheetMode: lb.classList.contains('sss-lb-sheet'),
      imgWidth: Math.round(ir.width),
      canScrollX: stage.scrollWidth > stage.clientWidth,
      closeW: Math.round(cr.width),
      closeH: Math.round(cr.height),
      activeIsClose: document.activeElement === close,
    };
  });
  assert.equal(lbOpen.visible, true, 'Lightbox opens when tapping figure');
  assert.equal(lbOpen.sheetMode, true, 'Lightbox enters scrollable sheet mode on phone');
  assert.ok(lbOpen.imgWidth >= 600, `Viewer sheet must open large on phone, got ${lbOpen.imgWidth}px`);
  assert.equal(lbOpen.canScrollX, true, 'Viewer sheet must allow horizontal pan/scroll on 390px phone');
  assert.ok(lbOpen.closeW >= 40 && lbOpen.closeH >= 40, `Close button must be >=40px tap target: ${lbOpen.closeW}x${lbOpen.closeH}`);

  if (shotDir) {
    await page.screenshot({ path: join(shotDir, 'viewer-2b-390-light.png'), fullPage: false });
  }

  // Close with button -> closes and returns focus to triggering link
  await page.locator('.sss-lb [data-lb="close"]').click();
  await waitForPaint(page);
  assert.equal(await page.locator('.sss-lb').isVisible(), false, 'Lightbox closes on close button');
  assert.equal(
    await page.evaluate(() => document.activeElement === document.querySelector('#or-2b20 .state-fig a.state-fig-link')),
    true,
    'Focus returns to triggering link after close button',
  );

  // Reopen and close with Escape -> closes and returns focus
  await figTrigger.click();
  await waitForPaint(page);
  assert.equal(await page.locator('.sss-lb').isVisible(), true);
  await page.keyboard.press('Escape');
  await waitForPaint(page);
  assert.equal(await page.locator('.sss-lb').isVisible(), false, 'Lightbox closes on Escape');
  assert.equal(
    await page.evaluate(() => document.activeElement === document.querySelector('#or-2b20 .state-fig a.state-fig-link')),
    true,
    'Focus returns to triggering link after Escape',
  );

  // 5. WAC Rule history disclosure, WAC Table 6B-1 no zebra striping + caption, and 4-overview 'State and federal manuals' row
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/wa-mutcd/`, { waitUntil: 'networkidle' });
  await waitForPaint(page);
  const waChecks = await page.evaluate(() => {
    const firstHist = document.querySelector('details.state-history-details');
    const tbl = document.querySelector('table.wa-table');
    const tr2Bg = getComputedStyle(tbl.querySelectorAll('tbody tr')[1]).backgroundColor;
    const tdAlign = getComputedStyle(tbl.querySelector('td')).verticalAlign;
    const cap = tbl.querySelector('caption')?.textContent?.trim() || '';
    return {
      histInitiallyOpen: firstHist.open,
      cap,
      tr2Bg,
      tdAlign,
    };
  });
  assert.equal(waChecks.histInitiallyOpen, false, 'WAC Rule history disclosure starts closed');
  assert.equal(waChecks.cap, 'Recommended Temporary Sign Spacing (1)');
  assert.ok(waChecks.tr2Bg === 'rgba(0, 0, 0, 0)' || waChecks.tr2Bg === 'transparent', `WAC table must have no zebra striping, got ${waChecks.tr2Bg}`);
  assert.equal(waChecks.tdAlign, 'middle', 'WAC table cells vertically centered');
  await page.locator('details.state-history-details > summary').first().click();
  assert.equal(await page.locator('details.state-history-details').first().evaluate((d) => d.open), true, 'Rule history opens on click');

  // Verify shared 'State and federal manuals' row on all 4 overview pages
  for (const ovPath of ['/mutcd/', '/ca-mutcd/', '/wa-mutcd/', '/or-mutcd/']) {
    await page.goto(`${base}${ovPath}`, { waitUntil: 'networkidle' });
    const navHrefs = await page.locator('nav.mutcd-manuals-nav[aria-label="State and federal manuals"] a').evaluateAll(
      (els) => els.map((a) => ({ href: a.getAttribute('href'), cur: a.getAttribute('aria-current') })),
    );
    assert.deepEqual(
      navHrefs.map((x) => x.href),
      ['/mutcd/', '/ca-mutcd/', '/wa-mutcd/', '/or-mutcd/'],
      `Shared manuals nav order wrong on ${ovPath}`,
    );
    assert.equal(navHrefs.find((x) => x.cur === 'page')?.href, ovPath, `aria-current wrong on ${ovPath}`);
  }

  // 6. No-JavaScript readability: all 3 states' notices/chips + WA/OR blocks visible, Marked default, direct figure href
  const noJsCtx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  const noJsPage = await noJsCtx.newPage();
  await noJsPage.goto(`${base}/mutcd/2b/`, { waitUntil: 'load' });
  assert.equal(await noJsPage.locator('#wa-2b21').isVisible(), true, 'WA block visible without JS');
  assert.equal(await noJsPage.locator('#or-2b21').isVisible(), true, 'OR block visible without JS');
  assert.equal(await noJsPage.locator('.state-notice[data-state="ca"]').first().isVisible(), true, 'CA notice visible without JS');
  assert.equal(await noJsPage.locator('#or-2b60 del.or-del').first().isVisible(), true, 'Marked deletions visible without JS');
  assert.equal(await noJsPage.locator('#or-2b20 .state-fig a.state-fig-link').getAttribute('href'), '/figs/or-mutcd/fig-2b-2.webp');
  await noJsCtx.close();

  // 7. Responsive (390, 768, 1280 px) + Light & Dark checks:
  //    overflow, tap targets >=40px at 390, block header row counts, non-orphaned TOC chips,
  //    and painted screenshots (zero blank shots!)
  const checkPages = [
    { path: '/mutcd/2b/?state=or', name: 'mutcd-2b-or', hasFigs: true, checkToc: true },
    { path: '/mutcd/2b/?state=wa', name: 'mutcd-2b-wa', hasFigs: false, checkToc: true },
    { path: '/mutcd/2b/?state=ca', name: 'mutcd-2b-ca', hasFigs: false, checkToc: true },
    { path: '/mutcd/3b/?state=or', name: 'mutcd-3b-or', hasFigs: true, checkToc: false },
    { path: '/mutcd/6b/?state=wa', name: 'mutcd-6b-wa', hasFigs: false, checkToc: false },
    { path: '/mutcd/8b/?state=or', name: 'mutcd-8b-or', hasFigs: true, checkToc: false },
    { path: '/wa-mutcd/', name: 'wa-mutcd', hasFigs: false, checkToc: false },
    { path: '/or-mutcd/', name: 'or-mutcd', hasFigs: true, checkToc: false },
  ];

  for (const theme of ['light', 'dark']) {
    for (const width of [390, 768, 1280]) {
      const height = width === 390 ? 844 : 900;
      await page.setViewportSize({ width, height });
      for (const spec of checkPages) {
        await page.goto(`${base}${spec.path}`, { waitUntil: 'networkidle' });
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await waitForPaint(page, { loadFigs: spec.hasFigs });

        const metrics = await page.evaluate(({ w, checkToc }) => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          const figs = [...document.querySelectorAll('.state-fig img')].filter((i) => i.offsetParent !== null);
          const badFigs = figs
            .map((i) => ({ src: i.getAttribute('src'), complete: i.complete, nw: i.naturalWidth, rw: Math.round(i.getBoundingClientRect().width) }))
            .filter((f) => !f.complete || f.nw <= 0 || f.rw < (w === 390 ? 280 : 480));

          // Tap targets >= 40px height on 390px phone
          const smallTargets = [];
          if (w === 390) {
            const sel = '.mutcd-state-bar .msb-btn, .mutcd-state-bar .msb-step-btn, .or-mode-btn, .mutcd-manuals-nav .mmn-link, .state-history-details > summary, .state-fig-zoom';
            for (const el of document.querySelectorAll(sel)) {
              if (el.offsetParent === null) continue;
              const r = el.getBoundingClientRect();
              if (r.height < 39.5) {
                smallTargets.push({ text: el.textContent.trim().slice(0, 25), h: Math.round(r.height) });
              }
            }
          }

          // Block header compactness: 1 row at 1280 (<=44px), <=2 rows at 390 (<=72px), Official link on citation line
          const badHeaders = [];
          for (const head of document.querySelectorAll('.state-mutcd .state-head')) {
            if (head.offsetParent === null) continue;
            const hr = head.getBoundingClientRect();
            const cite = head.querySelector('.state-cite, .state-cite-link');
            const src = head.querySelector('.state-src');
            if (cite && src) {
              const cr = cite.getBoundingClientRect();
              const sr = src.getBoundingClientRect();
              if (Math.abs(cr.top - sr.top) > 12) {
                badHeaders.push({ reason: 'src-off-cite-row', citeTop: Math.round(cr.top), srcTop: Math.round(sr.top) });
              }
            }
            if (w >= 1280 && hr.height > 46) {
              badHeaders.push({ reason: 'desktop-multi-row', h: Math.round(hr.height) });
            }
            if (w === 390 && hr.height > 76) {
              badHeaders.push({ reason: 'phone-too-tall', h: Math.round(hr.height) });
            }
          }

          // Non-orphaned TOC chips check: every visible chip sits on the same line as the last word of its title
          const orphanChips = [];
          if (checkToc) {
            const toc = document.querySelector('.sec-toc');
            if (toc) {
              const wasOpen = toc.open;
              toc.open = true;
              for (const li of toc.querySelectorAll('li')) {
                if (li.offsetParent === null) continue;
                const a = li.querySelector('a');
                const tail = li.querySelector('.toc-tail');
                const badges = [...li.querySelectorAll('.badge')].filter((b) => b.offsetParent !== null);
                if (!a || !badges.length) continue;
                let wordRect = null;
                if (tail && tail.firstChild && tail.firstChild.nodeType === Node.TEXT_NODE) {
                  const r = document.createRange();
                  r.selectNodeContents(tail.firstChild);
                  wordRect = r.getBoundingClientRect();
                } else {
                  const aRects = a.getClientRects();
                  wordRect = aRects[aRects.length - 1];
                }
                for (const chip of badges) {
                  const cr = chip.getBoundingClientRect();
                  if (wordRect && Math.abs(cr.top - wordRect.top) > 8) {
                    orphanChips.push({ text: a.textContent.trim().slice(0, 40), wordTop: Math.round(wordRect.top), chipTop: Math.round(cr.top) });
                  }
                }
              }
              toc.open = wasOpen;
            }
          }

          const bodyText = document.querySelector('main')?.innerText || '';
          return { overflow, figCount: figs.length, badFigs, smallTargets, badHeaders, orphanChips, bodyText };
        }, { w: width, checkToc: spec.checkToc });

        assert.ok(metrics.overflow <= 1, `${spec.path} (${width}px, ${theme}) overflow: +${metrics.overflow}px`);
        if (spec.hasFigs) {
          assert.ok(metrics.figCount > 0, `${spec.path} expected visible Oregon figures`);
          assert.deepEqual(metrics.badFigs, [], `${spec.path} (${width}px) unloaded/undersized figures`);
        }
        assert.deepEqual(metrics.smallTargets, [], `${spec.path} (${width}px) tap targets <40px`);
        assert.deepEqual(metrics.badHeaders, [], `${spec.path} (${width}px) bad block headers`);
        assert.deepEqual(metrics.orphanChips, [], `${spec.path} (${width}px) orphaned TOC chips`);

        if (spec.name === 'wa-mutcd' || spec.name === 'or-mutcd') {
          const m = metrics.bodyText.match(FORBIDDEN_RE);
          assert.equal(m, null, `${spec.path} contains forbidden copy token: ${m?.[0]}`);
          const bogusBar = await page.locator('.sss-sheetbar').count();
          assert.equal(bogusBar, 0, `${spec.path} must not trigger site.js .sss-sheetbar (p.art-N)`);
        }

        // Capture painted screenshots at 390 and 1280 for visual inspection
        if (shotDir && (width === 390 || width === 1280)) {
          const shotTargets = new Set(['mutcd-2b-or', 'mutcd-2b-ca', 'mutcd-3b-or', 'mutcd-6b-wa', 'mutcd-8b-or', 'wa-mutcd', 'or-mutcd']);
          if (shotTargets.has(spec.name)) {
            if (spec.name === 'mutcd-8b-or') {
              await page.evaluate(async () => {
                for (const img of document.querySelectorAll('img')) {
                  img.loading = 'eager';
                  if (!img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
                }
              });
              await page.locator('#or-8b28').evaluate((el) => el.scrollIntoView({ block: 'start' }));
            } else if (spec.name === 'mutcd-2b-or') {
              await page.locator('[id="2b20"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
            } else if (spec.name === 'mutcd-2b-ca') {
              await page.evaluate(() => window.scrollTo(0, 0));
            } else if (spec.name === 'mutcd-3b-or') {
              await page.locator('[id="3b19"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
            } else if (spec.name === 'mutcd-6b-wa') {
              await page.locator('#wa-6b04').evaluate((el) => el.scrollIntoView({ block: 'start' }));
            } else {
              await page.evaluate(() => window.scrollTo(0, 0));
            }
            await waitForPaint(page, { loadFigs: spec.hasFigs });
            await page.screenshot({ path: join(shotDir, `${spec.name}-${width}-${theme}.png`), fullPage: false });
          }
        }
      }
    }
  }

  // 8. Verify all 15 Oregon figures load on /or-mutcd/
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/or-mutcd/`, { waitUntil: 'networkidle' });
  await waitForPaint(page, { loadFigs: true });
  const allOrFigs = await page.evaluate(() =>
    [...document.querySelectorAll('.state-fig img')].map((i) => ({
      src: i.getAttribute('src'),
      ok: i.complete && i.naturalWidth > 0,
      w: Math.round(i.getBoundingClientRect().width),
    })),
  );
  assert.equal(allOrFigs.length, 15, 'All 15 Oregon figures rendered on /or-mutcd/');
  assert.ok(allOrFigs.every((f) => f.ok && f.w >= 500), `All 15 OR figures must load cleanly: ${JSON.stringify(allOrFigs.filter((f) => !f.ok || f.w < 500))}`);

  assert.deepEqual(errors, [], `Uncaught page errors: ${errors.join('; ')}`);
  console.log(
    `PASS: CA/WA/OR MUTCD layout browser test (${distDir ? 'Astro dist' : 'standalone'}; sticky 4-choice switch, anchor clearance, notices, Clean/Marked persistence, phone sheet viewer + focus return, non-orphaned TOC chips, compact headers, WAC table & history, 15 figures, 390/768/1280 light & dark)`,
  );
  await context.close();
} finally {
  await browser.close();
  server.close();
}
