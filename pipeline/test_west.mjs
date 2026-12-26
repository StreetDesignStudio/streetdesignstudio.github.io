// Offline Chrome test. Run from repo root with PLAYWRIGHT_MODULE and CHROME_BIN if needed.
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const moduleName=process.env.PLAYWRIGHT_MODULE;
const {chromium}=await import(moduleName ? (moduleName.startsWith('file:') ? moduleName : pathToFileURL(resolve(moduleName)).href) : 'playwright');
const dir=existsSync('public/js/west.js')?resolve('public/js'):resolve('sds/public/js');
const read=name=>readFileSync(resolve(dir,name),'utf8');
const data=read('west-index.json'),oakData=read('west-oak-lodge.json'),sfpucData=read('west-sfpuc-rwh.json');
const portlandSW302Data=read('west-portland-sw302.json'),portlandSW302=JSON.parse(portlandSW302Data);
const portlandSW304Data=read('west-portland-sw304.json'),portlandSW304=JSON.parse(portlandSW304Data);
const portlandSeriesData=read('west-portland-sw300-series.json'),portlandSeries=JSON.parse(portlandSeriesData);
const portlandSW305Data=read('west-portland-sw305.json'),portlandSW305Evidence=JSON.parse(portlandSW305Data);
const wsdotM201004Data=read('west-wsdot-m201004.json'),wsdotM201004Evidence=JSON.parse(wsdotM201004Data);
const wsdotK801002Data=read('west-wsdot-k801002.json'),wsdotK801002Evidence=JSON.parse(wsdotK801002Data);
const beaverton2086Data=read('west-beaverton-2086.json'),beaverton2086Evidence=JSON.parse(beaverton2086Data);
const beavertonStreetSigns=[2303,2304].map(code=>JSON.parse(read('west-beaverton-'+code+'.json')));
const washingtonCounty6111Data=read('west-washington-county-6111.json'),washingtonCounty6111Evidence=JSON.parse(washingtonCounty6111Data);
const washingtonCounty6801Data=read('west-washington-county-6801.json'),washingtonCounty6801=JSON.parse(washingtonCounty6801Data);
const piercePCG11Data=read('west-pierce-pcg11.json'),piercePCG11=JSON.parse(piercePCG11Data);
const piercePCG12Data=read('west-pierce-pcg12.json'),piercePCG12=JSON.parse(piercePCG12Data);
const pierceStreetNameData=read('west-pierce-pcg13-15.json'),pierceStreetNameRows=JSON.parse(pierceStreetNameData);
const pierceSupportData=read('west-pierce-section-g-supports.json'),pierceSupportRows=JSON.parse(pierceSupportData);
const oregonCityData=read('west-oregon-city.json'),oregonCityRows=JSON.parse(oregonCityData);
const sbmwdW63Data=read('west-sbmwd-w63.json'),sbmwdW63Rows=JSON.parse(sbmwdW63Data);
const dublinCD805Data=read('west-dublin-cd805.json'),dublinCD805=JSON.parse(dublinCD805Data);
const medfordCD972Data=read('west-medford-cd972.json'),medfordCD972=JSON.parse(medfordCD972Data);
const [oregonCityArchive,...oregonCitySheets]=oregonCityRows;
const seattleUnderlayData=read('west-seattle-underlays.json'),seattleUnderlays=JSON.parse(seattleUnderlayData);
const seattle400Data=read('west-seattle-400-2023.json'),seattle400=JSON.parse(seattle400Data);
const seattle500Data=read('west-seattle-500-2023.json'),seattle500=JSON.parse(seattle500Data);
const seattle525=seattle500.members.find(m=>m.code==='525');
const seattle600Data=read('west-seattle-600-2023.json'),seattle600=JSON.parse(seattle600Data);
const seattle700Data=read('west-seattle-700-2023.json'),seattle700=JSON.parse(seattle700Data);
const lidi120Data=read('west-lidi-curb-120.json'),lidi120=JSON.parse(lidi120Data);
const [lidi120Member]=lidi120.members;
const sherwoodS3Data=read('west-sherwood-s3.json'),sherwoodS3=JSON.parse(sherwoodS3Data);
const [sherwoodS3Member]=sherwoodS3.members;
const oaklandGI8Data=read('west-oakland-gi-8.json'),oaklandGI8=JSON.parse(oaklandGI8Data);
const oaklandGI8Member=oaklandGI8.members.find(member=>member.code==='GI-8');
const dublinEvidence=JSON.parse(readFileSync(existsSync('data/reference/dublin-gsi2d-evidence.json')?
  'data/reference/dublin-gsi2d-evidence.json':'sds/data/reference/dublin-gsi2d-evidence.json','utf8'));
const baseRows=JSON.parse(data),boundedReplacements=new Map([portlandSW304,portlandSW305Evidence,...portlandSeries,wsdotM201004Evidence,wsdotK801002Evidence,beaverton2086Evidence,seattle600,seattle700,...beavertonStreetSigns]
  .map(row=>[[row.agency,row.code].join('\u0000'),row])),rows=[
  ...baseRows.map(row=>boundedReplacements.get([row.agency,row.code].join('\u0000'))||row),
  ...JSON.parse(oakData),...JSON.parse(sfpucData),portlandSW302,washingtonCounty6111Evidence,piercePCG11,piercePCG12,seattle400,seattle500,...oregonCityRows,dublinCD805,...sbmwdW63Rows,washingtonCounty6801,medfordCD972,lidi120,sherwoodS3,oaklandGI8,...pierceStreetNameRows,...pierceSupportRows
];
// One SFMTA plate can contain several coded signs.
assert.equal(new Set(rows.map(r=>JSON.stringify([r.agency,r.code,r.url]))).size,rows.length,'duplicate records');
for(const r of rows){
  assert.ok(['CA','WA','OR'].includes(r.state)&&r.agency&&r.title&&Array.isArray(r.keywords),r.url);
  for(const u of [r.url,r.sourceUrl].filter(Boolean))assert.equal(new URL(u).protocol,'https:',u);
}
const sfpucRecords=JSON.parse(sfpucData);
assert.equal(sfpucRecords.length,1);
const rwh=sfpucRecords[0],rwhCad=rwh.cad,rwhQA=rwhCad.qa;
assert.deepEqual([rwh.agency,rwh.code,rwh.title,rwh.state,rwh.region,rwh.category,rwh.edition,rwh.format],[
  'San Francisco Public Utilities Commission','RWH','Rainwater harvesting plumbing symbol legend','CA','sf','CAD symbol legend','','HTML'
]);
assert.equal(rwh.url,'https://www.sfpuc.gov/construction-contracts/design-guidelines-standards/stormwater-requirements');
assert.equal(rwh.sourceUrl,rwh.url);
assert.equal(rwhCad.url,'https://www.sfpuc.gov/sites/default/files/construction-and-contracts/design-guidelines/RWH-PlumbingSymbol-Legend.dwg');
assert.deepEqual([rwhCad.format,rwhCad.sha256,rwhCad.bytes,rwhCad.version,rwhCad.insunits,rwhCad.insbase],[
  'DWG','4e438cf82605abbd8205261492080744e5fba418736dc0d5b57590d87c1731f6',617380,'AC1032',2,[0,0,0]
]);
assert.deepEqual([rwhQA.layouts,rwhQA.modelRecords,rwhQA.paperRecords,rwhQA.layers,rwhQA.blockRecords,
  rwhQA.blockDefinitions,rwhQA.definitionRecords,rwhQA.totalRecords,rwhQA.textRecords,rwhQA.uniqueTextRecords],
  [2,4,2,11,31,29,199,205,33,32]);
