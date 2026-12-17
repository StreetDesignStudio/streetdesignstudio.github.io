// Run with the published signs HTML, BlockLab manifest, fflate and common CSS as arguments.
// Published original geometry + DWGs are fetched over HTTPS. No raster previews permitted.
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const [html,manifest,zip,css]=process.argv.slice(2);
const rows=JSON.parse(readFileSync(manifest)).blocks.filter(r=>r.kind==='sign');
const speeds=rows.filter(r=>/^R2-1\(\d+\)$/.test(r.blockName)).sort((a,b)=>a.blockName.localeCompare(b.blockName));
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const p=await browser.newPage({viewport:{width:1280,height:860}});
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>console.warn(e.message.slice(0,100)));
  let corrupt=false;
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!=='https://streetdesignstudio.github.io')return route.abort();
    const file=({'/signs/':html,'/data/blocklab-catalog.json':manifest,'/vendor/atlas/fflate.js':zip})[path]||
      (path.includes('common.')?css:/^\/(?:js|blocklab)\/.*\.(js|css)$/.test(path)?'public'+path:null);
    if(file&&existsSync(file))return route.fulfill({path:file});
    if(/^\/data\/cad-sign-entities\/.*\.gz$|^\/streetdesign-media-2\/downloads\/sign-blocks\/.*\.dwg$/.test(path)){
      if(corrupt&&path.endsWith('.dwg'))return route.fulfill({body:'bad'});
      const res=await fetch(url);
      return route.fulfill({status:res.status,body:Buffer.from(await res.arrayBuffer())});
    }
    return route.abort();
  });
  const shell=readFileSync('public/js/library.js','utf8');
  await p.addInitScript(([key,digest])=>sessionStorage.setItem(key,digest),['session','digest'].map(k=>shell.match(new RegExp("const "+k+"='([^']+)'"))[1]));
  await p.goto('https://streetdesignstudio.github.io/signs/?compare=1',{waitUntil:'domcontentloaded'});
  const d=p.locator('#sv-dialog');
  await d.locator('.sv-options [data-id]').first().waitFor();
  assert.equal(await d.locator('.sv-options [data-id]').count(),9);
  for(const r of speeds){
    await d.locator('[data-id="'+r.id+'"]').click();
    await d.locator('canvas[data-catalog-drawing="'+r.id+'"]').waitFor();
  }
  await d.locator('[data-pin]').click();
  await d.locator('canvas[data-catalog-drawing]').nth(1).waitFor();
  const add=d.locator('[data-sv-add]').first();
  await add.click();
  await d.locator('[data-sv-add][aria-pressed=true]').waitFor();
  await add.click();
  assert.equal(await add.getAttribute('aria-pressed'),'false');
  await d.locator('.sv-zoom button').nth(2).click();
  await d.locator('.sv-zoom button').nth(1).click();
  const [download]=await Promise.all([p.waitForEvent('download'),d.locator('[data-pair]').click()]);
  const hashes=await p.evaluate(async data=>Promise.all(Object.values(fflate.unzipSync(new Uint8Array(data))).map(async b=>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join(''))),[...readFileSync(await download.path())]);
  assert.deepEqual(hashes.sort(),[speeds[0].sha256,speeds.at(-1).sha256].sort());
  for(const [width,height] of [[1280,860],[768,900],[390,844],[320,568]]){
    await p.setViewportSize({width,height});
    assert(await d.evaluate(el=>[el,...el.querySelectorAll('.sv-panels,section')].every(n=>n.scrollWidth<=n.clientWidth+1)));
    if(process.env.SDS_SCREEN)await p.screenshot({path:process.env.SDS_SCREEN+width+'.png'});
  }
  corrupt=true;
  await d.locator('[data-pair]').click();
  await d.getByText(/Could not verify/).waitFor();
  await d.locator('select').selectOption('All sign blocks');
  assert.equal(await d.locator('.sv-list span').textContent(),rows.length.toLocaleString('en-US')+' drawings');
  await d.locator('input').fill('R1-1');
  await d.locator('.sv-options button').first().waitFor();
  await p.keyboard.press('Escape');
  await p.locator('[data-sign-compare]').click();
  await d.locator('.sv-options [data-id]').first().waitFor();
  assert.equal(await d.locator('section').count(),1);
  console.log('PASS',rows.length,'signs, 9 vector plots, legend toggle, verified pair ZIP, corrupt rejection, 4 widths, reopen');
}finally{await browser.close();}
