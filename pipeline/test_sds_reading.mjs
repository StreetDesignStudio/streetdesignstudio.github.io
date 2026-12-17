import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const site = await read('public/js/site.js');
const start = site.indexOf('/* ---------- in-tab image viewer');
assert.ok(start >= 0);
const viewer = 'window.__ready = fn => fn();' + site.slice(start, site.indexOf('\n})();', start) + 6);
const script = await read('public/js/sds-reading.js');
const css = (await read('src/styles/site.css')).replace(/\r\n/g, '\n');
const styles = css.slice(css.indexOf('html.sss-lb-lock'), css.indexOf('\n\n',css.indexOf('.sss-lb-stage.dragging .sss-lb-img'))) + await read('public/js/sds-reading.css');
const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
try {
  for (const [width,height] of [[320,568],[390,844],[844,390],[1440,900]]) {
    const page = await browser.newPage({viewport:{width,height}});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('https://sds.test/**', route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"/>'}));
    await page.setContent(`<base href="https://sds.test/"><main><h1>3B Pavement and Curb Markings</h1>
      <figure class="mfig"><a href="/p0891.webp"><img width="80" src="/p0891.webp" alt="Figure 3B-1"></a>
      <figcaption><a href="#fig-3b-1">Figure 3B-1</a> · Yellow Center Lines for Two-Lane, Two-Way Applications · <a href="/chapter.pdf#page=25">Publisher PDF</a><p class="detail-description">Context</p><button>Copy citation</button></figcaption></figure>
      <figure class="dfig"><a href="/scan.webp"><img width="80" src="/scan.webp"></a><figcaption>MPP 521, page 18.</figcaption></figure>
      <a href="/other.webp">Unrelated</a>
      <figure class="mfig"><a href="/same.webp"><img width="80" src="/same.webp"></a><figcaption>First</figcaption></figure>
      <figure class="mfig"><a href="/same.webp"><img width="80" src="/same.webp"></a><figcaption>Second</figcaption></figure></main>`);
    await page.addStyleTag({content: styles});
    for (const content of width === 320 ? [script,viewer,script] : [viewer,script]) await page.addScriptTag({content});
    const strip = page.locator('.sds-reading');
    await page.locator('figure a').first().focus();
    await page.keyboard.press('Enter');
    await strip.waitFor({timeout:2000});
    assert.equal(await strip.locator('strong').textContent(), 'Figure 3B-1 · Yellow Center Lines for Two-Lane, Two-Way Applications');
    assert.equal(await strip.locator('a').getAttribute('href'),'https://sds.test/chapter.pdf#page=25');
    assert.ok(await page.locator('.sss-lb').evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector('.sss-lb-img').getBoundingClientRect().bottom <= el.querySelector('.sds-reading').getBoundingClientRect().top));
    await strip.locator('button').focus();
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('.sss-lb').evaluate(el => el.contains(document.activeElement)));
    await page.keyboard.press('=');
    assert.equal(await page.locator('[data-lb=fit]').textContent(),'130%');
    await page.keyboard.press('ArrowRight');
    assert.equal(await strip.locator('strong').textContent(),'MPP 521, page 18.');
    assert.equal(await strip.locator('a').count(),0);
    await strip.locator('button').click();
    assert.ok(await page.locator('.dfig a').evaluate(el => document.activeElement === el));
    await page.keyboard.press('Enter');
    for (let n=0;n<2;n++) {
      await page.keyboard.press('ArrowRight');
      assert.ok(await strip.isHidden());
    }
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('.sss-lb').isHidden());
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS',width,height);
  }
} finally { await browser.close(); }
