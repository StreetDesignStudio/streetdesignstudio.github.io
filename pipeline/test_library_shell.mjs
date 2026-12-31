// Run from repository root with PLAYWRIGHT_MODULE and CHROME_BIN if needed.
// Checks the shell every page shares: three libraries, the tools menu, the tab
// that is highlighted on each route, the home page order and plain wording.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const source=readFileSync('public/js/library.js','utf8');
const session=source.match(/const session='([^']+)'/)[1], digest=source.match(/const digest='([^']+)'/)[1];
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const page_=path=>'<!doctype html><html><head><meta charset="utf-8"><script src="/js/library.js"></script></head><body><header class="header"></header>'+
  '<main><div class="sl-container"><header class="section-heading"><h1>Page</h1><p>Intro</p></header><span>Size unverified</span>'+
  (path.startsWith('/signs/')?'<dialog data-cart-dialog class="sign-cart-dialog"><h2>Cart</h2><button data-cart-close>×</button></dialog>':'')+'</div></main></body></html>';
try{
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.addInitScript(([key,value])=>{try{sessionStorage.setItem(key,value)}catch{}},[session,digest]);
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const dictionary='https://maps2.dcgis.dc.gov/dcgis/rest/services/DDOT/Signworks/MapServer/6?f=json';
  const ddot=route=>{
    assert.equal(route.request().method(),'GET');
    assert.equal(route.request().headers().referer,undefined);
    assert.equal(route.request().headers().cookie,undefined);
    return route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'application/json',
      json:{id:6,name:'Signs',fields:[{name:'MUTCD',domain:{name:'SignWorks_MUTCD',codedValues:[
        {code:'fixture-a',name:'FIXTURE-A: Sample left'},
        {code:'FIXTURE-A',name:'FIXTURE-A: Second left'},
        {code:'stored-id',name:'LABEL-ID: Local sample'},
        {code:'older-id',name:'OLDER-ID: Sample (Old Versions)'}
      ]}}]}});
  };
  await page.route('**/*',route=>{
    if(route.request().url()===dictionary)return ddot(route);
    const url=new URL(route.request().url());
    if(url.pathname==='/js/standards-pages.json'||url.pathname==='/js/sign-faces.json'||url.pathname==='/js/fhwa-sizes.json'||url.pathname==='/js/fhwa-letters.json'||url.pathname==='/js/fhwa-sign-releases.json'||url.pathname==='/js/sign-companion-holds.json'||url.pathname==='/js/utah-sign-sheets.json'||url.pathname==='/js/oregon-work-zones.json'||url.pathname==='/js/wsdot-work-zones.json'||url.pathname==='/js/florida-special-signs.json'||url.pathname==='/js/florida-sign-packages.json'||url.pathname==='/js/issuer-sheets.json'||url.pathname==='/js/issuer-drawings.js'||/^\/js\/west-[a-z0-9-]+\.json$/.test(url.pathname))return route.fulfill({path:'public'+url.pathname});
    if(url.pathname==='/js/library.js'||url.pathname==='/js/library.css')return route.fulfill({path:'public'+url.pathname});
    if(url.pathname==='/brand/wordmark.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="186" height="41"/>'});
    if(route.request().resourceType()==='document')return route.fulfill({contentType:'text/html',body:page_(url.pathname)});
    return route.fulfill({status:204,body:''});
  });
  const bar=page.locator('#library-bar');
  const current=()=>bar.locator('[aria-current=page]').evaluateAll(nodes=>nodes.map(n=>n.textContent.trim()));
  // Each route highlights the place a person expects to be.
  const routes=[['/',[]],['/guides/',['Standards']],['/states/oregon/',['Standards']],['/regions/ladot/',['Standards']],['/mutcd/2b/',['Standards']],
    ['/signs/',['Signs']],['/signs/r1-1/',['Signs']],['/cad/',['CAD blocks']],['/markings/cad/',['CAD blocks']],['/signs/cad/',['CAD blocks']],
    ['/signs/?legend=1',['Legend creator']],['/signs/?editor=1',['Design a sign']],['/signs/?import=1',['Import a plan']],
    ['/cad/tool-palettes/',['Tool Palettes']],['/signs/cad/?palette=1',['Tool Palettes']],['/cad/autolisp/',['AutoLISP']],['/cad/?dynamic=signs',['Dynamic blocks']]];
  for(const [path,expected] of routes){
    await page.goto('https://sds.test'+path);
    await bar.waitFor();
    assert.deepEqual(await current(),expected,path);
  }
  await page.goto('https://sds.test/signs/cad/');
  await page.evaluate(()=>{
    for(const path of ['/downloads/sign-blocks/individual/a.dwg','/streetdesign-media-2/downloads/sign-blocks/master.dwg','/downloads/sign-blocks/catalog.zip','/streetdesign-media-2/downloads/cad-tools/CAD-TOOL-PALETTES.zip','/downloads/sign-legend-examples/demo.zip','/downloads/markings/a.dwg']){
      const a=document.createElement('a');a.href=path;a.download='';a.className='guard-test';document.body.append(a);
    }
  });
  await page.waitForFunction(()=>document.querySelectorAll('.guard-test[data-inspected-drawing]').length===5);
  assert.equal(await page.locator('.guard-test[aria-disabled=true]').count(),0);
  assert.equal(await page.locator('.guard-test[href][download]').count(),6);
  const audited=JSON.parse(readFileSync('public/js/sign-companion-holds.json')).decoded[0];
  await page.route('**/data/sign-block-options.json',route=>route.fulfill({json:[{id:audited[0],sha256:audited[1],file:'individual/a.dwg'}]}));
  const report=page.locator('#sign-inspection');
  const action=page.locator('[data-review-sign="individual/a.dwg"]');
  await action.focus();await page.keyboard.press('Enter');
  await report.getByText(/type INSERT/).waitFor();
  assert((await report.innerText()).includes(audited[1]));
  assert.match(await report.innerText(),/ROMANS/);
  assert.equal(await report.locator('[download],a[href*=".dwg"],a[href*=".zip"]').count(),0);
  assert.equal(await report.locator('a[href*="52698098880"]').count(),1);
  assert.match(await page.evaluate(()=>window.SDSReviewScope('official-om1-3')),/yellow.*red/);
  assert.match(await page.evaluate(()=>window.SDSReviewScope('fp-signs-block-14594')),/lack verified reference sizes/);
  await page.keyboard.press('Escape');
  await page.locator('[data-review-sign="master.dwg"]').click();
  assert.match(await report.innerText(),/no independent native approval/);
  assert(!(await report.innerText()).includes(audited[1]));
  await report.getByText('Close').click();
  await page.evaluate(()=>{
    const a=document.createElement('a');a.href='/downloads/sign-blocks/individual/unverified.dwg';
    a.download='';a.className='extra-hold-test';document.body.append(a);
  });
  await page.locator('[data-review-sign="individual/unverified.dwg"]').click();
  await report.getByText(/Could not verify this exact file/).waitFor();
  assert.equal(await page.locator('.extra-hold-test[href][download]').count(),1);
  await page.keyboard.press('Escape');
  await page.unroute('**/data/sign-block-options.json');
  // Exercise references where people already look for them, including mobile search.
  for(const route of ['guides','states','regions','topics','details','markings','transit','signs','cad','search']){
    await page.goto('https://sds.test/'+route+'/');
    const pane=page.locator('#project-library');
    await pane.waitFor({state:'visible',timeout:4500});
    assert.equal(await pane.locator('#pj-state option').count(),11,route);
    assert.equal(await pane.locator('#pj-topic option').count(),9,route);
    assert(await pane.locator('.pj-card a[target=_blank]').count()>=2,route);
  }
  await page.goto('https://sds.test/guides/');
  assert.equal(await page.locator('.pj-card').count(),10);
  await page.selectOption('#pj-state','TX');
  assert.equal(await page.locator('[data-case=TX02] a[href*=revision-2]').count(),1);
  await page.selectOption('#pj-topic','0');
  assert.equal(await page.locator('.pj-card').count(),8);
  await page.selectOption('#pj-state','FL');
  await page.fill('#pj-find','522-002');
  assert.equal(await page.locator('[data-case=FL03] a[href*="522-002.pdf"]').count(),1);
  await page.goto('https://sds.test/search/?q=P-548');
  assert(await page.locator('[data-case=OR03]').count());
  await page.goto('https://sds.test/search/?q=P-548&source=Signs&area=OR');
  assert.equal(await page.inputValue('#pj-find'),'P-548');
  await page.fill('#pj-find','P-400');
  await page.reload();
  assert.equal(await page.inputValue('#pj-find'),'P-400');
  const preserved=new URL(page.url()).searchParams;
  assert.equal(preserved.get('q'),'P-548');
  assert.equal(preserved.get('source'),'Signs');
  assert.equal(preserved.get('area'),'OR');
  await page.goto('https://sds.test/guides/?area=DC&subject=8');
  assert.equal(await page.locator('.pj-card').count(),1);
  assert((await page.locator('.pj-card').innerText()).includes('expired'));
  // Check the complete scoped source register independently from subject-card counts.
  const register=JSON.parse(source.split('const projectData = ')[1].split(';\n')[0]);
  const expectedLinks=Object.entries(register.sources).flatMap(([area,rows])=>rows.map(([agency,title,url,status])=>
    JSON.stringify([area,agency+' · '+title,url,status||'']))).sort();
  assert.equal(new Set(expectedLinks).size,180);
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:900});
    await page.goto('https://sds.test/regions/');
    const rendered=await page.locator('#pj-docs [data-source]').evaluateAll(rows=>rows.map(row=>{
      const a=row.querySelector('a');
      return JSON.stringify([row.dataset.source,a.textContent,a.getAttribute('href'),row.querySelector('small')?.textContent||'']);
    }).sort());
    assert.deepEqual(rendered,expectedLinks,'register at '+width);
    assert(await page.locator('#pj-directory').evaluate(el=>el.open&&el.scrollWidth<=el.clientWidth+1));
  }
  assert.equal(await page.locator('#pj-docs [data-source]').count(),180);
  assert.equal(await page.locator('#pj-docs small').count(),12);
  const places=JSON.parse(readFileSync('public/agency/places.json','utf8'));
  assert.equal(places.length,25);
  for(const [area,name,,,refs] of places){
    await page.selectOption('#pj-location',area+' · '+name);
    const urls=await page.locator('#pj-docs [data-source] > a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')).sort());
    assert.deepEqual(urls,refs.map(r=>r[2]).sort(),name);
  }
  await page.selectOption('#pj-location','CA · Riverside');
  await page.selectOption('#pj-issuer','CA · City of Riverside');
  await page.reload();
  assert.equal(await page.inputValue('#pj-location'),'CA · Riverside');
  assert.equal(await page.locator('#pj-docs [data-source]').count(),1);
  assert.match(await page.innerText('#pj-docs'),/303-5/);
  for(const [area,total] of Object.entries({"CA":41,"WA":15,"OR":16,"CO":25,"FL":22,"AZ":12,"ID":13,"TX":16,"UT":11,"DC":9})){
    await page.selectOption('#pj-state',area);
    assert.equal(await page.locator('#pj-docs [data-source]').count(),total,area);
    assert.equal(await page.locator('#pj-docs [data-source='+area+']').count(),total,area);
    assert.equal(await page.locator('#pj-jump a').count(),9);
    assert.equal(await page.locator('.pj-card').count(),8);
    assert.equal(new URL(page.url()).searchParams.get('area'),area);
  }
  await page.selectOption('#pj-state','ID');
  await page.selectOption('#pj-issuer','ID · ACHD');
  await page.reload();
  assert.equal(await page.inputValue('#pj-issuer'),'ID · ACHD');
  assert.match(await page.innerText('#pj-docs'),/Lane use symbols/);
  await page.locator('#pj-jump a').nth(4).click();
  await page.waitForSelector('[data-case=ID05]');
  assert.equal(await page.inputValue('#pj-state'),'ID');
  assert.equal(await page.locator('[data-case=CA05]').count(),0);
  await page.goto('https://sds.test/guides/?west=1&state=OR&agency=ODOT');
  const compare=page.getByText('Compare references across 10 jurisdictions',{exact:true});
  assert(await compare.isVisible());
  assert(await page.locator('#pj-state').isVisible(),'all ten choices appear before expanding a legacy panel');
  await compare.click();
  assert(!await page.locator('#pj-state').isVisible());
  await compare.click();
  assert.equal(await page.inputValue('#pj-state'),'OR');
  await page.selectOption('#pj-state','TX');
  await page.waitForURL(url=>url.searchParams.get('area')==='TX'&&!['agency','west','state'].some(k=>url.searchParams.has(k)));
  assert.equal(await page.locator('[data-case=TX03]').count(),1);
  await page.goto('https://sds.test/signs/cad/?area=WA');
  const drawings=page.locator('#pj-drawings');
  await drawings.locator('summary').first().click();
  const issuerReady=async()=>{
    await drawings.locator('[data-save]:enabled').waitFor({timeout:15000});
    const area=await page.locator('#pj-state').inputValue();
    const terms=drawings.locator('[data-terms]');
    const links=await terms.locator('a').evaluateAll(els=>els.map(a=>a.href));
    assert.equal(links.length,['CA','OR','CO','AZ','DC'].includes(area)?4:3);
    assert.equal(links.filter(url=>url.includes('part1r1.pdf')).length,2);
    assert.equal(links.some(url=>url.includes('orcity.org')),area==='OR');
  };
  const resultText=()=>drawings.locator('[data-list]').innerText();
  await issuerReady();
  await drawings.locator('[data-agency]').selectOption('WSDOT');
  await drawings.locator('[data-code]').fill('R1-1');
  assert.match(await resultText(),/PDF p. 329/);
  assert.equal(await drawings.locator('[data-list] a[href$="#page=329"]').count(),1);
  await drawings.locator('[data-code]').fill('W8-1501');
  assert.match(await resultText(),/Water over roadway/);
  assert.equal(await drawings.locator('[data-schedule] tr').count(),3);
  assert.equal(await drawings.locator('[data-list] a[href$="#page=680"]').count(),1);
  await drawings.locator('[data-code]').fill('EM1-2A');
  assert.match(await resultText(),/30x24/);
  assert.equal(await drawings.locator('[data-list] a[href$="SeriesEM.pdf"]').count(),1);
  for(const code of ['OM4-1','OM4-2','OM4-3']){
    await drawings.locator('[data-code]').fill(code);
    assert.match(await resultText(),code==='OM4-3'?/Reflective red panel/:/Nine red reflectors/);
    assert.equal(await drawings.locator('[data-list] a[href$="SeriesOM.pdf#page=5"]').count(),1);
    assert.equal(await drawings.locator('[data-schedule] tr').count(),2);
  }
  await drawings.locator('[data-code]').fill('S4-102P');
  const school=drawings.locator('[data-schedule]');
  await school.locator('summary').click();
  assert.match(await school.innerText(),/2 11\/16/);
  assert.equal(await school.locator('tr').count(),3);
  await drawings.locator('[data-code]').fill('R2-1');
  assert.match(await resultText(),/does not establish a speed variant/);
  const speedTable=drawings.locator('[data-schedule]');
  await speedTable.locator('summary').click();
  assert.deepEqual(await speedTable.locator('td').allTextContents(),["30","36","1/2","3/4","4","5E","3","12E","1 7/8","36","48","5/8","7/8","6","6E","5","14E","2 1/4","48","60","3/4","1 1/4","8","8E","6","16E","3"]);
  await drawings.locator('[data-code]').fill('W5-1');
  assert.match(await resultText(),/Road narrows/);
  assert.match(await resultText(),/reflective orange/);
  await drawings.locator('[data-schedule] summary').click();
  assert.deepEqual(await drawings.locator('[data-schedule] td').allTextContents(),["36","5/8","7/8","6D","3 1/2","2 1/4","48","3/4","1 1/4","8D","4","3"]);
  await drawings.locator('[data-code]').fill('R3-6L');
  assert.match(await resultText(),/turn arrows/);
  assert.match(await drawings.locator('[data-schedule] summary').innerText(),/M 55-05 · p[.] 352/);
  await drawings.locator('[data-schedule] summary').click();
  assert.deepEqual(await drawings.locator('[data-schedule] td').allTextContents(),["30","36","1/2","3/4","3 7/8","3 1/2","14 1/4","16 3/8","8 7/8","11 1/4","1 7/8","5 5/8","14 1/2"]);
  await drawings.locator('[data-code]').fill('R1-1-UNKNOWN');
  assert.equal(await resultText(),'');
  assert(await drawings.locator('[data-save]').isDisabled());
  for(const [area,count] of [['CA',519],['OR',207],['WA',1025]]){
    await page.selectOption('#pj-state',area);
    await issuerReady();
    assert.equal(await drawings.locator('[data-agency]').inputValue(),'');
    assert.equal(await drawings.locator('[data-code]').inputValue(),'');
    await drawings.locator('[data-kind]').selectOption('Sign drawing');
    assert((await drawings.locator('[role=status]').innerText()).startsWith(count+' records'),area);
    await drawings.locator('[data-kind]').selectOption('');
    if(area==='CA'){
      await drawings.locator('[data-kind]').selectOption('Entity conflicts');
      await drawings.locator('[data-code]').fill('R26(CA)');
      assert.match(await resultText(),/DXF companion conflict/);
      await drawings.locator('[data-code]').fill('');
      await drawings.locator('[data-kind]').selectOption('Revision history');
      assert.match(await drawings.locator('[role=status]').innerText(),/^321 records/);
      await drawings.locator('[data-code]').fill('G26-1(CA)');
      assert.match(await resultText(),/English units/);
      assert.match(await resultText(),/Metric units/);
      assert.match(await resultText(),/Deleted 2026-07-01/);
      await drawings.locator('[data-code]').fill('G26-1');
      assert.equal(await resultText(),'');
      await drawings.locator('[data-code]').fill('SC6A(CA)');
      assert.match(await resultText(),/Confirm the status/);
      await drawings.locator('[data-kind]').selectOption('');
      await drawings.locator('[data-code]').fill('C50A(CA)');
      assert.match(await resultText(),/replaced this specification with C50C\(CA\)/);
      await drawings.locator('[data-code]').fill('C50C(CA)');
      assert.match(await resultText(),/Drawing 2025-03-01 · update list 2025-04-01/);
      assert.match(await resultText(),/Arial Bold Italic/);
      await drawings.locator('[data-code]').fill('W20-8');
      assert.match(await resultText(),/24x24 in/);
      await drawings.locator('[data-code]').fill('R70B(CA)');
      assert.match(await resultText(),/R70A\(CA\)/);
    }
    if(area==='OR'){
      for(const code of ['OR3-5L','OR3-5R']){
        await drawings.locator('[data-code]').fill(code);
        assert.match(await resultText(),/Not for use on state highways/);
        const target=drawings.locator('[data-list] a[href*="drawingCode="]').first();
        assert.equal(new URL(await target.getAttribute('href'),'https://sds.test').searchParams.get('drawingCode'),code);
      }
      assert.match(await resultText(),/Discontinued 2025-05/);
      assert.match(await resultText(),/R4-21/);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=28"]').count(),1);
      const [codesFile]=await Promise.all([page.waitForEvent('download'),drawings.locator('[data-save]').click()]);
      const inventoryReview=JSON.parse(readFileSync(await codesFile.path(),'utf8')).review;
      assert.deepEqual(inventoryReview.crosswalk.map(row=>row.code),['OR3-5L','OR3-5R']);
      assert(inventoryReview.crosswalk.every(row=>row.recordIndex===0&&!row.exportApproved&&row.canonicalFace===null&&row.superseded==='2025-05'));
      assert.equal(inventoryReview.primarySourceCount,1);
      assert.equal(inventoryReview.signSheetRows,1);
      assert.deepEqual(inventoryReview.approvedAliases,[]);
      const turn=drawings.locator('[data-schedule]');
      await turn.locator('summary').click();
      assert.deepEqual(await turn.locator('td').allTextContents(),['30','24','0.375','0.625','3','5D','2','5','15','1.5']);
      await drawings.locator('[data-code]').fill('OW22-16');
      assert.match(await resultText(),/Discontinued 2025-12/);
      assert.match(await resultText(),/OW22-16a/);
      await drawings.locator('[data-code]').fill('OR3-5');
      assert.equal(await resultText(),'');
      await drawings.locator('[data-code]').fill('CG20-21RA');
      assert.match(await resultText(),/Bicycle Event Route/);
      assert.deepEqual(await page.evaluate(()=>[
        !!window.SDSIssuerHold('OR','OR3-5L'),!!window.SDSIssuerHold('WA','OR3-5L'),
        !!window.SDSIssuerHold('CA','G26-1(CA)'),!!window.SDSIssuerHold('CA','G26-1'),
        !!window.SDSIssuerHold('CA','SC6A(CA)')
      ]),[true,false,true,false,true]);
      await drawings.locator('[data-code]').fill('SW-302');
      assert.match(await resultText(),/Planter With Parking/i);
      assert.equal(await drawings.locator('[data-list] a[href*="P-548"]').count(),0);
      assert.match(await resultText(),/Outside sign entity rules/);
      await drawings.locator('[data-code]').fill('OC521');
      await drawings.locator('[data-kind]').selectOption('Lettering review');
      assert.match(await resultText(),/Issued series B · DWG font framd.ttf/);
      const [inventory]=await Promise.all([page.waitForEvent('download'),drawings.locator('[data-save]').click()]);
      const report=JSON.parse(readFileSync(await inventory.path(),'utf8'));
      assert.equal(report.area,'OR');
      assert.equal(report.records.length,1);
      const member=report.records[0].inspection.find(f=>f.code==='OC521');
      assert.equal(member.state,'FINDINGS');
      assert.equal(member.lettering.productionPreset,'WITHHELD');
      assert.equal(report.nativeAcceptance,'NOT RUN');
      assert.equal(report.redistribution,'NOT CLEARED');
      assert.equal(report.rightsSources.length,4);
      assert(report.rightsSources.some(x=>x.url.includes('orcity.org')&&x.scope.includes('OC521')));
      assert(report.rightsSources.every(x=>x.url.startsWith('https://')));
    }
  }
  for(const area of ['CO','FL','AZ','ID','TX','UT','DC']){
    await page.selectOption('#pj-state',area);
    await issuerReady();
    assert.equal(await drawings.locator('[data-agency] option[value=WSDOT]').count(),0);
    assert.equal(await drawings.locator('[data-list] a[href$=".dwg" i]:not([href^="/downloads/sign-markers/"])').count(),0);
    if(area==='FL'){
      await drawings.locator('[data-kind]').selectOption('Sign package');
      await drawings.locator('[data-code]').fill('FTP-037-25');
      assert.match(await resultText(),/TEM 2[.]11[.]4/);
      assert.match(await resultText(),/30x12 folder conflicts/);
      assert.equal(await drawings.locator('[data-list] a[href*=".zip?"]').count(),2);
      await drawings.locator('[data-code]').fill('FTP-005A-25');
      assert.match(await resultText(),/Standard Safety Belt/);
      assert.match(await resultText(),/36x48/);
      const originals=drawings.locator('.fdot-files');
      assert.equal(await originals.count(),1);
      await originals.locator('summary').click();
      for(const key of ['DGN','DXF','PDF','SGN'])assert.equal(await originals.locator('button[data-file-type="'+key+'"]').count(),2);
      assert.match(await originals.innerText(),/Limited Access \(36″x48″\)/);
      const paths=drawings.locator('[data-package-paths]');
      await paths.locator('summary').click();
      assert.ok((await paths.innerText()).includes('Limited Access (36&#x22;x48&#x22;)/Standard Safety Belt - FTP-005A-25-pdf.pdf'));
      assert.ok((await paths.innerText()).includes('Non-limited Access (24&#x22;x30&#x22;)/Standard Safety Belt-FTP-005-25-pdf.pdf'));
      await drawings.locator('[data-code]').fill('FTP-615A-25');
      assert.match(await resultText(),/Identical DXF bytes/);
      await drawings.locator('[data-code]').fill('R10-15a');
      assert.match(await resultText(),/Left Turn/);
      assert.match(await resultText(),/Right Turn/);
      const packages=JSON.parse(readFileSync('public/js/florida-sign-packages.json','utf8'));
      const files=packages.flatMap(row=>row[4].dxfs);
      assert.equal(packages.length,50);
      const members=packages.flatMap(row=>row[4].members);
      const pdfs=packages.flatMap(row=>row[4].pdfs);
      assert.equal(pdfs.length,77);
      assert.equal(new Set(pdfs.map(p=>p.sha256)).size,77);
      assert.equal(pdfs.filter(p=>p.hasText).length,36);
      assert.equal(pdfs.filter(p=>p.callout).length,32);
      assert.equal(pdfs.filter(p=>p.lettering.length).length,18);
      assert.equal(packages.filter(row=>row[4].pdfWarning).length,8);
      assert.equal(pdfs.filter(p=>p.symbol==='R10-15R_30x30').length,2);
      assert.equal(members.length,308);
      assert.equal(members.filter(p=>/\.pdf$/i.test(p)).length,77);
      for(const row of packages)assert.ok(row[4].members.some(p=>/\.pdf$/i.test(p)));
      assert.equal(files.length,77);
      assert.equal(new Set(files.map(x=>x.sha256)).size,75);
      for(const file of files){
        assert.equal(file.repeated,files.filter(f=>f.sha256===file.sha256).length>1);
        assert(Object.keys(file.entities).some(e=>!['HATCH','MTEXT','POLYLINE','LWPOLYLINE'].includes(e)));
      }
      await drawings.locator('[data-kind]').selectOption('');
      await drawings.locator('[data-code]').fill('802-002');
      assert.match(await resultText(),/listed size 30 in/);
      assert.match(await resultText(),/needs visual review/);
      await drawings.locator('[data-code]').fill('R2-1');
      assert.match(await resultText(),/Speed Limit 45/);
      assert.match(await resultText(),/802-554/);
      await drawings.locator('[data-code]').fill('');
    }
    if(area==='DC'){
      await drawings.locator('[data-kind]').selectOption('Inventory code');
      await drawings.locator('[data-code]').fill('FIXTURE-A');
      assert.match(await resultText(),/Sample left/);
      assert.match(await resultText(),/Second left/);
      assert(await drawings.locator('[data-save]').isDisabled());
      for(const key of ['stored-id','LABEL-ID']){
        await drawings.locator('[data-code]').fill(key);
        assert.match(await resultText(),/Local sample/);
      }
      await drawings.locator('[data-code]').fill('older-id');
      assert.match(await resultText(),/Older version/);
      await drawings.locator('[data-kind]').selectOption('');

      await drawings.locator('[data-code]').fill('18-2100');
      assert.match(await resultText(),/18 DCMR §2100/);
      assert.equal(await drawings.locator('[data-list] a[href*="SectionNumber=18-2100"]').count(),1);
      await drawings.locator('[data-code]').fill('');
    }
    if(area==='UT'){
      const utah=JSON.parse(readFileSync('public/js/utah-sign-sheets.json','utf8'));
      assert.equal(utah.rows.length,555);
      assert.equal(new Set(utah.rows.map(r=>r[0])).size,552);
      assert.equal(utah.rows.filter(r=>r[4]!==r[6]).length,34);
      assert.equal(utah.rows.filter(r=>r[7]==='pdf').length,2);
      assert.equal(utah.rows.filter(r=>!r[8]).length,41);
      for(const [i,r] of utah.rows.entries()){
        assert.equal(r[3],i+33);
        assert(r[2]>=5&&r[2]<=18&&r[5]>=19&&r[5]<=32);
        for(const a of r.slice(9,13))assert(a.every(n=>Number.isFinite(n)&&n>=0));
      }
      await drawings.locator('[data-code]').fill('DS2-3a');
      assert.match(await resultText(),/radius 6 in/);
      assert.match(await resultText(),/Index dates differ/);
      assert.match(await resultText(),/Series labels E Mod/);
      await drawings.locator('[data-code]').fill('MS1-5-12b');
      assert.match(await resultText(),/Verify the code visually/);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=322"]').count(),1);
      await drawings.locator('[data-code]').fill('WS27-1a1');
      assert.match(await resultText(),/No SGN assumed/);
      await drawings.locator('[data-code]').fill('WS29-1');
      assert.match(await resultText(),/across sides 48 in/);
      assert.match(await resultText(),/587 of 587/);
      await drawings.locator('[data-code]').fill('');
    }
    if(area==='UT'||area==='FL'){
      await drawings.locator('[data-kind]').selectOption('Adoption');
      assert.match(await resultText(),area==='UT'?/2015-08-24/:/2025-01-01/);
      assert.match(await resultText(),area==='UT'?/June 30, 2015/:/31435971/);
      await drawings.locator('[data-kind]').selectOption('');
    }
    const [sheet,expected]={
      CO:['R2-5qP_CO',/24x24 and 30x30/],FL:['700-010',/Issuer DGN archive/],
      AZ:['S-2 (1/2)',/Breakaway Post Selection Chart/],ID:['616-1',/Punching Schedule/],
      TX:['R1-1',/Series C · reduce spacing 40%/],UT:['DS10-6',/Enhanced Ramp Location/],
      DC:['R4-7',/Printed p. 8/]
    }[area];
    await drawings.locator('[data-code]').fill(sheet);
    assert.match(await resultText(),expected);
    if(area==='AZ'){
      await drawings.locator('[data-code]').fill('T-655');
      assert.match(await resultText(),/neighborhood association/);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=50"]').count(),1);
      assert.equal(await drawings.locator('[data-list] a[href*="drawingCode=T-655"]').count(),0);
      await drawings.locator('[data-code]').fill('T-351');
      assert.match(await resultText(),/Southwest Overlay/);
      await drawings.locator('[data-code]').fill('D1-1');
      assert.match(await resultText(),/Issuer SignCAD/);
      assert.equal(await drawings.locator('[data-list] a[href$="d01-001.sgn"]').count(),1);
      await drawings.locator('[data-code]').fill('R3-8LRR');
      assert.match(await resultText(),/Confirm lane arrows/);
      assert.equal(await drawings.locator('[data-list] a[href$="r03-008lkr.pdf"]').count(),1);
      await drawings.locator('[data-code]').fill('M1-4');
      assert.equal(await drawings.locator('[data-list] a[href$="m01-004_For-Independent-Use.pdf"]').count(),1);
      assert.equal(await drawings.locator('[data-list] a[href$="m01-004_For-Guide-Sign-Use.pdf"]').count(),1);
      await drawings.locator('[data-code]').fill('D1-102bP');
      assert.match(await resultText(),/same SignCAD file/);
      assert.equal(await drawings.locator('[data-list] a[href$="d01-102p.sgn"]').count(),1);
      await drawings.locator('[data-code]').fill('OM2-2a');
      assert.equal(await drawings.locator('[data-list] a[href$="om002-2a.pdf"]').count(),1);
      await drawings.locator('[data-code]').fill('RS-002');
      assert.match(await resultText(),/ADOT says new layouts are unavailable/);
      assert.equal(await drawings.locator('[data-list] a[href*="drawingCode=RS-002"]').count(),0);
      await drawings.locator('[data-kind]').selectOption('Sign drawing');
      assert.equal(await resultText(),'');
      await drawings.locator('[data-kind]').selectOption('Index only');
      assert.match(await resultText(),/Smoking/);
      await drawings.locator('[data-kind]').selectOption('');
      await drawings.locator('[data-code]').fill('R1-5bR');
      assert.match(await resultText(),/Stop Here For Peds/);
      assert.ok(await drawings.locator('[data-list] a[href*="drawingCode=R1-5bR"]').count());
    }
    if(area==='ID'){
      await drawings.locator('[data-code]').fill('R5-201a');
      assert.match(await resultText(),/Deleted 2020-04/);
      await drawings.locator('[data-code]').fill('R12-501');
      assert.match(await resultText(),/Trailer Length Limit/);
      for(const [code,number] of [['R12-501',10],['R13-101',11],['R16-201',12],['D17-701',33]]){
        await drawings.locator('[data-code]').fill(code);
        assert.match(await resultText(),/Size conflict/);
        if(code==='R12-501')assert.match(await resultText(),/Drawing 36x48 or 48x60 in/);
        assert.equal(await drawings.locator('[data-list] a[href$="Sign_Supplement.pdf#page='+number+'"]').count(),1);
      }
      assert.match(await resultText(),/72x42/);
      assert.match(await resultText(),/96x60/);
      await drawings.locator('[data-code]').fill('W16-901P');
      assert.match(await resultText(),/30x24/);
      assert.doesNotMatch(await resultText(),/Size conflict/);
    }
    if(area==='TX'){
      const stop=drawings.locator('[data-schedule="1-1"]');
      await stop.locator('summary').click();
      assert.equal(await stop.locator('tr').count(),5);
      assert.deepEqual(await stop.locator('tr').nth(2).locator('td').allTextContents(),['30','0.75','10','10C*','5','12.335','12.426']);
      assert.match(await stop.innerText(),/BACKGROUND - RED/);
      await drawings.locator('[data-code]').fill('R5-4');
      assert.equal(await drawings.locator('[data-schedule]').count(),0,'split columns need review');
      await drawings.locator('[data-code]').fill('D3-1G');
      assert.match(await resultText(),/off roadway/);
      assert.match(await resultText(),/Ground mount/);
      assert.match(await resultText(),/Overhead mount/);
      const mast=drawings.locator('[data-schedule="3-68"]');
      await mast.locator('summary').click();
      assert.equal(await mast.locator('table').count(),2);
      assert.match(await mast.innerText(),/10\.67CV-3W/);
      assert.match(await mast.innerText(),/5 MIN/);
      assert.equal(await drawings.locator('[data-schedule="3-67"] table').count(),1);
      for(const marker of ['OM3-L','OM3-R','OM3-C']){
        await drawings.locator('[data-code]').fill(marker);
        assert.match(await resultText(),/12x36 in/);
        assert.match(await resultText(),/6x18 in/);
        assert.match(await resultText(),/Not intended to be seen by motorists/);
        for(const n of [6,7])assert(await drawings.locator('a[href$="section10.pdf#page='+n+'"]').count()>0);
      }
      await drawings.locator('[data-code]').fill('OM4-3');
      assert.match(await resultText(),/Solid red panel/);
      assert.doesNotMatch(await resultText(),/Solid yellow panel/);
      await drawings.locator('[data-code]').fill('OM1-3');
      assert.match(await resultText(),/Solid yellow panel/);
      assert.equal(await drawings.locator('[data-list] a[href$="/OM1-3.dwg"]').count(),1);
      assert.match(await resultText(),/1[.]5 in corner radius/);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=399"]').count(),1);
      await drawings.locator('[data-code]').fill('OM2-1H');
      assert.match(await resultText(),/Three 3 in reflectors/);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=401"]').count(),1);
      assert.equal(await drawings.locator('[data-list] a[href$="#page=400"]').count(),0);
      const tx=JSON.parse(readFileSync('public/js/issuer-sheets.json','utf8')).texas;
      const tables=Object.values(tx.schedules).flatMap(row=>row.tables);
      assert.equal(Object.keys(tx.schedules).length,197);
      assert.equal(tables.length,198);
      assert.equal(tables.flatMap(t=>t.values).length,474);
      for(const [key,schedule] of Object.entries(tx.schedules)){
        assert(tx.rows.some(row=>row[2]===key));
        for(const table of schedule.tables){
          assert(table.columns.length>0&&table.values.length>0);
          for(const row of table.values)assert.equal(row.length,table.columns.length);
        }
      }
      await drawings.locator('[data-code]').fill('D3-1');
      assert.match(await resultText(),/Printed sheet 3-67/);
      assert.match(await resultText(),/Printed sheet 3-68/);
    }
    if(area==='FL'||area==='TX'){
      await drawings.locator('[data-code]').fill(area==='FL'?'R1-1':'D3-1');
      assert.match(await resultText(),area==='FL'?/30 × 30 in/:/9 in finished blank · 9.30 in full bleed/);
    }
  }
  for(const route of ['search','signs','signs/cad','cad/tool-palettes']){
    await page.goto('https://sds.test/'+route+'/?area=AZ&drawingArea=AZ&drawingCode=D1-1#pj-drawings');
    await issuerReady();
    assert.equal(await drawings.locator('[data-code]').inputValue(),'D1-1');
    assert.match(await resultText(),/Issuer SignCAD/);
    await page.selectOption('#pj-state','ID');
    await issuerReady();
    assert.equal(await drawings.locator('[data-code]').inputValue(),'');
    assert.equal(new URL(page.url()).searchParams.has('drawingCode'),false);
    assert.doesNotMatch(await resultText(),/Issuer SignCAD/);
  }
  await page.goto('https://sds.test/cad/?area=CO');
  await page.locator('#pj-find').fill('R2-6qP_CO');
  await page.locator('#issuer-signs').click();
  await page.waitForSelector('#detail-search .df-result[data-area=CO]');
  assert.equal(await page.inputValue('#pj-state'),'CO');
  assert.equal(await page.inputValue('#pj-find'),'R2-6qP_CO');
  const plaque=page.locator('#detail-search .df-result').first();
  assert.match(await plaque.innerText(),/Hold 24x86/);
  assert.equal(await plaque.locator('a[href*="docid=69075724"]').count(),1);
  assert.equal(await plaque.locator('option[value="24x86"]').count(),0);
  await page.goto('https://sds.test/cad/?area=CA');
  const publicDWG=page.locator('#object-markers');
  await publicDWG.locator('summary').click();
  assert.equal(await publicDWG.locator('a[download][href$=".dwg"]').count(),16);
  assert.equal(await publicDWG.locator('a[href$="tx-markers.dwg"]').count(),1);
  assert.equal(await publicDWG.locator('a[href$="OM4-2.dwg"]').count(),1);
  await publicDWG.locator('summary').click();
  await page.route('**/js/west-index.json*',route=>route.fulfill({body:'[]',contentType:'application/json'}));
  await drawings.locator('summary').first().click();
  await drawings.locator('[data-retry]').waitFor({state:'visible'});
  assert(await drawings.locator('[data-save]').isDisabled());
  await page.unroute('**/js/west-index.json*');
  await drawings.locator('[data-retry]').click();await issuerReady();
  await page.goto('https://sds.test/cad/');
  assert.equal(await page.locator('#pj-areas a').count(),10);
  assert.equal(await page.locator('.pj-card').count(),10);
  await page.goto('https://sds.test/search/');
  assert.deepEqual(await bar.locator('[aria-current=page]').evaluateAll(n=>n.map(a=>a.getAttribute('aria-label'))),['Search']);
  // A size-specific schedule stays independent of released native legend records.
  await page.goto('https://sds.test/signs/?area=WA&source=R2-1');
  const speedRow=page.locator('#detail-search .df-result').filter({hasText:'Speed limit sign · panel and lettering'}).first();
  await speedRow.locator('.df-line button').click();
  assert.match(await speedRow.innerText(),/Choose a listed code and size/);
  await speedRow.locator('.df-line select').selectOption('36x48');
  await speedRow.locator('.df-line button').click();
  await speedRow.locator('.df-line button').click();
  assert.match(await speedRow.innerText(),/Already in cart/);
  await page.goto('https://sds.test/signs/?area=AZ&source=R1-5bR');
  const turn=page.locator('.df-result').filter({hasText:'Stop Here For Peds'}).first();
  await turn.locator('.df-line select').selectOption('R1-5bR');
  await turn.locator('.df-line button').click();
  await page.goto('https://sds.test/signs/?legend=1');
  const orderPanel=page.locator('#issuer-schedule');
  if(!await orderPanel.isVisible())await bar.locator('.lib-cart').dispatchEvent('click');
  await orderPanel.waitFor();
  assert.equal(await orderPanel.locator('li').count(),2);
  assert.match(await orderPanel.innerText(),/36x48/);
  assert.match(await orderPanel.innerText(),/R1-5bR/);
  const qty=orderPanel.locator('input').first();
  await qty.fill('3');await qty.press('Tab');
  const [exported]=await Promise.all([page.waitForEvent('download'),orderPanel.getByText('Save schedule CSV').click()]);
  const csv=readFileSync(await exported.path(),'utf8');
  assert(csv.includes('"36x48","3"')&&csv.includes('"R1-5bR","Check drawing"')&&csv.includes('Signfab.pdf#page=340'));
  assert(!csv.includes('R1-5bL","Check drawing'));
  for(let i=0;i<2;i++)await orderPanel.locator('li button').first().click();
  assert(await orderPanel.isHidden());
  // The same size and geometry may be referenced by more than one issuer.
  await page.goto('https://sds.test/signs/cad/?area=TX&source=R1-1');
  const rack=page.locator('#sign-faces');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.innerText(),/TxDOT/);
  await rack.locator('select').first().selectOption('1');
  assert.equal(await rack.locator('.sf-primary').first().getAttribute('download'),'R1-1-30x30.dwg');
  const resolved=await page.evaluate(async()=>{
    const api=window.SDSSignSchedule;
    const rows=(await api.faces()).filter(x=>x.r.fullFace.file==='R1-1-30x30.dwg'||x.r.code==='OM2-2aH');
    const entries=rows.map(r=>({line:api.line(r,r.r.code,r.r.sizes[0]),qty:1}));
    const pack=await api.packageRows({},entries);
    const urls=new Set(pack.map(e=>e.sourceFile.url));
    entries[0].line.source='https://example.org/';
    let rejected=false;
    try{await api.packageRows({},entries)}catch{rejected=true}
    return [pack.length,urls.size,pack.find(e=>e.line.code==='OM2-2aH').rotation,rejected];
  });
  assert.deepEqual(resolved,[7,2,90,true]);
  await page.goto('https://sds.test/signs/cad/?area=WA&source=W3-401');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.locator('article .sf-links').innerText(),/letter touching the border/);
  assert.equal(await rack.locator('.sf-primary').getAttribute('download'),'WA-W3-401-36x36.dwg');
  await rack.locator('article select').selectOption('1');
  assert.doesNotMatch(await rack.locator('article .sf-links').innerText(),/letter touching the border/);
  assert.equal(await rack.locator('.sf-primary').getAttribute('download'),'WA-W3-401-48x48.dwg');
  assert.equal(await rack.locator('a[download="WA-sheet.dwg"]').count(),1);
  assert.equal(await rack.getByText('22-file sheet',{exact:true}).count(),1);
  await page.goto('https://sds.test/signs/cad/?area=CO&source=W20-50_CO');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.locator('article .sf-links').innerText(),/SWEEPING/);
  assert.equal(await rack.locator('.sf-primary').getAttribute('download'),'CO-W20-50-48x48.dwg');
  assert.doesNotMatch(await rack.locator('article .sf-links').innerText(),/No Colorado-only|Shared SHS warning designs/);
  assert.match(await rack.locator('article .sf-links').innerText(),/Check plotted letter height/);
  assert.equal(await rack.locator('a[href="/downloads/sign-index/CO.zip"]').count(),1);
  const coRows=await page.evaluate(async()=>(await window.SDSSignSchedule.faces())
    .filter(r=>r.area==='CO').map(x=>[x.r.code,Boolean(x.r.standard),Boolean(x.r.binding),x.r.detail]));
  assert.equal(coRows.length,17);
  for(const [code,shared,explicitTable,detail] of coRows){
    // W2-4 has its own table evidence. Keep that more precise reference.
    assert.equal(explicitTable,code==='W2-4');
    assert.equal(shared,code!=='W20-50_CO'&&code!=='W2-4');
    assert.equal(shared||explicitTable,code!=='W20-50_CO');
    if(!shared)assert.doesNotMatch(detail,/Shared SHS warning designs|No Colorado-only/);
  }
  assert.equal(await rack.locator('a[download="CO-sheet.dwg"]').count(),1);
  assert.equal(await rack.getByText('16-file sheet',{exact:true}).count(),1);
  const kit=rack.locator('.sf-kit');
  await kit.locator('summary').click();
  const assets=JSON.parse(readFileSync('public/downloads/sign-kit/manifest.json','utf8'));
  assert.equal(assets.length,5);
  for(const asset of assets){
    assert.ok(asset.url.includes('--sha256-'+asset.sha256));
    assert.equal(await kit.locator('a[href="'+asset.url+'"]').count(),1);
  }
  assert.equal(await kit.locator('a[href$=".pdf"]').count(),1);
  await kit.locator('summary').click();
  assert.equal(await rack.locator('a[href="/downloads/sign-fonts/SDS-ODA-fonts.zip"]').count(),1);
  assert.equal(await rack.getByText('Sheet fonts ↓',{exact:true}).getAttribute('download'),'SDS-Issuer-fonts.zip');
  await page.goto('https://sds.test/signs/cad/?area=DC&source=R1-1');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.innerText(),/DDOT manual/);
  assert.deepEqual(await rack.locator('article select option').allTextContents(),['30 × 30 in','36 × 36 in','48 × 48 in']);
  assert.equal(await rack.locator('a[download="DC-sheet.dwg"]').count(),1);
  await page.goto('https://sds.test/signs/cad/?area=CO&source=W2-1');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.innerText(),/FHWA via CDOT/);
  assert.equal(await rack.locator('a[download="CO-sheet.dwg"]').count(),1);
  await page.goto('https://sds.test/signs/cad/?area=DC&source=W11-2');
  await rack.locator('article').first().waitFor();
  assert.match(await rack.innerText(),/Federal baseline only/);
  assert.equal(await rack.locator('article').count(),1);
  assert.match(await rack.locator('.sf-name').innerText(),/^W11-2 · FHWA/);
  for(const area of ['AZ','TX']){
    await page.goto('https://sds.test/signs/cad/?area='+area+'&source=W2-4');
    await rack.locator('article').first().waitFor();
    assert.equal(await rack.locator('a[download="'+area+'-W2-4-18x18.dwg"]').count(),1);
    assert.equal(await rack.locator('a[download="W2-4-18x18.dwg"]').count(),0);
    assert.equal(await rack.locator('a[download="W2-4-24x24.dwg"]').count(),1);
  }
  await page.goto('https://sds.test/signs/cad/?area=TX&source=R1-1');
  await rack.locator('article').first().waitFor();
  await page.locator('#pj-state').selectOption('OR');
  await rack.getByText('Federal SHS · 1',{exact:true}).waitFor();
  assert(!(await rack.innerText()).includes('TxDOT'));
  await page.goto('https://sds.test/signs/cad/#object-markers');
  const markerDrawer=page.locator('#object-markers');
  assert(await markerDrawer.evaluate(el=>el.open));
  await page.waitForSelector('#object-markers .sds-marker-choice button,#object-markers [data-marker-error]',{timeout:9000});
  assert.equal(await markerDrawer.locator('.sds-marker-choice button').count(),16,(await markerDrawer.innerText()).slice(-168));
  await markerDrawer.getByRole('button',{name:'Add FHWA OM4-3 · 18 × 18 in to schedule',exact:true}).click();
  assert.match(await orderPanel.textContent(),/FHWA.*OM4-3/);
  if(!await orderPanel.isVisible())await bar.locator('.lib-cart').dispatchEvent('click');
  await orderPanel.locator('li button').first().click();
  assert(await orderPanel.isHidden());
  // Header: three libraries, then tools, then search and the cart.
  await page.goto('https://sds.test/signs/');
  assert.deepEqual(await bar.locator('nav > a').evaluateAll(n=>n.map(a=>[a.textContent.trim(),a.getAttribute('href')])),
    [['Standards','/guides/'],['Signs','/signs/'],['CAD blocks','/cad/']]);
  for(const code of ['WA','OR','TX','UT','CO','FL','CA','ID','DC','AZ']){
    await page.locator('#pj-areas a[href*="area='+code+'"]').first().click();
    await page.waitForFunction(code=>document.querySelector('#detail-search .df-result')?.dataset.area===code,code);
    assert.equal(await page.locator('#pj-state').inputValue(),code);
    assert.equal(await page.locator('#pj-areas [aria-current=true]').count(),1);
    assert.equal(await page.locator('#detail-search .df-result:not([data-area='+code+'])').count(),0);
    assert.equal(await page.locator('#pj-jump').getByText(/ownership/i).count(),0);
    assert.equal(await page.locator('#detail-search [data-format][aria-pressed=true]:not([data-format=""])').count(),0);
    const format=page.locator('#detail-search [data-filter=file]');
    const label=({AZ:'SignCAD (SGN)',WA:'DWG',FL:'FDOT package (ZIP)'})[code];
    if(label){
      const quick=page.locator('#detail-search button[data-format="'+label+'"]');
      await quick.click();
      assert.equal(await quick.getAttribute('aria-pressed'),'true');
      assert.equal(await format.inputValue(),label);
      const direct=page.locator('#detail-search .df-result .df-original');
      assert.equal(await direct.count(),10);
      assert((await direct.first().innerText()).includes(label));
      assert.match(await direct.first().getAttribute('href'),/^https:\/\//);
      if(code==='WA')assert.match(await page.locator('#detail-search .df-result').first().innerText(),/feet/);
    }else{
      assert.equal(await page.locator('#detail-search .df-original').count(),0);
    }
    if(code==='TX'){
      await page.locator('#detail-search [data-filter=size]').selectOption('18x18');
      const panels=await page.locator('#detail-search .df-result').allTextContents();
      assert(panels.length>0&&panels.every(x=>x.includes('18 × 18 in')));
    }

  }
  await page.goto('https://sds.test/signs/');
  const menu=bar.locator('.lib-menu');
  const tools=await menu.locator('a strong').allTextContents();
  assert.deepEqual(tools,['Legend creator','Design a sign','Tool Palettes','AutoLISP','Dynamic blocks','Block editor','Import a plan']);
  assert(await menu.isHidden());
  await bar.locator('.lib-tools-toggle').hover();
  assert(await menu.isVisible(),'tools open on hover');
  await page.mouse.move(700,600);
  await menu.waitFor({state:'hidden'});
  await bar.locator('.lib-tools-toggle').focus();
  assert(await menu.isVisible(),'tools open on keyboard focus');
  assert(await bar.locator('.lib-find input').isVisible());
  assert(await bar.locator('.lib-cart').isVisible());
  // Cart: a sidebar that opens on hover and closes when the pointer leaves.
  const drawer=page.locator('dialog[data-cart-dialog]');
  await page.mouse.move(700,600);
  await bar.locator('.lib-cart').hover();
  await drawer.waitFor();
  assert(!(await drawer.evaluate(d=>d.matches(':modal'))));
  const box=await drawer.boundingBox();
  assert(box.x+box.width>=1439&&box.width<=560&&box.height>700,'cart is a right sidebar');
  await page.mouse.move(300,600);
  await drawer.waitFor({state:'hidden'});
  await bar.locator('.lib-cart').click();
  await page.mouse.move(300,600);await page.waitForTimeout(800);
  assert(await drawer.isVisible(),'a click keeps the cart open');
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  // Same local plan importer as the Signs page. Include a synthetic ambiguous
  // block catalog so the fixture cannot load an unreviewed production asset.
  await page.route('**/js/sign-import*',route=>{
    const path=new URL(route.request().url()).pathname;
    assert(/^\/js\/sign-import(?:-parser)?\.(mjs|css)$/.test(path));
    return route.fulfill({path:'public'+path,contentType:path.endsWith('.css')?'text/css':'text/javascript'});
  });
  await page.route('**/data/sign-block-options.json',route=>route.fulfill({json:[
    {id:'base',code:'R9-3(MOD)'},{id:'one',code:'R1-1'},{id:'two',code:'R1-1'}
  ]}));
  await page.goto('https://sds.test/signs/?import=1&area=AZ');
  await page.evaluate(async()=>{
    const root=document.createElement('section');root.id='sign-import-root';
    document.querySelector('main .sl-container').prepend(root);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/js/sign-import.css';document.head.append(css);
    await import('/js/sign-import.mjs');
  });
  const importer=page.locator('#sign-import-root'),areaPick=importer.locator('#si-area');
  assert.equal(await areaPick.inputValue(),'AZ');
  assert.equal(await areaPick.locator('option').count(),11);
  await importer.locator('textarea').fill('SHEET SS-1\nOM3-a 24"x96"\nOM2-2a 24x6\nOM3 8x8\nSHEET SS-2\nDM.E1.1 24x6\nR2-1 25 MPH\nR9-3(MOD)(2)\nR1-1');
  await importer.getByText('Check pasted codes',{exact:true}).click();
  const markerLine=importer.locator('[data-code="OM3-a"]');
  await markerLine.locator('a').first().waitFor({timeout:12000});
  assert.match(await markerLine.innerText(),/24x96 · listed size/);
  assert.match(await markerLine.locator('a').first().getAttribute('href'),/om003a\.pdf$/);
  assert.equal(await importer.locator('[data-code="OM3"] button').count(),0);
  assert.equal(await importer.locator('[data-code="OM2-2a"] select').inputValue(),'24x6');
  assert.equal(await importer.locator('input[type=checkbox]').count(),0);
  for(const width of [360,1440]){
    await page.setViewportSize({width,height:900});
    assert(await importer.evaluate(n=>n.scrollWidth<=n.clientWidth+2),'import width '+width);
  }
  await markerLine.getByText('Add to schedule').click();
  assert.match(await markerLine.innerText(),/added to cart/);
  assert.match(await page.locator('#issuer-schedule').textContent(),/OM3-a/);
  await areaPick.selectOption('WA');
  await importer.locator('.si-sheet').last().evaluate(d=>d.open=true);
  await importer.locator('[data-code="R2-1(25)"]').first().waitFor({timeout:12000});
  assert.match(await importer.innerText(),/Hold · 25 mph/);
  assert.match(await importer.locator('[data-code="DM.E1.1"]').innerText(),/Issuer original · DWG/);
  assert.equal(await importer.locator('[data-code="R2-1(25)"] button').count(),0);
  assert.equal(await importer.locator('[data-code="R9-3(MOD)(2)"] a').count(),0);
  assert.equal(await importer.locator('a[href*="azdot.gov"]').count(),0);
  await areaPick.selectOption('');
  await importer.locator('[data-key="R9-3(MOD)(2)"]').waitFor({state:'attached'});
  assert.equal(await importer.locator('[data-key="R9-3(MOD)(2)"] input').count(),0);
  assert.equal(await importer.locator('input:checked').count(),0);
  assert(await importer.locator('[data-key="R1-1"] input').isDisabled());
  assert.equal(await importer.locator('.si-local').count(),0);
  await areaPick.selectOption('TX');
  await importer.locator('textarea').fill('OM2-1H 12x6\nOM3-C 6x18\nOM1-1 18x18');
  await importer.getByText('Check pasted codes',{exact:true}).click();
  const horizontal=importer.locator('[data-code="OM2-1H"]');
  await horizontal.locator('summary').filter({hasText:'Compare source pages'}).click({timeout:12000});
  assert.match(await horizontal.innerText(),/0.75 in clear spacing/);
  assert.match(await horizontal.locator('a[href$="OM2-1V.dwg"]').innerText(),/90°/);
  assert.equal(await importer.locator('[data-code="OM3-C"] a[download]').count(),0);
  assert.equal(await horizontal.locator('a[href$="section10.pdf#page=5"]').count(),1);
  assert.equal(await horizontal.locator('a[href$="#page=401"]').count(),1);
  assert.equal(await horizontal.locator('a[href$="#page=400"]').count(),0);
  assert.equal(await horizontal.locator('a[href$="#page=170"]').count(),1);
  assert.match(await importer.locator('[data-code="OM1-1"]').innerText(),/Nine 3 in reflectors/);
  const striped=importer.locator('[data-code="OM3-C"]');
  assert.match(await striped.innerText(),/Texas stripes are 2 in wide/);
  assert.match(await striped.innerText(),/Texas stripes are 4 in wide/);
  assert.equal(await striped.locator('input:checked').count(),0);
  for(const width of [360,1440]){
    await page.setViewportSize({width,height:900});
    assert(await importer.evaluate(n=>n.scrollWidth<=n.clientWidth+2),'compare width '+width);
  }
  await areaPick.selectOption('AZ');
  await importer.locator('[data-code="OM2-1H"]').waitFor({state:'attached'});
  assert.equal(await importer.locator('a[href*="txdot.gov"]').count(),0);
  console.log('PLAN_MARKER_COMPARE', 'horizontal, size conflict and area reset');
  await page.evaluate(()=>localStorage.removeItem('sds-issuer-schedule-v1'));
  console.log('PASS pasted plan sheets, exact issuer dimensions, quantity, multiple choices, speed and modification holds, context switch and mobile.');
  // Home: libraries, then states with equal cards, then the same tools as the menu.
  await page.goto('https://sds.test/');
  const home=page.locator('#library-home');
  assert.deepEqual(await home.locator('.lib-lead-link strong').evaluateAll(n=>n.map(e=>e.textContent.trim())),['Standards','Signs','CAD blocks']);
  assert.deepEqual(await home.locator('.lib-state-name strong').allTextContents(),["Arizona","California","Colorado","District of Columbia","Florida","Idaho","Oregon","Texas","Utah","Washington"]);
  assert.deepEqual(await home.locator('.lib-state nav').evaluateAll(n=>n.map(e=>e.children.length)),Array(10).fill(8));
  const pick=home.locator('form select[name=area]');
  await pick.selectOption('WA');
  assert.equal(await home.locator('.is-chosen strong').first().innerText().then(x=>x.toLowerCase()),'washington');
  const linkWA=home.locator('.lib-state-name[href$="area=WA"]');
  assert.equal(await linkWA.getAttribute('aria-current'),'true');
  const primaryLinks=home.locator('.lib-lead-link');
  const importTool=home.locator('.lib-toolband a[href*="import=1"]');
  const chosenLinks=async()=>primaryLinks.evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
  assert.deepEqual(await chosenLinks(),['/guides/?area=WA','/signs/?area=WA','/cad/?area=WA']);
  assert.equal(await importTool.getAttribute('href'),'/signs/?import=1&area=WA');
  assert.equal(await bar.locator('.lib-find-link').getAttribute('href'),'/search/?area=WA');
  assert.equal(new URL(page.url()).searchParams.get('area'),'WA');
  await page.reload();
  assert.equal(await pick.inputValue(),'WA');
  await pick.selectOption('AZ');
  assert.equal(await importTool.getAttribute('href'),'/signs/?import=1&area=AZ');
  assert.equal(await home.locator('.lib-toolband a[href*="editor=1"]').getAttribute('href'),'/signs/?editor=1');
  assert.equal(await home.locator('.lib-state-name[aria-current=true] strong').innerText(),'Arizona');
  assert.equal(await linkWA.getAttribute('aria-current'),null);
  assert.equal(await home.locator('.lib-main a[href*="subject=4"]').getAttribute('href'),'/guides/?subject=4&area=AZ');
  assert.equal(await home.locator('.lib-state nav a[href*="area=WA"][href*="subject=4"]').count(),1);
  await pick.selectOption('');
  assert.deepEqual(await chosenLinks(),['/guides/','/signs/','/cad/']);
  assert.equal(await importTool.getAttribute('href'),'/signs/?import=1');
  assert.equal(await bar.locator('.lib-find-link').getAttribute('href'),'/search/');
  assert.equal(new URL(page.url()).searchParams.has('area'),false);
  const bg=()=>linkWA.evaluate(e=>getComputedStyle(e).backgroundColor);
  await page.mouse.move(0,0);
  const original=await bg();
  await linkWA.hover();
  await page.waitForFunction(c=>getComputedStyle(document.querySelector('.lib-state-name[href$="area=WA"]')).backgroundColor!==c,original);
  assert.equal(await home.locator('form').getAttribute('action'),'/engineering/');
  const findSign=home.locator('[aria-label="Project tools"] a[href="/signs/"]');
  await findSign.hover();
  assert.equal(await findSign.evaluate(a=>getComputedStyle(a).color),'rgb(255, 255, 255)');
  await page.mouse.move(0,0);
  await findSign.focus();
  await page.keyboard.press('Tab');
  assert(await home.locator('[aria-label="Project tools"] a[href*="import=1"]').evaluate(a=>a===document.activeElement&&getComputedStyle(a).outlineStyle!=='none'));
  const searchButton=home.locator('form button');
  const buttonColor=await searchButton.evaluate(b=>getComputedStyle(b).backgroundColor);
  await searchButton.hover();
  await page.waitForFunction(color=>getComputedStyle(document.querySelector('#library-home form button')).backgroundColor!==color,buttonColor);
  const shortcuts=home.locator('.lib-states details > summary');
  assert.equal(await shortcuts.innerText(),'Agency shortcuts');
  assert.equal(await home.locator('.lib-states details p').count(),10);
  assert.equal(await home.locator('.lib-refs a[href^="/states/"]').count(),10);
  await shortcuts.press('Enter');
  assert(await home.getByRole('link',{name:'Washington County',exact:true}).isVisible());
  assert.equal(await home.getByRole('link',{name:'Washington County',exact:true}).getAttribute('href'),'/states/oregon/washington-county/');
  assert.equal(await home.locator('.sds-start a').count(),4);
  assert.equal(await home.locator('.lib-toolband').isVisible(),false);
  await home.locator('.sds-more-tools summary').press('Enter');
  assert.equal(await home.locator('.lib-toolband').isVisible(),true);
  assert.deepEqual(await home.locator('.lib-toolband a strong').allTextContents(),tools);
  const order=await home.evaluate(el=>['.lib-main','.lib-states','.lib-toolband','.lib-refs'].map(s=>el.querySelector(s).getBoundingClientRect().top));
  assert.deepEqual(order,[...order].sort((a,b)=>a-b));
  const widths=await home.locator('.lib-state').evaluateAll(n=>n.map(e=>Math.round(e.getBoundingClientRect().width)));
  assert(Math.max(...widths)-Math.min(...widths)<=1,'state cards are equal');
  // Plain wording: build and review terms stay off the shell.
  const text=await page.evaluate(()=>document.querySelector('#library-bar').innerText+' '+document.querySelector('#library-home').innerText);
  assert(!/BlockLab|verif|native|pipeline|archive|provenance|QA\b/i.test(text),text.match(/BlockLab|verif|native|pipeline|archive|provenance|QA\b/i)?.[0]);
  await page.goto('https://sds.test/signs/r1-1/');
  assert.equal(await page.getByText('Size unverified').count(),0);
  assert.equal(await page.locator('.sds-areas a').count(),10);
  const areas=['AZ','CA','CO','DC','FL','ID','OR','TX','UT','WA'];
  const manuals=JSON.parse(readFileSync('public/js/standards-pages.json','utf8'));
  assert.deepEqual([...new Set(manuals.map(x=>x.area))].sort(),areas);
  assert.equal(new Set(manuals.map(x=>x.sha256)).size,manuals.length);
  assert(manuals.length>=76);
  for(const m of manuals){
    assert(m.agency&&m.title&&/^https:\/\//.test(m.url)&&/^[a-f0-9]{64}$/.test(m.sha256));
    const found=new Set();
    for(const [term,pages] of Object.entries(m.index)){
      assert(/^[a-z0-9]+$/.test(term));
      for(const [i,n] of pages.entries()){
        assert(Number.isInteger(n)&&n>0&&n<=m.pages&&(!i||pages[i-1]<n));
        found.add(n);
      }
    }
    assert.equal(found.size,m.searchable);
    assert(m.searchable>0);
    assert((m.ocr||[]).every(n=>found.has(n)));
  }
  assert(manuals.some(x=>x.area==='CO'&&x.index.w2050co?.includes(84)));
  assert(manuals.some(x=>x.area==='TX'&&x.index.r11?.length));
  assert(manuals.some(x=>x.area==='DC'&&x.index.bicycle?.includes(8)));
  for(const route of ['states','transit','regions','guides','cad','details','topics','markings','search']){
    await page.goto('https://sds.test/'+route+'/');
    assert.deepEqual(await page.locator('.area-index [data-jurisdiction]').evaluateAll(el=>el.map(n=>n.dataset.jurisdiction)),areas,route);
  }
  const landings=await page.locator('.area-title').evaluateAll(nodes=>nodes.map(a=>a.pathname));
  for(const [index,route] of landings.entries()){
    const code=areas[index];
    if(!['CA','WA','OR'].includes(code))assert(readFileSync('public'+route+'index.html','utf8').includes('/js/library.js?v='));
    await page.goto('https://sds.test'+route);
    assert.equal(await page.locator('#pj-state').inputValue(),code,route);
    const row=page.locator('.area-index section');
    assert.equal(await row.count(),1);
    assert.equal(await row.getAttribute('data-jurisdiction'),code);
    assert.equal(await row.locator('a[download]').getAttribute('href'),'/downloads/sign-faces/'+code+'-sheet.dwg');
    assert.equal(await row.locator('details').count(),9);
    assert.equal(await page.locator('#pj-areas a').count(),10);
    assert((await page.locator('#pj-areas a').first().getAttribute('href')).startsWith('/states/arizona/'));
  }
  await page.fill('#pj-find','lane');
  const pageHits=page.locator('.publication-hits');
  await pageHits.locator('section').first().waitFor();
  assert.deepEqual(await pageHits.locator('section').evaluateAll(rows=>[...new Set(rows.map(r=>r.dataset.pageArea))]),['WA']);
  assert.match(await pageHits.locator('.area-links a').first().getAttribute('href'),/^https:\/\/.+#page=\d+$/);
  await page.fill('#pj-find','zzzznohits');
  assert.equal(await pageHits.locator('section').count(),0);
  await page.fill('#pj-find','W3-401');
  await page.locator('#sign-faces article').first().waitFor();
  assert.equal(await page.locator('#sign-faces .sf-primary').first().getAttribute('download'),'WA-W3-401-36x36.dwg');
  await page.fill('#pj-find','chapter 468-95');
  assert.match(await page.locator('.area-index [data-jurisdiction="WA"]').innerText(),/chapter 468-95/);
  await page.locator('#pj-areas a').first().click();
  await page.waitForURL('**/states/arizona/**');
  assert.equal(await page.inputValue('#pj-state'),'AZ');
  // Layout holds from a phone to a 32 inch monitor.
  for(const [width,height] of [[320,568],[390,844],[768,900],[1024,768],[1440,900],[1920,1080],[2560,1440],[3840,2160]]){
    await page.setViewportSize({width,height});
    for(const path of ['/','/signs/']){
      await page.goto('https://sds.test'+path);await bar.waitFor();
      const fit=await page.evaluate(()=>{
        const boxes=[...document.querySelectorAll('#library-bar > *, #library-bar nav > *')].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect());
        const inside=boxes.every(b=>b.left>=-1&&b.right<=innerWidth+1);
        const kids=[...document.querySelectorAll('#library-bar > *')].filter(e=>e.getClientRects().length&&e.tagName!=='NAV').map(e=>e.getBoundingClientRect());
        const nav=[...document.querySelectorAll('#library-bar nav > *')].map(e=>e.getBoundingClientRect());
        const clash=list=>list.some((a,i)=>list.slice(i+1).some(b=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1));
        return {inside,clash:clash(kids)||clash(nav),over:document.documentElement.scrollWidth>innerWidth};
      });
      assert.deepEqual(fit,{inside:true,clash:false,over:false},width+' '+path);
    }
    if(width>=1920){
      await page.goto('https://sds.test/');
      const used=await home.evaluate(el=>el.getBoundingClientRect().width/innerWidth);
      assert(used>.7,'home uses the screen at '+width+' ('+used.toFixed(2)+')');
      await page.goto('https://sds.test/signs/');
      const main=await page.locator('.sl-container').evaluate(el=>el.getBoundingClientRect().width/innerWidth);
      assert(main>.5,'pages use the screen at '+width+' ('+main.toFixed(2)+')');
    }
  }
  assert.deepEqual(errors,[]);
  // The standalone BlockLab entry must load its own UI fonts without internet access.
  const blocklab=await context.newPage();
  const blocklabHtml=readFileSync('public/blocklab/index.html','utf8');
  const externalFontRequests=[];
  await blocklab.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://sds.test'){
      if(route.request().resourceType()==='font'||/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
        externalFontRequests.push(url.href);
      }
      return route.abort();
    }
    if(url.pathname==='/blocklab/')return route.fulfill({contentType:'text/html',body:blocklabHtml});
    if(/^\/blocklab\/fonts\/albert-sans-latin(?:-ext)?-wght-normal\.woff2$/.test(url.pathname)){
      return route.fulfill({contentType:'font/woff2',path:'public'+url.pathname});
    }
    return route.fulfill({status:204,body:''});
  });
  for(const width of [1440,390]){
    await blocklab.setViewportSize({width,height:900});
    await blocklab.goto('https://sds.test/blocklab/');
    const fonts=await blocklab.evaluate(async()=>{
      const latin=await document.fonts.load('600 16px "Albert Sans"','Señal');
      const extended=await document.fonts.load('800 16px "Albert Sans"','Łódź');
      const faces=new Set([...latin,...extended]);
      return {
        family:getComputedStyle(document.body).fontFamily.split(',')[0].replaceAll('"',''),
        loaded:[...faces].map(face=>[face.status,face.weight]).sort(),
      };
    });
    assert.deepEqual(fonts,{family:'Albert Sans',loaded:[['loaded','100 900'],['loaded','100 900']]},width+' BlockLab');
  }
  assert.deepEqual(externalFontRequests,[]);
  console.log('PASS shell: '+routes.length+' routes highlight the right tab, 3 libraries and 7 tools match the home page, hover menu and cart sidebar, plain wording, 320 to 3840 px.');

  // Use the same authenticated offline context as the shared library checks.
  const project=await context.newPage(),faults=[];
  project.on('pageerror',e=>faults.push(e.message));
  let regressionCases=false;
  await project.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(!['https://sds.test','http://127.0.0.1'].includes(u.origin))return route.abort();
    const file=['/agency/','/engineering/'].includes(u.pathname)?u.pathname+'index.html':u.pathname;
    if(!/^\/(engineering|agency|vendor|js|cad-codec|cad-legend|brand|blocklab\/fonts)\//.test(file))return route.fulfill({status:404,body:''});
    try{
      const body=readFileSync(regressionCases&&file==='/engineering/index.html'?'pipeline/fixtures/engineering-review.html':'public'+file);
      const contentType=/\.m?js$/.test(file)?'application/javascript':file.endsWith('.woff2')?'font/woff2':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':file.endsWith('.json')?'application/json':'application/octet-stream';
      return route.fulfill({body,contentType});
    }catch{return route.fulfill({status:404,body:''})}
  });
  // The built plan-import check runs the original fixture on loopback, where
  // the development branch returns before initializing the public shell.
  regressionCases=true;
  await project.goto('http://127.0.0.1/engineering/?check=FL04');
  await project.locator('#detail-search').waitFor({state:'attached'});
  assert.deepEqual(faults,[],'loopback plan importer startup');
  regressionCases=false;
  // Exercise the actual public pages. The empty shell fixture cannot detect a missing mount.
  async function projectHeader(tab) {
    const bar=project.locator('header.header #library-bar');
    await bar.waitFor({state:'visible',timeout:5000});
    assert.equal(await bar.count(),1);
    assert.equal(await bar.locator('.lib-brand img').getAttribute('src'),'/brand/wordmark.svg');
    assert.equal(await bar.locator('nav [aria-current=page]').innerText(),tab);
    assert.equal(await bar.locator('.lib-find').getAttribute('action'),'/search/');
    assert(await project.evaluate(async()=>{
      await document.fonts.ready;
      const h=document.querySelector('header.header');
      return getComputedStyle(h).backgroundColor==='rgb(255, 255, 255)' &&
        document.fonts.check('16px "Albert Sans"') && document.documentElement.scrollWidth<=innerWidth+1;
    }),'white header, local font and no horizontal overflow');
    await bar.locator('.lib-tools-toggle').focus();
    assert(await bar.locator('.lib-menu').isVisible());
    await bar.locator('.lib-cart').focus();
    await project.keyboard.press('Enter');
    await project.locator('#block-cart').waitFor({state:'visible',timeout:4000});
    await project.locator('#block-cart .bc-close').click();
    assert(await project.locator('#block-cart').isHidden());
  }
  for(const width of [390,1440]){
    await project.setViewportSize({width,height:900});
    await project.goto('https://sds.test/agency/');
    await project.waitForSelector('#list button');
    assert.equal(await project.locator('#list .active').count(),0);
    assert(await project.locator('article').isHidden());
    await project.fill('#q','P548');
    await project.waitForSelector('.df-result[data-area=OR] .df-main');
    assert.equal(await project.locator('#list .active').count(),0);
    await project.fill('#q','Portland');
    await project.locator('#list button[data-city="Portland"]').click();
    assert(await project.locator('article').isVisible());
    await project.selectOption('#state','TX');
    assert(await project.locator('article').isHidden());
    await project.fill('#q','Dallas');
    assert.equal(await project.locator('#list .active').count(),0);
    assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await project.goto('https://sds.test/agency/?city=portland&agency=PBOT&date=2026-07-01');
    await project.waitForSelector('#list .active',{timeout:5000});
    await projectHeader('Standards');
    assert.equal(await project.inputValue('#agency'),'PBOT');
    assert.equal(await project.locator('#openProject,#owner,#contract,#street,#date,#conditions,#rule').count(),0);
    assert(await project.locator('#refs a').count()>0);
    await project.goto('https://sds.test/engineering/?check=TX03&city=dallas&issuer=TxDOT&date=2026-10-19');
    assert.equal(await project.inputValue('#detail-area'),'TX');
    assert.equal(await project.inputValue('#detail-query'),'dallas');
    assert(!/[?&](?:check|city|issuer|date)=/.test(project.url()));
    assert.equal(await project.locator('#project-review,#matrix,#nav,#caseid,#owner,#date,#save,#state,#city,#issuer,#evidence').count(),0);
    await project.locator('.df-result[data-area=TX] .df-main').first().waitFor();
    assert.equal(await project.locator('.df-result:not([data-area=TX])').count(),0);
    await project.reload();
    assert.equal(await project.inputValue('#detail-area'),'TX');
    assert.equal(await project.locator('#project-review').count(),0);
    await projectHeader('Tools');
  }
  console.log('PASS agency and engineering shared header, Tools, Cart, Portland agency sources and Dallas detail search at 390 and 1440 px');
  // Exercise the actual matcher with each label and its compact-key neighbours.
  // Expose private functions in this disposable test page only.
  await project.goto('https://sds.test/engineering/');
  await project.addScriptTag({content:readFileSync('public/js/issuer-drawings.js','utf8')
    .replace('  window.SDSFindDetails=', '  window.auditFinder={detailSet,detailMatches,printedKey};window.SDSFindDetails=')});
  const suggestions=JSON.parse(source.split('const localSigns=')[1].split(';')[0]);
  const counts=await project.evaluate(async ({data,suggestions})=>{
    const {detailSet,detailMatches,printedKey}=window.auditFinder;
    const lookup=(area,query)=>window.SDSFindDetails(data,area,query,true);
    const schedule=window.SDSSignSchedule;
    {

    const selected=[];
    for(const state of ['CA','TX','WA']){
      const {hits}=await lookup(state,'');
      for(const {row} of hits){
        if(!row.r.markerFile&&!row.r.sdsFile)continue;
        const choice=schedule.options(row);
        if(!choice||choice.codes.length!==1)throw Error('Unresolved package variant '+row.r.code);
        for(const size of choice.sizes)selected.push({line:schedule.line(row,choice.codes[0],size),qty:1});
      }
    }
    const resolved=await schedule.packageRows(data,selected);
    const independent=resolved.filter(p=>p.catalogOriginal);
    if(independent.length!==12||independent.some(p=>p.sourceFile||p.matchedSize||!p.comparison)||new Set(independent.map(p=>p.catalogOriginal)).size!==4)
      throw Error('Multi-size panels must link to their own originals without scaling');
    const packages=resolved.filter(p=>!p.catalogOriginal);
    if(packages.length!==414||packages.some(p=>!p.sourceFile)||new Set(packages.map(p=>p.sourceFile.sha256)).size!==412)
      throw Error('Missing or extra original bindings');
    const horizontal=packages.filter(p=>p.rotation);
    if(horizontal.length!==2||!horizontal.every(p=>p.rotation===90&&p.line.size==='12x6'&&p.sourceFile.url.endsWith(p.line.code.slice(0,-1)+'V.dwg')))
      throw Error('Rotated callouts lost orientation');
    const invalid=[structuredClone(selected[0])];
    invalid[0].line.file='/downloads/sign-markers/OM1-3.dwg';
    const changed=await schedule.packageRows(data,invalid).then(()=>false,()=>true);
    if(!changed)throw Error('Untrusted schedule file');
    const alias=schedule.packageRows(data,[selected[0],selected[0]]);
    if(!await alias.then(()=>false,()=>true))throw Error('Duplicate schedule identity');

    const base=schedule.sharedMarkers();
    const federal=await schedule.packageRows(data,base.map(row=>({line:schedule.line(row,row.r.code,row.r.sizes[0]),qty:1})));
    if(federal.length!==16||new Set(federal.map(p=>p.sourceFile.sha256)).size!==14||
       federal.filter(p=>p.rotation===90).length!==2||federal.some(p=>p.line.area!=='FHWA'||p.manual.name.includes('Texas')))
      throw Error('Federal baseline identity');
    const both=[...federal,...packages.filter(p=>p.line.area!=='CA')];
    if(new Set(both.map(x=>x.sourceFile.face)).size!==14||new Set(both.map(x=>x.sourceFile.url)).size!==14)
      throw Error('Issuer alias duplication');
    }
    const panel=(await lookup('CO','R2-6qP_CO')).hits[0].row;
    if(schedule.options(panel).sizes.join()!=='24x36,36x48,48x60')throw Error('Colorado size hold');
    const plans=await window.SDSIssuerLookup('CO',['R2-6qP_CO 24×86','R2-6qP_CO 24x36'],data,true);
    if(!plans[0].sizeReview.includes('conflicting issuer sizes')||!plans[1].sizeReview.includes('listed size found'))throw Error('Colorado plan sizes');
    for(const [key,page,n] of [['Table 2',5,12],['Diagram 2',8,4],['Diagram 3',9,3],['Diagram 4',10,2],['Diagram 5',11,4]]){
      const row=(await lookup('CO',key)).hits[0].row;
      if(row.r.page!==page||row.r.schedule.tables[0].values.length!==n||schedule.options(row))throw Error('Colorado '+key);
    }
    for(const code of ['W7-4DP','W7-4EP','W7-4FP']){
      const row=(await lookup('WA',code)).hits[0].row;
      if(!row.source.endsWith('#page=665')||!schedule.options(row).codes.includes(code))throw Error(code);
    }
    const grids=(await lookup('WA','')).hits.map(h=>h.row).filter(r=>r.r.schedule?.notes?.[0]?.startsWith('Read columns A through'));
    if(grids.length!==193)throw Error('WSDOT measurements '+grids.length);
    let values=0,warning=0,cells=0;
    for(const row of grids){
      const t=row.r.schedule.tables[0],opts=schedule.options(row);
      if(!row.r.chapter||!row.source.endsWith('#page='+row.r.page)||!opts)throw Error(row.r.code);
      values+=t.values.length;
      cells+=t.values.length*t.columns.length;
      if(row.r.schedule.conflict){
        warning++;
        if(opts.sizes.join()!=='Check drawing')throw Error('WSDOT unresolved row '+row.r.code);
      }else if(opts.sizes.length!==t.values.length)throw Error(row.r.code);
    }
    if(values!==294||cells!==2486||warning!==28)throw Error('WSDOT dimension totals');
    const originals=(await lookup('WA','')).hits.map(h=>h.row).filter(r=>r.asset?.format==='DWG');
    if(originals.length!==25||originals.filter(r=>!schedule.options(r)).length!==9)throw Error('Washington supporting details');
    if(originals.filter(r=>r.asset?.warnings.some(v=>v.includes('CAD inspection ·'))).length!==3)throw Error('Missing WA definition audit');
    const paper=originals.filter(r=>r.r.code.startsWith('PC.G'));
    if(paper.length!==9||!paper.every(r=>r.r.detail.includes('Paper space only')&&r.asset.warnings.some(w=>w.includes('No drawing unit'))))
      throw Error('Pierce layout warning');
    const plan=await window.SDSIssuerLookup('WA',['DM.E2.1'],data,true);
    if(!plan[0].disposition.includes('no sign quantity')||plan[0].exportApproved)throw Error('Installation details');
    for(const [id,choices] of [['OM2-2a','24x6,6x24'],['OM3','12x36'],['OM3-a','24x96']]){
      const marker=(await lookup('AZ',id)).hits[0].row;
      if(schedule.options(marker).sizes.join()!==choices)throw Error('ADOT '+id);
    }
    for(const [sheet,page] of [['10-6',9],['10-7',10],['10-8',11]]){
      const marker=(await lookup('TX',sheet)).hits[0].row;
      if(!marker.source.endsWith('/section10.pdf#page='+page)||schedule.options(marker))throw Error('TxDOT '+sheet);
    }
    const guard=(await lookup('WA','stop at scales')).hits[0].row;
    if(guard.r.code!=='R13-201'||schedule.options(guard).sizes[0]!=='Check drawing')throw Error('Ambiguous letter key');
    const totals={planLabels:0,areas:0,codes:0,collisions:0,sheets:0};
    for(const area of Object.keys(data.names)){
      const rows=await detailSet(area,data), groups=new Map();
      const signRows=(await lookup(area,'')).hits.map(hit=>hit.row);
      const labels=[...new Set(signRows.flatMap(row=>schedule.options(row)?.codes||[]))];
      const matches=await window.SDSIssuerLookup(area,labels,data,true,signRows.map(row=>({row})));
      for(const [i,code] of labels.entries()){
        if(matches[i]?.input!==code||!matches[i].matches.length||matches[i].exportApproved!==false)
          throw Error(area+' missing plan label '+code);
      }
      for(const row of signRows){
        if(row.r.category==='Sign specification'||row.r.title.includes('(reference only)')||
          (row.r.agency==='City of Seattle'&&row.r.code==='601a')){
          if(schedule.options(row))throw Error(area+' reference in quantities '+row.r.code);
        }
      }
      totals.planLabels+=labels.length;
      for(const term of suggestions[area]||['Stop','Yield','Speed limit','Parking','School','Bicycle']){
        if(!detailMatches(signRows,term).length)throw Error(area+' empty sign suggestion '+term);
      }
      totals.areas++;
      for(const row of rows){
        for(const [i,code] of row.codes.entries()){
          const key=row.codeKeys[i];
          if(!groups.has(key))groups.set(key,new Set());
          groups.get(key).add(row);
          if(!detailMatches([row],code).length)throw Error(area+' missing exact code '+code);
          totals.codes++;
        }
        for(const sheet of row.sheetKeys){
          if(!detailMatches([row],sheet).length)throw Error(area+' missing sheet '+sheet);
          totals.sheets++;
        }
      }
      for(const [key,group] of groups){
        const entries=[...group];
        const labels=new Set(entries.flatMap(row=>row.codes.filter((c,i)=>row.codeKeys[i]===key)).map(printedKey));
        if(labels.size<2)continue;
        totals.collisions++;
        for(const label of labels){
          const hits=detailMatches(entries,label);
          if(!hits.length||hits.some(h=>!h.row.codes.map(printedKey).includes(label)))
            throw Error(area+' punctuation conflict '+label);
        }
      }
    }
    return totals;
  },{data:register,suggestions});
  assert.equal(counts.areas,10);
  assert(counts.codes>12000&&counts.sheets>=2100&&counts.collisions>=80);
  console.log('DETAIL_MATCH_AUDIT',counts);

  for(const width of [390,1440]){
    await project.setViewportSize({width,height:900});
    await project.goto('https://sds.test/engineering/');
    assert.equal(await project.locator('#project-review,#matrix,#evidence').count(),0);
    const input=project.locator('#detail-query'),top=project.locator('.df-main').first();
    await input.fill('wheelchair curb cut');
    const byAgency=project.locator('#detail-search [data-filter=agency]');
    await byAgency.waitFor({state:'visible'});
    await byAgency.selectOption('PBOT');
    assert.match(await top.innerText(),/Corner Curb Ramp/i);
    assert((await project.locator('.df-result .df-meta').allTextContents()).every(s=>s.includes('PBOT')));
    assert.equal(new URL(project.url()).searchParams.get('detailAgency'),'PBOT');
    await project.reload();
    await byAgency.waitFor({state:'visible'});
    assert.equal(await byAgency.inputValue(),'PBOT');
    await project.selectOption('#detail-area','WA');
    await byAgency.waitFor({state:'visible'});
    assert.equal(await byAgency.inputValue(),'');
    assert(!new URL(project.url()).searchParams.has('detailAgency'));
    const byType=project.locator('#detail-search [data-filter=type]');
    await byType.selectOption('Standard plan');
    assert((await project.locator('.df-result .df-meta').allTextContents()).every(s=>s.includes('Standard plan')));
    await input.fill('W5-1');
    await project.locator('.df-result summary').first().click();
    assert.match(await top.innerText(),/Road narrows/);
    assert.equal(await project.locator('.df-result tbody tr').count(),2);
    assert.equal(await byType.isVisible(),false);
    assert(!new URL(project.url()).searchParams.has('detailType'));
    assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await project.selectOption('#detail-area','FL');
    for(const [code,page,title] of [['FTP-73-06',9,'Vending machines'],['FTP-415A-25',10,'Evacuation route'],['FTP-69-06',22,'No pedestrians']]){
      await input.fill(code);
      const entry=project.locator('.df-result[data-area=FL]').filter({has:project.locator('.df-main[href*="700-102ee.pdf"][href$="#page='+page+'"]')}).first();
      await entry.waitFor();
      assert((await entry.innerText()).includes(title));
      if(page<=21){
        const volume=entry.locator('a[href*="rstandardplansfy2026-27.pdf"]');
        assert((await volume.getAttribute('href')).endsWith('#page='+(681+page)));
        assert.match(await volume.innerText(),/see correction/);
        assert((await entry.locator('a[href*="700-102erl.pdf"]').getAttribute('href')).endsWith('#page='+(page-8)));
      }
      assert.match(await entry.innerText(),page===22?/Deleted by the crosswalk/:/Dimensions corrected August 20, 2026/);
    }
    await input.fill('FTP-005A-25');
    await project.locator('.df-result summary').first().click();
    assert.match(await project.locator('.df-result details').first().innerText(),/Standard Safety Belt - FTP-005A-25-pdf[.]pdf/);
    const extracts=project.locator('.df-result .fdot-files').first();
    assert.equal(await extracts.locator('button').count(),8);
    await extracts.locator('input').setInputFiles({name:'wrong.zip',mimeType:'application/zip',buffer:Buffer.from('wrong archive')});
    await extracts.getByText(/File size differs/).waitFor();
    await project.selectOption('#detail-area','OR');
    await input.fill('OC521');
    const city=project.locator('.df-result[data-area=OR]').filter({has:project.locator('.df-main[href*="16195/OC521"]')}).first();
    await city.locator('.issuer-originals button').waitFor();
    assert.equal(await city.locator('.issuer-originals button').innerText(),'Download OC521 DWG');
    assert.equal(await city.locator('.issuer-originals select').count(),0);
    assert.match(await city.locator('.issuer-originals').innerText(),/OC521_R1.dwg/);
    assert.equal(await city.locator('.df-original').count(),1);
    await city.locator('.issuer-originals summary').click();
    await city.locator('.issuer-originals input').setInputFiles({name:'wrong.zip',mimeType:'application/zip',buffer:Buffer.from('wrong')});
    await city.getByText(/File size differs/).waitFor();
    const archive=project.locator('.df-result[data-area=OR] .issuer-originals').filter({has:project.locator('select')}).first();
    await archive.locator('select').selectOption({index:3});
    assert.equal(await archive.locator('button').innerText(),'Download OC522 DWG');
    assert.match(await archive.innerText(),/OC522_R1.dwg/);
    assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await project.selectOption('#detail-area','WA');
    await input.fill('G-25.10-05');
    const waFile=project.locator('.df-result[data-area=WA] .issuer-originals').first();
    await waFile.locator('button').waitFor();
    assert.equal(await waFile.locator('button').innerText(),'Download G-25.10-05 DWG');
    await input.fill('G-20.10-04');
    await project.locator('.df-result[data-area=WA] .df-original').filter({hasText:/DGN in ZIP/}).first().waitFor();
    assert.equal(await project.locator('.df-result .issuer-originals').count(),0);
    assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await project.selectOption('#detail-area','');
    await project.selectOption('#detail-area','TX');
    assert.equal(await project.locator('.df-result .fdot-files').count(),0);
    for(const [query,path,description] of [
      ['W10-2R','section2.pdf#page=130','Crossroad with grade crossing'],
      ['RS-031','section11.pdf#page=128','Bus Stop'],
      ['CW20-5a[D]L','section8.pdf#page=94','left'],
      ['EV charger','section11.pdf#page=110','Electric vehicle charging'],
      ['12-52','section12.pdf#page=54','Lane drop arrow'],
      ['A-15','section13.pdf#page=17','Series B'],
      ['yield line layout','section12.pdf#page=41','Yield line layout']
    ]){
      await input.fill(query);
      await project.waitForSelector('.df-result[data-area=TX] .df-main[href$="'+path+'"]');
      assert.equal(await top.getAttribute('href'),'https://www.txdot.gov/content/dam/docs/division/trf/shsd/'+path);
      assert((await top.innerText()).includes(description));
    }
    await project.selectOption('#detail-area','');
    await project.selectOption('#detail-area','TX');
    for(const code of ['R10-20bPT [A]','R10-20bPT[ A]']){
      await input.fill(code);
      await project.waitForSelector('.df-result[data-area=TX] a[href$="section1.pdf#page=317"]');
      assert.match(await top.innerText(),/2 Lines/);
      assert.doesNotMatch(await project.locator('.df-result').allTextContents().then(a=>a.join(' ')),/1 Line\)/);
    }
    await input.fill('R10-3eR');
    await project.waitForSelector('.df-result[data-area=TX] a[href$="section1.pdf#page=281"]',{state:'attached'});
    assert((await top.getAttribute('href')).endsWith('section1.pdf#page=280'));
    await input.fill('OM3-C');
    await project.waitForSelector('.df-result[data-area=TX] a[href$="Signs.pdf#page=405"]',{state:'attached'});
    assert.match(await project.locator('.df-result').allTextContents().then(a=>a.join(' ')),/0\.75 in and FHWA lists 1 in/);
    await project.selectOption('#detail-area','');
    // Full labels, not just the first token. Verify collisions and sheet navigation.
    for(const [place,query,expected] of [
      ['CA','G14(CA)','Advance Historical Landmark'],['CA','G1-4(CA)','Destination'],
      ['WA','D11-1 / D1-1a','Bicycle wayfinding'],['WA','M 55-05 · p. 36','Rest area'],
      ['OR','Table 3','Figure 3'],['CO','S-614-1','Typical Ground Sign Placement'],
      ['FL','S-5','El Prado Boulevard'],['AZ','S-18 (10/11)','Aluminum Graffiti Shield'],
      ['ID','R3-6 (Mod.)','Optional Movement Lane Control'],
      ['TX','R3-8 LS','Advance Intersection Lane Control'],['TX','3-67','Street Name'],
      ['TX','1-254','Sheet 2 of 2'],['UT','DS10-6a','Wrong Way Side Sign'],
      ['DC','18-2100','Traffic signs and pavement markings']
    ]){
      await project.selectOption('#detail-area',place);
      await input.fill(query);
      await project.waitForFunction(([area,text])=>{
        const main=document.querySelector('.df-result .df-main');
        return main?.closest('.df-result')?.dataset.area===area&&main.textContent.includes(text);
      },[place,expected]);
      if(query==='1-254'){
        assert((await top.getAttribute('href')).endsWith('section1.pdf#page=281'));
        assert.equal(await project.locator('.df-result a[href$="section1.pdf#page=280"]').count(),1);
      }
      if(query==='G14(CA)'||query==='G1-4(CA)')assert.equal(await project.locator('.df-result').count(),1);
    }
    await project.selectOption('#detail-area','');
    await project.selectOption('#detail-area','WA');
    for(const [code,title,warning] of [['TC232','center lane closure','left lane closure at 60 mph'],
       ['TC910','before closure point','after the closure'],['TC950','bicycle lane closure','sidewalk detour']]){
      await input.fill(code);
      await project.waitForFunction(title=>document.querySelector('.df-result .df-main')?.textContent.includes(title),title);
      assert.match(await top.getAttribute('href'),/wsdot\.wa\.gov.*\.pdf$/);
      const item=project.locator('.df-result').first();
      assert((await item.innerText()).includes(warning));
      assert.equal(await item.locator('a[href$=".zip"]').count(),1);
    }
    await project.selectOption('#detail-area','');
    await project.selectOption('#detail-area','OR');
    for(const [query,page] of [['roundabout detour',137],['CW23-13R',250],['Diagram 610',128],
      ['OBW1-5',67],['diamond warning signs',43]]){
      await input.fill(query);
      await project.waitForFunction(page=>document.querySelector('.df-result .df-main')?.href?.endsWith((page===250?'Sign-Policy-2026':'OTTCH-2026')+'.pdf#page='+page),page);
      if(page===128||page===250)assert.equal(await project.locator('.df-result').first().locator('a[href$="#page=127"]').count(),1);
    }
    await project.selectOption('#detail-area','');
    await input.fill('Portland curb ramps');
    await project.waitForSelector('.df-result[data-area=OR] .df-main');
    assert.match(await top.innerText(),/P-548.*Corner Curb Ramp/);
    assert.equal(await top.getAttribute('href'),'https://www.portland.gov/transportation/engineering/documents/p-548/download');
    await input.press('Enter');
    assert(await top.evaluate(el=>el===document.activeElement));
    assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    for(const [area,term,expected] of [
      ['CA','truncated domes',/detectable warning/i],['WA','Seattle RRFB',/525/],
      ['OR','P548',/Corner Curb Ramp/],['CO','Denver',/Transportation details/],
      ['FL','curb ramps',/522-002/],['AZ','lane drop',/M-17/],
      ['ID','lane use',/Lane Use/i],['TX','Dallas street name',/D3-1/],
      ['UT','bus stops',/BUS-01/],['DC','Washington, D.C. bus stop',/WMATA/]
    ]){
      await project.selectOption('#detail-area',area);
      const suggestions=project.locator('#detail-search > .df-tools:first-child button');
      assert.equal(await suggestions.count(),6);
      if(area==='CA'){
        await input.fill('R1-1');
        await project.getByText(/No matching detail/).first().waitFor();
        const federal=project.getByRole('button',{name:'Check federal signs',exact:true});
        await federal.click();
        await project.locator('#df-baseline a[href*="Release_3-"]').waitFor();
        assert.equal(await top.count(),0);
        assert.match(await project.innerText('#df-baseline'),/R1-1 · Stop/);
        await project.locator('.df-sizes summary').click();
        const tables=project.locator('.df-sizes');
        assert.match(await tables.innerText(),/5 table rows/);
        assert.match(await tables.innerText(),/Multi-lane · 36 × 36/);
        assert.match(await tables.innerText(),/Off roadway · 18 × 18/);
        assert.match(await tables.innerText(),/Stop \(on Stop\/Slow Paddle\)/);
        assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        assert.deepEqual(await project.evaluate(async()=>{
          const read=window.SDSFederalSizes;
          const out=[];
          for(const q of ['R7-21aP','W4-7','W5-2a','W5-3a'])
            out.push((await read(q)).find(x=>x.table.startsWith('2')).values.length);
          out.push((await read('R10-20aP')).map(x=>x.values[0][1]));
          out.push((await read('M4-14P')).map(x=>x.page),(await read('M2-14P')).length);
          out.push((await read('OM3-C'))[0].issued,(await read('S1-1'))[0].page);
          return out;
        }),[2,5,5,5,['24 x 24','24 x 18'],[5,5],0,'OM3-L,C,R',3]);
        await project.locator('.df-letters summary').click();
        const sizes=project.getByRole('combobox',{name:'Federal STOP size'});
        await sizes.waitFor();
        for(const [side,word] of [[18,'14.802'],[30,'24.67'],[36,'29.604'],[48,'39.472']]){
          await sizes.selectOption(String(side));
          assert((await project.locator('.df-letters').innerText()).includes('Word width '+word+' in'));
          assert.equal(await project.locator('.df-letters tbody tr').count(),4);
          assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        }
        assert.deepEqual(await project.evaluate(async()=>{
          const results=[];
          for(const series of ['B','C','D','E','E Modified','F']){
            const line=await SDSWordMetrics(series,'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',4,0);
            results.push(line.glyphs.length);
          }
          for(const args of [['ROMANS','STOP',4,0],['C','A?',4,0],['C','A',-1,0],['C','S',4,100]])
            results.push(await SDSWordMetrics(...args).then(()=>false,()=>true));
          return results;
        }),[62,62,62,62,62,62,true,true,true,true]);
        await input.fill('R1-5c');
        await federal.click();
        await project.locator('.df-federal').nth(1).waitFor();
        assert.match(await project.innerText('#df-baseline'),/discontinued/i);
        assert.equal(await project.locator('.df-federal a[href*=".pdf"]').count(),1);
        await project.locator('.df-federal a[href$="#page=142"]').waitFor();
        await input.fill('R10-3b');
        await federal.click();
        await project.locator('.df-federal a[href$="#page=2"]').waitFor();
        assert.equal(await project.locator('.df-federal a[href*="Release_6-Regulatory"]').count(),2);
        await input.fill('R4-4 (mod)');
        await federal.click();
        await project.getByText(/No match in these release tables/).first().waitFor();
        assert.equal(await project.locator('.df-federal').count(),0);
        await input.fill('R10-20aP');
        await federal.click();
        const sunday=project.locator('.df-federal').filter({hasText:'SUNDAY'});
        await sunday.locator('a[href$="#page=191"]').waitFor();
        assert.equal(await sunday.locator('a[href$="#page=192"]').count(),0);
        await project.locator('.df-federal').filter({hasText:'MON-FRI'}).locator('a[href$="#page=192"]').waitFor();
        assert.match(await project.locator('.df-federal').filter({hasText:'MON-FRI'}).innerText(),/Hold · size conflict/);
        assert.doesNotMatch(await sunday.innerText(),/size conflict/);
        for(const [hand,pdf,guide] of [['R',404,173],['C',405,174],['L',406,175]]){
          await input.fill('OM3-'+hand);
          await federal.click();
          const result=project.locator('.df-federal').filter({hasText:'OM3-'+hand});
          await result.locator('a[href$="#page='+pdf+'"]').waitFor();
          assert.equal(await result.locator('a[href$="#page='+guide+'"]').count(),1);
          assert.match(await result.innerText(),/6 × 18 in · 1\.601 in black stripe · 1\.5 in gap · 1 in corner radius/);
          assert.match(await result.innerText(),/12 × 36 in · 3\.202 in black stripe · 3 in gap · 1\.5 in corner radius/);
          await result.locator('summary').click();
          const lines=result.locator('tbody tr');
          assert.equal(await lines.count(),2);
          assert.deepEqual((await lines.first().locator('td').allTextContents()).slice(-3),['1.601','1.5','1']);
          assert.deepEqual((await lines.last().locator('td').allTextContents()).slice(-3),['3.202','3','1.5']);
        }
        const diamondNotes=await project.evaluate(async()=>Promise.all(['OM1-1','OM1-2','OM4-1','OM4-2'].map(async code=>{
          const [r]=await window.SDSFederalSigns(code);
          return [r.pages[0],r.callout.split('nine 3 in ')[1].split('.')[0],r.exportApproved];
        })));
        assert.deepEqual(diamondNotes,[[397,'yellow reflectors on yellow',false],[398,'yellow reflectors on black',false],
          [407,'red reflectors on red',false],[408,'red reflectors on black',false]]);
        const panels=await project.evaluate(async()=>(await window.SDSFederalSigns('black yellow reflectors')).map(r=>r.code));
        assert.deepEqual(panels,['OM1-2']);
        for(const code of ['OM1-2','OM4-2']){
          await input.fill(code);
          await federal.click();
          await project.locator('.df-federal a[href$="#page='+(code==='OM1-2'?398:408)+'"]').waitFor();
          assert.match(await project.innerText('.df-federal'),/loses explicit black/);
        }
        await input.fill('OM2-1V');
        await federal.click();
        await project.locator('.df-federal a[href$="#page=169"]').waitFor();
        assert.match(await project.innerText('.df-federal'),/three 3 in yellow reflectors/);
        await input.fill('OM4-3');
        await federal.click();
        await project.locator('.df-federal a[href$="#page=409"]').waitFor();
        assert.match(await project.innerText('#df-baseline'),/retroreflective red/);
        await input.fill('D11-20aR');
        await federal.click();
        await project.locator('.df-federal a[href$="#page=162"]').waitFor();
        assert.equal(await project.locator('.df-federal a[href$="#page=161"]').count(),0);
        await input.fill('R3-8x');
        await federal.click();
        await project.locator('.df-federal a[href$="#page=31"]').waitFor();
        assert.equal(await project.locator('.df-federal').count(),3);
        await input.fill('R10-20aP');
        await federal.click();
        await project.locator('.df-federal').nth(1).waitFor();
        assert.match(await project.innerText('#df-baseline'),/MON-FRI/);
        assert.match(await project.innerText('#df-baseline'),/SUNDAY/);
        await input.fill('D9-18');
        await federal.click();
        await project.locator('.df-federal').nth(1).waitFor();
        assert.match(await project.innerText('#df-baseline'),/D9-18 DISC/);
        await input.fill('R-11');
        await project.locator('.df-main').first().waitFor();
        assert.match(await top.innerText(),/Wheelchair Ramp/);
      }
      for(const chip of await suggestions.all()){
        await chip.click();
        await project.locator('.df-result[data-area='+area+'] .df-main[href]').first().waitFor({timeout:6000});
        assert.equal(await project.locator('.df-result:not([data-area='+area+'])').count(),0);
      }
      await input.fill(term);
      await top.waitFor();
      assert.match(await top.innerText(),expected);
      const card=project.locator('.df-result').first();
      const publication={TX:'December 2025',UT:'October 2026',DC:'December 2009',WA:'PDF p. 259',CO:'PDF p. 5'};
      if(publication[area])assert((await card.innerText()).includes(publication[area]),area);
      if(area==='DC')assert.equal(await card.locator('.df-main[href$="#page=28"]').count(),1);
      if(area==='AZ')assert.match(await card.innerText(),/HTTP 403/);
      if(area==='WA')assert.equal(await project.locator('.df-main[href$="#page=259"]').count(),1);
      assert.equal(await project.locator('.df-result:not([data-area='+area+'])').count(),0);
      assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await project.selectOption('#detail-area','');
    await input.fill('Washington, D.C. bus stop');
    await project.waitForSelector('.df-result[data-area=DC] .df-main');
    assert.match(await top.innerText(),/WMATA/);
    assert.equal(await project.locator('.df-result:not([data-area=DC])').count(),0);
    assert.match(await project.locator('.df-status').innerText(),/Signworks is unavailable/);
    await input.fill('Dallas street name');
    await project.waitForSelector('.df-result[data-area=TX] .df-main');
    assert.match(await top.innerText(),/D3-1/);
    await input.fill('truncated domes');
    await project.waitForSelector('.df-result[data-area=CA] .df-main');
    assert.match(await top.innerText(),/detectable warning/i);
    await input.fill('P548');
    await input.fill('Seattle RRFB');
    await project.waitForSelector('.df-result[data-area=WA] .df-main');
    assert.match(await top.innerText(),/525.*Rectangular Rapid Flashing Beacon/);
    await project.selectOption('#detail-area','TX');
    await input.fill('P-548');
    await project.getByText(/No matching detail/).first().waitFor();
    assert.equal(await top.count(),0);
    await project.getByRole('button',{name:'Search all areas'}).click();
    await top.waitFor();
    assert.match(await top.innerText(),/P-548/);
    await project.reload();
    assert.equal(await input.inputValue(),'P-548');
    await project.selectOption('#detail-area','FL');
    await project.getByRole('button',{name:'Curb ramps',exact:true}).click();
    await project.waitForSelector('.df-result[data-area=FL] a[href*="522-002"]');
    await project.getByRole('button',{name:'Clear search',exact:true}).click();
    assert.equal(await top.count(),0);
    await project.goto('https://sds.test/engineering/?check=OR03&detail=Seattle%20RRFB');
    await project.getByText(/No matching detail/).first().waitFor();
    await project.getByRole('button',{name:'Search all areas'}).click();
    await project.waitForSelector('.df-result[data-area=WA] .df-main');
    await project.reload();
    await project.waitForSelector('.df-result[data-area=WA] .df-main');
    assert.equal(await project.inputValue('#detail-area'),'');
    assert.equal(await project.locator('#project-review,#caseid,#state').count(),0);
    assert.equal(new URL(project.url()).searchParams.has('check'),false);
  }
  console.log('PASS detail finder, issuer links, keyboard, rapid input, area isolation, reset and reload at 390 and 1440 px');
  // Component and evidence harness lives under pipeline, outside the published site.
  regressionCases=true;
  await project.goto('https://sds.test/engineering/?check=OR05&run=all');
  {
    await project.waitForFunction(()=>document.querySelectorAll('#matrix a').length===80);
    const targets=await project.locator('#matrix a').evaluateAll(links=>links.map(a=>[a.textContent,a.getAttribute('href')]));
    assert.equal(new Set(targets.map(([id])=>id)).size,80);
    for(const [id,target] of targets){
      assert.match(id,/^(CA|WA|OR|CO|FL|AZ|ID|TX|UT|DC)0[1-8]$/);
      assert.equal(target,'/engineering/?check='+id);
    }
  }
  await project.waitForSelector('#export:visible');
  const batch=await project.locator('#cases summary').allTextContents();
  assert.equal(batch.length,80);
  // The generated sign catalog is only available after the site build.
  const failed=await project.locator('#cases details').evaluateAll(rows=>rows.filter(x=>x.querySelector('summary').textContent.includes('Review required')&&!/^[A-Z]{2}04 /.test(x.querySelector('summary').textContent)).map(x=>x.textContent));
  console.log('Offline component differences',failed);
  assert.deepEqual(failed,[]);
  for(const width of [390,1440]){
    await project.setViewportSize({width,height:900});
    for(const state of ['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC']){
      await project.selectOption('#state',state);
      for(let i=0;i<8;i++){
        await project.locator('#nav button').nth(i).click();
        assert((await project.textContent('#caseid')).includes(state+'0'+(i+1)));
        assert(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),state+' task '+(i+1)+' at '+width);
      }
    }
  }
  await project.selectOption('#state','OR');
  await project.locator('#nav button').nth(4).click();
  await project.click('#dw');
  await project.waitForFunction(()=>!document.querySelector('#dw').disabled);
  const outcome=await project.textContent('#result');
  console.log('Oregon DWG inspection',outcome);
  assert.match(outcome,/LibreDWG readback/);
  await project.fill('#width','6');
  assert.equal(await project.locator('#downloads a').count(),0);
  await project.selectOption('#state','CA');
  await project.selectOption('#issuer','Caltrans');
  await project.fill('#date','2026-01-18');
  await project.locator('#nav button').nth(6).click();
  await project.selectOption('#method','Taper');
  await project.click('#compute');
  assert.match(await project.textContent('#result'),/245 ft/);
  await project.selectOption('#state','ID');
  assert.equal(await project.locator('#method option').count(),1);
  assert.equal(await project.textContent('#result'),'');
  // A project download must not contain another selection's calculations.
  await project.goto('https://sds.test/engineering/?check=TX07&city=dallas&date=2026-11-17&issuer=TxDOT%20Dallas');
  await project.waitForSelector('#compute');
  const readReport=async()=>{
    const [file]=await Promise.all([project.waitForEvent('download'),project.click('#save')]);
    return JSON.parse(readFileSync(await file.path(),'utf8'));
  };
  await project.click('#compute');
  const texas=await readReport();
  assert.equal(texas.history.length,1);
  assert.equal(texas.history[0].authority,'TxDOT Dallas');
  await project.fill('#date','2026-11-18');
  await project.dispatchEvent('#date','change');
  assert.equal(await project.innerText('#result'),'');
  const dated=await readReport();
  assert.equal(dated.history.length,0);
  assert.equal(new URL(dated.selection).searchParams.get('date'),'2026-11-18');
  await project.click('#compute');
  await project.selectOption('#issuer','Dallas County');
  assert.equal((await readReport()).history.length,0);
  await project.click('#compute');
  await project.fill('#x0','8');
  assert.equal((await readReport()).history.length,0);
  await project.click('#compute');
  await project.selectOption('#state','CO');
  assert.equal((await readReport()).history.length,0);
  assert.deepEqual(await project.locator('#method option').allTextContents(),['Slope geometry']);
  await project.selectOption('#city','Boulder');
  await project.selectOption('#issuer','Boulder');
  await project.click('#compute');
  const colorado=await readReport();
  assert.equal(colorado.history.length,1);
  assert.equal(colorado.history[0].case,'CO07');
  assert(!JSON.stringify(colorado).includes('TxDOT Dallas'));
  await project.selectOption('#state','TX');
  assert.equal((await readReport()).history.length,0);
  for(const [check,city,issuer,date,method] of [
    ['OR07','portland','ODOT','2026-01-01','Oregon shift'],
    ['FL07','orlando','FDOT District 5','2026-07-01','Florida merge']
  ]){
    const oregon=check==='OR07';
    await project.goto('https://sds.test/engineering/?'+new URLSearchParams({check,city,issuer,date}));
    await project.selectOption('#method',method);
    await project.click('#compute');
    assert.match(await project.innerText('#result'),/Confirm/);
    await project.check('#applies');
    await project.click('#compute');
    assert.match(await project.innerText('#result'),oregon?/125 ft[\s\S]*cones · 5/:/320 ft/);
    await project.fill(oregon?'#x2':'#x0',oregon?'4':'43');
    assert.equal(await project.innerText('#result'),'');
    await project.click('#compute');
    assert.match(await project.innerText('#result'),/Withheld/);
    await project.fill(oregon?'#x2':'#x0',oregon?'3':'45');
    await project.click('#compute');
    assert.match(await project.innerText('#result'),oregon?/125 ft/:/540 ft/);
    await project.selectOption('#issuer','Unconfirmed');
    assert.equal(await project.innerText('#result'),'');
    await project.selectOption('#method',method);
    await project.check('#applies');
    await project.click('#compute');
    assert.match(await project.innerText('#result'),/Withheld/);
  }
  await project.goto('https://sds.test/engineering/?check=WA07&city=seattle&issuer=WSDOT&date=2026-01-06');
  await project.selectOption('#method','WSDOT TC102');
  await project.check('#applies');
  for(const [width,days,expected] of [[8,7,'160 ft'],[10,7,'200 ft'],[9,7,'Withheld'],[10,8,'Withheld']]){
    await project.fill('#x1',String(width));await project.fill('#x2',String(days));
    await project.click('#compute');
    assert((await project.innerText('#result')).includes(expected));
  }
  // Rendered outputs must be scoped to the selected issuer, market and date.
  await project.goto('https://sds.test/engineering/?check=TX02');
  for(const [date,key] of [['2026-01-17','revision-2.pdf'],['2026-01-18','2025_tmutcd.pdf'],['2026-11-17','2025_tmutcd.pdf'],['2026-11-18','tmutcd-revision-1-2026-10-12.pdf']]){
    await project.fill('#date',date);await project.dispatchEvent('#date','change');
    assert((await project.locator('#books a').first().getAttribute('href')).endsWith(key));
  }
  await project.goto('https://sds.test/engineering/?check=DC07');
  for(const [x,y,caption] of [[8,5,'Fits example'],[5,8,'Hold'],[7.99,5,'Hold'],[8,4.99,'Hold']]){
    await project.fill('#perp',String(x));await project.fill('#parallel',String(y));await project.click('#axes');
    assert((await project.textContent('#result')).includes(caption));
  }
  await project.goto('https://sds.test/engineering/?check=AZ02&issuer=Tempe');
  await project.selectOption('#overlay','Both confirmed');assert.match(await project.textContent('#manual'),/12 ft/);
  await project.selectOption('#overlay','Outside or separate');assert.doesNotMatch(await project.textContent('#manual'),/12 ft/);
  await project.goto('https://sds.test/engineering/?check=AZ04');
  await project.fill('#plan','T-655');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=50"]').first().waitFor();
  assert.match(await project.innerText('#issuerMatches'),/City requirements/);
  assert.equal(await project.locator('#issuerMatches a[href*="signs/cad"]').count(),0);
  await project.fill('#plan','D1-1\nR1-5bR\nD1-1-UNKNOWN');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="d01-001.sgn"]').waitFor();
  assert.match(await project.innerText('#issuerMatches'),/Stop Here For Peds/);
  assert.match(await project.innerText('#issuerMatches'),/D1-1-UNKNOWN · Unresolved/);
  await project.fill('#plan','R1-1');
  assert.equal(await project.innerText('#issuerMatches'),'');
  for(const date of ['2026-01-17','2026-01-18']){
    await project.goto('https://sds.test/engineering/?check=CO02&issuer=CDOT&date='+date);
    await project.locator('#bid').waitFor();
    for(const bid of ['2026-08-31','2026-09-01']){
      await project.fill('#bid',bid);
      const active=await project.innerText('#manual');
      assert(active.includes(date.endsWith('17')?'2009 MUTCD':'11th edition'),active);
      assert(active.includes(bid.endsWith('31')?'2019 M':'2026 M'),active);
      assert.equal(await project.locator('#books a[href*="2019-m-standards-originals"]').count(),bid.endsWith('31')?1:0);
    }
  }
  await project.goto('https://sds.test/engineering/?check=CO03');
  await project.locator('#listBid').waitFor();
  await project.fill('#dq','M standard plans list');
  assert.equal(await project.locator('#pick0 option').count(),8);
  for(const [day,year] of [['2026-08-31','2019'],['2026-09-01','2026']]){
    await project.fill('#listBid',day);
    const choices=await project.locator('#pick0 option').allTextContents();
    assert.equal(choices.length,4);
    assert.ok(choices.every(s=>s.includes(year+' M standard plans list')));
    await project.fill('#dq','2.04b');
    assert.equal(await project.locator('#sheet0 a[href*="/media/13467/"]').count(),1);
    await project.fill('#dq','M standard plans list');
  }
  await project.fill('#listBid','');
  assert.equal(await project.locator('#pick0 option').count(),8);
  await project.goto('https://sds.test/engineering/?check=CO02&issuer=Denver%20DOTI&date=2026-01-18');
  await project.fill('#bid','2026-09-01');
  assert.doesNotMatch(await project.innerText('#manual'),/M book/);
  assert.equal(await project.locator('#books a[href*="65112550"]').count(),0);
  await project.goto('https://sds.test/engineering/?check=WA04');
  await project.fill('#plan','R2-1(25) 30x36; R2-1(27); R3-6L; R3-7R');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=340"]').first().waitFor();
  const speedCases=project.locator('#issuerMatches .item');
  assert.equal(await speedCases.count(),4);
  assert.match(await speedCases.nth(0).innerText(),/25 mph/);
  assert.match(await speedCases.nth(0).innerText(),/No approved speed variant/);
  assert.equal(await speedCases.nth(0).locator('a[href*="468-95-045"]').count(),1);
  assert.equal(await speedCases.nth(0).locator('a[href$="#page=352"]').count(),0);
  assert.match(await speedCases.nth(1).innerText(),/not a multiple of 5/);
  assert.equal(await speedCases.nth(2).locator('a[href$="#page=352"]').count(),1);
  assert.equal(await speedCases.nth(2).locator('a[href$="#page=354"]').count(),0);
  assert.equal(await speedCases.nth(3).locator('a[href$="#page=354"]').count(),1);
  for(const width of [390,1440]){
    await project.setViewportSize({width,height:850});
    await project.goto('https://sds.test/engineering/?check=UT02');
    await project.selectOption('#issuer','UDOT');
    await project.selectOption('#book','2026');
    assert.equal(await project.isDisabled('#record'),true);
    await project.fill('#override','2026 Standard Drawings Book_Official.pdf');
    assert.equal(await project.isDisabled('#record'),false);
    assert.match(await project.innerText('#manual'),/February 20, 2025/);
    assert.equal(await project.locator('#books details a').count(),69);
    await project.click('#record');
    const [report]=await Promise.all([project.waitForEvent('download'),project.click('#save')]);
    const selection=JSON.parse(readFileSync(await report.path(),'utf8')).history.at(-1).values;
    assert.equal(selection.member,'2026 Standard Drawings Book_Official.pdf');
    assert.deepEqual(selection.pivot.map(x=>[x.year,x.status]).sort(),[['2026','Updated'],['2027','Deleted']]);
    await project.selectOption('#book','2027');
    assert.equal(await project.isDisabled('#record'),true);
    await project.fill('#override','2027 Standard Drawings_Official.pdf');
    assert.match(await project.innerText('#manual'),/SN 12 was deleted April 16, 2026/);
    assert.equal(await project.locator('#books details a').count(),71);
    await project.locator('#books summary').click();
    assert.equal(await project.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true,'Utah update list overflows at '+width);
    await project.selectOption('#issuer','Salt Lake City');
    assert.equal(await project.isDisabled('#record'),true);
    assert.equal(await project.locator('#books details').count(),0);
    await project.fill('#detail-query','SN-12');
    await project.locator('.df-change[data-deleted]').first().waitFor();
    const flags=(await project.locator('.df-change').allTextContents()).sort();
    assert.deepEqual(flags,['2026 · Updated','2027 · Deleted']);
    await project.fill('#detail-query','SN12A');
    await project.locator('.df-change').filter({hasText:'2027 · New'}).first().waitFor();
    assert.equal(await project.locator('.df-change').count(),1);
    const sourceLink=project.locator('.df-result .df-main').first();
    await sourceLink.hover();
    assert.equal(await sourceLink.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 88, 79)');
    await project.goto('https://sds.test/engineering/?check=UT03');
    await project.fill('#dq','SN12');
    assert.equal(await project.locator('#pick0 option').count(),2);
    const choices=await project.locator('#sheet0,#sheet1').allTextContents();
    assert.match(choices.join(' '),/2027 changes · deleted/);
    assert.match(choices.join(' '),/2026 changes · updated/);
    await project.goto('https://sds.test/engineering/?check=FL02');
    await project.locator('#books a[href$="#page=69"]').waitFor();
    for(const p of [2,69,122,123])assert.equal(await project.locator('#books a[href$="manual.pdf#page='+p+'"]').count(),1);
    await project.fill('#detail-query','Orlando street name');
    await project.locator('.df-result a[href$="manual.pdf#page=123"]').first().waitFor();
    assert.match(await project.locator('.df-result').first().innerText(),/Lake Eola Fountain/);
    assert.equal(await project.locator('.df-change').count(),0);
  }
  await project.goto('https://sds.test/engineering/?check=ID02');
  await project.locator('#books a[href$="390341.pdf#page=3"]').waitFor();
  const books=await project.innerText('#books');
  for(const label of ['Adoption rule','State manual','Supporting guidance','District specification','Printed p. 1 · PDF p. 15'])
    assert(books.includes(label),label);
  assert.equal(await project.locator('#books a[href*="Idaho_MUTCD.pdf"]').count(),1);
  assert.equal(await project.locator('#books a[href*="traffic_manual.pdf"]').count(),1);
  const adaLookup=await project.evaluate(async()=>{
    const rows=await window.SDSIssuerLookup('ID',['R1-1','R1-4','TS-1109','TS-1114','R2-1','R12-501'],window.SDSProjectSources);
    return rows.map(row=>[row.exportApproved,row.matches.filter(m=>m.agency==='ACHD').map(m=>m.page).sort()]);
  });
  assert.deepEqual(adaLookup,[[false,[4]],[false,[4]],[false,[3,5]],[false,[3,5]],[false,[5]],[false,[]]]);
  await project.goto('https://sds.test/engineering/?check=ID04');
  await project.fill('#plan','R12-501\nR1-5b\nR13-1');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href*="390341.pdf"]').first().waitFor();
  const idaho=await project.innerText('#issuerMatches');
  for(const expected of ['2025-07-01','60x42','36x48','Removed from Idaho figure 2B-2','replaced by R13-101'])assert.ok(idaho.includes(expected),expected);
  await project.fill('#plan','STA 51+50 R12-501 36" x 48"; D17-701 96x61\nW16-901P 760×610 mm\nD17-701-UNKNOWN\n<img src=x> OM4-3');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="Sign_Supplement.pdf#page=33"]').waitFor();
  const notes=await project.innerText('#issuerMatches');
  assert.match(notes,/Plan 36x48 · temporary control rule p. 15 and drawing p. 10/);
  assert.match(notes,/12 sq ft nominal rectangle · §1135.02.D.7/);
  assert.match(notes,/Plan 96x61 · no exact listed size/);
  assert.match(notes,/No conversion applied/);
  assert.match(notes,/D17-701-UNKNOWN · Unresolved/);
  assert.equal(await project.locator('#issuerMatches img').count(),0);
  assert.equal(await project.locator('#issuerMatches .item').count(),5);
  assert.equal(await project.locator('#found select').count(),0);
  await project.goto('https://sds.test/engineering/?check=DC01');
  await project.fill('#detail-query','1000904');
  await project.locator('.df-result a[href*="bus-stop-relocation"]').first().waitFor();
  assert.match(await project.locator('.df-result').first().innerText(),/northeast corner/);
  const dcLayer=/^https:\/\/maps2[.]dcgis[.]dc[.]gov\/.*\/(53|35|1)\/query[?]/;
  let mismatch=false;
  await project.route(dcLayer,route=>{
    const url=route.request().url(),corner=url.includes('/35/'),sign=url.includes('/1/');
    const attributes=corner?{NAME:'8TH STREET NE AND C STREET NE',MAR_ID:905759,STATUS:'ACTIVE',SOURCE:'DDOT',ROUTEID_1:'12000802',ROUTEID_2:'12019822'}:
      sign?{SIGNID:'{D6D8A33C-D1FD-4B38-A208-58C7CF74D440}',SIGNCODE:'r-dc-metrobus-symbols',ROUTEID:mismatch?'12000802':'12019822',SIGNSTATUS:1}:
      {REG_ID:1000904,ON_STR:'8 St NE',AT_STR:'C St NE',ROUTEID:'12000802',BSTP_EFF_DATE:1751169600000};
    const geometry=corner?{x:-77,y:39}:{x:-76.99993,y:39.00036};
    return route.fulfill({json:{spatialReference:{wkid:4326},features:[{attributes,geometry}]},headers:{'access-control-allow-origin':'*'}});
  });
  await project.locator('#dcCheck').locator('..').locator('summary').click();
  await project.click('#dcCheck');
  await project.locator('#dcResult').filter({hasText:/6 m east and 40 m north/}).waitFor({timeout:5000});
  mismatch=true;
  await project.click('#dcCheck');
  await project.locator('#dcResult').filter({hasText:/Position held/}).waitFor({timeout:5000});
  await project.unroute(dcLayer);
  await project.goto('https://sds.test/engineering/?check=DC03');
  await project.locator('#sheet0 a[href$="#page=70"]').waitFor();
  await project.locator('#sheet1 a[href$="#page=68"]').waitFor();
  assert.match(await project.innerText('#sheet0'),/2020/);
  await project.fill('#detail-query','Figure 45');
  await project.locator('.df-main[href$="#page=70"]').first().waitFor();
  assert.equal(await project.locator('.df-main[href$="#page=45"]').count(),0);
  await project.fill('#detail-query','R10-10b');
  await project.locator('.df-result').filter({hasText:'Bicycle Signal'}).filter({hasText:'Lane Signal'}).first().waitFor();
  await project.fill('#detail-query','R4-4 (mod)');
  await project.locator('.df-main[href$="#page=76"]').first().waitFor();
  assert.match(await project.locator('.df-result').first().innerText(),/yield to buses and bikes/i);
  await project.fill('#detail-query','R4-4');
  await project.locator('.df-main[href$="#page=76"]').first().waitFor({state:'detached'});
  await project.goto('https://sds.test/engineering/?check=DC04');
  await project.click('#resolveIssuer');
  const district=project.locator('#issuerMatches');
  await district.locator('a[href$="#page=28"]').first().waitFor();
  for(const p of [8,14])assert.equal(await district.locator('a[href$="#page='+p+'"]').count(),1);
  assert.match(await district.innerText(),/Regulatory STOP/);
  assert.match(await district.innerText(),/Figure 3-1/);
  await project.fill('#plan','Metrobus flag');
  await project.click('#resolveIssuer');
  await district.getByText(/1 · Metrobus flag/).waitFor();
  assert.equal(await district.locator('a[href*="/signs/cad/"]').count(),0);
  assert.doesNotMatch(await district.innerText(),/Regulatory STOP/);
  await project.goto('https://sds.test/engineering/?check=FL04');
  const paired=await project.evaluate(async()=>{
    const {planText}=await import('/js/sign-import-parser.mjs');
    const chunk=(str,x,y,width)=>({str,width,transform:[5,0,0,5,x,y]});
    const code=chunk('R1-1',10,22,20),dimension=chunk('30" X 30"',5,15,30);
    return [planText([code,dimension],9),planText([code,dimension,chunk('M6-3',11,26,20)],9),
      planText([code,chunk('48" X 48"',55,15,30)],9)];
  });
  assert.deepEqual(paired,[['PDF p. 9 · R1-1 30" X 30"'],['PDF p. 9 · M6-3 [check size]','PDF p. 9 · R1-1 [check size]'],['PDF p. 9 · R1-1']]);
  await project.fill('#plan','PDF p. 9 · R1-1 30" X 30"');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href*="24-c-00015-segment-1-plan-2.pdf#page=9"]').first().waitFor();
  assert.match(await project.innerText('#issuerMatches'),/Plan 30x30/);
  assert.equal(await project.locator('#issuerMatches a[href*="700-010.zip"]').count(),0);
  await project.fill('#plan','Install FTP-415A-25, R10-15a');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href*=".zip?"]').first().waitFor();
  assert.equal(await project.locator('#issuerMatches a[href*=".zip?"]').count(),5);
  const packs=project.locator('#issuerMatches .fdot-files');
  assert.equal(await packs.count(),5);
  await packs.first().locator('summary').click();
  const btn=packs.first().locator('button[data-file-type=DXF]').first();
  await btn.hover();
  assert.equal(await btn.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 88, 79)');
  const florida=await project.innerText('#issuerMatches');
  assert.match(florida,/Verify the actual arrow/);
  for(const s of ['Straight Arrow','Left Arrow','Right Arrow','Left Turn','Right Turn'])assert(florida.includes(s));
  await project.goto('https://sds.test/engineering/?check=UT04');
  const utahCounts=await project.evaluate(async()=>{
    const data=window.SDSProjectSources,api=window.SDSSignSchedule;
    const rows=(await window.SDSFindDetails(data,'UT','',true)).hits.map(x=>x.row);
    const panels=rows.filter(r=>r.r.callouts?.width);
    const valid=panels.filter(r=>api.options(r));
    const choices=valid.map(row=>{
      const opts=api.options(row),size=row.r.callouts.width+'x'+row.r.callouts.height;
      if(opts.sizes.join()!==size)throw Error('Panel mismatch '+row.r.page);
      return {qty:1,line:api.line(row,opts.codes[0],size)};
    });
    await api.verify(data,choices);
    const parsed=await window.SDSIssuerLookup('UT',['RS1-6b 12x36','RS1-6b 36x12','SS1-2 12x24'],data,true);
    if(!parsed[0].sizeReview.includes('listed size found')||!parsed[1].sizeReview.includes('no exact listed size')||
        !parsed[2].disposition.includes('lettering conflict')||parsed.some(r=>r.exportApproved))throw Error('Utah plan dimensions');
    return [rows.length,panels.length,valid.length,panels.filter(r=>r.r.legendConflict).map(r=>r.r.page).sort()];
  });
  assert.deepEqual(utahCounts,[555,304,302,[526,527]]);
  await project.fill('#plan','RS1-6b, SS1-2, SS1-3');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=444"]').first().waitFor();
  assert.match(await project.innerText('#issuerMatches'),/two signs back-to-back/);
  assert.equal(await project.locator('#issuerMatches strong').filter({hasText:'Hold · lettering conflict'}).count(),2);
  for(const p of [526,527])assert.equal(await project.locator('#issuerMatches a[href$="#page='+p+'"]').count(),1);
  assert.equal(await project.locator('#issuerMatches a[href$="#page=24"]').count(),3);
  await project.fill('#plan','DS6-7P, DS5-1a, DS5-1b, DS5-2a');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=12"]').first().waitFor();
  assert.equal(await project.locator('#issuerMatches a[href$="#page=14"]').count(),3);
  assert.equal(await project.locator('#issuerMatches a[href*="/signs/cad/"]').count(),0);
  assert.equal(await project.locator('#issuerMatches a[href$="#page=59"]').count(),0);
  await project.fill('#plan','SS1-4P, SS1-5P, RS1-9b, RS10-25a');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=529"]').first().waitFor();
  assert.equal(await project.locator('#issuerMatches a[href$="#page=3"]').count(),4);
  assert.equal(await project.locator('#issuerMatches a[href*="/signs/cad/"]').count(),2);
  assert.match(await project.innerText('#issuerMatches'),/743a/);
  for(const page of [88,89,95,96])assert.equal(await project.locator('#issuerMatches a[href$="#page='+page+'"]').count(),1);
  await project.fill('#plan','2 EA MS1-5-12b | DS10-6');
  await project.click('#resolveIssuer');
  await project.locator('#issuerMatches a[href$="#page=322"]').first().waitFor();
  assert.equal(await project.locator('#issuerMatches a[href$="#page=79"]').count(),1);
  assert.match(await project.innerText('#issuerMatches'),/Verify the code visually/);
  await project.goto('https://sds.test/engineering/?check=TX04');
  await project.fill('#panelW','36');await project.click('#dimensions');assert.match(await project.textContent('#result'),/Matches/);
  await project.fill('#panelH','9.30');await project.click('#dimensions');assert.match(await project.textContent('#result'),/Hold/);
  await project.goto('https://sds.test/engineering/?check=FL01');
  await project.selectOption('#kind','State facility');await project.fill('#road','Hillsborough');assert.match(await project.textContent('#candidate'),/Conflict/);
  await project.selectOption('#city','Tampa');await project.selectOption('#kind','State facility');await project.fill('#road','Hillsborough');assert.match(await project.textContent('#candidate'),/District 7/);
  await project.goto('https://sds.test/engineering/?check=OR05');
  await project.fill('#angle','30');await project.fill('#offset','5');await project.selectOption('#side','Right');
  assert.match(await project.textContent('#takeoff'),/plot 0.5 in long .*30° .*offset -5 ft/);
  console.log('PASS agency source integration, archive cutovers, boarding axes, overlay exit, face dimensions, district conflicts and SVG measurements');
  assert.deepEqual(faults,[]);
  console.log('PASS project tools: 80 routes at phone and desktop sizes, 70 offline checks, DWG reopened and stale outputs cleared.');
}finally{await browser.close();}
