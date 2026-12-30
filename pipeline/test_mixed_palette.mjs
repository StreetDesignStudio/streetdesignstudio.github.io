// Exercise the rendered custom-palette flow against exactly one signal block,
// one static marking, one dynamic marking and one sign. Run after dist exists:
//   PLAYWRIGHT_MODULE=... CHROME_BIN=... node pipeline/test_mixed_palette.mjs dist
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE) : 'playwright');
const site = path.resolve(process.argv[2] || 'dist');
const source = path.resolve(process.argv[3] || 'public');
const origin = 'https://streetdesignstudio.github.io';
const readJson = name => JSON.parse(fs.readFileSync(path.join(site, name)));
const index = readJson('data/cad-block-entities/index.json');
const catalog = readJson('data/sign-block-options.json');
const {holds, decoded} = readJson('js/sign-companion-holds.json');
const blocked = catalog.find(row=>row.id==='official-r1-1');
assert.ok(blocked && holds.some(([id])=>id===blocked.id), 'R1-1 must exercise the companion hold');
const signIndex = readJson('data/cad-sign-entities/index.json');
// Select a sign caught by the DWG screen that the companion alone missed.
const candidates = catalog.filter(row=>row.sha256 && row.file && /^[A-Z0-9_-]+$/i.test(row.blockName||'') &&
  (signIndex.records?.[row.id] || signIndex[row.id]) &&
  decoded.some(([id,sha])=>id===row.id && sha===row.sha256) && !holds.some(([id,hash])=>id===row.id || hash===row.sha256));
const signRecord = candidates.find(row=>row.id.startsWith('official-')) || candidates[0];
assert.ok(signRecord,'missing independently held sign');
const codes = ['CT-ES1A-AB', 'CT-A24A-TYPE-I-10FT', 'PM-ARROW-SET-DYN'];
for (const code of codes) {
  assert.ok(index[code], 'rendered block catalog must publish ' + code);
  assert.match(index[code].originalSha || '', /^[0-9a-f]{64}$/, code + ' needs an original DWG checksum');
  assert.notEqual(index[code].originalSha, index[code].sha256, code + ' original and compressed geometry checksums must stay distinct');
}
assert.equal(index['PM-ARROW-SET-DYN'].dynamic, true);
const names = [...codes];
const originalPaths = new Map(codes.map(code => [code, 'individual/' + index[code].file]));
const expectedSha = new Map(codes.map(code => [code, index[code].originalSha]));

