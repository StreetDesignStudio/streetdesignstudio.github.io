// Run from the project root. Pass the snapshot directory containing the three
// rendered catalog pages, common.css, fflate.js and published catalog indexes.
// Uses published DXF, DWG and thumbnail bytes, with the local cart and worker.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const dir=path.resolve(process.argv[2]||'.');
const source=path.resolve(process.argv[3]||'public');
const {unzipSync}=createRequire(import.meta.url)(path.join(dir,'fflate.js'));
const origin='https://streetdesignstudio.github.io';
const local={'/signals/cad/':'signal.html','/markings/cad/':'marking.html','/signs/cad/':'signs-cad.html',
  '/vendor/atlas/fflate.js':'fflate.js','/data/cad-block-entities/index.json':'cad-block-entities-index.json',
  '/data/cad-sign-entities/index.json':'cad-sign-entities-index.json','/data/sign-block-options.json':'sign-block-options.json'};
const signal='CT-ES1A-AB', marking='CT-A24A-TYPE-I-10FT',sign='official-r1-1';
const names=[signal,marking,'SN-R1-1'];
const index=JSON.parse(fs.readFileSync(path.join(dir,local['/data/cad-block-entities/index.json'])));
const record=JSON.parse(fs.readFileSync(path.join(dir,local['/data/sign-block-options.json']))).find(x=>x.id===sign);
const assets=new Set([record.preview,record.downloadUrl,'/data/cad-sign-entities/'+sign+'.dxf.gz']);
for(const code of [signal,marking]){
  const item=index[code];
  for(const file of ['/'+item.preview,'/downloads/'+item.file,'/streetdesign-media-2/downloads/'+item.file,
    '/data/cad-block-entities/'+code+'.dxf.gz'])assets.add(file);
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const cache=new Map();
async function remote(url){
  const res=await fetch(url,{signal:AbortSignal.timeout(30000)});
  return {status:res.status,contentType:res.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await res.arrayBuffer())};
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const ctx=await browser.newContext({viewport:{width:1280,height:920}});
  const page=await ctx.newPage();
  const errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url()),p=url.pathname;
    if(url.origin!==origin)return route.abort();
    const file=local[p]?path.join(dir,local[p]):p.includes('common.')?path.join(dir,'common.css'):
      /^\/(?:js|cad-codec|cad-library|blocklab)\/.*\.(js|css|wasm(?:\.gz)?|in)$/.test(p)?path.join(source,p):null;
    if(file&&fs.existsSync(file))return route.fulfill({path:file});
    if(assets.has(p)){
      if(!cache.has(p))cache.set(p,remote(url));
      try{return await route.fulfill(await cache.get(p));}
      catch(e){errors.push(p+' '+e.message);}
    }
    return route.abort();
  });
  const shell=fs.readFileSync(path.join(source,'js/library.js'),'utf8');
  await page.addInitScript(([key,digest])=>sessionStorage.setItem(key,digest),['session','digest'].map(k=>shell.match(new RegExp("const "+k+"='([^']+)'"))[1]));
  const nav=page.locator('[aria-label="Palette categories"]');
  const builder=page.locator('.lib-build button');
  const drawer=page.locator('#block-cart');
  const go=async(kind,first=false)=>{
    const target='/'+kind+'/cad/?palette=1';
    if(first)await page.goto(origin+target,{waitUntil:'domcontentloaded'});
    else await nav.locator('a[href="'+target+'"]').click();
    await builder.waitFor();
    assert.equal(page.url(),origin+target);
    assert.equal(await nav.locator('a[aria-current="page"]').getAttribute('href'),target);
    assert.equal(await nav.locator('a').count(),3);
    assert.equal(await page.locator('.lib-build a').getAttribute('href'),target.split('?')[0]);
  };
  await go('signals',true);
  await page.locator('[data-block-add="'+signal+'"]').first().click();
  assert.match(await builder.innerText(),/\(1\)/);
  await go('markings');
  await page.locator('[data-block-add="'+marking+'"]').first().click();
  assert.match(await builder.innerText(),/\(2\)/);
  await go('signs');
  await page.locator('.cad-find input[name=q]').fill('R1-1');
  await page.locator('[data-cart-select="'+sign+'"]').locator('..').click();
  assert.match(await builder.innerText(),/\(3\)/);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.ok(await page.locator('[data-cart-select="'+sign+'"]').isChecked());
  for(const kind of ['signs','signals','markings']){
    if(kind!=='signs')await go(kind);
    assert.match(await builder.innerText(),/\(3\)/);
    await builder.click();
    await drawer.locator('.bc-signs').waitFor();
    const selected=await drawer.locator('.bc-items > li').count();
    assert.equal(selected,3);
    await drawer.locator('.bc-signs').getByText(/R1-1/).waitFor();
    const download=page.waitForEvent('download',{timeout:90000});
    await drawer.locator('.bc-primary').click();
    const file=await Promise.race([download,drawer.locator('.bc-status').filter({hasText:/failed|unavailable|try again/i}).waitFor({timeout:90000}).then(async()=>{throw Error([await drawer.locator('.bc-status').innerText(),...errors,...cache.keys()].join('\n'));})]);
    const zip=unzipSync(fs.readFileSync(await file.path()));
    const text=file=>new TextDecoder().decode(zip[file]);
    assert.match(text('BLOCK-LIBRARY.dwg').slice(0,6),/^AC10/);
    const atc=text('TOOL-PALETTES/Palettes/BLOCK-LIBRARY.atc');
    assert.deepEqual([...atc.matchAll(/<BlockName>([^<]+)<\/BlockName>/g)].map(m=>m[1]).sort(),[...names].sort());
    for(const name of names){
      assert.ok(text('BLOCK-LIBRARY.dxf').includes('\n2\n'+name+'\n'),name);
      assert.ok(zip['TOOL-PALETTES/Palettes/Images/'+name+'.png']?.length>8,name);
    }
    for(const [dwg,expected] of [[index[signal].file],[index[marking].file],['sign-blocks/'+record.file,record.sha256]]){
      const bytes=zip['individual/'+dwg];
      assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'AC10');
      if(expected)assert.equal(sha(bytes),expected);
    }
    console.log('PASS mixed palette from '+kind+': three drawings, tools, images and original DWGs');
    if(kind==='markings'){
      await page.evaluate(id=>{
        const key='sss-sign-legends-v2';
        const groups=JSON.parse(localStorage.getItem(key));
        groups.push({sheetId:'S-2',label:'Imported sheet',records:[id]});
        localStorage.setItem(key,JSON.stringify(groups));
        window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      },sign);
      await drawer.locator('.bc-palette-row small').waitFor();
      await drawer.locator('.bc-palette-row button').click();
      await drawer.locator('.bc-palette-row button').waitFor({state:'detached'});
      const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('sss-sign-legends-v2')));
      assert.deepEqual(saved.find(g=>g.sheetId==='S-2').records,[sign]);
      assert.ok(!saved.find(g=>g.sheetId==='@manual')?.records.includes(sign));
    }
    await drawer.locator('.bc-close').click();
  }
  await page.locator('.lib-build a').click();
  await page.locator('.bc-launch').click();
  assert.equal(await drawer.locator('[name=palette]').isChecked(),false);
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
