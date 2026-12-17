// Run with Playwright and Chrome. An optional snapshot directory exercises the published catalog markup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = fileURLToPath(new URL('../public/', import.meta.url));
const snapshots = process.env.SDS_SNAPSHOTS;
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const blockKey = 'sss-block-cart-v1', signKey = 'sss-sign-legends-v2';
  const manual = {sheetId:'@manual',label:'Sign legend',records:['variant-a']};
  const sheet = {sheetId:'S-01',label:'Sheet one',records:['variant-a','variant-b']};
  const edited = {kind:'custom',gen:'crosswalk',params:{}};
  const base = {kind:'block',code:'BLOCK-A'};
  const html = snapshots ? fs.readFileSync(path.join(snapshots,'signs-cad.html'),'utf8') :
    '<!doctype html><body><div class="cad-find"></div>' +
    ['sign-cart','block-generators','block-cart'].map(n => '<script src="/js/'+n+'.js" defer></script>').join('');
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/signs/cad/') return route.fulfill({contentType:'text/html',body:html});
    if (name.endsWith('/sign-block-options.json')) return route.fulfill({json:['variant-a','variant-b','variant-c'].map(id=>({id,blockName:id,code:'R3-12'}))});
    if (name.endsWith('/index.json')) return route.fulfill({json:{}});
    if (name.endsWith('/library.js')) return route.fulfill({contentType:'text/javascript',body:'document.documentElement.classList.add("library")'});
    const file = snapshots && name.includes('common.') ? path.join(snapshots,'common.css') : path.join(root,name);
    return /\.(js|css)$/.test(file) && fs.existsSync(file) ? route.fulfill({path:file}) : route.abort();
  });
  await page.goto('https://sds.test/signs/cad/?palette=1');
  await page.evaluate(({blockKey,signKey,manual,sheet,base,edited}) => {
    localStorage.setItem(blockKey,JSON.stringify({items:[base,edited],options:{title:'Keep this'}}));
    localStorage.setItem(signKey,JSON.stringify([manual,sheet]));
  },{blockKey,signKey,manual,sheet,base,edited});
  async function open() {
    await page.reload();
    await page.evaluate(() => window.SSSBlockCart.open());
    await page.getByText('Project selections',{exact:true}).click();
  }
  await open();
  const click = name => page.locator('#block-cart details').getByRole('button',{name,exact:true}).click();
  const name = page.getByLabel('Project name',{exact:true});
  const read = key => page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const confirm = ok => page.once('dialog', d => ok ? d.accept() : d.dismiss());
  await name.fill('  First   Project  ');
  await click('Save');
  await open();
  assert.equal(await page.locator('[name=projects] option').textContent(),'First Project');
  assert.ok(await page.locator('#block-cart').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  const changed = [{...sheet,label:'New sheet',records:['variant-c']}];
  await page.evaluate(({changed,blockKey})=>{
    window.SSSSignCart.restoreProject(changed);
    localStorage.setItem(blockKey,JSON.stringify({items:[{kind:'block',code:'BLOCK-B'}],options:{title:'Keep this'}}));
  },{changed,blockKey});
  await open();
  await name.fill('first project');
  confirm(false); await click('Save');
  confirm(false); await click('Replace');
  assert.deepEqual(await read(signKey),changed);
  await click('Merge'); await click('Merge');
  assert.equal((await read(blockKey)).items.length,3);
  assert.deepEqual(await read(signKey),[{...sheet,label:'New sheet',records:['variant-a','variant-b','variant-c']},manual]);
  const before = await read(blockKey);
  await page.evaluate(key=>{
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if(k===key){Storage.prototype.setItem=write;throw Error('quota');}
      return write.call(this,k,v);
    };
  },signKey);
  confirm(true); await click('Replace');
  assert.deepEqual(await read(blockKey),before);
  confirm(true); await click('Replace');
  assert.deepEqual(await read(signKey),[manual,sheet]);
  assert.deepEqual((await read(blockKey)).items,[base,edited]);
  assert.equal((await read(blockKey)).options.title,'Keep this');
  confirm(true); await click('Remove');
  assert.deepEqual(await read('sss-block-projects-v1'),[]);
  assert.deepEqual(await read(signKey),[manual,sheet]);
  assert.deepEqual(errors,[]);
  console.log('Chrome projects: save, reload, cancel, merge, quota rollback, replace and remove passed.');
} finally { await browser.close(); }