const fflate = path.join(site, 'vendor/atlas/fflate.js');
assert.ok(fs.existsSync(fflate) && fs.statSync(fflate).isFile(), 'rendered fflate runtime is missing');
const module = {exports:{}};
vm.runInNewContext(fs.readFileSync(fflate, 'utf8'), {module, exports:module.exports});
const {unzipSync} = module.exports;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const text = bytes => new TextDecoder().decode(bytes);
const xmlId = (xml, expression, label) => {
  const match = xml.match(expression);
  assert.ok(match, 'missing ' + label);
  return match[1];
};
function wellFormed(xml) {
  const stack = [];
  for (const [, close, name, singleton] of xml.matchAll(/<(\/?)([A-Za-z][\w.-]*)[^>]*?(\/?)>/g)) {
    if (singleton) continue;
    if (close) assert.equal(stack.pop(), name, 'unbalanced </' + name + '>');
    else stack.push(name);
  }
  assert.deepEqual(stack, []);
}
function centralNames(bytes) {
  const value = Buffer.from(bytes), out = [];
  for (let at = 0; at + 46 <= value.length;) {
    if (value.readUInt32LE(at) !== 0x02014b50) { at++; continue; }
    const nameLength = value.readUInt16LE(at + 28);
    const extraLength = value.readUInt16LE(at + 30);
    const commentLength = value.readUInt16LE(at + 32);
    out.push(value.subarray(at + 46, at + 46 + nameLength).toString());
    at += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}
function blockDefinitions(dxf) {
  const lines = dxf.replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i + 3 < lines.length; i += 2) {
    if (lines[i].trim() !== '0' || lines[i + 1].trim() !== 'BLOCK') continue;
    for (let j = i + 2; j + 1 < lines.length; j += 2) {
      const code = lines[j].trim(), value = lines[j + 1].trim();
      if (code === '2') { out.push(value); break; }
      if (code === '0') break;
    }
  }
  return out;
}
function inspect(download, folder) {
  const bytes = fs.readFileSync(download);
  const entries = centralNames(bytes);
  assert.ok(entries.length, 'ZIP central directory is missing');
  assert.equal(new Set(entries.map(name => name.toLowerCase())).size, entries.length, 'ZIP has duplicate path names');
  const zip = unzipSync(bytes);
  assert.match(text(zip['BLOCK-LIBRARY.dwg'].slice(0, 6)), /^AC10/, 'combined export is not a DWG payload');
  const atc = text(zip['TOOL-PALETTES/Palettes/BLOCK-LIBRARY.atc']);
  const catalog = text(zip['TOOL-PALETTES/AcTpCatalog.atc']);
  const xpg = text(zip['TOOL-PALETTES/BLOCK-LIBRARY-GROUP.xpg']);
  for (const xml of [atc, catalog, xpg]) wellFormed(xml);
  assert.match(catalog, /<Url href="Palettes\\BLOCK-LIBRARY\.atc"\/>/);
  const paletteId = xmlId(atc, /<Palette\b[^>]*><ItemID idValue="([^"]+)"\/>/, 'palette ItemID');
  const catalogPaletteId = xmlId(catalog, /<Palettes><Palette\b[^>]*><ItemID idValue="([^"]+)"\/>/, 'catalog Palette ItemID');
  const xpgPaletteId = xmlId(xpg, /<ToolPalette ID="([^"]+)"\/>/, 'XPG ToolPalette ID');
  assert.equal(catalogPaletteId, paletteId);
  assert.equal(xpgPaletteId, paletteId);
  const catalogId = xmlId(catalog, /<Catalog\b[^>]*><ItemID idValue="([^"]+)"\/>/, 'catalog ItemID');
  const tools = [...atc.matchAll(/<Tool\b[^>]*>(.*?)<\/Tool>/gs)]
    .filter(match => /<ToolType>1<\/ToolType>/.test(match[1]));
  assert.equal(tools.length, 3, 'palette must contain the three non-sign tools');
  const toolIds = new Map();
  for (const [, body] of tools) {
    const name = xmlId(body, /<BlockName>([^<]+)<\/BlockName>/, 'tool BlockName');
    toolIds.set(name, xmlId(body, /<ItemID idValue="([^"]+)"\/>/, name + ' ItemID'));
    const expectedSource = name === 'PM-ARROW-SET-DYN'
      ? folder + '\\individual\\markings\\cad\\PM-ARROW-SET-DYN.dwg'
      : folder + '\\BLOCK-LIBRARY.dwg';
    const sourceFile = xmlId(body, /<SourceFile>([^<]+)<\/SourceFile>/, name + ' SourceFile')
      .replace(/&amp;/g, '&');
    assert.equal(sourceFile, expectedSource);
    assert.match(body, name === 'PM-ARROW-SET-DYN' ? /<BlockTypeEx>1<\/BlockTypeEx>/ : /<BlockTypeEx>0<\/BlockTypeEx>/);
    assert.match(body, /<PromptRotation>1<\/PromptRotation>/);
  }
  assert.deepEqual([...toolIds.keys()].sort(), [...names].sort());
  const dxf = text(zip['BLOCK-LIBRARY.dxf']);
  const definitions = blockDefinitions(dxf).filter(name => names.includes(name));
  assert.deepEqual(definitions.sort(), [...names].sort(), 'combined DXF needs one definition per selected record');
  assert.match(dxf, /SHEET 1 OF 3/);
  assert.match(dxf, /SHEET 3 OF 3/, 'the three source groups must retain separate sheet context');
  const script = text(zip['ASSEMBLE.scr']);
  for (const name of names) {
    const original = originalPaths.get(name);
    const bytes = zip[original];
    assert.ok(bytes, 'missing ' + original);
    assert.match(text(bytes.slice(0, 6)), /^AC10/, original + ' is not a native DWG payload');
    assert.equal(sha256(bytes), expectedSha.get(name), original + ' checksum');
    const windowsPath = original.slice('individual/'.length).replaceAll('/', '\\');
    assert.equal(script.split('"individual\\' + windowsPath + '"').length - 1, 1, 'ASSEMBLE must reference ' + original + ' once');
    const png = zip['TOOL-PALETTES/Palettes/Images/' + name + '.png'];
    assert.ok(png && Buffer.from(png).subarray(0, 4).equals(Buffer.from([137, 80, 78, 71])), name + ' PNG');
  }
  assert.ok(!atc.includes('<BlockName>SN-') && !entries.some(name=>name.includes('/sign-blocks/')),
    'removed sign must leave no residual tool or original');
  return {atc, catalog, xpg, paletteId, catalogId, toolIds, readme:text(zip['README.txt'])};
}