assert.deepEqual(rwhQA.xrefs,[]);
assert.deepEqual(rwhQA.embeddedPreview,{format:'PNG',width:256,height:105,bytes:1272,nonblank:true});
assert.deepEqual(rwhQA.entityTypes,{ACAD_TABLE:1,ARC:7,CIRCLE:12,HATCH:7,INSERT:24,LEADER:5,LINE:92,LWPOLYLINE:22,MTEXT:25,TEXT:8,VIEWPORT:2});
assert.deepEqual(rwhQA.nativeAutoCAD,{insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN',dynamicBlockBehavior:'NOT RUN'});
assert.ok(rwhCad.exportHold.includes('Working DXF withheld')&&rwhCad.exportHold.includes('522 audit repairs'));
assert.ok(!Object.hasOwn(rwh,'pdf')&&!Object.hasOwn(rwh,'sheetHash'));
assert.equal(rows.length,7537,'record coverage changed');
assert.deepEqual(pierceSupportRows.map(r=>[
  r.code,r.cad.qa.sheetContext.paperLayout,r.cad.insunits,r.cad.qa.modelRecords,r.cad.qa.paperRecords,
  r.cad.qa.headlessInspection.missingDictionaryReferences,r.sheetHash,
]),[
  ['PC.G2.1','PCG2.1',0,0,64,541,piercePCG12.sheetHash],
  ['PC.G2.2','PCG2.2',0,0,49,541,piercePCG12.sheetHash],
  ['PC.G3','PC.G3',0,0,87,578,piercePCG12.sheetHash],
  ['PC.G4','PC.G4',0,0,51,578,piercePCG12.sheetHash],
]);
assert.ok(pierceSupportRows.every(r=>r.cad.qa.nativeAutoCAD.insertion==='NOT RUN'&&
  r.cad.qa.browser.export.startsWith('WITHHELD')&&r.cad.exportHold.includes('Working DXF and full plot withheld')));
assert.deepEqual(pierceSupportRows.flatMap(r=>r.sheetDependencies?.map(dep=>[r.code,dep.code])||[]),[['PC.G2.2','PC.G2.1']]);
assert.deepEqual(pierceStreetNameRows.map(r=>[
  r.code,r.cad.version,r.cad.insunits,r.cad.qa.modelRecords,r.cad.qa.paperRecords,r.sheetHash,
]),[
  ['PC.G1.3','AC1032',0,0,78,piercePCG12.sheetHash],
  ['PC.G1.4','AC1032',0,0,69,piercePCG12.sheetHash],
  ['PC.G1.5','AC1032',0,0,63,piercePCG12.sheetHash],
]);
for(const row of pierceStreetNameRows){
  assert.equal(row.sheetDependencies.length,4);
  assert.ok(row.cad.qa.nativeAutoCAD.insertion==='NOT RUN');
  assert.ok(row.cad.qa.inspectionDxf.published===false);
  assert.match(row.cad.exportHold,/Working DXF and full plot withheld/);
}
assert.deepEqual([oaklandGI8.agency,oaklandGI8.code,oaklandGI8Member.code,oaklandGI8Member.page,
  oaklandGI8Member.version,oaklandGI8Member.insunits,oaklandGI8Member.insbase],[
  'Oakland','GSI 2025','GI-8',13,'AC1032',2,[0,0,0]
]);
assert.equal(oaklandGI8.members.length,19);
assert.deepEqual(oaklandGI8.members.map(member=>member.page),Array.from({length:19},(_,i)=>i+1));
assert.equal(new Set(oaklandGI8.members.map(member=>member.sha256)).size,19);
assert.ok(oaklandGI8.members.every(member=>member.qa.embeddedPreview.nonblank&&member.qa.nativeAutoCAD.insertion==='NOT RUN'));
assert.ok(oaklandGI8.members.every(member=>member.qa.sheetContext.constructionStatus==='NOT FOR CONSTRUCTION'));
assert.equal(oaklandGI8Member.qa.sheetContext.constructionStatus,'NOT FOR CONSTRUCTION');
assert.equal(oaklandGI8Member.qa.sheetContext.completePublishedApprovalTitleBlock,false);
assert.ok(Object.values(oaklandGI8Member.qa.nativeAutoCAD).every(status=>status==='NOT RUN'));
assert.match(oaklandGI8.contextNote,/^NOT FOR CONSTRUCTION\..*approval line and revision date is blank/);
assert.match(oaklandGI8.contextNote,/directs readers to Contract Administration for the signed City standards set/);
assert.match(oaklandGI8.cad.memberExportHold,/Working DXF and full plot withheld/);
assert.deepEqual(rows.filter(r=>r.agency==='City of Sherwood').map(r=>r.code),['S-3']);
assert.deepEqual([sherwoodS3.cad.sha256,sherwoodS3.cad.bytes,sherwoodS3.members.length],[
  '08895bf9c832bb64e6157c6520aefc4e640e3ffbe0ce8e22f062bc30694c27c2',3247890,1]);
assert.deepEqual([sherwoodS3Member.code,sherwoodS3Member.version,sherwoodS3Member.insunits,sherwoodS3Member.insbase,sherwoodS3Member.sha256],[
  'S-3','AC1024',2,[0,0,0],'4b6a68ea7ad24b9c523766bd950f1cdcb39a7e6be1eebc6ea8677b37a434ca7f']);
assert.deepEqual([sherwoodS3Member.sheetHash,sherwoodS3Member.sheetBytes,sherwoodS3Member.page],[
  '01048ae2af2c9010fff96a21b4e25df05753f687f690e35348ba5ad29ff5027c',69321,1]);
assert.equal(sherwoodS3Member.member[0].replace(/\.dwg$/,'.pdf'),sherwoodS3Member.sheetMember[0]);
assert.equal(sherwoodS3Member.qa.embeddedPreview.format,'DIB');
assert.equal(sherwoodS3Member.qa.sheetContext.insertionReady,false);
assert.ok(Object.values(sherwoodS3Member.qa.nativeAutoCAD).every(status=>status==='NOT RUN'));
assert.ok(!sherwoodS3.pdf&&sherwoodS3.sourceLinks.some(link=>link.url.endsWith('2026-ADA-Ramps-Bid-Plans.pdf#page=7')));
assert.match(sherwoodS3Member.exportHold,/Working DXF and full plot withheld/);
assert.deepEqual(lidi120.members.map(m=>[m.code,m.member,m.page,m.version,m.insunits,m.insbase]),[
  ['120',['LIDI-Details_2016.06.06.dwg'],18,'AC1027',2,[0,0,0]]
]);
assert.deepEqual(lidi120Member.qa.paperLayouts,{
  '120 Curb planter':{MTEXT:5,VIEWPORT:3,LINE:2,LWPOLYLINE:2,INSERT:1}
});
assert.ok(lidi120.cad.memberExportHold.includes('Working DXF withheld'));
assert.ok(Object.values(lidi120Member.qa.nativeAutoCAD).every(status=>status==='NOT RUN'));
assert.deepEqual(rows.filter(r=>r.agency==='City of Medford').map(r=>r.code),['CD972']);
assert.deepEqual([medfordCD972.sheetHash,medfordCD972.sheetBytes,medfordCD972.cad.format,medfordCD972.cad.sha256,medfordCD972.cad.bytes],[
  '7325059a4d81a12acea1fbdf1eade9b33c426b4fa77bc0245fa2688e2fd00f2d',237727,'ZIP',
  'f944a74369c4b7f7a2c4db162e7bee0e9dec7cb5360ace2831f1e4e7c67e80a2',4852946
]);
assert.equal(medfordCD972.members.length,1);
const [medfordOriginal]=medfordCD972.members;
assert.equal(medfordCD972.edition,'City Standard Drawings · revised January 2022');
assert.equal(medfordOriginal.date,'Issued September 27, 2005');
assert.deepEqual([medfordOriginal.code,medfordOriginal.page,medfordOriginal.member,medfordOriginal.sha256,
  medfordOriginal.bytes,medfordOriginal.insunits,medfordOriginal.insbase],[
  'CD972',1,['2022 CAD/CD972.dwg'],'5c27848bc298d36c3403b423e612b363b330c959c1a032da8b00331597641085',
  220169,2,[0,0,0]
]);
assert.equal(medfordOriginal.qa.sheetContext.publishedPdfUrl,medfordCD972.pdf);
assert.deepEqual([medfordOriginal.qa.sheetContext.issueDate,medfordOriginal.qa.sheetContext.revisionDate],
  ['2005-09-27','2022-01']);
assert.equal(medfordOriginal.qa.sheetContext.insertionReady,false);
assert.ok(Object.values(medfordOriginal.qa.nativeAutoCAD).every(status=>status==='NOT RUN'));
assert.match(medfordCD972.cad.memberExportHold,/Working DXF and full plot withheld/);
assert.deepEqual(sbmwdW63Rows.map(r=>[r.code,r.sheetBytes,r.cad.bytes,r.cad.version,r.cad.insunits,r.cad.insbase]),[
  ['W6.3-1',238386,250896,'AC1032',2,[0,0,0]],
  ['W6.3-2',232972,214469,'AC1032',2,[0,0,0]]
]);
assert.deepEqual(sbmwdW63Rows.map(r=>r.cad.sha256),[
  '1c3bf0a11dbde98c077fd20994f43f0bd2839ae0a77c47e0281c615ecdd1a3d0',
  '42645f5f2e4f6342b2f88f1df56ed0eedd3e5ced327f3014d23056669b2799ab'
]);
for(const row of sbmwdW63Rows){
  const {cad}=row,{sheetContext,embeddedPreview,inspectionDxf,nativeAutoCAD}=cad.qa;
  assert.deepEqual([row.sheetHash,row.pdf],[sheetContext.publishedPdfSha256,sheetContext.publishedPdfUrl]);
  assert.deepEqual([sheetContext.page,sheetContext.sheetTotal,sheetContext.revisionDate,sheetContext.approvalDate],
    [1,2,'2011-01-13','2019-07-04']);
  assert.ok(sheetContext.pairedPdfRequired&&!sheetContext.insertionReady&&!inspectionDxf.published);
  assert.equal(embeddedPreview.status,'NAVIGATION_ONLY');
  assert.ok(Object.values(nativeAutoCAD).every(status=>status==='NOT RUN'));
}
assert.deepEqual([dublinCD805.agency,dublinCD805.code,dublinCD805.edition,dublinCD805.sheetBytes,dublinCD805.sheetHash],
  ['City of Dublin','CD-805','May 16, 2019',220397,'1a047507db77f8f89fdd54eef8826919988ffc6e643b13f11579d1616b00b535']);
assert.deepEqual([dublinCD805.cad.bytes,dublinCD805.cad.sha256,dublinCD805.cad.insunits,dublinCD805.cad.insbase],
  [1036757,'5251d243cb987810c7dac953430f3d603fe21d2de1db8079cad93e1afbe680b9',0,[0,0,0]]);
assert.equal(dublinCD805.cad.qa.inspectionDxf.published,false);
assert.equal(dublinCD805.cad.qa.sheetContext.insertionReady,false);
assert.ok(Object.values(dublinCD805.cad.qa.nativeAutoCAD).every(status=>status==='NOT RUN'));
assert.deepEqual([oregonCityArchive.cad.format,oregonCityArchive.cad.bytes,oregonCityArchive.cad.sha256],[
  'ZIP',39676130,'a513011731b3b981af791ce5b96676da02a6d5c049157cd9e5b77c82cb755266'
]);
assert.deepEqual(oregonCityArchive.members.map(m=>[m.code,m.member,m.page,m.bytes,m.sha256]),[
  ['OC508',['5 - STREET/OC508_R2.DWG'],12,128361,'93d189ed549510b2a8b5bec11e4a651ac3d8de9726f99b11e5bbfa70fda7bb07'],
  ['OC510',['5 - STREET/OC510_R2.DWG'],14,145162,'b9008ad433dd6d07f7d6d089c31e8c638e7ef690268a44cdfbaf5d9766c02cf6'],
  ['OC521',['5 - STREET/OC521_R1.dwg'],24,165572,'31a5ea6fc29b9ede2f7a2348e7215194b8e43b589515e5c2d40269b3a598a3d2'],
  ['OC522',['5 - STREET/OC522_R1.dwg'],25,167749,'542b31c7fea6b939c13788265fd1e79a20efb47d7c96beebde783e33a0aabffc'],
  ['OC523',['5 - STREET/OC523.dwg'],26,194924,'46de5edc2a3c70f91e7056eb782668e7351ba4ba2f81860d059f61e3ce73a999'],
  ['OC524',['5 - STREET/OC524.dwg'],27,160256,'33f498ada1b951170a2b7bce7f55c1738f3eada2695e794154d8105e8da1b1a9']
]);
const streetSignMembers=oregonCityArchive.members.slice(2);
assert.deepEqual(streetSignMembers.map(m=>[m.qa.modelRecords,m.qa.paperRecords,m.qa.sheetContext.revision]),[
  [85,5,1],[85,5,1],[541,6,null],[94,4,null]
]);
for(const m of streetSignMembers.slice(0,2)){
  assert.equal(m.qa.lettering.issuedSeries,'B');
  assert.equal(m.qa.lettering.dwgFont,'framd.ttf');
  assert.equal(m.qa.lettering.productionPreset,'WITHHELD');
}
assert.deepEqual(streetSignMembers[1].qa.speedApplicability,{
  status:'COORDINATION_REQUIRED',title:'30–40 mph',note1:'30 mph or greater',automaticSelection:'WITHHELD'
});
for(const [i,m] of oregonCityArchive.members.entries()){
  const pdf=oregonCitySheets[i],q=m.qa;
  const feet=['OC521','OC522'].includes(m.code);
  assert.deepEqual([pdf.code,pdf.format,m.version,m.insunits],[m.code,'PDF','AC1032',feet?2:0]);
  assert.deepEqual(m.insbase,feet?[-0.3838733604632463,9.028906609815769,0]:[0,0,0]);
  assert.equal(pdf.category,i<2?'Standard plan':'Sign drawing');
  assert.ok(!pdf.cad);
  assert.deepEqual([q.sheetContext.publishedPdfUrl,q.sheetContext.publishedPdfBytes,q.sheetContext.publishedPdfSha256],
    [pdf.url,pdf.sheetBytes,pdf.sheetHash]);
  assert.deepEqual([q.inspectionDxf.published,q.sheetContext.insertionReady,q.embeddedPreview.status],
    [false,false,'NAVIGATION_ONLY']);
  assert.ok(Object.values(q.nativeAutoCAD).every(status=>status==='NOT RUN'));
}
assert.deepEqual([baseRows.length,rows.filter(r=>r.state==='WA').length,
  rows.filter(r=>r.agency==='City of Des Moines').length,
  rows.filter(r=>r.agency==='City of Des Moines'&&r.category==='Sign drawing').length,
  baseRows.filter(r=>r.cad?.format==='DWG').length,
  baseRows.filter(r=>r.state==='WA'&&r.cad?.format==='ZIP').length,
  rows.filter(r=>r.agency==='WSDOT'&&r.cad?.format==='ZIP').length,
  rows.filter(r=>r.agency==='WSDOT'&&r.members?.length===1).length,
  rows.filter(r=>r.agency==='Rogue Valley Sewer Services'&&r.cad?.format==='DWG').length,
  rows.filter(r=>r.agency==='City of Beaverton').length,
  rows.filter(r=>r.agency==='Washington County').length,
  rows.filter(r=>r.agency==='Stanford University').length],
  [7500,3196,85,9,1147,373,371,246,14,297,2,1]);
assert.deepEqual([piercePCG11.agency,piercePCG11.state,piercePCG11.code,piercePCG11.category,
  piercePCG11.sheetBytes,piercePCG11.sheetHash,piercePCG11.cad.bytes,piercePCG11.cad.sha256,
  piercePCG11.cad.version,piercePCG11.cad.insunits,piercePCG11.cad.insbase],
  ['Pierce County','WA','PC.G1.1','Sign drawing',
    8385997,'2b9a17bcbbb8be4b3b4f39aad9fed764ceded0e00f1ccb05b4e96653b9e5d766',
    616193,'250b838aaa11f004c849bfd888beff2d4fd7cb31b88fbbaa84edae73530c4d0a',
    'AC1032',0,[0,0,0]]);
assert.equal(piercePCG11.cad.qa.modelRecords,0);
assert.equal(piercePCG11.cad.qa.paperRecords,35);
assert.equal(piercePCG11.cad.qa.inspectionDxf.published,false);
assert.equal(piercePCG11.cad.qa.paperGeometry.paperViewport.id,1);
assert.equal(piercePCG11.cad.qa.paperGeometry.signBordersClosed,2);
assert.deepEqual(piercePCG11.cad.qa.browser,{
  preview:'PASS (embedded PNG only, local)',export:'WITHHELD (working DXF)',downloadMatch:'PASS (local original DWG bytes)'
});
assert.ok(Object.values(piercePCG11.cad.qa.nativeAutoCAD).every(value=>value==='NOT RUN'));
const overheadCad=piercePCG12.cad,overheadQA=overheadCad.qa;
assert.deepEqual([piercePCG12.agency,piercePCG12.state,piercePCG12.code,piercePCG12.category,
  piercePCG12.sheetBytes,piercePCG12.sheetHash,overheadCad.bytes,overheadCad.sha256,
  overheadCad.version,overheadCad.insunits,overheadCad.insbase],
  ['Pierce County','WA','PC.G1.2','Sign drawing',
    piercePCG11.sheetBytes,piercePCG11.sheetHash,623494,
    'ea55b9dd28cdc1628a06704bc561a9e5107bc7aa7ba3c0ce6b8baa3178bff65c',
    'AC1032',0,[0,0,0]]);
assert.deepEqual([overheadQA.modelRecords,overheadQA.paperRecords,overheadQA.paperGeometry.signBordersClosed],
  [0,78,3]);
assert.equal(Object.values(overheadQA.paperLayouts['PCG1.2']).reduce((total,n)=>total+n,0),78);
assert.equal(overheadQA.inspectionDxf.published,false);
assert.equal(overheadQA.sheetContext.insertionReadyDetail,false);
assert.equal(overheadQA.embeddedPreview.status,'thumbnail only');
assert.ok(Object.values(overheadQA.nativeAutoCAD).every(value=>value==='NOT RUN'));
const wsdotArchives=rows.filter(r=>r.agency==='WSDOT'&&r.cad?.format==='ZIP');
const dgnOnlyNote=r=>/\bDGN\s+only\s*\(no\s+DWG\)/i.test(r.cad.note||'');
const mixedCadNote=r=>!dgnOnlyNote(r)&&/\bDWG\b[\s\S]{0,120}\bDGN\b|\bDGN\b[\s\S]{0,120}\bDWG\b/i.test(r.cad.note||'');
const archiveNativeFormats=r=>{
  const found=new Set((Array.isArray(r.cad?.nativeFormats)?r.cad.nativeFormats:[])
    .map(x=>String(x).toUpperCase()).filter(x=>['DWG','DGN'].includes(x)));
  for(const entry of r.members||[])for(const name of entry.member||[]){
    const match=String(name).match(/\.([^.]+)$/);
    if(match&&['DWG','DGN'].includes(match[1].toUpperCase()))found.add(match[1].toUpperCase());
  }
  const note=String(r.cad?.note||''),evidence=[r.title,note].filter(Boolean).join(' · ');
  if(dgnOnlyNote(r))return new Set(['DGN']);
  if(mixedCadNote(r)){found.add('DWG');found.add('DGN')}
  else if(/\b(?:one|\d+)\s+DWGs?\b/i.test(evidence))found.add('DWG');
  return found;
};
const wsdotDgnOnly=wsdotArchives.filter(dgnOnlyNote);
const wsdotMixed=wsdotArchives.filter(mixedCadNote);
assert.deepEqual([wsdotDgnOnly.length,wsdotMixed.length,wsdotDgnOnly.length+wsdotMixed.length],[87,284,371]);
assert.ok(wsdotDgnOnly.every(r=>r.cad.version==='DGN V8'&&!r.members?.length&&!r.keywords.includes('DWG')));
assert.ok(wsdotMixed.every(r=>r.keywords.includes('DWG')&&r.keywords.includes('DGN')));
const wsdotG25=rows.find(r=>r.agency==='WSDOT'&&r.code==='G-25.10-05');
assert.ok(wsdotG25,'WSDOT G-25.10-05 missing');
assert.deepEqual([
  wsdotG25.url,wsdotG25.pdf,wsdotG25.sheetHash,wsdotG25.sheetBytes,
  wsdotG25.cad.format,wsdotG25.cad.url,wsdotG25.cad.sha256,wsdotG25.cad.bytes,
  wsdotG25.cad.version,wsdotG25.cad.nativeFormats
],[
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/g25.10-05_e.pdf',
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/g25.10-05_e.pdf',
  'f29d73563585aa10883c528517919e0134865567a35a574532c9542d42db7470',2798407,'ZIP',
  'https://wsdot.wa.gov/publications/fulltext/Standards/english/Zip/g25.10-05_e.zip',
  '69c2f5442c713294bdf3daf5bc996b05ed6079e517c000603fd5d36c09c90311',182882,'AC1027',['DWG','DGN']
]);
assert.equal(wsdotG25.members.length,1,'DGN stays separate from the exact DWG member');
assert.deepEqual(wsdotG25.cad.separateFiles,[{
  format:'DGN',member:'g25.10-05_e.dgn',bytes:118272,
  sha256:'53303f14d1c172e96347e87f875bf0f4828a7f5c59a18a3fb017923bb502e9db',
  note:'Separate native DGN source from the official ZIP. It is not a DWG member and is not counted as DWG coverage.'
}]);
const wsdotG25Dwg=wsdotG25.members[0],wsdotG25QA=wsdotG25Dwg.qa;
assert.ok(wsdotG25Dwg.member.every(name=>name.endsWith('.dwg')));
assert.notEqual(wsdotG25.cad.separateFiles[0].sha256,wsdotG25Dwg.sha256);
assert.deepEqual([
  wsdotG25Dwg.code,wsdotG25Dwg.member,wsdotG25Dwg.page,wsdotG25Dwg.bytes,wsdotG25Dwg.sha256,
  wsdotG25Dwg.version,wsdotG25Dwg.insunits,wsdotG25Dwg.insbase
],[
  'G-25.10-05',['g25.10-05_e.dwg'],1,99719,
  '969398f64619053ebd6e5e078da9c6865d442f32ec62819f23164fb7a59817fb','AC1027',2,[0,0,0]
]);
assert.deepEqual([
  wsdotG25QA.profile,wsdotG25QA.modelRecords,wsdotG25QA.paperRecords,wsdotG25QA.layerCount,
  wsdotG25QA.embeddedPreviewStatus,wsdotG25QA.headlessInspection.status,
  wsdotG25QA.headlessInspection.workerLayerCount,wsdotG25QA.independentReader.status,
  wsdotG25QA.independentReader.layerCount
],['wsdot-g25-10-05-v1',1763,0,16,'NOT OBSERVED','PASS_NON_NATIVE',15,'PASS',16]);
assert.deepEqual(wsdotG25QA.sheetContext,{
  publishedPdf:'sheet 1 of 1',drawingSpace:'model',completePublishedApprovalTitleBlock:false,pairedPdfRequired:true
});
assert.deepEqual(wsdotG25QA.conversion,{
  outputDxfVersion:'AC1027',outputBytes:651210,
  sha256:'9bcaeb7edaeffe663c715bae20a6f801e7d0db075385614e54f9f0fe4135f883',auditErrors:0,auditFixes:0
});
assert.deepEqual(wsdotG25QA.browser,{preview:'NOT OBSERVED',export:'PASS_NON_NATIVE',downloadMatch:'PASS'});
assert.deepEqual(wsdotG25QA.nativeAutoCAD,{
  insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN',open:'NOT RUN',
  layerEditability:'NOT RUN',restartRepeatInsertion:'NOT RUN'
});
assert.equal(Object.values(wsdotG25QA.entityTypes).reduce((a,b)=>a+b,0),1763);
assert.ok(wsdotG25.contextNote.includes('official one-page PDF remains the sheet-context artifact')&&
  wsdotG25.contextNote.includes('DGN is a separate native source')&&wsdotG25.contextNote.includes('repeat insertion after restart are NOT RUN'));
assert.ok(wsdotG25Dwg.contextNote.includes('Layout1 is empty')&&
  wsdotG25Dwg.contextNote.includes('complete published approval/title block is absent'));
const wsdotM201004=rows.find(r=>r.agency==='WSDOT'&&r.code==='M-20.10-04');
assert.equal(wsdotM201004,wsdotM201004Evidence,'bounded WSDOT M-20.10-04 replacement missing');
assert.deepEqual([
  wsdotM201004.url,wsdotM201004.pdf,wsdotM201004.sheetHash,wsdotM201004.sheetBytes,
  wsdotM201004.cad.format,wsdotM201004.cad.url,wsdotM201004.cad.sha256,wsdotM201004.cad.bytes,
  wsdotM201004.cad.version,wsdotM201004.cad.nativeFormats
],[
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/m20.10-04_e.pdf',
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/m20.10-04_e.pdf',
  '587e44a7fd866d0352928129e77b1cb58929b26ff48ba171f071508b16207bff',536500,'ZIP',
  'https://wsdot.wa.gov/publications/fulltext/Standards/english/Zip/m20.10-04_e.zip',
  '4ae31de4fcd047f8f0bc817d8226ac97b2e24c91490f81b44a3175c9724b0406',182412,'AC1024',['DWG','DGN']
]);
assert.equal(wsdotM201004.members.length,1,'separate DGN must not receive DWG coverage');
assert.deepEqual(wsdotM201004.cad.separateFiles,[{
  format:'DGN',member:'m20.10-04_e.dgn',bytes:117248,
  sha256:'761c8943f09d0db74d15a883500c74d66e6679e3f8c3d3a5f2fa19d32064b4e6',
  note:'Separate native MicroStation DGN source from the official ZIP. It is not a DWG member and is not counted as DWG coverage; native MicroStation open, display, edit, plot and save/reopen are NOT RUN.'
}]);
const wsdotM201004Dwg=wsdotM201004.members[0],wsdotM201004QA=wsdotM201004Dwg.qa;
assert.deepEqual([
  wsdotM201004Dwg.code,wsdotM201004Dwg.member,wsdotM201004Dwg.page,wsdotM201004Dwg.bytes,
  wsdotM201004Dwg.sha256,wsdotM201004Dwg.version,wsdotM201004Dwg.insunits,wsdotM201004Dwg.insbase
],[
  'M-20.10-04',['m20.10-04_e.dwg'],1,101618,
  '17a1f89abe76d5a89e984b48fe93744fcb8edebac18c607ce7adb37553099052','AC1024',2,[0,0,0]
]);
assert.deepEqual([
  wsdotM201004QA.profile,wsdotM201004QA.modelRecords,wsdotM201004QA.paperRecords,
  wsdotM201004QA.layerCount,wsdotM201004QA.blockDefinitions,wsdotM201004QA.embeddedPreviewStatus,
  wsdotM201004QA.headlessInspection.status,wsdotM201004QA.independentReader.status,
  wsdotM201004QA.independentReader.inventoryMatchesPrimary
],['wsdot-m20-10-04-v1',1506,0,27,11,'NOT OBSERVED','PASS_NON_NATIVE','PASS_NON_NATIVE',true]);
assert.deepEqual(wsdotM201004QA.sheetContext,{
  publishedPdf:'sheets 1–4 of 4',drawingSpace:'model',completePublishedApprovalTitleBlock:false,
  pairedPdfRequired:true,modelSheetLabels:['SHEET 1 OF 4 SHEETS','SHEET 2 OF 4 SHEETS','SHEET 3 OF 4 SHEETS','SHEET 4 OF 4 SHEETS']
});
assert.deepEqual(wsdotM201004QA.dependencies,{xrefs:[],images:[],underlays:[]});
assert.deepEqual(wsdotM201004QA.browser,{source:'PASS',render:'PASS',preview:'NOT OBSERVED',export:'WITHHELD',downloadMatch:'PASS'});
assert.deepEqual(wsdotM201004QA.nativeMicroStation,{open:'NOT RUN',display:'NOT RUN',edit:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN'});
assert.equal(Object.values(wsdotM201004QA.entityTypes).reduce((a,b)=>a+b,0),1506);
assert.deepEqual(wsdotM201004QA.entityTypes,{LINE:511,LWPOLYLINE:138,INSERT:63,TEXT:149,HATCH:119,SOLID:439,MTEXT:84,POINT:2,ELLIPSE:1});
assert.ok(wsdotM201004Dwg.exportHold.startsWith('Working DXF withheld.')&&
  wsdotM201004.contextNote.includes('four-page PDF')&&wsdotM201004.contextNote.includes('Native MicroStation'));
const wsdotK801002=rows.find(r=>r.agency==='WSDOT'&&r.code==='K-80.10-02');
assert.equal(wsdotK801002,wsdotK801002Evidence,'bounded WSDOT K-80.10-02 replacement missing');
assert.equal(rows.filter(r=>r.agency==='WSDOT'&&r.code==='K-80.10-02').length,1);
assert.deepEqual([
  wsdotK801002.url,wsdotK801002.pdf,wsdotK801002.sheetHash,wsdotK801002.sheetBytes,
  wsdotK801002.cad.format,wsdotK801002.cad.url,wsdotK801002.cad.sha256,wsdotK801002.cad.bytes,
  wsdotK801002.cad.version,wsdotK801002.cad.nativeFormats
],[
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/k80.10-02_e.pdf',
  'https://apps.wsdot.wa.gov/publications/fulltext/Standards/english/PDF/k80.10-02_e.pdf',
  '190d74a5044d8945e13a4658aab509726a226543f9cb74e680d968e1727f6ea9',165305,'ZIP',
  'https://wsdot.wa.gov/publications/fulltext/Standards/english/Zip/k80.10-02_e.zip',
  'aaddbd0ffb4bedb97878f4417b5d21cfc6c3712baa3270508426daf388582449',187538,'AC1027',['DWG','DGN']
]);
assert.equal(wsdotK801002.members.length,1,'blocked DGN must not receive DWG coverage');
assert.deepEqual(wsdotK801002.cad.separateFiles,[{
  format:'DGN',member:'k80.10-02_e.dgn (reported; identity blocked)',bytes:121856,sha256Status:'NOT OBSERVED',
  note:'Separate DGN source reported for the official ZIP. ZIP extraction and the DGN SHA-256 identity were NOT OBSERVED in this run, so the DGN is blocked, is not counted as DWG coverage, and receives no native-format completion credit. Native MicroStation open, display, edit, plot and save/reopen are NOT RUN.'
}]);
assert.ok(!Object.hasOwn(wsdotK801002.cad.separateFiles[0],'sha256'));
const wsdotK801002Dwg=wsdotK801002.members[0],wsdotK801002QA=wsdotK801002Dwg.qa;
assert.deepEqual([
  wsdotK801002Dwg.code,wsdotK801002Dwg.member,wsdotK801002Dwg.page,wsdotK801002Dwg.bytes,
  wsdotK801002Dwg.sha256,wsdotK801002Dwg.version,wsdotK801002Dwg.insunits,wsdotK801002Dwg.insbase
],[
  'K-80.10-02',['k80.10-02_e.dwg'],1,101962,
  '20651ae9ad9e001fee97b80a795eca368faa443337f9b75cf7a9e8d99686d3d9','AC1027',2,[0,0,0]
]);
assert.deepEqual([
  wsdotK801002QA.profile,wsdotK801002QA.modelRecords,wsdotK801002QA.paperRecords,
  wsdotK801002QA.layerCount,wsdotK801002QA.blockDefinitions,wsdotK801002QA.entityTypeCount,
  wsdotK801002QA.independentReader.status,wsdotK801002QA.independentReader.auditErrors,wsdotK801002QA.independentReader.auditFixes
],['wsdot-k80-10-02-v1',1843,0,15,17,10,'PASS_NON_NATIVE',0,0]);
assert.equal(wsdotK801002QA.independentReader.name,'Audited non-native reader');
assert.deepEqual(wsdotK801002QA.paperLayouts,{Layout1:{}});
assert.deepEqual(wsdotK801002QA.dependencies,{xrefs:[],images:[],underlays:[]});
assert.deepEqual(wsdotK801002QA.sheetContext.modelExtentsApprox,
  {minX:99829,maxX:103151,minY:99953,maxY:102076,units:'feet'});
assert.deepEqual(wsdotK801002QA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.deepEqual(wsdotK801002QA.nativeAutoCAD,{
  open:'NOT RUN',insertion:'NOT RUN',scaleCheck:'NOT RUN',layerEditability:'NOT RUN',plot:'NOT RUN',
  saveReopen:'NOT RUN',roundTrip:'NOT RUN',restartRepeatInsertion:'NOT RUN'
});
assert.deepEqual(wsdotK801002QA.nativeMicroStation,{open:'NOT RUN',display:'NOT RUN',edit:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN'});
assert.ok(wsdotK801002Dwg.exportHold.startsWith('Working DXF withheld.')&&
  wsdotK801002.contextNote.includes('full model-space sheet far from the origin near X 99,829')&&
  wsdotK801002.contextNote.includes('Y 99,953–102,076 feet')&&
  wsdotK801002.contextNote.includes('no regional or native-completion credit'));

const zipArchives=rows.filter(r=>r.cad?.format==='ZIP');
const archiveClass=r=>[...archiveNativeFormats(r)].sort().join('+')||'unknown';
assert.deepEqual([
  zipArchives.length,
  zipArchives.filter(r=>archiveClass(r)==='DGN+DWG').length,
  zipArchives.filter(r=>archiveClass(r)==='DGN').length,
  zipArchives.filter(r=>archiveClass(r)==='DWG').length,
  zipArchives.filter(r=>archiveClass(r)==='unknown').length,
],[399,284,87,28,0],'all ZIP containers must have explicit native-format evidence');
const alamedaArchive=zipArchives.find(r=>r.agency==='Alameda Countywide Clean Water Program'&&r.code==='GI 1–8');
assert.ok(alamedaArchive?.title.includes('13 DWGs')&&alamedaArchive.sourceUrl==='https://cleanwaterprogram.org/c3-popular-files/');
assert.equal(archiveClass(alamedaArchive),'DWG','Alameda ZIP uses its source-backed 13-DWG title');
const accwp=alamedaArchive;
assert.deepEqual([accwp.cad.format,accwp.cad.url,accwp.cad.sha256,accwp.cad.bytes,accwp.cad.version],[
  'ZIP','https://cleanwaterprogram.org/wp-content/uploads/2022/11/GI_Example_Typical_Details_ACCWP_All_Details.zip',
  'e8fc339594a50237f3d43b168cab3bdcac9e1a2dd577ba7efa4e60d1ab3fdeab',6494238,'AC1032'
]);
assert.deepEqual(accwp.members.map(m=>m.code),[
  'GI-1','GI-2A','GI-2B','GI-2C','GI-3A','GI-3B','GI-4','GI-5','GI-6A','GI-6B','GI-6C','GI-7','GI-8'
]);
assert.equal(new Set(accwp.members.map(m=>m.sha256)).size,13,'ACCWP unique archive member identities');
assert.equal(accwp.members.reduce((sum,m)=>sum+m.bytes,0),7755149,'ACCWP uncompressed DWG bytes');
for(const [index,m] of accwp.members.entries()){
  assert.deepEqual([m.page,m.version,m.insunits,m.insbase],[index+1,'AC1032',2,[0,0,0]]);
  assert.match(m.member[0],/\.dwg$/i);
}
const accwpGi6b=accwp.members.find(m=>m.code==='GI-6B');
assert.deepEqual([accwpGi6b.title,accwpGi6b.page,accwpGi6b.member,accwpGi6b.bytes,accwpGi6b.sha256],[
  'Trench Drain Curb Cut Inlet Detail',10,['GI 6.B Trench Drain Curb Cut Detail.dwg'],620911,
  'e9117ab8c92cdf48a06825d38b2d60080a683b6c501279b0a95dea4435439a46'
]);
assert.deepEqual(accwpGi6b.qa.embeddedPreview,{
  format:'PNG',width:256,height:156,bytes:2787,
  sha256:'4a217ebf61045700ea1c9e3608f042c62a2d0f674be13a272cee3c554b23cc25',nonblank:true
});
assert.deepEqual([accwpGi6b.qa.profile,accwpGi6b.qa.modelRecords,accwpGi6b.qa.paperRecords],['accwp-gi6b-v1',406,25]);
assert.deepEqual(accwpGi6b.qa.nativeAutoCAD,{insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
assert.ok(accwp.cad.note.includes('routes the GI 6.B CAD link to the GI-5 drawing')&&accwp.cad.note.includes('NOT RUN'));
assert.equal(baseRows.filter(r=>r.agency===accwp.agency&&r.code==='GI-6B').length,0,'GI-6B is an archive member, not a direct DWG');
for(const code of ['C-7','C-85.10-00','M-3.10-04']){
  const rec=rows.find(r=>r.agency==='WSDOT'&&r.code===code);
  assert.ok(rec&&!rec.cad,'WSDOT excluded/misrouted plan must remain unpaired: '+code);
}
const spokaneRows=rows.filter(r=>r.agency==='City of Spokane');
assert.equal(spokaneRows.length,1);
assert.ok(!spokaneRows[0].cad,'Spokane WAF-blocked assets must remain unlinked');
const stanford=rows.find(r=>r.agency==='Stanford University'&&r.code==='CS-316');
assert.ok(stanford,'Stanford CS-316 missing');
assert.deepEqual([
  stanford.title,stanford.format,stanford.url,stanford.pdf,stanford.sheetHash,stanford.sheetBytes,
  stanford.cad.format,stanford.cad.url,stanford.cad.sha256,stanford.cad.bytes,stanford.cad.version,
  stanford.cad.insunits,stanford.cad.insbase
],[
  'Standard Pavement Hump (Parabolic Hump)','PDF',
  'https://drive.google.com/file/d/1knXKGSfcZGDa92ILUzqUnt85oMEnmeJX/view',
  'https://drive.google.com/file/d/1knXKGSfcZGDa92ILUzqUnt85oMEnmeJX/view',
  '35c5cf83e98b3074010708dbe026a272f8f5a97784ff13cbd2e08edf1423d661',251206,'DWG',
  'https://drive.google.com/uc?export=download&id=1TRJIobEcC8y_l7ghHfvYO0Pm4wmNO2wG',
  'e332c1716aed1eafd82afc35942401e308210b5d105e5b7ad7cb05325f68a29d',487443,'AC1027',0,[0,0,0]
]);
const stanfordQA=stanford.cad.qa;
assert.deepEqual([stanfordQA.profile,stanfordQA.modelRecords,stanfordQA.expandedQuickViewEntities,
  stanfordQA.layerCount,stanfordQA.embeddedPreviewStatus,stanfordQA.headlessInspection.status,
  stanfordQA.headlessInspection.decoder],
  ['stanford-cs316-v1',141,648,10,'NOT OBSERVED','PASS_NON_NATIVE','LibreDWG through fp-cad-convert']);
assert.deepEqual(stanfordQA.layers,['0','DEFPOINTS','FD_LINE1','FD_TEXT','FD_DIM','TB_SEAL','TB_BDR','TB_TEXT','FD_LINE2','FD_HATCH']);
assert.deepEqual(stanfordQA.textAgreement,{
  title:'STANDARD PAVEMENT HUMP (PARABOLIC HUMP)',code:'CS-316',scale:'NTS',revisionDate:'01/12/18',matchesPdf:true
});
assert.deepEqual(stanfordQA.independentReader,{name:'libdxfrw',status:'FAIL',message:'Conversion failed'});
assert.deepEqual(stanfordQA.conversion,{outputDxfVersion:'AC1015 / R2000',importAuditErrors:0,importAuditFixes:322,outputAuditErrors:0,outputAuditFixes:0});
assert.deepEqual(stanfordQA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.deepEqual(stanfordQA.nativeAutoCAD,{insertion:'NOT RUN',scaleCheck:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
assert.equal(Object.values(stanfordQA.entityTypes).reduce((a,b)=>a+b,0),141);
assert.ok(stanford.contextNote.includes('unitless INSUNITS')&&stanford.contextNote.includes('NTS title block')&&
  stanford.contextNote.includes('SDS browser preview/export')&&stanford.contextNote.includes('NOT RUN'));
assert.ok(stanford.cad.exportHold.startsWith('Working DXF withheld.')&&stanford.cad.exportHold.includes('322 import fixes'));
assert.equal(stanford.sourceUrl,'https://mapsandrecords.stanford.edu/facilities-design-guidelines/available-drawings');
const dublinGsi2d=rows.find(r=>r.agency==='City of Dublin'&&r.code==='GSI-2D');
assert.ok(dublinGsi2d,'Dublin GSI-2D missing');
assert.deepEqual([
  dublinGsi2d.pdf,dublinGsi2d.sheetHash,dublinGsi2d.sheetBytes,dublinGsi2d.cad.format,
  dublinGsi2d.cad.url,dublinGsi2d.cad.sha256,dublinGsi2d.cad.bytes,dublinGsi2d.cad.version,
  dublinGsi2d.cad.insunits,dublinGsi2d.cad.insbase
],[
  dublinEvidence.official_pdf.url,dublinEvidence.official_pdf.sha256,dublinEvidence.official_pdf.bytes,'DWG',
  dublinEvidence.official_dwg.url,dublinEvidence.official_dwg.sha256,dublinEvidence.official_dwg.bytes,
  dublinEvidence.official_dwg.version,dublinEvidence.official_dwg.insunits,dublinEvidence.official_dwg.insbase
]);
const dublinQA=dublinGsi2d.cad.qa;
assert.deepEqual([
  dublinQA.profile,dublinQA.modelRecords,dublinQA.expandedQuickViewEntities,dublinQA.layerCount,
  dublinQA.embeddedPreviewStatus,dublinQA.headlessInspection.status,dublinQA.independentReader.status,
  dublinQA.conversion.status
],[
  'dublin-gsi2d-v1',913,1083,26,'NOT OBSERVED','PASS_NON_NATIVE_WITH_LIMITS','FAIL','WITHHELD'
]);
assert.deepEqual(dublinQA.textAgreement,{
  title:'BIORETENTION AREA: WITH BIKE LANE PLAN VIEW',code:'GSI-2D',scale:'NOT TO SCALE',
  date:'DECEMBER 22, 2025',notes:7,matchesPdfGeometry:true,plotIdentical:false
});
assert.deepEqual(dublinQA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.deepEqual(dublinQA.nativeAutoCAD,{insertion:'NOT RUN',scaleCheck:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
assert.equal(Object.values(dublinQA.entityTypes).reduce((a,b)=>a+b,0),1074);
assert.equal(Object.values(dublinQA.paperLayouts['GSI-2D Bioretention Area with Bike Lane Plan View']).reduce((a,b)=>a+b,0),161);
assert.ok(dublinGsi2d.contextNote.includes('metadata incorrectly names GSI-9')&&
  dublinGsi2d.contextNote.includes('NOT FOR CONSTRUCTION')&&dublinGsi2d.contextNote.includes('NOT RUN'));
assert.ok(dublinGsi2d.cad.exportHold.startsWith('Working DXF withheld.')&&
  dublinGsi2d.cad.exportHold.includes('17 multileaders')&&dublinGsi2d.cad.exportHold.includes('1,056 records versus 1,072'));
const beaverton4070=rows.find(r=>r.agency==='City of Beaverton'&&r.code==='4070');
assert.ok(beaverton4070,'Beaverton 4070 missing');
assert.deepEqual([
  beaverton4070.title,beaverton4070.format,beaverton4070.url,beaverton4070.pdf,
  beaverton4070.sheetHash,beaverton4070.sheetBytes,beaverton4070.cad.format,
  beaverton4070.cad.url,beaverton4070.cad.sha256,beaverton4070.cad.bytes,
  beaverton4070.cad.version,beaverton4070.cad.insunits,beaverton4070.cad.insbase
],[
  'Tree Crown Observations and Corrections','PDF',
  'https://content.civicplus.com/api/assets/32fbf79d-f97c-43d9-bb40-ea3d0ed7a70b',
  'https://content.civicplus.com/api/assets/32fbf79d-f97c-43d9-bb40-ea3d0ed7a70b',
  'a15d812c27a9aa63e74af6a297cd5ced0f15e293177999a4f2ad74cf11aff786',302996,'DWG',
  'https://content.civicplus.com/api/assets/402d4c99-5eed-453d-be32-fc26483ec5c0',
  '8e5264529bd2fe1ccad732f3c4b6e89d407072deeac37125ba9ce543261a7e91',353945,'AC1032',2,[0,0,0]
]);
const beaverton4070QA=beaverton4070.cad.qa;
assert.deepEqual([beaverton4070QA.profile,beaverton4070QA.entityRecords,beaverton4070QA.layerCount,
  beaverton4070QA.embeddedPreviewStatus,beaverton4070QA.headlessInspection.status,
  beaverton4070QA.headlessInspection.decoder],
  ['beaverton-4070-v1',592,5,'NOT OBSERVED','PASS_NON_NATIVE','SDS pinned LibreDWG browser WASM']);
assert.deepEqual(beaverton4070QA.layers,['0','DET-DIM','DET-OBJ','DET-TEXT','Defpoints']);
assert.deepEqual(beaverton4070QA.textAgreement,{
  title:'TREE CROWN OBSERVATIONS AND CORRECTIONS',code:'4070',date:'SEPT 2024',scale:'SCALE: NONE',matchesPdf:true
});
assert.equal(Object.values(beaverton4070QA.entityTypes).reduce((a,b)=>a+b,0),592);
assert.deepEqual(beaverton4070QA.nativeAutoCAD,{insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
assert.ok(beaverton4070.contextNote.includes('re-downloaded on December 19, 2026')&&
  beaverton4070.contextNote.includes('Browser preview/export')&&beaverton4070.contextNote.includes('NOT RUN'));
assert.ok(beaverton4070.cad.exportHold.startsWith('Working DXF withheld.'));
assert.ok(!Object.hasOwn(beaverton4070QA,'embeddedPreview'));
const beaverton2085=rows.find(r=>r.agency==='City of Beaverton'&&r.code==='2085');
assert.ok(beaverton2085,'Beaverton 2085 missing');
assert.deepEqual([
  beaverton2085.title,beaverton2085.format,beaverton2085.url,beaverton2085.pdf,
  beaverton2085.sheetHash,beaverton2085.sheetBytes,beaverton2085.cad.format,
  beaverton2085.cad.url,beaverton2085.cad.sha256,beaverton2085.cad.bytes,
  beaverton2085.cad.version,beaverton2085.cad.insunits,beaverton2085.cad.insbase
],[
  'Speed Table with Crosswalk','PDF',
  'https://content.civicplus.com/api/assets/4794ddc0-49a8-42ee-ac47-d98520e6efd3',
  'https://content.civicplus.com/api/assets/4794ddc0-49a8-42ee-ac47-d98520e6efd3',
  'c4a4e40e2a44a02ee0ce48773e1975f162aace22872f8cb3fbc6795d952b79ab',225962,'DWG',
  'https://content.civicplus.com/api/assets/7ac2dbde-2024-4bba-b13c-fbd623645832',
  '72eb5322b1c4b907e118c35f6335385795ac117c5eaba370325cef0f1890c15b',639583,'AC1032',2,[0,0,0]
]);
const beaverton2085QA=beaverton2085.cad.qa;
assert.deepEqual([beaverton2085QA.profile,beaverton2085QA.modelRecords,beaverton2085QA.paperRecords,
  beaverton2085QA.layerCount,beaverton2085QA.headlessInspection.status,beaverton2085QA.headlessInspection.decoder],
  ['beaverton-2085-v1',419,2,8,'PASS_NON_NATIVE','SDS pinned LibreDWG browser WASM']);
assert.deepEqual(beaverton2085QA.layers,['0','DET-DIM','DET-HATCH','DEFPOINTS','DET-TEXT','DET-OBJECT','DET-TBLOCK','DET-OBJ']);
assert.deepEqual(beaverton2085QA.paperLayouts,{'ASPHALTIC CONCRETE SPEED HUMP':{VIEWPORT:2}});
assert.deepEqual(beaverton2085QA.textAgreement,{
  title:'SPEED TABLE WITH CROSSWALK',code:'2085',date:'JAN 2025',scale:'SCALE: NONE',matchesPdf:true
});
assert.deepEqual(beaverton2085QA.embeddedPreview,{
  format:'PNG',width:256,height:118,bytes:1616,
  sha256:'3f0ca2420bd3a29243f8dd8c9c4c0ce1ebb3f6f2f36d1a6598cbce43367f0a37',nonblank:true
});
assert.deepEqual(beaverton2085QA.inspectionDxf,{
  sha256:'bb00f1299111f69f3d2e64aa5dae93b2cf54a599bea26d705f1feeaac39d573e',bytes:938076,
  version:'AC1032',auditErrors:0,auditFixes:564,unresolvedDictionaryReferences:562
});
assert.deepEqual(beaverton2085QA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.deepEqual(beaverton2085QA.nativeAutoCAD,{insertion:'NOT RUN',scaleCheck:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
assert.equal(Object.values(beaverton2085QA.entityTypes).reduce((a,b)=>a+b,0),419);
assert.ok(beaverton2085.contextNote.includes('8.502 by 11.001 drawing feet')&&
  beaverton2085.contextNote.includes('access-code gate')&&
  beaverton2085.contextNote.includes('Native AutoCAD')&&beaverton2085.contextNote.includes('NOT RUN'));
const beaverton2086=rows.find(r=>r.agency==='City of Beaverton'&&r.code==='2086');
assert.equal(beaverton2086,beaverton2086Evidence,'bounded Beaverton 2086 replacement missing');
assert.equal(rows.filter(r=>r.agency==='City of Beaverton'&&r.code==='2086').length,1);
assert.deepEqual([
  beaverton2086.url,beaverton2086.pdf,beaverton2086.sheetHash,beaverton2086.sheetBytes,
  beaverton2086.cad.format,beaverton2086.cad.url,beaverton2086.cad.sha256,beaverton2086.cad.bytes,
  beaverton2086.cad.version,beaverton2086.cad.insunits,beaverton2086.cad.insbase
],[
  'https://content.civicplus.com/api/assets/8f2d0ff9-ac0d-4533-bb70-9770f19a0b37',
  'https://content.civicplus.com/api/assets/8f2d0ff9-ac0d-4533-bb70-9770f19a0b37',
  '401f042af1815b6842ba68d42de278defff3457e64e05ebe07ac70be3f39fc35',221139,'DWG',
  'https://content.civicplus.com/api/assets/c12b3de4-eaa7-4091-9cf7-f8a2b1923e77',
  '3c37b60ddf0966c5221db0152d579006aaad72237be7d281eeb5fc7ca831d6e5',600410,'AC1032',2,[0,0,0]
]);
assert.deepEqual(beaverton2086.sheetDependencies,[
  {agency:'City of Beaverton',code:'2085',role:'Speed-table details'},
  {agency:'City of Beaverton',code:'2308',role:'Barrier details'}
]);
const beaverton2086QA=beaverton2086.cad.qa;
assert.deepEqual([
  beaverton2086QA.profile,beaverton2086QA.modelRecords,beaverton2086QA.paperRecords,
  beaverton2086QA.layerCount,beaverton2086QA.entityTypeCount,beaverton2086QA.headlessInspection.status,
  beaverton2086QA.independentReader.status
],['beaverton-2086-v1',527,2,8,10,'PASS_NON_NATIVE','FAIL']);
assert.ok(!Object.hasOwn(beaverton2086QA,'layers')&&!Object.hasOwn(beaverton2086QA,'entityTypes'));
assert.deepEqual(beaverton2086QA.paperLayouts,{'ASPHALTIC CONCRETE SPEED HUMP':{VIEWPORT:2}});
assert.deepEqual(beaverton2086QA.embeddedPreview,{
  format:'PNG',width:256,height:118,bytes:1433,
  sha256:'d93fcf6fecadf35769051aeed85f1f05407fc63b02b4a6706d09f1e52c3f1ef0',nonblank:true,status:'NAVIGATION_ONLY'
});
assert.deepEqual(beaverton2086QA.inspectionDxf,{
  outputDxfVersion:'AC1032',outputBytes:699752,
  sha256:'c4e6e136e27411d7c013637b83b48e6662475db414510a3b9e6798fd83876ead',
  auditErrors:0,auditFixes:564,published:false
});
assert.deepEqual(beaverton2086QA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.deepEqual(beaverton2086QA.nativeAutoCAD,{
  open:'NOT RUN',insertion:'NOT RUN',scaleCheck:'NOT RUN',layerEditability:'NOT RUN',plot:'NOT RUN',
  saveReopen:'NOT RUN',roundTrip:'NOT RUN',restartRepeatInsertion:'NOT RUN'
});
assert.ok(beaverton2086.cad.exportHold.includes('564 import fixes')&&
  beaverton2086.cad.exportHold.includes('Use the original City DWG'));
assert.ok(beaverton2086.contextNote.includes('navigation thumbnail only')&&beaverton2086.contextNote.includes('NOT RUN'));
const washingtonCounty6111=rows.find(r=>r.agency==='Washington County'&&r.code==='6111');
assert.equal(washingtonCounty6111,washingtonCounty6111Evidence,'additive Washington County 6111 evidence missing');
assert.deepEqual([
  washingtonCounty6111.url,washingtonCounty6111.pdf,washingtonCounty6111.sheetHash,washingtonCounty6111.sheetBytes,
  washingtonCounty6111.cad.format,washingtonCounty6111.cad.url,washingtonCounty6111.cad.sha256,
  washingtonCounty6111.cad.bytes,washingtonCounty6111.cad.version,washingtonCounty6111.cad.insunits,
  washingtonCounty6111.cad.insbase
],[
  'https://www.washingtoncountyor.gov/lut/documents/6111-buffered-bike-lane/download?inline=',
  'https://www.washingtoncountyor.gov/lut/documents/6111-buffered-bike-lane/download?inline=',
  '2e75d6b8eef4fd577f6bbd7ac7ff3cfddb612407ecef4941dc611913ac63fe7e',123147,'DWG',
  'https://washcomultimedia.s3.us-east-1.amazonaws.com/CMSBigFiles/ETSCAD/6111.dwg',
  'b320df67506377cf2ac9370222e3eeeb81c061770a3378433cd2b35bd9aeaec8',555164,'AC1032',0,
  [19.15488981326136,24.24947394631992,0]
]);
const washingtonCounty6111QA=washingtonCounty6111.cad.qa;
assert.deepEqual([
  washingtonCounty6111QA.profile,washingtonCounty6111QA.modelRecords,washingtonCounty6111QA.paperRecords,
  washingtonCounty6111QA.layerCount,washingtonCounty6111QA.blockDefinitionCount,
  washingtonCounty6111QA.modelEntityTypeCount,washingtonCounty6111QA.headlessInspection.auditFixes,
  washingtonCounty6111QA.headlessInspection.diagnosticCount,washingtonCounty6111QA.independentReader.status
],['washington-county-6111-v1',57,2,28,27,8,553,6558,'FAIL']);
assert.deepEqual(washingtonCounty6111QA.paperLayouts,{Layout1:{VIEWPORT:2}});
assert.deepEqual(washingtonCounty6111QA.dependencies.images,[{
  path:'X:\\Civil3D Resources\\BORDERS\\WashCo-Logo 2026.png',status:'MISSING_EXTERNAL'
}]);
assert.deepEqual(washingtonCounty6111QA.inspectionDxf,{
  outputDxfVersion:'AC1032',outputBytes:566883,
  sha256:'1cf4840c04c97a418e2eee66311dc4412f92f59a12908d401df9bba15d9b09c6',
  auditErrors:0,auditFixes:553,published:false
});
assert.deepEqual(washingtonCounty6111.referenceHold.links.map(x=>x.label),[
  'Current ODOT traffic drawings','ODOT July 2026 reorganization report'
]);
assert.equal(washingtonCounty6111.referenceHold.status,'COORDINATION REQUIRED');
assert.ok(washingtonCounty6111.referenceHold.text.includes('does not silently substitute TM504'));
assert.deepEqual(washingtonCounty6111QA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.ok(Object.values(washingtonCounty6111QA.nativeAutoCAD).every(x=>x==='NOT RUN'));
const portlandSW302QA=portlandSW302.cad.qa;
assert.deepEqual([portlandSW302.code,portlandSW302.cad.bytes,portlandSW302.cad.sha256,
  portlandSW302.cad.version,portlandSW302.cad.insunits,portlandSW302.cad.insbase],[
  'SW-302',1434509,'79fe2d123d37835da490d4be6de81ef654d1d782ff153275e14728972e04cb07','AC1032',2,[0,0,0]
]);
assert.deepEqual([portlandSW302QA.modelRecords,portlandSW302QA.paperRecords,
  portlandSW302QA.sheetContext.parentPdfPage,portlandSW302QA.sheetContext.parentPdfTotalPages,
  portlandSW302QA.sheetContext.rejectedStandalone.observedDrawing],[532,10,4,26,'SW-301 Planter No Parking']);
assert.equal(portlandSW302.sheetHash,'3312420909998f2715bfac799eba501c269efaf8a23793e0c4f80257d89c3fc6');
assert.equal(portlandSW302.pdf,portlandSW302QA.sheetContext.publishedPdfUrl);
assert.equal(portlandSW302QA.geometry.scaleStatus,'HOLD_NATIVE_VERIFICATION');
assert.equal(portlandSW302QA.inspectionDxf.published,false);
assert.equal(portlandSW302QA.embeddedPreview.status,'NAVIGATION_ONLY');
assert.ok(Object.values(portlandSW302QA.nativeAutoCAD).every(value=>value==='NOT RUN'));
const washco6801CAD=washingtonCounty6801.cad,washco6801QA=washco6801CAD.qa;
assert.deepEqual([
  washingtonCounty6801.sheetHash,washingtonCounty6801.sheetBytes,washco6801CAD.sha256,
  washco6801CAD.bytes,washco6801CAD.version,washco6801CAD.insunits,washco6801CAD.insbase,
  washco6801QA.modelRecords,washco6801QA.paperRecords,washco6801QA.sheetContext.control.status
],[
  'a169da320a83937c66a2f0ebbcbb7f5afd027f934d15cdbeb6d6266e4fbaef58',228394,
  '876599913cd14ad72dc5d92fc97a441d8f733b78e676161aab1b9185b1f9d314',596522,'AC1032',2,[0,0,0],
  36,431,'SCALE_HELD'
]);
assert.deepEqual(washingtonCounty6801.referenceHold.links.map(link=>link.url),[
  'https://www.washingtoncountyor.gov/lut/documents/6050-sign-post-install-pc-concrete-or-asphalt-pdf/download?inline=#page=1',
  'https://www.washingtoncountyor.gov/lut/documents/typical-sign-post-installation-native-soil/download?inline=#page=1'
]);
assert.ok(!washco6801QA.inspectionDxf.published&&Object.values(washco6801QA.nativeAutoCAD).every(x=>x==='NOT RUN'));
const portlandSW305=rows.find(r=>r.agency==='Portland Bureau of Environmental Services'&&r.code==='SW-305');
assert.ok(portlandSW305,'Portland BES SW-305 missing');
assert.deepEqual([
  portlandSW305.title,portlandSW305.url,portlandSW305.pdf,portlandSW305.sheetHash,portlandSW305.sheetBytes,
  portlandSW305.cad.format,portlandSW305.cad.url,portlandSW305.cad.sha256,portlandSW305.cad.bytes,
  portlandSW305.cad.version,portlandSW305.cad.insunits,portlandSW305.cad.insbase
],[
  'Curb Extension With Planting Strip',
  'https://www.portland.gov/bes/stormwater/documents/sw-305-curb-extension-planting-strip-0/download',
  'https://www.portland.gov/bes/stormwater/documents/sw-305-curb-extension-planting-strip-0/download',
  'c8b35d3b0ca43543e7f16b06e86fe564dc4dcc15b75cb1097efbdeaec969534a',567901,'DWG',
  'https://www.portland.gov/bes/stormwater/documents/sw-305-curb-extension-planting-strip-dwg/download',
  '41f69f7da459e85870e5ae7cf1b51bb1e885fef14556d663a96671dc5fc91eda',1445811,'AC1032',2,[0,0,0]
]);
const portlandSW305QA=portlandSW305.cad.qa;
assert.deepEqual([
  portlandSW305QA.profile,portlandSW305QA.modelRecords,portlandSW305QA.paperRecords,
  portlandSW305QA.layerCount,portlandSW305QA.nonemptyLayerCount,portlandSW305QA.blockDefinitions,
  portlandSW305QA.headlessInspection.status,portlandSW305QA.independentReader.status
],['portland-sw-305-v1',215,10,214,36,109,'PASS_NON_NATIVE','FAIL']);
assert.deepEqual(portlandSW305QA.paperLayouts,{'SW-305':{VIEWPORT:3}});
assert.deepEqual(portlandSW305QA.textAgreement,{
  title:'CURB EXTENSION WITH PLANTING STRIP',code:'SW-305',effectiveDate:'03-01-2025',matchesPdf:true
});
assert.deepEqual(portlandSW305QA.inspectionDxf,{
  outputDxfVersion:'AC1032',outputBytes:2672049,
  sha256:'efa6a88089ea4d3444e151d26b5aaf33e1181d9a8e3deb6bdeab828e8acd651c',
  auditErrors:0,auditFixes:606
});
assert.deepEqual(portlandSW305QA.browser,{preview:'NOT RUN',export:'NOT RUN',downloadMatch:'NOT RUN'});
assert.equal(Object.values(portlandSW305QA.entityTypes).reduce((a,b)=>a+b,0),215);
assert.ok(portlandSW305.cad.exportHold.startsWith('Working DXF withheld.')&&
  portlandSW305.cad.exportHold.includes('MULTILEADER')&&portlandSW305.cad.exportHold.includes('3DSOLID'));
for(const phrase of ['plan, section A-A and SW-305 title block','4 ft minimum','30 ft minimum','9 in maximum typical ponding',
  '12 in blended soil','P-300','SW-309 through SW-313','Browser preview, export and exact-download matching']){
  assert.ok(portlandSW305.contextNote.includes(phrase),`Portland SW-305 context missing ${phrase}`);
}
const desMoinesExpected={
  'DM.E2.2':{
    title:'Regulatory and Warning Sign Installations',pdf:'cc16ae3020356384f046515fe32d3943b421ade7f206c681b73578d0291fedb7',pdfBytes:260763,
    dwg:'6b88fcce076474c96de38d12e551f1f3ae44edc0f64e745daa8e66932190b0dc',dwgBytes:699828,units:2,model:88,preview:[256,139,2010,'7e4aa3f3b99391f2facafe89fa3ce7d138f23087c7ab1b2a65ea38c63d861cff']
  },
  'DM.E3.1':{
    title:'Bollards',pdf:'862eb482e3c2a08c26d273b4a3f69119da45665e1991ddd251e1337476d8c44b',pdfBytes:276119,
    dwg:'a35a70553ad10b0a992c2553a4de4df7a33b8eaacb04ea63d397c91054a76ad9',dwgBytes:733676,units:0,model:315,preview:[256,130,2302,'1898332757de6819be76a13737908939de76c98f3b8f26363289a8de7bb25dfe']
  },
  'DM.E3.2':{
    title:'Directional Bollards',pdf:'641a4c8e59b0a5ac582a55f7a30a44063ce5ad164f6f33f06e78a77e27686a26',pdfBytes:320910,
    dwg:'78c37d3add57c18e9a034109fa449426e6aa7852d371700f85410386bc5c7e1b',dwgBytes:719519,units:2,model:347,preview:[256,139,2566,'c528f126a81fd295926c054acb5aa5f855cbac5acf1aedf93184acd9204fd6ca']
  }
};
const desMoines=rows.filter(r=>r.agency==='City of Des Moines'&&Object.hasOwn(desMoinesExpected,r.code));
assert.deepEqual(desMoines.map(r=>r.code),Object.keys(desMoinesExpected));
for(const r of desMoines){
  const expected=desMoinesExpected[r.code],q=r.cad.qa;
  assert.deepEqual([r.title,r.format,r.sheetHash,r.sheetBytes,r.cad.format,r.cad.sha256,r.cad.bytes,r.cad.version,r.cad.insunits,r.cad.insbase],
    [expected.title,'PDF',expected.pdf,expected.pdfBytes,'DWG',expected.dwg,expected.dwgBytes,'AC1032',expected.units,[0,0,0]]);
  assert.ok(r.url===r.pdf&&r.url.includes('/PDFs/'+r.code+'.pdf')&&!r.url.includes('/DocumentCenter/'));
  assert.ok(r.cad.url.includes('/CadFiles/'+r.code+'.dwg')&&!r.cad.url.includes('/DocumentCenter/'));
  assert.ok(r.contextNote.includes('current City index routes')&&r.contextNote.includes('NOT RUN'));
  assert.ok(r.cad.exportHold.startsWith('Working DXF withheld.'));
  assert.deepEqual([q.profile,q.modelRecords,q.embeddedPreview.width,q.embeddedPreview.height,q.embeddedPreview.bytes,q.embeddedPreview.sha256,q.embeddedPreview.nonblank],
    ['des-moines-section-e-v1',expected.model,...expected.preview,true]);
  assert.deepEqual(q.nativeAutoCAD,{insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
}
const dmF11=rows.find(r=>r.agency==='City of Des Moines'&&r.code==='DM.F1.1');
assert.deepEqual([dmF11.url,dmF11.cad.url,dmF11.cad.sha256,dmF11.cad.bytes],[
  'https://www.desmoineswa.gov/DocumentCenter/View/1074/DMF11-STANDARD-MONUMENT-CASE-AND-COVER--PDF',
  'https://www.desmoineswa.gov/DocumentCenter/View/1075/DMF11-STANDARD-MONUMENT-CASE-AND-COVER--dwg',
  'd25aba859130ce5eccace7ed8680f42f73870ba096fda7157d64f40e0f94f756',825980
]);
assert.deepEqual([seattleUnderlays.version,seattleUnderlays.kind],[1,'seattle-pdf-underlay-evidence']);
assert.deepEqual(seattleUnderlays.records.map(r=>r.code),['730','740']);
assert.deepEqual([seattleUnderlays.archive.agency,seattleUnderlays.archive.code,seattleUnderlays.archive.sha256,seattleUnderlays.archive.bytes],[
  'City of Seattle','700 Series','53685d17346256cd231b46829c93f4c21d52c375d63480b9782978b1d5c87946',21515911
]);
const seattleArchive=rows.filter(r=>r.agency===seattleUnderlays.archive.agency&&r.code===seattleUnderlays.archive.code&&
  r.cad?.officialUrl===seattleUnderlays.archive.url&&r.cad?.url===seattleUnderlays.archive.recoveredUrl&&r.cad?.sha256===seattleUnderlays.archive.sha256&&r.cad?.bytes===seattleUnderlays.archive.bytes);
assert.equal(seattleArchive.length,1,'Seattle archive join');
assert.equal(seattleArchive[0].members.length,28,'700 Series member coverage');
for(const [archive,first,length] of [[seattle600,274,16],[seattle700,290,28]]){
  const existing=baseRows.find(row=>row.agency===archive.agency&&row.code===archive.code);
  assert.equal(archive.cad.sha256,existing.cad.sha256);
  assert.equal(archive.cad.officialUrl,existing.cad.url);
  assert.ok(archive.cad.memberExportHold.includes('Working DXF withheld'));
  assert.equal(archive.sheetHash,seattle500.sheetHash);
  assert.equal(archive.sheetBytes,seattle500.sheetBytes);
  assert.deepEqual(archive.members.map(m=>m.page),Array.from({length},(_,i)=>first+i));
  assert.deepEqual(archive.members.map(m=>[m.sha256,m.bytes,m.version,m.date,m.member,m.insunits,m.insbase]),
    existing.members.map(m=>[m.sha256,m.bytes,m.version,m.date,m.member,m.insunits,m.insbase]));
  assert.ok(archive.members.every(m=>m.qa.embeddedPreview.nonblank&&m.qa.embeddedPreview.status==='NAVIGATION_ONLY'&&
    m.qa.nativeAutoCAD.insertion==='NOT RUN'&&m.qa.modelRecords>0&&m.qa.paperRecords>0));
}
assert.equal(new Set(rows.filter(r=>r.agency==='City of Seattle'&&r.members).flatMap(r=>r.members.map(m=>m.sha256))).size,83,'Seattle unique archive member identities');
assert.deepEqual(seattle400.members.map(m=>[m.code,m.date,m.page,m.insunits]),[['421','AUG 2010',202,1],['422a','MAR 2023',203,1],
  ['422d','MAR 2023',206,1],['422e','MAR 2023',207,1]]);
assert.equal(seattle400.sheetHash,seattle500.sheetHash);
assert.ok(seattle400.members.every(m=>m.qa.embeddedPreview.status==='NAVIGATION_ONLY'&&m.qa.embeddedPreview.nonblank));
assert.ok(seattle400.members.find(m=>m.code==='422e').exportHold.includes('leader'));
for(const [code,page] of [['422a',209],['422d',212],['422e',213]]){
  const current=rows.find(r=>r.agency==='City of Seattle'&&r.code===code);
  assert.ok(current?.edition==='2026'&&current.format==='PDF'&&current.url.endsWith('2026-Standard-Plans.pdf#page='+page)&&!current.cad);
}
assert.ok(seattle400.cad.memberExportHold.includes('Working DXF withheld'));
const seattle2026Plan421=rows.find(r=>r.agency==='City of Seattle'&&r.code==='421');
assert.ok(seattle2026Plan421?.edition==='2026'&&seattle2026Plan421.format==='PDF'&&seattle2026Plan421.url.endsWith('2026-Standard-Plans.pdf#page=208')&&!seattle2026Plan421.cad);
assert.deepEqual(seattle500.members.map(m=>m.page),Array.from({length:35},(_,index)=>239+index));
assert.ok(seattle500.members.every(m=>m.version==='AC1032'&&m.bytes>0&&/^[\da-f]{64}$/.test(m.sha256)));
assert.ok(seattle500.members.every(m=>m.qa.embeddedPreview.nonblank&&m.qa.embeddedPreview.status==='NAVIGATION_ONLY'&&m.qa.nativeAutoCAD.insertion==='NOT RUN'));
assert.deepEqual(seattle500.members.filter(m=>m.insunits===0).map(m=>m.code),['564']);
assert.equal(seattle500.members.filter(m=>m.insunits===1).length,34);
assert.deepEqual([seattle525.page,seattle525.date,seattle525.insunits,seattle525.insbase,seattle525.qa.modelRecords,seattle525.qa.paperRecords],
  [251,'JAN 2020',1,[0,0,0],370,33]);
assert.ok(seattle525.exportHold.includes('Working DXF withheld')&&seattle500.cad.memberExportHold.includes('Working DXF withheld'));
assert.deepEqual(seattleUnderlays.records[0].pdfUnderlays,seattleUnderlays.records[1].pdfUnderlays);
for(const record of seattleUnderlays.records){
  assert.equal(seattleArchive[0].members.filter(m=>m.code===record.code&&m.member?.[0]===record.member&&
    m.sha256===record.memberSha256&&m.bytes===record.memberBytes).length,1,'Seattle member join '+record.code);
  assert.equal(record.pdfUnderlays.length,3);
  assert.deepEqual(record.qa,{insertion:'NOT RUN',plot:'NOT RUN',saveReopen:'NOT RUN',roundTrip:'NOT RUN'});
  assert.equal(new Set(record.pdfUnderlays.map(u=>u.basename)).size,3);
  assert.equal(new Set(record.pdfUnderlays.flatMap(u=>[u.definitionHandle,u.referenceHandle])).size,6);
  for(const u of record.pdfUnderlays){
    assert.ok(u.sourcePath.endsWith('\\'+u.basename)&&u.sourcePath.startsWith('P:\\'));
    assert.deepEqual([u.page,u.space,u.layerPlot,u.underlayOn,u.payloadBundled,u.publicPayloadUrl],['1','model',false,true,false,null]);
    assert.ok(u.insert.length===3&&u.scale.length===3&&[...u.insert,...u.scale].every(Number.isFinite));
  }
  assert.deepEqual(record.pdfUnderlays.map(u=>[u.layerFrozen,u.effectiveDisplay]),[[false,true],[false,true],[true,false]]);
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(({matches})=>{
    const digest=crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest=(algorithm,data)=>{
      const hit=matches.find(m=>m.bytes===data.byteLength);
      return hit?Promise.resolve(Uint8Array.from(hit.hash.match(/../g),x=>parseInt(x,16)).buffer):digest(algorithm,data);
    };
  },{matches:[
    ...(process.env.SDS_OREGON_CITY_SOURCE_DIR?[]:[
      ...oregonCityArchive.members.map(m=>({bytes:m.bytes,hash:m.sha256})),
      ...oregonCitySheets.map(sheet=>({bytes:sheet.sheetBytes,hash:sheet.sheetHash}))
    ]),
    {bytes:seattleUnderlays.records[0].memberBytes,hash:seattleUnderlays.records[0].memberSha256},
    {bytes:accwpGi6b.bytes,hash:accwpGi6b.sha256},
    {bytes:wsdotG25Dwg.bytes,hash:wsdotG25Dwg.sha256},
    {bytes:wsdotM201004Dwg.bytes,hash:wsdotM201004Dwg.sha256},
    {bytes:wsdotK801002Dwg.bytes,hash:wsdotK801002Dwg.sha256},
    {bytes:beaverton2086.cad.bytes,hash:beaverton2086.cad.sha256},
    {bytes:washingtonCounty6111.cad.bytes,hash:washingtonCounty6111.cad.sha256}
  ]});
  page.setDefaultTimeout(8000);
  const base='https://sds.test';
  const errors=[],external=[];
  let failOnce=true,seattleUnderlayBody=seattleUnderlayData;
  let portlandSeriesBody=portlandSeriesData;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base){external.push(u.href);return r.abort();}
    if(u.pathname==='/guides/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html class="library"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style><link rel="stylesheet" href="/js/library.css"><main id="west-sources"></main><script src="/js/west.js"></script></html>'});
    if(u.pathname==='/js/west-index.json'){
      if(failOnce){failOnce=false;return r.fulfill({status:503});}
      return r.fulfill({contentType:'application/json',body:data});
    }
    if(u.pathname==='/js/west-portland-sw302.json')return r.fulfill({contentType:'application/json',body:portlandSW302Data});
    if(u.pathname==='/js/west-portland-sw304.json')return r.fulfill({contentType:'application/json',body:portlandSW304Data});
    if(u.pathname==='/js/west-portland-sw300-series.json')return r.fulfill({contentType:'application/json',body:portlandSeriesBody});
    if(u.pathname==='/js/west-portland-sw305.json')return r.fulfill({contentType:'application/json',body:portlandSW305Data});
    if(u.pathname==='/js/west-wsdot-m201004.json')return r.fulfill({contentType:'application/json',body:wsdotM201004Data});
    if(u.pathname==='/js/west-wsdot-k801002.json')return r.fulfill({contentType:'application/json',body:wsdotK801002Data});
    if(u.pathname==='/js/west-beaverton-2086.json')return r.fulfill({contentType:'application/json',body:beaverton2086Data});
    const beavertonSign=beavertonStreetSigns.find(row=>u.pathname==='/js/west-beaverton-'+row.code+'.json');
    if(beavertonSign)return r.fulfill({json:beavertonSign});
    if(u.pathname==='/js/west-washington-county-6111.json')return r.fulfill({contentType:'application/json',body:washingtonCounty6111Data});
    if(u.pathname==='/js/west-washington-county-6801.json')return r.fulfill({contentType:'application/json',body:washingtonCounty6801Data});
    if(u.pathname==='/js/west-pierce-pcg11.json')return r.fulfill({contentType:'application/json',body:piercePCG11Data});
    if(u.pathname==='/js/west-pierce-pcg12.json')return r.fulfill({contentType:'application/json',body:piercePCG12Data});
    if(u.pathname==='/js/west-oregon-city.json')return r.fulfill({contentType:'application/json',body:oregonCityData});
    if(u.pathname==='/js/west-sbmwd-w63.json')return r.fulfill({contentType:'application/json',body:sbmwdW63Data});
    if(u.pathname==='/js/west-dublin-cd805.json')return r.fulfill({contentType:'application/json',body:dublinCD805Data});
    if(u.pathname==='/js/west-medford-cd972.json')return r.fulfill({contentType:'application/json',body:medfordCD972Data});
    if(u.pathname==='/js/west-lidi-curb-120.json')return r.fulfill({contentType:'application/json',body:lidi120Data});
    if(u.pathname==='/js/west-sherwood-s3.json')return r.fulfill({contentType:'application/json',body:sherwoodS3Data});
    if(u.pathname==='/js/west-oakland-gi-8.json')return r.fulfill({contentType:'application/json',body:oaklandGI8Data});
    if(u.pathname==='/js/west-pierce-pcg13-15.json')return r.fulfill({contentType:'application/json',body:pierceStreetNameData});
    if(u.pathname==='/js/west-pierce-section-g-supports.json')return r.fulfill({contentType:'application/json',body:pierceSupportData});
    if(u.pathname==='/js/west-oak-lodge.json')return r.fulfill({contentType:'application/json',body:oakData});
    if(u.pathname==='/js/west-sfpuc-rwh.json')return r.fulfill({contentType:'application/json',body:sfpucData});
    if(u.pathname==='/js/west-seattle-underlays.json')return r.fulfill({contentType:'application/json',body:seattleUnderlayBody});
    if(u.pathname==='/js/west-seattle-400-2023.json')return r.fulfill({contentType:'application/json',body:seattle400Data});
    if(u.pathname==='/js/west-seattle-500-2023.json')return r.fulfill({contentType:'application/json',body:seattle500Data});
    if(u.pathname==='/js/west-seattle-600-2023.json')return r.fulfill({contentType:'application/json',body:seattle600Data});
    if(u.pathname==='/js/west-seattle-700-2023.json')return r.fulfill({contentType:'application/json',body:seattle700Data});
    if(u.pathname==='/js/west-inspect.js'||u.pathname.startsWith('/cad-codec/'))return r.fulfill({path:resolve(dir,'..',u.pathname.slice(1))});
    if(u.pathname==='/js/west.js'||u.pathname==='/js/library.css')return r.fulfill({path:resolve(dir,u.pathname.slice(4))});
    return r.abort();
  });
  const card=page.locator('.wc-results article'),search=page.locator('.wc-filters input[type=search]');
  const state=page.locator('#wc-state'),agency=page.locator('#wc-agency'),type=page.locator('#wc-type');
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const params=()=>new URL(page.url()).searchParams;
  const count=async n=>{
    const message=await page.locator('[role=status]').innerText();
    assert.ok(message.startsWith(n ? n.toLocaleString('en-US')+' ' : 'No matches'),message+' expected '+n);
    assert.equal(await card.count(),Math.min(n,40));
  };
  const fit=async width=>{
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('input,select,button:not([hidden])')].every(x=>x.getBoundingClientRect().right<=innerWidth+1)),
      'horizontal overflow at '+width);
  };
  const assertSeattleDependency=async scope=>{
    const dependency=scope.locator('.wc-dependencies');
    assert.equal(await dependency.count(),1);
    assert.equal(await dependency.locator(':scope > summary').innerText(),'3 external PDF underlays · payload unavailable');
    await dependency.locator(':scope > summary').click();
    const text=await dependency.innerText();
    for(const basename of seattleUnderlays.records[0].pdfUnderlays.map(u=>u.basename))assert.ok(text.includes(basename));
    assert.ok(text.includes('C-DETL-NPLT · nonplot · frozen layer · underlay on · not displayed in source · payload unavailable'));
    assert.ok(text.includes('l · nonplot · layer on · underlay on · displayed in source · payload unavailable'));
    assert.ok(text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
    assert.ok(text.includes('PDF payloads are absent')&&text.includes('SP740 repeats the same 730-named definitions'));
    assert.ok(!text.includes('P:\\'),'legacy embedded path rendered');
  };
  await page.goto(base+'/guides/?west=1');
  await click('Retry index');
  await card.first().waitFor();
  await count(rows.length);
  portlandSeriesBody=JSON.stringify([...portlandSeries,portlandSW304]);await page.reload();
  await page.getByRole('button',{name:'Retry index',exact:true}).waitFor();
  assert.equal(await card.count(),0);
  portlandSeriesBody=portlandSeriesData;await click('Retry index');await card.first().waitFor();await count(rows.length);
  const invalidArchive=JSON.parse(seattleUnderlayData);invalidArchive.archive.sha256='0'.repeat(64);
  seattleUnderlayBody=JSON.stringify(invalidArchive);await page.reload();
  await page.getByRole('button',{name:'Retry index',exact:true}).waitFor();
  assert.ok((await page.locator('[role=status]').innerText()).startsWith('Index unavailable.'));
  assert.equal(await card.count(),0);
  seattleUnderlayBody=seattleUnderlayData;await click('Retry index');await card.first().waitFor();await count(rows.length);
  const invalidMember=JSON.parse(seattleUnderlayData);invalidMember.records[0].memberSha256='0'.repeat(64);
  seattleUnderlayBody=JSON.stringify(invalidMember);await page.reload();
  await page.getByRole('button',{name:'Retry index',exact:true}).waitFor();
  assert.ok((await page.locator('[role=status]').innerText()).startsWith('Index unavailable.'));
  assert.equal(await card.count(),0);
  seattleUnderlayBody=seattleUnderlayData;await click('Retry index');await card.first().waitFor();await count(rows.length);
  await click('Show more');
  assert.equal(await card.count(),80);
  assert.ok(await card.nth(40).evaluate(x=>x.contains(document.activeElement)));
  await fit(1440);
  for(const [label,id,subset] of [
    ['San Francisco','sf',r=>r.region==='sf'||r.agency==='San Francisco Public Utilities Commission'],['Seattle','sea',r=>r.region==='sea'],
    ['Bay Area','bay',r=>['bay','sf'].includes(r.region)],['Oregon','OR',r=>r.state==='OR'],
    ['Washington','WA',r=>r.state==='WA']]){
    await click(label);
    await count(rows.filter(subset).length);
    assert.equal(params().get('place'),id);
    assert.equal(await page.getByRole('button',{name:label,exact:true}).getAttribute('aria-pressed'),'true');
    await fit(360);
  }
  await click('Sign resources');
  assert.equal(params().get('place'),'signs');
  assert.ok(await card.count()>0);
  await state.selectOption('WA');
  assert.equal(params().has('place'),false);
  await agency.selectOption('City of Seattle');
  await type.selectOption('Sign drawing');
  await search.fill('616');
  const target=rows.find(r=>r.agency==='City of Seattle'&&r.code==='616');
  assert.ok(target&&target.url.includes('#page='));
  assert.equal(await card.first().locator('.wc-download').count(),0);
  const earlier=card.first().locator('details.wc-archive');
  await earlier.locator('summary').click();
  assert.ok((await earlier.getByText('2023 sheet · 616').getAttribute('href')).endsWith('2023-Standard-Plans.pdf#page=279'));
  assert.ok((await earlier.getByText('2023 DWG ZIP').getAttribute('href')).endsWith('/600-Series.zip'));
  await fit(320);
  const first=card.first().locator('a').first();
  assert.equal(await first.getAttribute('href'),target.url);
  assert.equal(await card.first().getByText('Agency index').getAttribute('href'),target.sourceUrl);
  assert.ok(await card.first().locator('a').evaluateAll(as=>as.every(a=>a.target==='_blank'&&a.relList.contains('noopener')&&a.relList.contains('noreferrer'))));
  assert.deepEqual(Object.fromEntries(params()),{west:'1',q:'616',state:'WA',agency:target.agency,kind:target.category});
  await page.reload();
  await card.first().waitFor();
  assert.deepEqual(await Promise.all([state,agency,type,search].map(c=>c.inputValue())),['WA',target.agency,target.category,'616']);
  assert.equal(await first.getAttribute('href'),target.url);
  await fit(320);
  await click('Reset');
  assert.equal(params().toString(),'west=1');
  await count(rows.length);
  await search.fill('zzzNoSuchStandard890');
  await count(0);
  assert.ok(await page.locator('.wc-more').isHidden());
  await click('Bay Area');
  await agency.selectOption('San José');
  const jose=rows.filter(r=>r.agency==='San José'&&['bay','sf'].includes(r.region));
  assert.ok(jose.length>0);
  for(const q of ['San José','San Jose','SAN JOSE']){
    await search.fill(q);
    await count(jose.length);
    assert.equal(params().get('agency'),'San José');
    assert.equal(params().get('q'),q);
  }
  await search.fill('San José R1');
  assert.ok((await first.innerText()).startsWith('R-1 '));
  await page.reload();
  await card.first().waitFor();
  assert.equal(await agency.inputValue(),'San José');
  assert.equal(await search.inputValue(),'San José R1');
  await click('Reset');
  await click('Bay Area');await agency.selectOption('Stanford University');await count(1);
  await search.fill('CS-316');await count(1);
  const stanfordCard=card.first(),stanfordPanel=stanfordCard.locator('.wc-cad-qa');
  assert.equal(await stanfordCard.locator('a').first().getAttribute('href'),stanford.pdf);
  assert.equal(await stanfordCard.locator('a.wc-download').getAttribute('href'),stanford.cad.url);
  assert.equal(await stanfordPanel.locator(':scope > summary').innerText(),'Stored DWG inspection · 141 model records');
  await stanfordPanel.locator(':scope > summary').click();
  const stanfordText=await stanfordCard.innerText();
  assert.ok(stanfordText.includes('DWG header · Unitless · Establish scale before insertion.'));
  assert.ok(stanfordText.includes('Embedded preview · NOT OBSERVED'));
  assert.ok(stanfordText.includes('Headless inspection · PASS_NON_NATIVE · LibreDWG through fp-cad-convert'));
  assert.ok(stanfordText.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(stanfordText.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  assert.ok(stanfordText.includes('Working DXF withheld.')&&stanfordText.includes('322 import fixes'));
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await click('DWG files');
  await count(rows.filter(r=>r.cad?.format==='DWG').length);
  const units=page.locator('#wc-units');
  const dwgs=rows.filter(r=>r.cad?.format==='DWG');
  const risks=dwgs.filter(r=>[0,1].includes(r.cad.insunits));
  const unchecked=dwgs.filter(r=>![0,1,2].includes(r.cad.insunits));
  const reviewButton=page.getByRole('button',{name:/^Export DWG list/});
  const download=async (button,filename)=>{
    const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
    assert.equal(file.suggestedFilename(),filename);
    return readFileSync(await file.path(),'utf8');
  };
  const reviewFile='SDS-DWG-unit-review.csv';
  const signs=dwgs.filter(r=>r.cad.sds);
  assert.ok(signs.length>=408&&signs.every(r=>r.cad.insunits===1&&r.cad.version==='AC1015'));
  await click('Sign resources');
  await agency.selectOption('Caltrans');await units.selectOption('inches');
  const imported=signs.filter(r=>r.agency==='Caltrans');
  await count(imported.length);
  const signList=await download(reviewButton,reviewFile);
  assert.equal(signList.split('\r\n').length,imported.length+1);
  assert.ok(signList.split('\r\n')[0].includes('"Container format","Native formats"'));
  for(const r of imported){
    const line=signList.split('\r\n').find(x=>x.includes(r.cad.sha256));
    assert.ok(line&&line.includes(new URL(r.cad.url,base).href)&&line.includes(r.url)&&
      line.includes('"DWG","DWG","SDS"')&&line.includes('"1","Inches"'));
  }
  await units.selectOption('unchecked');await count(0);
  await click('Reset');await click('DWG files');
  for(const [value,expected] of [['unitless',0],['inches',1],['feet',2]]){
    await units.selectOption(value);
    const eligible=dwgs.filter(r=>r.cad.insunits===expected);
    await count(eligible.length);
    assert.equal(params().get('units'),value);
    assert.deepEqual(await card.locator('.wc-download').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),
      eligible.slice(0,40).map(r=>r.cad.url));
    await fit(320);
  }
  const offsets=dwgs.filter(r=>r.cad.insbase?.some(x=>Math.abs(x)>1e-9));
  assert.ok(offsets.length>=107&&offsets.some(r=>r.cad.insunits===0));
  assert.ok(!offsets.some(r=>r.agency==='City of Beaverton'&&r.code==='1300'));
  await units.selectOption('offset');await count(offsets.length);
  await page.reload();await card.first().waitFor();await count(offsets.length);
  assert.equal(await units.inputValue(),'offset');
  const offsetCSV=await download(reviewButton,reviewFile);
  assert.equal(offsetCSV.split('\r\n').length,offsets.length+1);
  for(const {cad:c} of offsets){
    const line=offsetCSV.split('\r\n').find(s=>s.includes(c.sha256));
    const review='"'+String(c.exportHold||c.hatchNote||'').replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    assert.ok(line.endsWith(',"'+c.insbase.join('","')+'","Off origin","","","",'+review));
  }
  assert.equal(await card.locator('.wc-base').count(),40);
  await agency.selectOption('King County');
  await count(offsets.filter(r=>r.agency==='King County').length);
  await search.fill('3-005');await count(1);
  assert.ok((await card.locator('.wc-base').innerText()).includes('12.6019'));
  await fit(320);
  await card.getByRole('button',{name:'Save',exact:true}).click();
  await click('Saved (1)');await count(1);
  assert.ok((await download(page.getByRole('button',{name:'Export all saved'}),'SDS-agency-drawings.csv')).includes('"Off origin","","","",""'));
  await card.getByRole('button',{name:/Saved/}).click();
  await click('Reset');await click('DWG files');
  await units.selectOption('unchecked');await count(unchecked.length);
  assert.ok((await card.first().innerText()).includes('DWG units unchecked'));
  const checkCSV=await download(reviewButton,reviewFile);
  assert.ok(checkCSV.includes('"","Unchecked","DWG units unchecked'));
  assert.deepEqual(checkCSV.split('\r\n').slice(1).map(line=>line.match(/,"([a-f0-9]{64})",/)[1]),
    unchecked.map(r=>r.cad.sha256));
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await units.selectOption('caution');await count(risks.length);
  await page.reload();await card.first().waitFor();
  assert.equal(await units.inputValue(),'caution');
  const riskCSV=await download(reviewButton,reviewFile);
  assert.equal(riskCSV.split('\r\n').length,risks.length+1);
  for(const r of risks){
    const line=riskCSV.split('\r\n').find(s=>s.includes(r.cad.sha256));
    assert.ok(line&&line.includes(r.pdf||r.url)&&line.includes(r.cad.url));
    assert.ok(line.includes(r.cad.insunits===0?'"0","Unitless"':'"1","Inches"'));
  }
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await click('Washington');
  await count(risks.filter(r=>r.state==='WA').length);
  if(!risks.some(r=>r.state==='WA'))assert.ok(await reviewButton.isDisabled());
  await click('CAD archives');
  assert.ok(await units.isHidden());assert.ok(!params().has('units'));
  await click('Reset');await click('DGN files');
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await click('Saved (3)');await count(3);
  await units.selectOption('caution');await count(1);
  const oneDWG=await download(reviewButton,reviewFile);
  assert.ok(oneDWG.includes(risks[0].cad.sha256)&&!oneDWG.includes(unchecked[0].cad.sha256));
  const allSaved=await download(page.getByRole('button',{name:'Export all saved'}),'SDS-agency-drawings.csv');
  assert.ok(allSaved.includes(risks[0].cad.sha256)&&allSaved.includes(unchecked[0].cad.sha256)&&allSaved.includes('"DGN"'));
  await units.selectOption('');await count(3);
  for(let i=0;i<3;i++)await card.first().getByRole('button',{name:/Saved/}).click();
  await count(0);await click('Reset');
  await page.goto(base+'/guides/?west=1&files=dwg&units=bogus');
  await card.first().waitFor();await count(dwgs.length);assert.ok(!params().has('units'));
  console.log('PASS DWG header filters,',risks.length,'cautions,',unchecked.length,'unchecked, paginated CSV, mixed saved formats and URL recovery');
  for(const a of ['Campbell','King County','City of Beaverton','Portland Bureau of Environmental Services']){
    await agency.selectOption(a);
    await count(rows.filter(r=>r.agency===a&&r.cad?.format==='DWG').length);
    await fit(360);
  }
  for(const [label,unit] of [['Unitless',0],['Inches',1],['Feet',2]]){
    const available=rows.filter(r=>r.cad?.insunits===unit);
    assert.ok(available.length);
    const r=available[0];
    await agency.selectOption(r.agency);
    await search.fill(r.code+' '+label);
    const match=card.filter({has:page.locator('a.wc-download[href="'+r.cad.url+'"]')});
    await match.waitFor();
    assert.ok((await match.locator('.wc-units:not(.wc-base)').innerText()).includes(label));
    assert.equal(await match.locator('.wc-caution:not(.wc-base)').count(),unit===2?0:1);
    await fit(320);
  }
  await search.fill('');
  await agency.selectOption('King County');
  await search.fill('2-001');
  const checked=rows.find(r=>r.agency==='King County'&&r.code==='2-001');
  assert.equal(await card.first().locator('a.wc-download').getAttribute('href'),checked.cad.url);
  assert.equal(await card.first().locator('a').first().getAttribute('href'),checked.pdf);
  await card.first().locator('summary').click();
  const picker=card.first().locator('input[type=file]');
  await picker.setInputFiles({name:'wrong.dwg',mimeType:'application/octet-stream',buffer:Buffer.from('AC1027')});
  await card.first().getByText(/Different file/).waitFor();
  if(process.env.SDS_DWG_SAMPLE){
    await picker.setInputFiles(process.env.SDS_DWG_SAMPLE);
    await card.first().getByText(/Exact match/).waitFor();
    await card.first().getByRole('button',{name:'Inspect DWG'}).click();
    await page.locator('dialog.wc-inspector').getByRole('button',{name:'Close'}).click();
    await page.locator('dialog.wc-inspector').waitFor({state:'detached'});
  }
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await page.reload();await card.first().waitFor();await click('Saved (1)');await count(1);
  const downloaded=page.waitForEvent('download');await click('Export all saved');
  const csv=readFileSync(await (await downloaded).path(),'utf8');
  assert.ok(csv.includes(checked.cad.sha256)&&csv.includes(checked.pdf)&&csv.includes(checked.cad.url));
  await card.first().getByRole('button',{name:/Saved/}).click();await count(0);
  await click('Reset');
  const bellevue=rows.filter(r=>r.agency==='City of Bellevue');
  assert.equal(bellevue.length,149);
  assert.equal(bellevue.filter(r=>r.category==='Sign drawing').length,7);
  for(const r of bellevue){
    assert.ok(!['SL-121-1','BR-160-1','CW-110-1','SG-160-1'].includes(r.code));
    assert.ok(r.pdf===r.url&&r.sourceUrl&&r.sheetHash&&r.cad.format==='DWG');
  }
  await agency.selectOption('City of Bellevue');await count(bellevue.length);
  await click('DWG files');await units.selectOption('caution');await count(8);
  await units.selectOption('');await type.selectOption('Sign drawing');await count(7);
  await search.fill('SG-130-1');await count(1);
  await fit(390);
  await click('Reset');
  const oak=rows.filter(r=>r.agency==='Oak Lodge Water Services');
  assert.deepEqual(oak.map(r=>r.code),['200','202','204','206','207','208','209','210']);
  assert.equal(oak.filter(r=>r.category==='Catalog').length,1);
  assert.equal(oak.filter(r=>r.category==='Standard plan').length,7);
  assert.equal(new Set(oak.flatMap(r=>[r.pdf,r.cad.url])).size,16);
  assert.ok(oak.every((r,i)=>r.set.id==='oak-lodge-stormwater'&&r.set.position===i+1&&r.set.total===8&&
    r.cad.format==='DWG'&&r.cad.version==='AC1032'&&r.sheetHash&&r.sheetBytes));
  assert.equal(oak.find(r=>r.code==='208').edition,'September 30, 2025');
  await click('Oregon');await agency.selectOption('Oak Lodge Water Services');await count(8);
  await click('DWG files');await count(8);await search.fill('208');await count(1);
  assert.ok((await card.first().innerText()).includes('embedded Excel object'));
  const oakSet=card.first().locator('.wc-sheets');
  assert.equal(await oakSet.locator('summary').innerText(),'Drawing 6 of 8 · Oak Lodge stormwater set · View set');
  await oakSet.locator('summary').click();
  assert.equal(await oakSet.locator('div').count(),8);
  assert.ok((await oakSet.innerText()).includes('combined PDF has an older drawing 208'));
  assert.deepEqual(await oakSet.locator('b').allTextContents(),['200','202','204','206','207','208 · current','209','210']);
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  const rvss=rows.filter(r=>r.agency==='Rogue Valley Sewer Services');
  assert.equal(rvss.length,14);
  assert.equal(new Set(rvss.flatMap(r=>[r.pdf,r.cad.url])).size,28);
  assert.ok(rvss.every((r,i)=>r.set.id==='rvss-appendix-f-bmp'&&r.set.position===i+1&&r.set.total===14&&
    r.cad.format==='DWG'&&r.cad.version==='AC1032'&&r.cad.insunits===2&&r.sheetHash&&r.sheetBytes));
  assert.equal(rvss.filter(r=>r.cad.insbase.some(x=>Math.abs(x)>1e-9)).length,13);
  await click('Oregon');await agency.selectOption('Rogue Valley Sewer Services');await count(14);
  await click('DWG files');await count(14);await units.selectOption('offset');await count(13);
  await units.selectOption('');await search.fill('BMP 4.4.1.a');await count(1);
  const rvssSet=card.first().locator('.wc-sheets');
  assert.equal(await rvssSet.locator('summary').innerText(),'Drawing 1 of 14 · RVSS Appendix F BMP set · View set');
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await click('Oregon');await agency.selectOption('City of Beaverton');await count(297);
  await search.fill('4070');await count(1);
  const beaverton4070Card=card.first(),beaverton4070Panel=beaverton4070Card.locator('.wc-cad-qa');
  const beaverton4070Summary=beaverton4070Panel.locator(':scope > summary');
  assert.equal(await beaverton4070Summary.innerText(),'Stored DWG inspection · 592 entity records');
  await beaverton4070Summary.click();
  const beaverton4070Text=await beaverton4070Panel.innerText();
  assert.ok(beaverton4070Text.includes('Embedded preview · NOT OBSERVED'));
  assert.ok(beaverton4070Text.includes('Headless inspection · PASS_NON_NATIVE · SDS pinned LibreDWG browser WASM'));
  assert.ok(beaverton4070Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  assert.ok(beaverton4070Text.includes('Layers · 0 · DET-DIM · DET-OBJ · DET-TEXT · Defpoints'));
  assert.ok((await beaverton4070Card.innerText()).includes('Browser preview/export and native AutoCAD insertion'));
  await fit(320);await fit(390);await fit(1440);
  await search.fill('2085');await count(1);
  const beaverton2085Card=card.first(),beaverton2085Panel=beaverton2085Card.locator('.wc-cad-qa');
  assert.equal(await beaverton2085Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 419 model records');
  await beaverton2085Panel.locator(':scope > summary').click();
  const beaverton2085Text=await beaverton2085Card.innerText();
  assert.ok(beaverton2085Text.includes('Embedded preview · 256 × 118 PNG · 1,616 bytes · nonblank'));
  assert.ok(beaverton2085Text.includes('Paper layouts · ASPHALTIC CONCRETE SPEED HUMP · VIEWPORT 2'));
  assert.ok(beaverton2085Text.includes('Headless inspection · PASS_NON_NATIVE · SDS pinned LibreDWG browser WASM'));
  assert.ok(beaverton2085Text.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(beaverton2085Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  assert.ok(beaverton2085Text.includes('Layers · 0 · DET-DIM · DET-HATCH · DEFPOINTS · DET-TEXT · DET-OBJECT · DET-TBLOCK · DET-OBJ'));
  assert.ok((await beaverton2085Card.locator('code').allTextContents()).includes(beaverton2085.sheetHash));
  assert.ok((await beaverton2085Card.locator('code').allTextContents()).includes(beaverton2085.cad.sha256));
  await agency.selectOption('Portland Bureau of Environmental Services');await search.fill('SW-302');await count(1);
  const portlandSW302Card=card.first();
  assert.equal(await portlandSW302Card.locator('a').first().getAttribute('href'),portlandSW302.pdf);
  assert.equal(await portlandSW302Card.locator('a.wc-download').getAttribute('href'),portlandSW302.cad.url);
  assert.ok((await portlandSW302Card.locator('.wc-context').innerText()).includes('30 raw model units'));
  const portlandSW302Hold=portlandSW302Card.locator('.wc-reference-hold');
  await portlandSW302Hold.locator(':scope > summary').click();
  assert.match(await portlandSW302Hold.innerText(),/SW-302 standalone link serves SW-301/);
  assert.equal(await portlandSW302Hold.getByRole('link',{name:'Issued SW-302 · Parent page 4'}).getAttribute('href'),portlandSW302.pdf);
  assert.equal(await portlandSW302Card.locator('a[href="'+portlandSW302QA.sheetContext.rejectedStandalone.url+'"]').count(),0);
  const portlandSW302Panel=portlandSW302Card.locator('.wc-cad-qa');
  assert.equal(await portlandSW302Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 532 model records');
  await portlandSW302Panel.locator(':scope > summary').click();
  const portlandSW302Text=await portlandSW302Panel.innerText();
  assert.ok(portlandSW302Text.includes('Working DXF and full plot withheld.'));
  assert.ok(portlandSW302Text.includes('Embedded preview · 256 × 124 PNG · 2,522 bytes · nonblank · NAVIGATION_ONLY'));
  assert.ok(portlandSW302Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN'));
  await fit(390);await fit(1440);
  await search.fill('SW-300');await count(1);
  const sw300=portlandSeries.find(r=>r.code==='SW-300'),sw300Card=card.first();
  assert.equal(await sw300Card.getByRole('link',{name:'2025 Green Street Typical Details · page 2 of 26',exact:true}).getAttribute('href'),sw300.sourceLinks[0].url);
  await sw300Card.getByText('Stored DWG inspection · 387 model records',{exact:true}).click();
  await sw300Card.getByText(/Working DXF and full plot withheld/).waitFor();
  await sw300Card.getByText(/Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN/).waitFor();
  await search.fill('SW-304');await count(1);
  const sw304Card=card.first(),sw304QA=sw304Card.locator('.wc-cad-qa');
  assert.equal(await sw304Card.locator('a').first().getAttribute('href'),portlandSW304.pdf);
  assert.equal(await sw304Card.locator('a.wc-download').getAttribute('href'),portlandSW304.cad.url);
  assert.equal(await sw304Card.getByRole('link',{name:'2025 Green Street Typical Details · page 6 of 26',exact:true}).getAttribute('href'),portlandSW304.sourceLinks[0].url);
  await sw304Card.getByText(/Both 4 ft minimum width callouts correspond to 48 raw units/).waitFor();
  await sw304Card.getByText('2 cited drawings',{exact:true}).click();
  const sw304Dependencies=sw304Card.locator('.wc-sheet-dependencies');
  assert.equal(await sw304Dependencies.getByRole('link',{name:'Official DWG',exact:true}).count(),2);
  assert.deepEqual((await sw304Dependencies.locator('b').allTextContents()).map(label=>label.split(' · ')[0]),['SW-309','SW-313']);
  await sw304QA.getByText('Stored DWG inspection · 271 model records',{exact:true}).click();
  await sw304QA.getByText(/Working DXF and full plot withheld/).waitFor();
  await sw304QA.getByText(/718 fixes · unpublished \/ withheld/).waitFor();
  await sw304QA.getByText(/Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN/).waitFor();
  await fit(390);await fit(1440);
  await search.fill('SW-305');await count(1);
  const portlandSW305Card=card.first(),portlandSW305Panel=portlandSW305Card.locator('.wc-cad-qa');
  assert.equal(await portlandSW305Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 215 model records');
  await portlandSW305Panel.locator(':scope > summary').click();
  const portlandSW305Text=await portlandSW305Card.innerText();
  assert.ok(portlandSW305Text.includes('Working DXF withheld.'));
  assert.ok(portlandSW305Text.includes('Embedded preview · OBSERVED · nonblank 256 × 124 PNG'));
  assert.ok(portlandSW305Text.includes('Paper layouts · SW-305 · VIEWPORT 3'));
  assert.ok(portlandSW305Text.includes('Headless inspection · PASS_NON_NATIVE · LibreDWG through fp-cad-convert · 214 worker layers'));
  assert.ok(portlandSW305Text.includes('Independent reader · libdxfrw · FAIL'));
  assert.ok(portlandSW305Text.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(portlandSW305Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  assert.ok(portlandSW305Text.includes('plan, section A-A and SW-305 title block'));
  assert.ok((await portlandSW305Card.locator('code').allTextContents()).includes(portlandSW305.sheetHash));
  assert.ok((await portlandSW305Card.locator('code').allTextContents()).includes(portlandSW305.cad.sha256));
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await click('Washington');await click('CAD archives');await agency.selectOption('WSDOT');await count(371);
  assert.equal(params().get('files'),'zip');
  const mixedArchive=wsdotArchives.find(r=>r.code==='A-10.10-00');
  const dgnArchive=wsdotArchives.find(r=>r.code==='A-40.20-05');
  await click('DWG archives');await count(284);
  await search.fill('A-10.10-00');await count(1);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DWG + DGN ZIP ↗');
  assert.equal(await card.first().locator('.wc-archive summary').innerText(),'1 indexed DWGs in ZIP · Find a sheet');
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await search.fill('A-40.20-05');await count(0);
  await click('DGN archives');await count(1);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DGN ZIP ↗');
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await search.fill('');await count(371);
  await search.fill('A-10.10-00');await count(1);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DWG + DGN ZIP ↗');
  await search.fill('G-25.10-05');await count(1);
  const wsdotG25Card=card.first(),wsdotG25Box=wsdotG25Card.locator('details.wc-archive').first();
  assert.equal(await wsdotG25Card.locator('a').first().getAttribute('href'),wsdotG25.pdf);
  assert.equal(await wsdotG25Card.locator('a.wc-download').getAttribute('href'),wsdotG25.cad.url);
  assert.equal(await wsdotG25Card.locator('a.wc-download').innerText(),'DWG + DGN ZIP ↗');
  assert.ok((await wsdotG25Card.locator(':scope > div').first().locator('.wc-context').innerText()).includes('DGN is a separate native source'));
  await wsdotG25Box.locator(':scope > summary').click();
  await wsdotG25Box.locator('input').fill('G-25.10-05');
  assert.equal(await wsdotG25Box.locator('div>a').getAttribute('href'),wsdotG25.pdf+'#page=1');
  assert.ok((await wsdotG25Box.innerText()).includes('g25.10-05_e.dwg'));
  assert.ok(!(await wsdotG25Box.innerText()).includes('g25.10-05_e.dgn'));
  const wsdotG25Separate=wsdotG25Card.locator('.wc-separate-cad');
  assert.equal(await wsdotG25Separate.locator(':scope > summary').innerText(),'1 separate native file · DGN');
  await wsdotG25Separate.locator(':scope > summary').click();
  const wsdotG25SeparateText=await wsdotG25Separate.innerText();
  assert.ok(wsdotG25SeparateText.includes('g25.10-05_e.dgn'));
  assert.ok(wsdotG25SeparateText.includes('DGN · 118,272 bytes'));
  assert.ok(wsdotG25SeparateText.includes('53303f14d1c172e96347e87f875bf0f4828a7f5c59a18a3fb017923bb502e9db'));
  assert.ok(wsdotG25SeparateText.includes('not counted as DWG coverage'));
  const wsdotG25Panel=wsdotG25Box.locator('.wc-cad-qa');
  assert.equal(await wsdotG25Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 1763 model records');
  await wsdotG25Panel.locator(':scope > summary').click();
  const wsdotG25Text=await wsdotG25Panel.innerText();
  assert.ok(wsdotG25Text.includes('Embedded preview · NOT OBSERVED'));
  assert.ok(wsdotG25Text.includes('Sheet context · sheet 1 of 1 · model space · published approval/title block not present · paired PDF required'));
  assert.ok(wsdotG25Text.includes('Headless inspection · PASS_NON_NATIVE · SDS pinned LibreDWG browser WASM · 15 worker layers'));
  assert.ok(wsdotG25Text.includes('Independent reader · ezdxf 1.4.5 · PASS · 16 layers · audit 0 errors / 0 fixes'));
  assert.ok(wsdotG25Text.includes('Working DXF · AC1027 · 651,210 bytes · audit 0 errors / 0 fixes'));
  assert.ok(wsdotG25Text.includes(wsdotG25QA.conversion.sha256));
  assert.ok(wsdotG25Text.includes('SDS browser · preview NOT OBSERVED · export PASS_NON_NATIVE · download match PASS'));
  assert.ok(wsdotG25Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN · open NOT RUN · layer/editability NOT RUN · repeat insertion after restart NOT RUN'));
  await search.fill('M-20.10-04');await count(1);
  const wsdotM201004Card=card.first(),wsdotM201004Box=wsdotM201004Card.locator('details.wc-archive').first();
  assert.equal(await wsdotM201004Card.locator('a').first().getAttribute('href'),wsdotM201004.pdf);
  assert.equal(await wsdotM201004Card.locator('a.wc-download').getAttribute('href'),wsdotM201004.cad.url);
  assert.equal(await wsdotM201004Card.locator('a.wc-download').innerText(),'DWG + DGN ZIP ↗');
  assert.ok((await wsdotM201004Card.innerText()).includes('four-page PDF'));
  await wsdotM201004Box.locator(':scope > summary').click();
  await wsdotM201004Box.locator('input').fill('M-20.10-04');
  assert.equal(await wsdotM201004Box.locator('div>a').getAttribute('href'),wsdotM201004.pdf+'#page=1');
  assert.ok((await wsdotM201004Box.innerText()).includes('four-sheet set'));
  assert.ok((await wsdotM201004Box.innerText()).includes('Working DXF withheld.'));
  const wsdotM201004Separate=wsdotM201004Card.locator('.wc-separate-cad');
  assert.equal(await wsdotM201004Separate.locator(':scope > summary').innerText(),'1 separate native file · DGN');
  await wsdotM201004Separate.locator(':scope > summary').click();
  const wsdotM201004SeparateText=await wsdotM201004Separate.innerText();
  assert.ok(wsdotM201004SeparateText.includes('m20.10-04_e.dgn'));
  assert.ok(wsdotM201004SeparateText.includes('DGN · 117,248 bytes'));
  assert.ok(wsdotM201004SeparateText.includes('not counted as DWG coverage'));
  const wsdotM201004Panel=wsdotM201004Box.locator('.wc-cad-qa');
  assert.equal(await wsdotM201004Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 1506 model records');
  await wsdotM201004Panel.locator(':scope > summary').click();
  const wsdotM201004Text=await wsdotM201004Panel.innerText();
  assert.ok(wsdotM201004Text.includes('Embedded preview · NOT OBSERVED'));
  assert.ok(wsdotM201004Text.includes('Sheet context · sheets 1–4 of 4 · model space · published approval/title block not present · paired PDF required'));
  assert.ok(wsdotM201004Text.includes('Headless inspection · PASS_NON_NATIVE · GNU LibreDWG through fp-cad-convert · 27 worker layers'));
  assert.ok(wsdotM201004Text.includes('Independent reader · libdxfrw through fp-cad-convert + ezdxf 1.4.5 audit · PASS_NON_NATIVE · 27 layers · audit 0 errors / 0 fixes'));
  assert.ok(wsdotM201004Text.includes('SDS browser · preview NOT OBSERVED · export WITHHELD · download match PASS'));
  assert.ok(wsdotM201004Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN · open NOT RUN · layer/editability NOT RUN · repeat insertion after restart NOT RUN'));
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await search.fill('K-80.10-02');await count(1);
  const wsdotK801002Card=card.first(),wsdotK801002Box=wsdotK801002Card.locator('details.wc-archive').first();
  assert.equal(await wsdotK801002Card.locator('a').first().getAttribute('href'),wsdotK801002.pdf);
  assert.equal(await wsdotK801002Card.locator('a.wc-download').getAttribute('href'),wsdotK801002.cad.url);
  assert.equal(await wsdotK801002Card.locator('a.wc-download').innerText(),'DWG + DGN ZIP ↗');
  assert.ok((await wsdotK801002Card.innerText()).includes('no regional or native-completion credit'));
  await wsdotK801002Box.locator(':scope > summary').click();
  const wsdotK801002Separate=wsdotK801002Card.locator('.wc-separate-cad');
  await wsdotK801002Separate.locator(':scope > summary').click();
  const wsdotK801002SeparateText=await wsdotK801002Separate.innerText();
  assert.ok(wsdotK801002SeparateText.includes('identity blocked'));
  assert.ok(wsdotK801002SeparateText.includes('DGN SHA-256 identity were NOT OBSERVED'));
  assert.equal(await wsdotK801002Separate.locator('code').count(),0);
  const wsdotK801002Panel=wsdotK801002Box.locator('.wc-cad-qa');
  assert.equal(await wsdotK801002Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 1843 model records');
  await wsdotK801002Panel.locator(':scope > summary').click();
  const wsdotK801002Text=await wsdotK801002Panel.innerText();
  assert.ok(wsdotK801002Text.includes('Working DXF withheld.'));
  assert.ok(wsdotK801002Text.includes('Paper layouts · Layout1 · no inventoried paper records'));
  assert.ok(wsdotK801002Text.includes('Independent reader · Audited non-native reader · PASS_NON_NATIVE · 15 layers · audit 0 errors / 0 fixes'));
  assert.ok(wsdotK801002Text.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(wsdotK801002Text.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN · save/reopen NOT RUN · round trip NOT RUN · open NOT RUN · layer/editability NOT RUN · repeat insertion after restart NOT RUN'));
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  const sanDiegoArchive=rows.find(r=>r.agency==='San Diego'&&r.code==='DS-3181D');
  await agency.selectOption('San Diego');await click('DWG archives');await search.fill('DS-3181D');await count(1);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DWG ZIP ↗');
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  const archiveCSV=await download(page.getByRole('button',{name:'Export all saved'}),'SDS-agency-drawings.csv');
  const archiveLines=archiveCSV.split('\r\n');
  assert.ok(archiveLines[0].includes('"Container format","Native formats"'));
  for(const [record,fields] of [[mixedArchive,'"ZIP","DWG + DGN","Agency"'],[dgnArchive,'"ZIP","DGN","Agency"'],[sanDiegoArchive,'"ZIP","DWG","Agency"']]){
    const line=archiveLines.find(value=>value.includes(record.cad.sha256));
    assert.ok(line?.includes(fields),record.agency+' '+record.code+' native-format CSV fields');
  }
  await page.evaluate(()=>localStorage.removeItem('sds-agency-set-v1'));
  await page.reload();await card.first().waitFor();
  assert.equal(await page.getByRole('button',{name:'Saved (0)',exact:true}).count(),1);
  await click('Reset');
  const archived=rows.filter(r=>r.agency==='City of Seattle'&&r.members?.length);
  const archiveSamples=new Map([
    ['400 Series',{search:'421',members:4}], ['500 Series',{search:'525',members:35}],
    ['600 Series',{search:'621b',members:16}], ['700 Series',{search:'712',members:28}]
  ]);
  assert.deepEqual(archived.map(r=>r.code).sort(),[...archiveSamples.keys()]);
  assert.equal(new Set(archived.flatMap(r=>r.members.map(m=>m.sha256))).size,83);
  assert.deepEqual(rows.flatMap(r=>r.members||[]).filter(m=>m.exportHold).map(m=>m.code).sort(),
    ['422a','422d','422e','525','620','710a','BC 1.6','BP 5.6','K-80.10-02','M-20.10-04','OC508','OC510','OC521','OC522','OC523','OC524','S-3']);
  for(const parent of archived){
    assert.equal(parent.category,'CAD archive');
    assert.equal(parent.cad.format,'ZIP');
    assert.ok(parent.pdf.includes('2023-Standard-Plans.pdf#page='));
    assert.ok(parent.cad.url.includes('2023SpecsPlans-CADdrawings/'));
    const {search:sample,members:expectedMembers}=archiveSamples.get(parent.code);
    assert.equal(parent.members.length,expectedMembers);
    await click('Seattle');await click('DWG archives');
    await search.fill(sample);
    await count(1);
    const box=card.locator('details.wc-archive').first();
    await box.locator(':scope > summary').click();
    const links=box.locator(':scope > div > div > a[href*="2023-Standard-Plans.pdf"]');
    await links.first().waitFor();
    assert.deepEqual(await links.evaluateAll(els=>els.map(a=>a.hash)),
      parent.members.map(m=>'#page='+m.page));
    const csv=await download(box.getByRole('button',{name:'Export member list'}),'SDS-archive-members.csv');
    for(const m of parent.members){
      const line=csv.split('\r\n').find(s=>s.includes(m.sha256));
      assert.ok(line.includes(parent.cad.sha256)&&line.includes('#page='+m.page)&&line.includes(m.date)&&line.includes('2023 Standard Plans'));
    }
    if(parent.code==='700 Series')assert.ok((await box.getByText('Revised sheet · July 2024').getAttribute('href')).endsWith('2023-Revised-Standard-Plans.pdf#page=18'));
    await box.locator('input').fill(sample);
    assert.equal(await links.count(),1);
    if(parent.code==='400 Series'){
      await box.locator('input').fill('422e');
      assert.equal(await links.getAttribute('href'),parent.pdf.replace('#page=183','#page=207'));
      assert.match(await box.innerText(),/invalid leader coordinates/);
    }
    if(parent.code==='500 Series'){
      assert.equal(await card.getByRole('link',{name:'City ZIP source'}).getAttribute('href'),parent.sourceLinks[1].url);
      assert.equal(await card.getByRole('link',{name:'DWG ZIP ↗'}).getAttribute('href'),parent.cad.url);
      const qa=box.locator('.wc-cad-qa');
      await qa.locator('summary').first().click();
      assert.match(await qa.innerText(),/Full plot · BLOCKED/);
      assert.match(await qa.innerText(),/insertion NOT RUN/);
      assert.equal(await qa.getByRole('link',{name:'SP 524',exact:true}).getAttribute('href'),parent.pdf.replace('#page=239','#page=250'));
    }
    await fit(320);await fit(390);await fit(1440);await click('Reset');
  }
  await click('Seattle');await agency.selectOption('City of Seattle');await search.fill('525');
  const current525=card.filter({hasText:'2026'}).filter({hasText:'Rectangular Rapid Flashing Beacon'});
  const earlier525=current525.locator('details.wc-archive');
  await earlier525.locator('summary').click();
  assert.equal(await earlier525.getByRole('link',{name:'2023 DWG ZIP'}).getAttribute('href'),seattle500.cad.url);
  await click('DWG files');await count(0);await click('Reset');
  for(const code of ['730','740']){
    await click('Seattle');await click('DWG archives');await search.fill(code);await count(1);
    const box=card.locator('details.wc-archive:not(.wc-dependencies)');await box.locator(':scope > summary').click();
    await box.locator('input').fill(code);
    await assertSeattleDependency(box);
    await fit(320);await fit(360);await fit(390);await fit(1440);await click('Reset');
  }

  const bundles=rows.filter(r=>r.region==='bay'&&r.members?.length);
  assert.equal(bundles.length,4);
  assert.equal(new Set(bundles.flatMap(r=>r.members.map(m=>m.sha256))).size,144);
  for(const parent of bundles){
    await click('Bay Area');await click('DWG archives');
    await agency.selectOption(parent.agency);await count(1);
    const box=card.locator('.wc-archive');
    await box.locator('summary').click();
    const listed=box.locator('div>a');
    await listed.first().waitFor();
    assert.deepEqual(await listed.evaluateAll(links=>links.map(a=>a.hash)),parent.members.map(m=>'#page='+m.page));
    const csv=await download(box.getByRole('button',{name:'Export member list'}),'SDS-archive-members.csv');
    assert.equal(csv.split('\r\n').length,parent.members.length+1);
    for(const m of parent.members){
      const line=csv.split('\r\n').find(s=>s.includes(m.sha256));
      assert.ok(line.includes(parent.cad.sha256)&&line.includes(m.member.join(' / '))&&line.includes('#page='+m.page));
    }
    const m=parent.members.at(-1);
    await box.locator('input').fill(m.code);
    assert.equal(await listed.count(),1);
    await fit(320);await fit(1440);
    await click('Reset');await search.fill(m.member.at(-1));
    assert.ok(await card.locator('.wc-archive').count());
    await click('DWG files');await count(0);await click('Reset');
  }
  await click('Bay Area');await click('DWG archives');await search.fill('GI-6B');await count(2);await agency.selectOption(accwp.agency);await count(1);
  const accwpBox=card.first().locator('.wc-archive');await accwpBox.locator(':scope > summary').click();
  await accwpBox.locator('input').fill('GI-6B');
  assert.equal(await accwpBox.locator('div>a').getAttribute('href'),accwp.pdf+'#page=10');
  assert.ok((await card.first().innerText()).includes('routes the GI 6.B CAD link to the GI-5 drawing'));
  await fit(320);await fit(1440);await click('Reset');
  console.log('PASS Bellevue pairs and exclusions, archived drawing paths, page links, search and CSV');
  await search.fill('Dublin GSI-2D');await count(1);
  const dublinCard=card.first(),dublinPanel=dublinCard.locator('.wc-cad-qa');
  assert.equal(await dublinCard.getByText('Design guide',{exact:true}).getAttribute('href'),'https://www.dublin.ca.gov/DocumentCenter/View/43756/City-of-Dublin-GSI-pg-1-5#page=3');
  assert.equal(await dublinCard.locator('a.wc-download').getAttribute('href'),dublinGsi2d.cad.url);
  assert.equal(await dublinPanel.count(),1);
  assert.equal(await dublinPanel.locator(':scope > summary').innerText(),'Stored DWG inspection · 913 model records');
  await dublinPanel.locator(':scope > summary').click();
  const dublinText=await dublinCard.innerText();
  assert.ok(dublinText.includes('metadata incorrectly names GSI-9'));
  assert.ok(dublinText.includes('Working DXF withheld.')&&dublinText.includes('17 multileaders'));
  assert.ok(dublinText.includes('Embedded preview · NOT OBSERVED'));
  assert.ok(dublinText.includes('Headless inspection · PASS_NON_NATIVE_WITH_LIMITS · LibreDWG through fp-cad-convert'));
  assert.ok(dublinText.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(dublinText.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · scale NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  assert.ok(dublinText.includes('Entity inventory · 12 types'));
  await fit(320);await fit(1440);await click('Reset');
  await search.fill('Dublin CD-805');await count(1);
  await click('DWG files');await count(1);
  const pothole=card.first(),potholeQA=pothole.locator('.wc-cad-qa');
  assert.equal(await pothole.locator('a').first().getAttribute('href'),dublinCD805.pdf);
  assert.equal(await pothole.getByText('Agency index',{exact:true}).getAttribute('href'),dublinCD805.sourceUrl);
  assert.equal(await pothole.locator('a.wc-download').getAttribute('href'),dublinCD805.cad.url);
  assert.match(await pothole.innerText(),/6 in\. diameter callout spans 20 model units/);
  assert.match(await pothole.innerText(),/separate CD-837 index entry/);
  await potholeQA.locator(':scope > summary').click();
  assert.match(await potholeQA.innerText(),/Working DXF and full plot withheld/);
  assert.match(await potholeQA.innerText(),/Native AutoCAD · insertion NOT RUN/);
  if(process.env.SDS_DUBLIN_CD805_SOURCE_DIR){
    const source=process.env.SDS_DUBLIN_CD805_SOURCE_DIR;
    const file=pothole.getByLabel('Verify CD-805 on this device');
    await pothole.locator('.wc-cad-qa + details > summary').click();
    await file.setInputFiles(resolve(source,'CD-837.pdf'));
    await pothole.getByText(/Different file or revision/).waitFor();
    assert.equal(await pothole.getByRole('button',{name:'Inspect DWG'}).count(),0);
    const original=resolve(source,'CD-805.dwg');
    await file.setInputFiles(original);
    await pothole.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
    assert.equal(await inspector.locator('a').first().getAttribute('href'),dublinCD805.pdf);
    assert.equal(await inspector.getByText('Working DXF',{exact:true}).count(),0);
    await inspector.locator('p.wc-unit-check').filter({hasText:dublinCD805.cad.exportHold}).waitFor();
    const [download]=await Promise.all([
      page.waitForEvent('download'),inspector.getByText('Original DWG',{exact:true}).click()
    ]);
    assert.deepEqual(readFileSync(await download.path()),readFileSync(original));
    await page.keyboard.press('Escape');
    await inspector.waitFor({state:'detached'});
  }
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await search.fill('Beaverton 2086');await count(1);
  const beaverton2086Card=card.first(),beaverton2086Panel=beaverton2086Card.locator('.wc-cad-qa');
  assert.equal(await beaverton2086Card.locator('a').first().getAttribute('href'),beaverton2086.pdf);
  assert.equal(await beaverton2086Card.locator('a.wc-download').getAttribute('href'),beaverton2086.cad.url);
  assert.equal(await beaverton2086Panel.locator(':scope > summary').innerText(),'Stored DWG inspection · 527 model records');
  await beaverton2086Panel.locator(':scope > summary').click();
  const beaverton2086Text=await beaverton2086Card.innerText();
  assert.ok(beaverton2086Text.includes('Embedded preview · 256 × 118 PNG · 1,433 bytes · nonblank · NAVIGATION_ONLY'));
  assert.ok(beaverton2086Text.includes('Independent reader · libdxfrw · FAIL · Conversion failed'));
  assert.ok(beaverton2086Text.includes('Inspection DXF · AC1032 · 699,752 bytes · audit 0 errors / 564 fixes · unpublished / withheld'));
  assert.ok(beaverton2086Text.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(beaverton2086Text.includes('repeat insertion after restart NOT RUN'));
  assert.ok(!beaverton2086Text.includes('Layers ·'));
  const beavertonDependencies=beaverton2086Card.locator('.wc-sheet-dependencies');
  assert.equal(await beavertonDependencies.locator(':scope > summary').innerText(),'2 cited drawings');
  await beavertonDependencies.locator(':scope > summary').click();
  const dependencyText=await beavertonDependencies.innerText();
  for(const text of ['2085 · Speed Table with Crosswalk','Speed-table details','2308 · Crosswalk Closure Barricade','Barrier details'])assert.ok(dependencyText.includes(text));
  assert.equal(await beavertonDependencies.getByText('Official PDF',{exact:true}).count(),2);
  assert.equal(await beavertonDependencies.getByText('Official DWG',{exact:true}).count(),2);
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await search.fill('Washington County 6111');await count(1);
  const washcoCard=card.first(),washcoPanel=washcoCard.locator('.wc-cad-qa');
  assert.equal(await washcoCard.locator('a').first().getAttribute('href'),washingtonCounty6111.pdf);
  assert.equal(await washcoCard.locator('a.wc-download').getAttribute('href'),washingtonCounty6111.cad.url);
  assert.equal(await washcoPanel.locator(':scope > summary').innerText(),'Stored DWG inspection · 57 model records');
  await washcoPanel.locator(':scope > summary').click();
  const hold=washcoCard.locator('.wc-reference-hold');
  assert.equal(await hold.locator(':scope > summary').innerText(),'COORDINATION REQUIRED · ODOT stencil reference changed after County issuance');
  await hold.locator(':scope > summary').click();
  const washcoText=await washcoCard.innerText();
  assert.ok(washcoText.includes('Working DXF withheld.')&&washcoText.includes('553 fixes')&&washcoText.includes('6,558 diagnostics'));
  assert.ok(washcoText.includes('Independent reader · libdxfrw · FAIL · Conversion failed'));
  assert.ok(washcoText.includes('Inspection DXF · AC1032 · 566,883 bytes · audit 0 errors / 553 fixes · unpublished / withheld'));
  assert.ok(washcoText.includes('SDS browser · preview NOT RUN · export NOT RUN · download match NOT RUN'));
  assert.ok(washcoText.includes('SDS does not silently substitute TM504'));
  assert.equal(await hold.getByText('Current ODOT traffic drawings',{exact:true}).count(),1);
  assert.equal(await hold.getByText('ODOT July 2026 reorganization report',{exact:true}).count(),1);
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await state.selectOption('OR');
  await agency.selectOption('Washington County');
  await search.fill('6801');await click('DWG files');await count(1);
  const rrfbCard=card.first(),rrfbPanel=rrfbCard.locator('.wc-cad-qa');
  assert.equal(await rrfbCard.locator('a').first().getAttribute('href'),washingtonCounty6801.pdf);
  assert.equal(await rrfbCard.locator('a.wc-download').getAttribute('href'),washco6801CAD.url);
  const mountingDetails=rrfbCard.locator('.wc-reference-hold');
  await mountingDetails.locator('summary').click();
  assert.deepEqual(await mountingDetails.locator('a').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),
    washingtonCounty6801.referenceHold.links.map(link=>link.url));
  await rrfbPanel.locator(':scope > summary').click();
  assert.match(await rrfbPanel.innerText(),/256 × 136 PNG · 2,056 bytes · nonblank · NAVIGATION_ONLY/);
  assert.match(await rrfbPanel.innerText(),/unpublished \/ withheld/);
  assert.match(await rrfbPanel.innerText(),/Native AutoCAD · insertion NOT RUN/);
  assert.match(await rrfbCard.innerText(),/Insertion scale remains unverified/);
  if(process.env.SDS_WASHINGTON_COUNTY_6801){
    const sample=resolve(process.env.SDS_WASHINGTON_COUNTY_6801),original=readFileSync(sample);
    await rrfbCard.locator('.wc-cad-qa + details > summary').click();
    const verify=rrfbCard.getByLabel('Verify 6801 on this device');
    await verify.setInputFiles(sample);
    await rrfbCard.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
    assert.deepEqual(await inspector.locator('.wc-metrics b').allInnerTexts(),['Feet','26','36','431']);
    assert.equal(await inspector.getByText('Working DXF',{exact:true}).count(),0);
    const [download]=await Promise.all([
      page.waitForEvent('download'),inspector.getByText('Original DWG',{exact:true}).click()
    ]);
    assert.deepEqual(readFileSync(await download.path()),original);
    const preview=await inspector.locator('img').evaluate(async img=>{
      await img.decode();
      const data=await (await fetch(img.src)).arrayBuffer();
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
      return [img.naturalWidth,img.naturalHeight,data.byteLength,
        Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    const expected=washco6801QA.embeddedPreview;
    assert.deepEqual(preview,[expected.width,expected.height,expected.bytes,expected.sha256]);
    await page.keyboard.press('Escape');await inspector.waitFor({state:'detached'});
    const changed=Buffer.from(original);changed[changed.length-1]^=1;
    await verify.setInputFiles({name:'6801-altered.dwg',mimeType:'application/octet-stream',buffer:changed});
    await rrfbCard.getByText('Different file or revision. Confirm with the issuing agency.',{exact:true}).waitFor();
    assert.equal(await rrfbCard.getByRole('button',{name:'Inspect DWG'}).count(),0);
    console.log('PASS Washington County 6801 original byte parity, navigation preview, altered file rejection and derivative hold');
  }
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await search.fill('Pierce County PC.G1.1');await count(1);
  await click('DWG files');await count(1);
  const pierceCard=card.first(),piercePanel=pierceCard.locator('.wc-cad-qa');
  assert.equal(await pierceCard.locator('a').first().getAttribute('href'),piercePCG11.pdf);
  assert.equal(await pierceCard.getByText('Agency index',{exact:true}).getAttribute('href'),piercePCG11.sourceUrl);
  assert.equal(await pierceCard.locator('a.wc-download').getAttribute('href'),piercePCG11.cad.url);
  assert.match(await pierceCard.innerText(),/PC\.G1\.2 through PC\.G1\.5/);
  assert.match(await pierceCard.innerText(),/not-to-scale paper-space sheet/);
  await piercePanel.locator(':scope > summary').click();
  assert.match(await piercePanel.innerText(),/Working DXF withheld/);
  assert.match(await piercePanel.innerText(),/Native AutoCAD · insertion NOT RUN/);
  if(process.env.SDS_PIERCE_PCG11){
    const sample=process.env.SDS_PIERCE_PCG11;
    await pierceCard.locator('.wc-cad-qa + details > summary').click();
    await pierceCard.getByLabel('Verify PC.G1.1 on this device').setInputFiles(sample);
    await pierceCard.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
    assert.equal(await inspector.locator('h2').innerText(),piercePCG11.code);
    assert.equal(await inspector.locator('a').first().getAttribute('href'),piercePCG11.pdf);
    assert.equal(await inspector.getByText('Working DXF',{exact:true}).count(),0);
    await inspector.locator('p.wc-unit-check').filter({hasText:piercePCG11.cad.exportHold}).waitFor();
    const [download]=await Promise.all([
      page.waitForEvent('download'), inspector.getByText('Original DWG',{exact:true}).click()
    ]);
    assert.deepEqual(readFileSync(await download.path()),readFileSync(sample));
    const preview=inspector.locator('img'),expected=piercePCG11.cad.qa.embeddedPreview;
    const observed=await preview.evaluate(async img=>{
      await img.decode();
      const bytes=await (await fetch(img.src)).arrayBuffer();
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      return [img.naturalWidth,img.naturalHeight,bytes.byteLength,Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    assert.deepEqual(observed,[expected.width,expected.height,expected.bytes,expected.sha256]);
    await page.keyboard.press('Escape');
    await inspector.waitFor({state:'detached'});
    console.log('PASS Pierce PC.G1.1 browser inspection, original DWG byte parity and derivative hold');
  }
  await search.fill('Pierce County PC.G1.2');await count(1);
  const overheadCard=card.first();
  assert.equal(await overheadCard.locator('a').first().getAttribute('href'),piercePCG12.pdf);
  assert.ok(piercePCG12.pdf.endsWith('/6422#page=2'));
  assert.equal(await overheadCard.locator('a.wc-download').getAttribute('href'),overheadCad.url);
  assert.ok(overheadCad.url.endsWith('/83958/PCG12'));
  assert.match(await overheadCard.innerText(),/Sheet 2 of 5.*PC\.G1\.5 on page 5/);
  const overheadPanel=overheadCard.locator('.wc-cad-qa');
  await overheadPanel.locator(':scope > summary').click();
  const overheadEvidence=await overheadPanel.innerText();
  assert.match(overheadEvidence,/Embedded preview · 256 × 94 PNG/);
  assert.match(overheadEvidence,/Working DXF withheld/);
  assert.match(overheadEvidence,/Native AutoCAD · insertion NOT RUN/);
  for(const row of pierceStreetNameRows){
    await search.fill('Pierce County '+row.code);
    const family=card.filter({has:page.getByRole('link',{name:row.code+' '+row.title,exact:true})});
    assert.equal(await family.count(),1);
    const links=family.locator('.wc-sheet-dependencies');
    assert.equal(await family.locator('a').first().getAttribute('href'),row.pdf);
    assert.equal(await family.locator('a.wc-download').getAttribute('href'),row.cad.url);
    await links.locator(':scope > summary').click();
    assert.deepEqual(await links.getByRole('link',{name:'Official PDF',exact:true}).evaluateAll(a=>a.map(x=>x.hash)),
      row.sheetDependencies.map(dep=>'#page='+dep.code.at(-1)));
  }
  for(const row of pierceSupportRows){
    await search.fill('Pierce County '+row.code);
    const support=card.filter({has:page.getByRole('link',{name:row.code+' '+row.title,exact:true})});
    assert.equal(await support.count(),1);
    assert.equal(await support.locator('a').first().getAttribute('href'),row.pdf);
    assert.equal(await support.locator('a.wc-download').getAttribute('href'),row.cad.url);
    if(row.code==='PC.G2.1'){
      assert.equal(await support.getByRole('link',{name:'Related installation sheet · PC.G2.2'}).getAttribute('href'),pierceSupportRows[1].pdf);
    }else if(row.code==='PC.G2.2'){
      const context=support.locator('.wc-sheet-dependencies');
      await context.locator('summary').click();
      assert.equal(await context.getByRole('link',{name:'Official PDF'}).getAttribute('href'),pierceSupportRows[0].pdf);
    }else assert.equal(await support.locator('.wc-sheet-dependencies').count(),0);
  }
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await state.selectOption('CA');
  await agency.selectOption(sbmwdW63Rows[0].agency);
  await search.fill('W6.3');
  await click('DWG files');await count(2);
  for(const [index,row] of sbmwdW63Rows.entries()){
    const hit=card.filter({has:page.getByRole('link',{name:row.code+' '+row.title,exact:true})});
    await hit.waitFor();
    assert.equal(await hit.locator('a').first().getAttribute('href'),row.pdf);
    assert.equal(await hit.getByText('Agency index',{exact:true}).getAttribute('href'),row.sourceUrl);
    assert.equal(await hit.locator('a.wc-download').getAttribute('href'),row.cad.url);
    const companion=sbmwdW63Rows[1-index],dependencies=hit.locator('.wc-sheet-dependencies');
    await dependencies.locator('summary').click();
    assert.equal(await dependencies.getByText('Official PDF',{exact:true}).getAttribute('href'),companion.pdf);
    assert.equal(await dependencies.getByText('Official DWG',{exact:true}).getAttribute('href'),companion.cad.url);
    const qa=hit.locator('.wc-cad-qa');
    await qa.locator(':scope > summary').click();
    assert.match(await qa.innerText(),/NAVIGATION_ONLY/);
    assert.match(await qa.innerText(),/Working DXF and full plot withheld/);
    assert.match(await qa.innerText(),/Native AutoCAD · insertion NOT RUN/);
    if(process.env.SDS_SBMWD_W63_SOURCE_DIR){
      const local=resolve(process.env.SDS_SBMWD_W63_SOURCE_DIR,'W63-sheet'+(index+1)+'.dwg');
      await hit.locator('.wc-cad-qa + details > summary').click();
      await hit.getByLabel('Verify '+row.code+' on this device').setInputFiles(local);
      await hit.getByRole('button',{name:'Inspect DWG'}).click();
      const inspector=page.locator('dialog.wc-inspector');
      await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
      assert.equal(await inspector.locator('a').first().getAttribute('href'),row.pdf);
      assert.equal(await inspector.getByText('Working DXF',{exact:true}).count(),0);
      const metrics=await inspector.locator('.wc-metrics b').allInnerTexts();
      assert.deepEqual(metrics,[
        'Feet',String(row.cad.qa.headlessInspection.workerLayerCount),
        String(row.cad.qa.modelRecords),String(row.cad.qa.paperRecords)
      ]);
      const [download]=await Promise.all([
        page.waitForEvent('download'),inspector.getByText('Original DWG',{exact:true}).click()
      ]);
      assert.deepEqual(readFileSync(await download.path()),readFileSync(local));
      const thumbnail=await inspector.locator('img').evaluate(async img=>{
        await img.decode();
        const bytes=await (await fetch(img.src)).arrayBuffer();
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        return [img.naturalWidth,img.naturalHeight,bytes.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
      });
      const expected=row.cad.qa.embeddedPreview;
      assert.deepEqual(thumbnail,[expected.width,expected.height,expected.bytes,expected.sha256]);
      await page.keyboard.press('Escape');
      await inspector.waitFor({state:'detached'});
    }
  }
  if(process.env.SDS_SBMWD_W63_SOURCE_DIR)console.log('PASS San Bernardino W6.3 sheets 1 and 2: exact local DWGs and navigation thumbnails, distinct issued and companion links, held working DXF');
  await fit(320);await fit(390);await fit(1440);await click('Reset');
  await state.selectOption('OR');await agency.selectOption('Oregon City');await count(7);
  await click('DWG files');await count(0);
  await click('DWG archives');await count(1);
  const cityArchive=card.first();
  assert.equal(await cityArchive.locator('a.wc-download').getAttribute('href'),oregonCityArchive.cad.url);
  const memberList=cityArchive.locator('.wc-archive').first();
  await memberList.locator(':scope > summary').click();
  for(const member of oregonCityArchive.members){
    const memberLink=memberList.getByRole('link',{name:member.code+' · '+member.title,exact:true});
    assert.equal(await memberLink.getAttribute('href'),oregonCityArchive.pdf+'#page='+member.page);
  }
  const memberHolds=await memberList.locator(':scope > div > div > strong').allTextContents();
  assert.equal(memberHolds.length,6);
  assert.ok(memberHolds.every(hold=>hold.startsWith('Working DXF and full plot withheld.')));
  assert.equal(await memberList.locator('a.wc-download').count(),0);
  await fit(390);await fit(1440);
  await click('DWG archives');await count(7);
  for(const sheet of oregonCitySheets){
    const sheetCard=card.filter({has:page.getByRole('link',{name:sheet.code+' '+sheet.title,exact:true})});
    assert.equal(await sheetCard.count(),1);
    assert.equal(await sheetCard.getByRole('link',{name:sheet.code+' '+sheet.title,exact:true}).getAttribute('href'),sheet.url);
    assert.equal(await sheetCard.locator('a.wc-download').count(),0);
    assert.equal(await sheetCard.getByText('PDF check',{exact:false}).count(),1);
    if(sheet.category==='Sign drawing'){
      const citations=sheetCard.locator('.wc-sheet-dependencies');
      await citations.locator('summary').click();
      assert.equal(await citations.locator('a[href="'+oregonCityArchive.pdf+'"]').count(),1);
    }
    if(sheet.referenceHold){
      const hold=sheetCard.locator('.wc-reference-hold');
      await hold.locator('summary').click();
      assert.match(await hold.innerText(),/Series B.*framd\.ttf/s);
      if(sheet.code==='OC522')assert.match(await hold.innerText(),/30–40 mph.*30 mph or greater.*Hold automatic speed selection/s);
    }
  }
  await click('Reset');await click('Sign resources');await agency.selectOption('Oregon City');await count(4);
  await fit(390);await fit(1440);await click('Reset');
  for(const r of desMoines){
    await search.fill(r.code);await count(1);
    const dm=card.first(),qa=dm.locator('.wc-cad-qa');
    assert.equal(await dm.locator('a').first().getAttribute('href'),r.pdf);
    assert.equal(await dm.locator('a.wc-download').getAttribute('href'),r.cad.url);
    assert.ok((await dm.locator('.wc-context').innerText()).includes('current City index routes'));
    assert.ok((await dm.locator('.wc-context').innerText()).includes('NOT RUN'));
    assert.equal(await qa.count(),1);await qa.locator(':scope > summary').click();
    const qaText=await qa.innerText();
    assert.ok(qaText.includes(r.cad.exportHold));
    assert.ok(qaText.includes('Stored DWG inspection · '+r.cad.qa.modelRecords+' model records'));
    assert.ok(qaText.includes('Embedded preview · '+r.cad.qa.embeddedPreview.width+' × '+r.cad.qa.embeddedPreview.height+' PNG'));
    assert.ok(qaText.includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
    assert.ok((await dm.locator('code').allTextContents()).includes(r.cad.sha256));
    assert.ok((await dm.locator('code').allTextContents()).includes(r.sheetHash));
  }
  await fit(390);await click('Reset');await click('Sign resources');
  await agency.selectOption('City of Des Moines');await count(9);
  assert.equal((await card.locator('.wc-cad-qa').count()),3);
  await click('Reset');
  await search.fill('DM.F2.5');await count(1);
  const set=card.first().locator('.wc-sheets');
  await set.locator('summary').click();
  assert.deepEqual(await set.locator('b').allTextContents(),['DM.F2.4','DM.F2.5 · current','DM.F2.6']);
  await set.getByRole('button',{name:'Save all 3 drawings'}).click();
  await click('Reset');await click('Saved (3)');await count(3);
  for(let i=0;i<3;i++)await card.first().getByRole('button',{name:/Saved/}).click();
  await click('Reset');await search.fill('5-015');
  const king=card.filter({hasText:'Mailbox Installation Type 1 & 2 (2 of 3)'}).locator('.wc-sheets');
  assert.deepEqual(await king.locator('a').evaluateAll(links=>links.filter(a=>a.textContent.startsWith('Sheet')).map(a=>a.hash)),['#page=54','#page=55','#page=56']);
  await click('Reset');await click('DGN files');
  await count(rows.filter(r=>r.cad?.format==='DGN').length);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DGN ↗');
  await click('Reset');
  await click('San Francisco');
  const sf=rows.filter(r=>r.region==='sf'||r.agency==='San Francisco Public Utilities Commission');
  await count(sf.length);
  for(const [q,expected] of [['RWH',1],['rainwater',1],['plumbing',1],['SFPUC',2]]){
    await search.fill(q);await count(expected);
  }
  const rwhCard=card.filter({hasText:rwh.title});
  assert.equal(await rwhCard.locator('a').first().getAttribute('href'),rwh.url);
  assert.equal(await rwhCard.locator('a.wc-download').innerText(),'Open official DWG ↗');
  assert.equal(await rwhCard.locator('a.wc-download').getAttribute('href'),rwhCad.url);
  assert.ok((await rwhCard.locator('.wc-units:not(.wc-base):not(.wc-context)').innerText()).includes('DWG header · Feet'));
  assert.ok((await rwhCard.locator('.wc-base').innerText()).includes('INSBASE · 0, 0, 0 · At origin'));
  assert.ok((await rwhCard.locator('.wc-context').innerText()).includes('not a roadway sign or standard plan'));
  assert.ok((await rwhCard.locator('.wc-context').innerText()).includes('NOT RUN'));
  assert.ok(!(await rwhCard.innerText()).includes('Working DXF withheld'));
  assert.deepEqual(await rwhCard.locator(':scope > div').nth(1).locator('a').allTextContents(),['Open official DWG ↗']);
  await fit(320);await fit(390);await fit(1440);
  await click('DWG files');await units.selectOption('feet');await count(1);
  await search.fill('');
  await click('Bay Area');
  const bayFeet=rows.filter(r=>['sf','bay'].includes(r.region)&&r.cad?.format==='DWG'&&r.cad?.insunits===2);
  await count(bayFeet.length);assert.equal(await rwhCard.count(),1);
  assert.equal(await rwhCard.locator('a.wc-download').getAttribute('href'),rwhCad.url);
  await click('Reset');await click('San Francisco');
  await click('CAD archives');
  await count(sf.filter(r=>r.cad?.format==='ZIP').length);
  assert.equal(params().get('files'),'zip');
  await page.reload();await card.first().waitFor();
  assert.ok((await card.first().innerText()).includes('San Francisco Public Utilities Commission'));
  await click('Washington');
  await count(rows.filter(r=>r.state==='WA'&&r.cad?.format==='ZIP').length);
  await click('DWG files');
  await count(rows.filter(r=>r.state==='WA'&&r.cad?.format==='DWG').length);
  await click('Reset');
  const batch=page.locator('.wc-match');
  await batch.locator('summary').click();
  const upload=batch.locator('input');
  await upload.setInputFiles({name:'unknown.dwg',mimeType:'application/octet-stream',buffer:Buffer.from('AC1032')});
  await batch.getByText(/No exact match/).waitFor();
  assert.ok(await batch.getByRole('button',{name:/Save matches/}).isDisabled());
  await click('Clear files');
  assert.equal(await batch.locator('li').count(),0);
  const portlandSources=[];
  const sw304Source=process.env.SDS_PORTLAND_SW304_SOURCE_DIR;
  if(sw304Source)portlandSources.push([portlandSW304,sw304Source]);
  const sw300SeriesSource=process.env.SDS_PORTLAND_SW300_SERIES_SOURCE_DIR;
  if(sw300SeriesSource)portlandSources.push(...portlandSeries.map(record=>[record,sw300SeriesSource]));
  for(const [record,sourceDir] of portlandSources){
    const pdf=resolve(sourceDir,record.code+'.pdf');
    const source=resolve(sourceDir,record.code+'.dwg');
    const bytes=readFileSync(source);
    const hits=batch.locator('li');
    for(const width of [390,1440]){
      await fit(width);
      await upload.setInputFiles([pdf,source]);
      await hits.nth(0).getByText(/PDF matched/).waitFor();
      const hit=hits.nth(1);
      await hit.getByText(/DWG matched/).waitFor();
      await hit.getByRole('button',{name:'Inspect DWG'}).click();
      const inspector=page.locator('dialog.wc-inspector');
      await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
      assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).getAttribute('href'),record.pdf);
      assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
      await inspector.getByText('Insertion base · 0, 0, 0',{exact:true}).waitFor();
      await inspector.locator('p.wc-unit-check').getByText(/Working DXF and full plot withheld/).waitFor();
      assert.deepEqual(await inspector.locator('.wc-metrics b').allTextContents(),['Feet',...['layerCount','modelRecords','paperRecords'].map(key=>String(record.cad.qa[key]))]);
      const thumbnail=await inspector.getByRole('img',{name:'Embedded thumbnail for '+record.code}).evaluate(async img=>{
        await img.decode();
        const payload=await (await fetch(img.src)).arrayBuffer();
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',payload));
        return [img.naturalWidth,img.naturalHeight,payload.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
      });
      const {width:previewWidth,height,bytes:previewBytes,sha256}=record.cad.qa.embeddedPreview;
      assert.deepEqual(thumbnail,[previewWidth,height,previewBytes,sha256]);
      assert.ok(await inspector.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+2),record.code+' inspection overflows horizontally');
      const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
      assert.deepEqual(readFileSync(await original.path()),bytes);
      await inspector.getByRole('button',{name:'Close'}).click();
      const changed=Buffer.from(bytes);
      changed[changed.length-1]^=1;
      await upload.setInputFiles({name:record.code+'.dwg',mimeType:'application/octet-stream',buffer:changed});
      await batch.getByText(/No exact match/).waitFor();
      assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
      await click('Clear files');
      console.log(`PASS Portland ${record.code} ${width}px issued PDF, original DWG, exact thumbnail, altered-file rejection and working DXF hold`);
    }
  }
  const medfordSource=process.env.SDS_MEDFORD_CD972_SOURCE_DIR;
  if(medfordSource){
    const archive=resolve(medfordSource,'standard-drawings.zip');
    const pdf=resolve(medfordSource,'CD972.pdf');
    const source=resolve(medfordSource,'CD972.dwg');
    const discontinued=resolve(medfordSource,'CD973.pdf');
    await upload.setInputFiles([archive,pdf,source,discontinued]);
    const hits=batch.locator('li');
    await hits.nth(0).getByText(/ZIP matched/).waitFor();
    await hits.nth(1).getByText(/PDF matched/).waitFor();
    await hits.nth(3).getByText(/No exact match/).waitFor();
    const hit=hits.nth(2);
    await hit.getByText(/DWG matched/).waitFor();
    assert.equal(await hit.getByRole('link',{name:'Source ZIP'}).getAttribute('href'),medfordCD972.cad.url);
    await batch.getByRole('button',{name:'Save matches (1)',exact:true}).waitFor();
    await hit.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
    await inspector.getByText(/Issued September 27, 2005.*revised January 2022/).waitFor();
    assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).getAttribute('href'),medfordCD972.pdf);
    assert.equal(await inspector.getByRole('link',{name:'Source ZIP',exact:true}).getAttribute('href'),medfordCD972.cad.url);
    assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
    await inspector.getByText('Insertion base · 0, 0, 0',{exact:true}).waitFor();
    await inspector.locator('.wc-metrics').getByText('Feet',{exact:true}).waitFor();
    await inspector.locator('.wc-metrics').getByText('314',{exact:true}).waitFor();
    const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
    assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
    const thumbnail=await inspector.locator('img').evaluate(async img=>{
      await img.decode();
      const bytes=await (await fetch(img.src)).arrayBuffer();
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      return [img.naturalWidth,img.naturalHeight,bytes.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    const {width,height,bytes,sha256}=medfordOriginal.qa.embeddedPreview;
    assert.deepEqual(thumbnail,[width,height,bytes,sha256]);
    await inspector.getByRole('button',{name:'Close'}).click();
    const changed=readFileSync(source);
    changed[changed.length-1]^=1;
    await upload.setInputFiles({name:'CD972-changed.dwg',mimeType:'application/acad',buffer:changed});
    await batch.getByText(/No exact match/).waitFor();
    assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
    await click('Clear files');
    console.log('PASS Medford CD972 verified archive, issued PDF, original DWG and thumbnail with DXF held');
  }
  await click('California');await agency.selectOption(lidi120.agency);await click('DWG archives');await count(1);
  const lidiCard=card.first(),lidiMembers=lidiCard.locator('.wc-archive').filter({
    has:page.locator('input[aria-label="Find a drawing in LIDI 2016"]')
  });
  assert.equal(await lidiCard.locator('a.wc-download').getAttribute('href'),lidi120.cad.url);
  for(const source of lidi120.sourceLinks)
    assert.equal(await lidiCard.getByRole('link',{name:source.label,exact:true}).getAttribute('href'),source.url);
  await lidiMembers.locator(':scope > summary').click();
  assert.equal(await lidiMembers.getByRole('link',{name:'120 · Curb Cut Inlet for Planters'}).getAttribute('href'),lidi120.pdf);
  assert.ok((await lidiMembers.innerText()).includes('Open paper layout 120 Curb planter'));
  await lidiMembers.locator('.wc-cad-qa > summary').click();
  assert.ok((await lidiMembers.innerText()).includes('Full plot · NOT RUN'));
  await fit(390);await fit(1440);
  await lidiMembers.getByRole('searchbox').fill('121');
  await lidiMembers.getByText('No matching sheets in this archive.').waitFor();
  await click('Reset');
  const beavertonStreetSignsSource=process.env.SDS_BEAVERTON_STREET_SIGNS_SOURCE_DIR;
  await click('Oregon');await agency.selectOption('City of Beaverton');
  for(const row of beavertonStreetSigns){
    await search.fill(row.code);await count(1);
    const title=row.code+' '+row.title;
    assert.equal(await card.first().getByRole('link',{name:title,exact:true}).getAttribute('href'),row.pdf);
    assert.equal(await card.first().getByRole('link',{name:'Agency index',exact:true}).getAttribute('href'),row.sourceUrl);
    assert.equal(await card.first().locator('a.wc-download').getAttribute('href'),row.cad.url);
    const companion=card.first().locator('.wc-sheet-dependencies');
    await companion.getByText('1 cited drawing',{exact:true}).click();
    await companion.getByText('2300 · Typical Sign Assembly',{exact:true}).waitFor();
    const post=baseRows.find(record=>record.agency===row.agency&&record.code==='2300');
    assert.equal(await companion.getByRole('link',{name:'Official PDF',exact:true}).getAttribute('href'),post.pdf);
    assert.equal(await companion.getByRole('link',{name:'Official DWG',exact:true}).getAttribute('href'),post.cad.url);
    if(!beavertonStreetSignsSource)continue;
    const source=resolve(beavertonStreetSignsSource,'amended-'+row.code+'.dwg');
    const pdf=resolve(beavertonStreetSignsSource,'amended-'+row.code+'.pdf');
    for(const width of [390,1440]){
      await fit(width);
      await upload.setInputFiles([pdf,source]);
      await batch.locator('li').nth(0).getByText(/PDF matched/).waitFor();
      const result=batch.locator('li').nth(1);
      await result.getByText(/DWG matched/).waitFor();
      await result.getByRole('button',{name:'Inspect DWG'}).click();
      const inspector=page.locator('dialog.wc-inspector');
      await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
      assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).getAttribute('href'),row.pdf);
      assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
      await inspector.locator('p.wc-unit-check').filter({hasText:/^Working DXF withheld/}).waitFor();
      await inspector.getByText('Insertion base · 0, 0, 0',{exact:true}).waitFor();
      const metrics=await inspector.locator('.wc-metrics b').allTextContents();
      assert.deepEqual(metrics,['Feet','12',row.code==='2303'?'107':'112','1']);
      assert.ok(await inspector.evaluate(d=>d.scrollWidth<=d.clientWidth+1),'inspector fits at '+width);
      const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
      assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
      const thumbnail=await inspector.locator('img').evaluate(async img=>{
        await img.decode();
        const buffer=await (await fetch(img.src)).arrayBuffer();
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
        return [img.naturalWidth,img.naturalHeight,buffer.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
      });
      const expected=row.cad.qa.embeddedPreview;
      assert.deepEqual(thumbnail,[expected.width,expected.height,expected.bytes,expected.sha256]);
      console.log('PASS Beaverton',row.code,width+'px',metrics);
      await inspector.getByRole('button',{name:'Close'}).click();
      const changed=readFileSync(source);
      changed[changed.length-1]^=1;
      await upload.setInputFiles({name:row.code+'-altered.dwg',mimeType:'application/acad',buffer:changed});
      await batch.getByText(/No exact match/).waitFor();
      assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
      await click('Clear files');
    }
  }
  await click('Reset');
  await click('Bay Area');await agency.selectOption(oaklandGI8.agency);await search.fill('GSI 2025');await count(1);
  const oaklandCard=card.first();
  const oaklandMembers=oaklandCard.locator('.wc-archive').filter({hasText:'Find a sheet'});
  assert.equal(await oaklandCard.locator('a.wc-download').getAttribute('href'),oaklandGI8.cad.url);
  await oaklandCard.getByText(/^NOT FOR CONSTRUCTION\. Oakland’s posted Appendix F/).waitFor();
  await oaklandMembers.locator(':scope > summary').click();
  assert.equal(await oaklandMembers.getByRole('link',{name:'GI-8 · '+oaklandGI8Member.title}).getAttribute('href'),oaklandGI8.pdf);
  const postedWarnings=oaklandMembers.getByText(/^NOT FOR CONSTRUCTION\..*approval line and revision date blank/);
  assert.equal(await postedWarnings.count(),19);
  await postedWarnings.first().waitFor();
  assert.match(await oaklandMembers.innerText(),/directs readers to Contract Administration for the signed City standards set/);
  await fit(390);await fit(1440);
  await click('Reset');
  const oaklandSource=process.env.SDS_OAKLAND_GI8_SOURCE_DIR;
  if(oaklandSource){
    const archive=resolve(oaklandSource,'oakland-oct2025-gsi-cad.zip');
    const pdf=resolve(oaklandSource,'oakland-oct2025-appendix-f.pdf');
    const source=resolve(oaklandSource,'GI-8.dwg');
    await upload.setInputFiles([archive,pdf,source]);
    const hits=batch.locator('li');
    await hits.nth(0).getByText(/ZIP matched/).waitFor();
    await hits.nth(1).getByText(/PDF matched/).waitFor();
    const hit=hits.nth(2);
    await hit.getByText(/DWG matched/).waitFor();
    await hit.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
    await inspector.getByText(/^NOT FOR CONSTRUCTION\..*approval line and revision date blank/).waitFor();
    assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).getAttribute('href'),oaklandGI8.pdf);
    assert.equal(await inspector.getByRole('link',{name:'Source ZIP',exact:true}).getAttribute('href'),oaklandGI8.cad.url);
    assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
    await inspector.getByText('Insertion base · 0, 0, 0',{exact:true}).waitFor();
    await inspector.locator('.wc-metrics').getByText('Feet',{exact:true}).waitFor();
    await inspector.locator('.wc-metrics').getByText('853',{exact:true}).waitFor();
    const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
    assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
    const thumbnail=await inspector.locator('img').evaluate(async img=>{
      await img.decode();
      const bytes=await (await fetch(img.src)).arrayBuffer();
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      return [img.naturalWidth,img.naturalHeight,bytes.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    const {width,height,bytes,sha256}=oaklandGI8Member.qa.embeddedPreview;
    assert.deepEqual(thumbnail,[width,height,bytes,sha256]);
    await fit(390);await fit(1440);
    await inspector.getByRole('button',{name:'Close'}).click();
    const changed=readFileSync(source);
    changed[changed.length-1]^=1;
    await upload.setInputFiles({name:'GI-8-changed.dwg',mimeType:'application/acad',buffer:changed});
    await batch.getByText(/No exact match/).waitFor();
    assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
    await click('Clear files');
    console.log('PASS Oakland GI-8 exact ZIP, posted PDF, native DWG and navigation thumbnail with approval and DXF held');
  }
  const appendixSource=process.env.SDS_OAKLAND_APPENDIX_F_SOURCE_DIR;
  if(appendixSource){
    const members=oaklandGI8.members;
    const files=members.map(member=>resolve(appendixSource,member.code+'.dwg'));
    await upload.setInputFiles(files);
    const results=batch.locator('li');
    await results.nth(members.length-1).getByText(/DWG matched/).waitFor({timeout:45000});
    assert.equal(await results.count(),members.length);
    for(const width of [390,1440]){
      await fit(width);
      for(const [i,member] of members.entries()){
        const hit=results.nth(i);
        assert.equal(await hit.locator('a').first().getAttribute('href'),oaklandGI8.pdf.replace('#page=13','#page='+member.page));
        await hit.getByRole('button',{name:'Inspect DWG'}).click();
        const inspector=page.locator('dialog.wc-inspector');
        await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
        await inspector.getByText(/^NOT FOR CONSTRUCTION\. The October 2025 PDF/).waitFor();
        assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
        assert.equal(await inspector.getByText('Run AUDIT on the working DXF.',{exact:false}).count(),0);
        await inspector.getByText('Check geometry and scale in the original DWG.',{exact:false}).waitFor();
        const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
        assert.deepEqual(readFileSync(await original.path()),readFileSync(files[i]));
        const sign=await inspector.locator('img').evaluate(async img=>{
          await img.decode();
          const buffer=await (await fetch(img.src)).arrayBuffer();
          const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
          return [img.naturalWidth,img.naturalHeight,buffer.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
        });
        const p=member.qa.embeddedPreview;
        assert.deepEqual(sign,[p.width,p.height,p.bytes,p.sha256]);
        await inspector.getByRole('button',{name:'Close'}).click();
        await inspector.waitFor({state:'detached'});
      }
    }
    await click('Clear files');
    console.log('PASS Oakland Appendix F all 19 exact originals, PDF pages, navigation previews and working DXF holds at 390/1440');
  }
  await click('Oregon');await agency.selectOption(sherwoodS3.agency);await count(1);
  const sherwoodCard=card.first();
  assert.equal(await sherwoodCard.locator('a.wc-download').getAttribute('href'),sherwoodS3.cad.url);
  await sherwoodCard.getByText(/S-4 Striping Details ll_2016.pdf in the same ZIP folder/).waitFor();
  for(const source of sherwoodS3.sourceLinks)
    assert.equal(await sherwoodCard.getByRole('link',{name:source.label,exact:true}).getAttribute('href'),source.url);
  const sherwoodMembers=sherwoodCard.locator('.wc-archive').filter({hasText:'Find a sheet'});
  await sherwoodMembers.locator(':scope > summary').click();
  await sherwoodMembers.getByText('Issued PDF in ZIP · '+sherwoodS3Member.sheetMember[0],{exact:true}).waitFor();
  assert.equal(await sherwoodMembers.getByRole('link',{name:'S-3 · Striping Details',exact:true}).count(),0);
  await sherwoodMembers.getByRole('searchbox').fill('S-2');
  await sherwoodMembers.getByText('No matching sheets in this archive.').waitFor();
  await click('Reset');
  const sherwoodSource=process.env.SDS_SHERWOOD_S3_SOURCE_DIR;
  if(sherwoodSource){
    const archive=resolve(sherwoodSource,'Sign-and-Striping.zip');
    const issuedPdf=resolve(sherwoodSource,'S-3.pdf');
    const companion=resolve(sherwoodSource,'S-4.pdf');
    const source=resolve(sherwoodSource,'S-3.dwg');
    await upload.setInputFiles([archive,issuedPdf,companion,source]);
    const hits=batch.locator('li');
    await hits.nth(0).getByText(/ZIP matched/).waitFor();
    await hits.nth(1).getByText(/PDF matched/).waitFor();
    await hits.nth(2).getByText(/No exact match/).waitFor();
    const hit=hits.nth(3);
    await hit.getByText(/DWG matched/).waitFor();
    await hit.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByRole('link',{name:'Original DWG',exact:true}).waitFor();
    await inspector.getByText(/S-4 Striping Details ll_2016.pdf in the same ZIP folder/).waitFor();
    assert.equal(await inspector.getByRole('link',{name:'Source ZIP',exact:true}).getAttribute('href'),sherwoodS3.cad.url);
    assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).count(),0);
    assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
    const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
    const bytes=readFileSync(source);
    assert.deepEqual(readFileSync(await original.path()),bytes);
    await fit(390);await fit(1440);
    await inspector.getByRole('button',{name:'Close'}).click();
    const changed=Buffer.from(bytes);
    changed[changed.length-1]^=1;
    await upload.setInputFiles({name:'S-3.dwg',mimeType:'application/octet-stream',buffer:changed});
    await batch.getByText(/No exact match/).waitFor();
    assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
    await click('Clear files');
    console.log('PASS Sherwood S-3 exact local archive, issued PDF and original DWG, correct S-4 notes path, altered-file rejection and working DXF hold');
  }
  const lidiSource=process.env.SDS_LIDI_120_SOURCE_DIR;
  if(lidiSource){
    const archive=resolve(lidiSource,'centralcoast-lidi-dwg.zip');
    const pdf=resolve(lidiSource,'centralcoast-lidi-issued.pdf');
    const source=resolve(lidiSource,'centralcoast-lidi-native.dwg');
    await upload.setInputFiles([archive,pdf,source]);
    const hits=batch.locator('li');
    await hits.nth(0).getByText(/ZIP matched/).waitFor();
    await hits.nth(1).getByText(/PDF matched/).waitFor();
    const hit=hits.nth(2);
    await hit.getByText(/DWG matched/).waitFor();
    assert.equal(await hit.locator('a').first().getAttribute('href'),lidi120.pdf);
    await batch.getByRole('button',{name:'Save matches (1)',exact:true}).waitFor();
    await hit.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByRole('link',{name:'Original DWG',exact:true}).waitFor();
    try{
      await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:45000});
    }catch(error){
      throw new Error('LIDI worker did not complete: '+await inspector.locator('output').innerText(),{cause:error});
    }
    const layouts=inspector.locator('details').filter({has:page.getByText('Paper records by layout (31)',{exact:true})});
    await layouts.locator('summary').click();
    const layout=layouts.getByText('120 Curb planter',{exact:true});
    assert.equal(await layout.locator('+ dd').innerText(),'13');
    assert.equal(await inspector.getByRole('link',{name:'Source sheet',exact:true}).getAttribute('href'),lidi120.pdf);
    assert.equal(await inspector.getByRole('link',{name:'Source ZIP',exact:true}).getAttribute('href'),lidi120.cad.url);
    assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
    const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
    assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
    const preview=await inspector.locator('img').evaluate(async img=>{
      await img.decode();
      const buffer=await (await fetch(img.src)).arrayBuffer();
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
      return [img.naturalWidth,img.naturalHeight,buffer.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    const expected=lidi120Member.qa.embeddedPreview;
    assert.deepEqual(preview,[expected.width,expected.height,expected.bytes,expected.sha256]);
    await inspector.getByRole('button',{name:'Close'}).click();
    const changed=readFileSync(source);changed[changed.length-1]^=1;
    const temporary=mkdtempSync(resolve(tmpdir(),'sds-lidi-tamper-'));
    try{
      const changedFile=resolve(temporary,'LIDI-Details_2016.06.06.dwg');
      writeFileSync(changedFile,changed);
      await upload.setInputFiles(changedFile,{timeout:30000});
      await batch.getByText(/No exact match/).waitFor();
      assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
    }finally{rmSync(temporary,{recursive:true,force:true});}
    await click('Clear files');
    console.log('PASS LIDI 120 exact local ZIP and PDF identity, original multi-layout DWG and thumbnail, altered-file rejection and working DXF hold');
  }
  const seattleSource=process.env.SDS_SEATTLE_500_SOURCE_DIR;
  if(seattleSource){
    const archive=resolve(seattleSource,'Seattle-2023-500.zip');
    const pdf=resolve(seattleSource,'Seattle-2023-issued.pdf');
    const source=resolve(seattleSource,'SP525-RRFB-2023.dwg');
    await upload.setInputFiles([archive,pdf,source]);
    const hits=batch.locator('li');
    await hits.nth(0).getByText(/ZIP matched/).waitFor();
    await hits.nth(1).getByText(/PDF matched/).waitFor();
    const hit=hits.nth(2);
    await hit.getByText(/DWG matched/).waitFor();
    assert.equal(await hit.locator('a').first().getAttribute('href'),seattle500.pdf.replace('#page=239','#page=251'));
    await batch.getByRole('button',{name:'Save matches (1)',exact:true}).waitFor();
    await hit.getByRole('button',{name:'Inspect DWG'}).click();
    const inspector=page.locator('dialog.wc-inspector');
    await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
    assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
    const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
    assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
    const preview=inspector.locator('img');
    const pixels=await preview.evaluate(async img=>{
      await img.decode();
      const buffer=await (await fetch(img.src)).arrayBuffer();
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
      return [img.naturalWidth,img.naturalHeight,buffer.byteLength,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')];
    });
    const expected=seattle525.qa.embeddedPreview;
    assert.deepEqual(pixels,[expected.width,expected.height,expected.bytes,expected.sha256]);
    await inspector.getByRole('button',{name:'Close'}).click();
    const changed=readFileSync(source);changed[changed.length-1]^=1;
    await upload.setInputFiles({name:'SP525-RRFB-2023.dwg',mimeType:'application/acad',buffer:changed});
    await batch.getByText(/No exact match/).waitFor();
    assert.equal(await batch.getByRole('button',{name:'Inspect DWG'}).count(),0);
    await click('Clear files');
    console.log('PASS Seattle 500 Series exact local ZIP and PDF identity, SP525 original DWG and thumbnail, altered-file rejection and working DXF hold');
  }
  const seattleSignSource=process.env.SDS_SEATTLE_600_700_SOURCE_DIR;
  if(seattleSignSource){
    for(const [archive,code] of [[seattle600,'622'],[seattle700,'712']]){
      const series=archive.code.split(' ')[0],member=archive.members.find(row=>row.code===code);
      const source=resolve(seattleSignSource,'repo/source-test/'+code+'.dwg');
      await upload.setInputFiles([resolve(seattleSignSource,'Seattle-2023-'+series+'.zip'),source]);
      const hits=batch.locator('li');
      await hits.nth(0).getByText(/ZIP matched/).waitFor();
      const hit=hits.nth(1);
      await hit.getByText(/DWG matched/).waitFor();
      assert.equal(await hit.locator('a').first().getAttribute('href'),archive.pdf.replace(/#page=\d+/,'#page='+member.page));
      for(const width of [390,1440]){
        await fit(width);
        await hit.getByRole('button',{name:'Inspect DWG'}).click();
        const inspector=page.locator('dialog.wc-inspector');
        await inspector.getByText('Decoded drawing inventory',{exact:true}).waitFor();
        assert.equal(await inspector.getByRole('link',{name:'Working DXF',exact:true}).count(),0);
        const [original]=await Promise.all([page.waitForEvent('download'),inspector.getByRole('link',{name:'Original DWG',exact:true}).click()]);
        assert.deepEqual(readFileSync(await original.path()),readFileSync(source));
        const preview=inspector.locator('img');
        await preview.evaluate(img=>img.decode());
        assert.deepEqual(await preview.evaluate(img=>[img.naturalWidth,img.naturalHeight]),
          [member.qa.embeddedPreview.width, member.qa.embeddedPreview.height]);
        await inspector.getByRole('button',{name:'Close'}).click();
        await inspector.waitFor({state:'detached'});
      }
      const changed=readFileSync(source);changed[changed.length-1]^=1;
      await upload.setInputFiles({name:code+'.dwg',mimeType:'application/acad',buffer:changed});
      await batch.getByText(/No exact match/).waitFor();
      await click('Clear files');
    }
    console.log('PASS Seattle 600/700 exact ZIP and DWG recovery, sheet links, embedded PNGs, working DXF hold and changed-byte rejection');
  }
  if(process.env.SDS_DUBLIN_CD805_SOURCE_DIR){
    const source=process.env.SDS_DUBLIN_CD805_SOURCE_DIR;
    await upload.setInputFiles([resolve(source,'CD-805.pdf'),resolve(source,'CD-837.pdf')]);
    const match=batch.locator('li').nth(0);
    await match.getByText(/PDF matched/).waitFor();
    assert.equal(await match.locator('a').first().getAttribute('href'),dublinCD805.pdf);
    assert.equal(await match.getByRole('button',{name:'Inspect DWG'}).count(),0);
    await batch.locator('li').nth(1).getByText(/No exact match/).waitFor();
    await click('Clear files');
  }
  const citySource=process.env.SDS_OREGON_CITY_SOURCE_DIR;
  const cityFiles=oregonCityArchive.members.map(m=>({
    name:m.member[0].split('/').at(-1),mimeType:'application/acad',
    buffer:citySource?readFileSync(resolve(citySource,m.member[0])):Buffer.alloc(m.bytes)
  }));
  await upload.setInputFiles(cityFiles);
  for(const [index,member] of oregonCityArchive.members.entries()){
    const hit=batch.locator('li').nth(index);
    await hit.getByText(/DWG matched/).waitFor();
    assert.equal(await hit.locator('a').first().getAttribute('href'),oregonCityArchive.pdf+'#page='+member.page);
    assert.equal(await hit.getByText('Source ZIP',{exact:true}).getAttribute('href'),oregonCityArchive.cad.url);
    assert.equal(await hit.getByRole('button',{name:'Inspect DWG'}).count(),1);
  }
  await batch.getByRole('button',{name:'Save matches (1)',exact:true}).waitFor();
  await click('Clear files');
  await upload.setInputFiles(oregonCitySheets.map(sheet=>({
    name:sheet.code+'.pdf',mimeType:'application/pdf',
    buffer:citySource?readFileSync(resolve(citySource,sheet.code+'.pdf')):Buffer.alloc(sheet.sheetBytes)
  })));
  for(const [index,sheet] of oregonCitySheets.entries()){
    const hit=batch.locator('li').nth(index);
    await hit.getByText(/PDF matched/).waitFor();
    assert.equal(await hit.locator('a').first().getAttribute('href'),sheet.pdf);
    assert.equal(await hit.getByRole('button',{name:'Inspect DWG'}).count(),0);
    assert.equal(await hit.getByRole('link',{name:/Get /}).count(),0);
  }
  await batch.getByRole('button',{name:'Save matches (6)',exact:true}).waitFor();
  await click('Clear files');
  await upload.setInputFiles({
    name:'GI 6.B Trench Drain Curb Cut Detail.dwg',mimeType:'application/acad',buffer:Buffer.alloc(accwpGi6b.bytes)
  });
  const accwpHit=batch.locator('li');
  await accwpHit.getByText(/DWG matched/).waitFor();
  assert.equal(await accwpHit.locator('a').first().getAttribute('href'),accwp.pdf+'#page=10');
  assert.equal(await accwpHit.getByText('Source ZIP',{exact:true}).getAttribute('href'),accwp.cad.url);
  await accwpHit.getByRole('button',{name:'Inspect DWG'}).click();
  const accwpDlg=page.locator('dialog.wc-inspector');
  assert.ok((await accwpDlg.innerText()).includes('Stored DWG inspection · 406 model records'));
  await accwpDlg.locator('.wc-cad-qa > summary').click();
  assert.ok((await accwpDlg.innerText()).includes('Native AutoCAD · insertion NOT RUN · plot NOT RUN · save/reopen NOT RUN · round trip NOT RUN'));
  await accwpDlg.getByRole('button',{name:'Close'}).click();
  await accwpDlg.waitFor({state:'detached'});await click('Clear files');
  await upload.setInputFiles({
    name:'g25.10-05_e.dwg',mimeType:'application/acad',buffer:Buffer.alloc(wsdotG25Dwg.bytes)
  });
  const wsdotG25Hit=batch.locator('li');
  await wsdotG25Hit.getByText(/DWG matched/).waitFor();
  assert.equal(await wsdotG25Hit.locator('a').first().getAttribute('href'),wsdotG25.pdf+'#page=1');
  assert.equal(await wsdotG25Hit.getByText('Source ZIP',{exact:true}).getAttribute('href'),wsdotG25.cad.url);
  assert.ok((await wsdotG25Hit.locator('.wc-context').innerText()).includes('complete published approval/title block is absent'));
  await wsdotG25Hit.getByRole('button',{name:'Inspect DWG'}).click();
  const wsdotG25Dlg=page.locator('dialog.wc-inspector');
  assert.ok((await wsdotG25Dlg.innerText()).includes('Stored DWG inspection · 1763 model records'));
  await wsdotG25Dlg.locator('.wc-cad-qa > summary').click();
  assert.ok((await wsdotG25Dlg.innerText()).includes('repeat insertion after restart NOT RUN'));
  await wsdotG25Dlg.getByRole('button',{name:'Close'}).click();
  await wsdotG25Dlg.waitFor({state:'detached'});await click('Clear files');
  await upload.setInputFiles({
    name:'m20.10-04_e.dwg',mimeType:'application/acad',buffer:Buffer.alloc(wsdotM201004Dwg.bytes)
  });
  const wsdotM201004Hit=batch.locator('li');
  await wsdotM201004Hit.getByText(/DWG matched/).waitFor();
  assert.equal(await wsdotM201004Hit.locator('a').first().getAttribute('href'),wsdotM201004.pdf+'#page=1');
  assert.equal(await wsdotM201004Hit.getByText('Source ZIP',{exact:true}).getAttribute('href'),wsdotM201004.cad.url);
  assert.ok((await wsdotM201004Hit.locator('.wc-context').innerText()).includes('all four sheet compositions'));
  await wsdotM201004Hit.getByRole('button',{name:'Inspect DWG'}).click();
  const wsdotM201004Dlg=page.locator('dialog.wc-inspector');
  assert.ok((await wsdotM201004Dlg.innerText()).includes('Stored DWG inspection · 1506 model records'));
  await wsdotM201004Dlg.locator('.wc-cad-qa > summary').click();
  assert.ok((await wsdotM201004Dlg.innerText()).includes('Working DXF withheld.'));
  assert.equal(await wsdotM201004Dlg.getByText('Working DXF',{exact:true}).count(),0);
  await wsdotM201004Dlg.getByRole('button',{name:'Close'}).click();
  await wsdotM201004Dlg.waitFor({state:'detached'});await click('Clear files');
  await upload.setInputFiles({
    name:'2086.dwg',mimeType:'application/acad',buffer:Buffer.alloc(beaverton2086.cad.bytes)
  });
  const beaverton2086Hit=batch.locator('li');
  await beaverton2086Hit.getByText(/DWG matched/).waitFor();
  assert.equal(await beaverton2086Hit.locator('a').first().getAttribute('href'),beaverton2086.pdf);
  assert.equal(await beaverton2086Hit.getByRole('button',{name:'Inspect DWG'}).count(),1);
  assert.equal(await beaverton2086Hit.getByText('Working DXF',{exact:true}).count(),0);
  const uploadDependencies=beaverton2086Hit.locator('.wc-sheet-dependencies');
  assert.equal(await uploadDependencies.count(),1);
  await uploadDependencies.locator(':scope > summary').click();
  assert.equal(await uploadDependencies.getByText('Official PDF',{exact:true}).count(),2);
  assert.equal(await uploadDependencies.getByText('Official DWG',{exact:true}).count(),2);
  await click('Clear files');
  const localSeattle=seattleUnderlays.records[0];
  await upload.setInputFiles({
    name:'730 PAVEMENT MARKINGS LEGENDS.dwg',mimeType:'application/acad',buffer:Buffer.alloc(localSeattle.memberBytes)
  });
  const seattleHit=batch.locator('li');
  await seattleHit.getByText(/DWG matched/).waitFor();
  await assertSeattleDependency(seattleHit);
  await seattleHit.getByRole('button',{name:'Inspect DWG'}).click();
  const seattleDlg=page.locator('dialog.wc-inspector');
  await assertSeattleDependency(seattleDlg);
  await seattleDlg.getByRole('button',{name:'Close'}).click();
  await seattleDlg.waitFor({state:'detached'});
  await click('Clear files');
  await fit(320);
  if(process.env.SDS_ARCHIVE_CHECKS){
    const {createHash}=await import('node:crypto');
    for(const file of JSON.parse(process.env.SDS_ARCHIVE_CHECKS)){
      const sha=createHash('sha256').update(readFileSync(file)).digest('hex');
      const parent=rows.find(r=>r.members?.some(m=>m.sha256===sha)||r.cad?.sha256===sha);
      const entry=parent.members?.find(m=>m.sha256===sha);
      const sheet=entry?parent.pdf.split('#')[0]+'#page='+entry.page:parent.pdf;
      await upload.setInputFiles(file);
      const hit=batch.locator('li');
      await hit.getByText(/DWG matched/).waitFor();
      assert.equal(await hit.locator('a').first().getAttribute('href'),sheet);
      await hit.getByRole('button',{name:'Inspect DWG'}).click();
      const dlg=page.locator('dialog.wc-inspector');
      await dlg.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
      assert.equal(await dlg.getByText('Source sheet',{exact:true}).getAttribute('href'),sheet);
      const hatch=(entry||parent.cad).hatchDigest;
      assert.equal(await dlg.locator('.wc-hatch').count(),Number(Boolean(hatch)));
      const held=entry?.exportHold;
      assert.equal(await dlg.getByText('Working DXF',{exact:true}).count(),held?0:1);
      if(held)assert.ok((await dlg.innerText()).includes(held));
      else await dlg.getByText('Run AUDIT on the working DXF.',{exact:false}).waitFor();
      if(hatch){
        const fixed=await downloadBinary(dlg.getByText('Working DXF',{exact:true}));
        assert.equal(createHash('sha256').update(fixed).digest('hex'),hatch);
      }
      const original=await downloadBinary(dlg.getByText('Original DWG',{exact:true}));
      assert.equal(createHash('sha256').update(original).digest('hex'),sha);
      await page.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
      await click('Save matches (1)');await click('Seattle');
      await click('Saved (1)');await count(1);
      assert.equal(params().has('place'),false);
      assert.equal(await card.locator('a.wc-download').getAttribute('href'),parent.cad.url);
      await card.getByRole('button',{name:/Saved/}).click();await click('Reset');await click('Clear files');
    }
    async function downloadBinary(button){
      const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
      return readFileSync(await file.path());
    }
    console.log('PASS extracted DWG inspection, parent saves, original bytes and verified spline outputs');
  }
  // Exercise the shipped codec, byte-preserving download and failure recovery.
  if(process.env.SDS_INSPECT){
    const {createHash}=await import('node:crypto');
    const samples=JSON.parse(process.env.SDS_INSPECT);
    const dlg=page.locator('dialog.wc-inspector');
    const inspect=async (sample,width)=>{
      const bytes=readFileSync(sample),hash=createHash('sha256').update(bytes).digest('hex');
      const row=rows.find(r=>r.cad?.sha256===hash);
      assert.equal(row.cad.format,'DWG');
      await fit(width);
      await upload.setInputFiles(sample);
      await batch.getByRole('button',{name:'Inspect DWG'}).click();
      await dlg.getByText('Decoded drawing inventory',{exact:true}).waitFor({timeout:50000});
      assert.equal(await dlg.locator('h2').textContent(),row.code||row.title);
      assert.equal(await dlg.locator('a').first().getAttribute('href'),row.pdf||row.url);
      assert.ok(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      if(row.cad.insunits!==undefined)assert.equal(await dlg.locator('.wc-metrics b').first().innerText(),['Unitless','Inches','Feet'][row.cad.insunits]);
      if(row.cad.insbase)assert.ok((await dlg.innerText()).includes('Insertion base'));
      if(row.code==='GSI-1.1 / GSI-1.2'){
        assert.equal(await dlg.locator('.wc-metrics b').last().innerText(),'360');
        const layouts=dlg.getByText('Paper records by layout',{exact:false});
        await layouts.click();
        assert.ok((await dlg.innerText()).includes('GSI-1.2 Designer Notes'));
      }
      if(['010','SW-304','2-001'].includes(row.code))assert.ok(await dlg.locator('img').evaluate(img=>img.naturalWidth>0));
      if(row.code==='SW-100'){
        assert.ok((await dlg.innerText()).includes('No readable embedded PNG'));
        assert.ok((await dlg.innerText()).includes('Named blocks declare'));
      }
      if(hash.startsWith('7d63fa43'))assert.ok((await dlg.innerText()).includes('553 unresolved DXF dictionary references'));
      for(const label of ['Original DWG','Working DXF']){
        const dl=page.waitForEvent('download');
        await dlg.getByText(label,{exact:true}).click();
        const d=await dl,data=readFileSync(await d.path());
        if(label==='Original DWG')assert.ok(data.equals(bytes));
        else{
          assert.ok(data.toString().trimEnd().endsWith('EOF'));
          if(process.env.SDS_QA_OUTPUT)await d.saveAs(resolve(process.env.SDS_QA_OUTPUT,d.suggestedFilename()));
        }
      }
      const reference={
        '010':[13,256,0],'2-013':[18,66,6],'200':[22,358,2],'C20A(CA)':[6,2,0],
        '735':[474,2761,2],'Document 3456':[107,42,60149],'Document 7854':[191,42,99227],
        'GSI-2A':[29,405,160],'SW-100':[18,408,677],'SW-304':[200,271,10]
      }[row.code];
      // Independent reader counts apply only to the recorded source revision.
      if(reference&&['7d63fa43','d62bd98d','9abde6ca','5366c286','8a41af77','74961b40','e83260c5','a05c14a8','3bb9f67f','f8405b6d'].includes(hash.slice(0,8))){
        assert.deepEqual((await dlg.locator('.wc-metrics b').allTextContents()).slice(1).map(Number),reference);
      }
      console.log('PASS DWG',row.code,await dlg.locator('.wc-metrics b').allTextContents());
      if(process.env.SDS_QA_OUTPUT){
        await dlg.evaluate(d=>d.scrollTop=0);
        await page.screenshot({path:resolve(process.env.SDS_QA_OUTPUT,hash.slice(0,8)+'.png')});
      }
      await page.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
    };
    for(const [i,sample]of samples.entries())await inspect(sample,[390,1440,320][i%3]);
    await page.route('**/cad-codec/libredwg.wasm.gz',r=>r.fulfill({status:503}),{times:1});
    await batch.getByRole('button',{name:'Inspect DWG'}).click();
    await dlg.getByRole('button',{name:'Retry'}).click({timeout:30000});
    await dlg.getByText('Working DXF',{exact:true}).waitFor({timeout:50000});
    await dlg.getByRole('button',{name:'Close'}).click();
    await batch.getByRole('button',{name:'Inspect DWG'}).click();
    await dlg.getByRole('button',{name:'Close'}).click();
    await dlg.waitFor({state:'detached'});
    await click('Clear files');
  }
  // Optional original files, including duplicate selections and an unrelated file.
  if(process.env.SDS_CAD_BATCH){
    const {createHash}=await import('node:crypto');
    const samples=JSON.parse(process.env.SDS_CAD_BATCH);
    const selected=samples.map(path=>{
      const buffer=readFileSync(path);
      const hash=createHash('sha256').update(buffer).digest('hex');
      const record=rows.find(r=>r.cad?.sha256===hash||r.sheetHash===hash);
      assert.ok(record,path);
      return {record,buffer,hash};
    });
    const ids=new Set(selected.map(s=>s.record.cad.sha256));
    const inputs=[...selected,selected[0]].map(({buffer},i)=>({buffer,name:'renamed-'+i+'.bin',mimeType:'application/octet-stream'}));
    const altered=Buffer.from(inputs[0].buffer);altered[0]^=1;
    inputs.push({buffer:altered,name:'incorrect-revision.dwg',mimeType:'application/octet-stream'});
    await upload.setInputFiles(inputs);
    const saveMatches=batch.getByRole('button',{name:'Save matches ('+ids.size+')',exact:true});
    await saveMatches.waitFor();
    assert.equal(await batch.locator('li').count(),inputs.length);
    for(const [i,{record,hash}] of selected.entries()){
      const hit=batch.locator('li').nth(i);
      assert.ok((await hit.innerText()).includes(record.agency));
      assert.equal(await hit.getByRole('button',{name:'Inspect DWG'}).count(),Number(record.cad.format==='DWG'&&record.cad.sha256===hash));
      assert.equal(await hit.locator('a').first().getAttribute('href'),record.pdf||record.url);
      if(record.sheetHash===hash)assert.equal(await hit.locator('a').nth(1).getAttribute('href'),record.cad.url);
    }
    assert.ok((await batch.locator('li').last().innerText()).includes('No exact match'));
    await fit(320);await fit(1440);
    await saveMatches.click();
    await click('Saved ('+ids.size+')');await count(ids.size);
    const receipt=page.waitForEvent('download');await click('Export all saved');
    const body=readFileSync(await (await receipt).path(),'utf8');
    for(const {record,hash} of selected){
      assert.ok(body.includes(hash)&&body.includes(new URL(record.cad.url,base).href));
      if(record.cad.insunits!==undefined){
        const label=['Unitless','Inches','Feet'][record.cad.insunits];
        assert.ok(body.split('\r\n').some(line=>line.includes(hash)&&line.includes('"'+record.cad.insunits+'","'+label+'"')));
      }
    }
    await click('Clear files');await page.reload();await card.first().waitFor();await count(ids.size);
    console.log('PASS',selected.length,'original files, duplicate, changed bytes, distinct records',ids.size,'and absolute CAD links');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS West Coast',rows.length,'records, retry, pagination, agency filters, Seattle 616, San José, URL restore, source links, 320/360/1440 px');
}finally{await browser.close();}