const remotePaths = new Set();
for (const code of codes) {
  const row = index[code];
  remotePaths.add('/downloads/' + row.file);
  remotePaths.add('/streetdesign-media-2/downloads/' + row.file);
}
for(const row of [blocked,signRecord]){
  for(const value of [row.downloadUrl,row.preview])if(value)remotePaths.add(new URL(value,origin).pathname);
  for(const path of ['/downloads/sign-blocks/','/streetdesign-media-2/downloads/sign-blocks/'])remotePaths.add(path+row.file);
}
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
try {
  const context = await browser.newContext({viewport:{width:1280, height:920}, acceptDownloads:true});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const libraryShell = fs.readFileSync(path.join(source, 'js/library.js'), 'utf8');
  const access = ['session', 'digest'].map(key => {
    const match = libraryShell.match(new RegExp("const " + key + "='([^']+)'"));
    assert.ok(match, 'library access constant is missing: ' + key);
    return match[1];
  });
  await page.addInitScript(([key, value]) => sessionStorage.setItem(key, value), access);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const relative = decodeURIComponent(url.pathname).replace(/^\//, '');
    const candidates = [path.join(site, relative), path.join(site, relative, 'index.html'), path.join(source, relative)];
    const local = candidates.find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    if (local) return route.fulfill({path:local});
    if (remotePaths.has(url.pathname)) return route.continue();
    return route.abort();
  });
  const go = async route => {
    await page.goto(origin + '/' + route + '/cad/?palette=1', {waitUntil:'domcontentloaded'});
    await page.locator('.lib-build button').waitFor({state:'attached'});
  };
  await go('signals');
  await page.locator('[data-block-add="CT-ES1A-AB"]:visible').first().click();
  await go('markings');
  for (const code of ['CT-A24A-TYPE-I-10FT', 'PM-ARROW-SET-DYN'])
    await page.locator('[data-block-add="' + code + '"]:visible').first().click();
  await go('signs');
  await page.locator('.cad-find input[name=q]').fill('R1-1');
  await page.locator('[data-cart-select="official-r1-1"]').locator('..').click();
  await go('markings');
  const rejected=page.locator('#block-cart');
  await page.locator('.lib-build button').click();
  await rejected.locator('[name=folder]').fill('D:\\Signs');
  async function signPalette(drawer,record,reason){
    const ready=page.waitForEvent('download',{timeout:120000});
    await drawer.locator('.bc-primary').click();
    const result=await Promise.race([ready,drawer.locator('.bc-status').filter({hasText:/failed|unavailable|try again|changed|could not|missing|error/i})
      .waitFor({timeout:120000}).then(async()=>{throw Error(await drawer.locator('.bc-status').innerText())})]);
    const zip=unzipSync(fs.readFileSync(await result.path()));
    const records=Object.keys(zip).filter(n=>n.startsWith('individual/sign-blocks/'));
    assert.equal(records.length,1);
    assert.equal(sha256(zip[records[0]]),record.sha256);
    const report=JSON.parse(text(zip['CAD-report.json']));
    assert.equal(report.rows[0].id,record.id);
    assert.ok(report.rows[0].reasons.includes(reason));
    const atc=text(zip['TOOL-PALETTES/Palettes/BLOCK-LIBRARY.atc']);
    assert.ok(atc.includes('<BlockName>'+record.blockName+'</BlockName>'));
    assert.ok(atc.includes('individual\\sign-blocks\\'+record.file.replaceAll('/','\\')));
    assert.ok(!atc.includes('<BlockName>SN-'));
  }
  await signPalette(rejected,blocked,'Companion conflict');
  await go('signs');
  await page.evaluate(id=>{
    window.SSSSignCart.toggle('official-r1-1',false);
    window.SSSSignCart.toggle(id,true);
  },signRecord.id);
  // Leave the sign page so its live legend controller does not mask the
  // imported-sheet storage mutation used to exercise duplicate suppression.
  await go('markings');
  await page.evaluate(id => {
    const key = 'sss-sign-legends-v2';
    const groups = JSON.parse(localStorage.getItem(key));
    groups.push({sheetId:'S-2', label:'Imported sheet', records:[id]});
    localStorage.setItem(key, JSON.stringify(groups));
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
  }, signRecord.id);
  const builder = page.locator('.lib-build button'), drawer = page.locator('#block-cart');
  assert.match(await builder.innerText(), /\(4\)/, 'duplicate sign must not inflate the selection count');
  await builder.click();
  await drawer.locator('.bc-signs').waitFor();
  assert.equal(await drawer.locator('.bc-items > li').count(), 4);
  await drawer.locator('[name=folder]').fill('D:\\Signs');
  await signPalette(drawer,signRecord,'Decoded drawing conflict');
  await go('signs');
  await page.evaluate(()=>{localStorage.setItem('sss-sign-legends-v2','[]')});
  await go('markings');
  assert.match(await builder.innerText(), /\(3\)/);
  await builder.click();
  // The launcher count updates before the asynchronous catalog render completes.
  await drawer.locator('.bc-items > li').nth(2).waitFor({state:'attached'});
  assert.equal(await drawer.locator('.bc-items > li').count(),3);
  const build = async folder => {
    await drawer.locator('[name=folder]').fill(folder);
    const download = page.waitForEvent('download', {timeout:120000});
    await drawer.locator('.bc-primary').click();
    const result = await Promise.race([download, drawer.locator('.bc-status').filter({hasText:/failed|unavailable|try again|changed/i})
      .waitFor({timeout:120000}).then(async () => { throw Error(await drawer.locator('.bc-status').innerText()); })]);
    return result.path();
  };
  const driveFolder = 'D:\\Project & CAD\\Mixed';
  const uncFolder = '\\\\server\\share\\Mixed';
  const drive = inspect(await build(driveFolder), driveFolder);
  const unc = inspect(await build(uncFolder), uncFolder);
  assert.equal(unc.paletteId, drive.paletteId);
  assert.equal(unc.catalogId, drive.catalogId);
  assert.deepEqual(unc.toolIds, drive.toolIds);
  assert.equal(unc.catalog, drive.catalog, 'catalog identity must not change when the install folder moves');
  assert.equal(unc.xpg, drive.xpg, 'XPG identity must not change when the install folder moves');
  const xmlUnc = uncFolder.replaceAll('&', '&amp;'), xmlDrive = driveFolder.replaceAll('&', '&amp;');
  assert.equal(unc.atc.replaceAll(xmlUnc, '<ROOT>'), drive.atc.replaceAll(xmlDrive, '<ROOT>'),
    'only SourceFile roots may change in the palette ATC');
  assert.equal(unc.readme.replaceAll(uncFolder, '<ROOT>'), drive.readme.replaceAll(driveFolder, '<ROOT>'),
    'only install roots may change in README');
  assert.deepEqual(pageErrors, []);
  console.log('mixed palette: sign originals and advisory reports checked, three distinct eligible records, exact originals, ATC/XPG identity, D:/UNC relocation, PNG/script/duplicate checks: PASS');
} finally {
  await browser.close();
}
