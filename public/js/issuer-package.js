'use strict';
// The schedule owns quantities and orientations. Package the original bytes
// once per source, never assemble a host drawing with duplicate definitions.
importScripts('../vendor/atlas/fflate.js','palette-pack.js?v=93c5bbcfec04');

const encode=text=>new TextEncoder().encode(text);
const esc=value=>String(value??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
const validPath=/^\/(?:downloads\/sign-(?:markers|faces)\/|streetdesign-media-2\/downloads\/sign-blocks\/individual\/[a-zA-Z0-9_()-]+\/)[A-Za-z0-9_().-]+\.dwg$/;
async function fetchOriginal(record){
  const src=record.url;
  if(!validPath.test(src)||src.includes('..')||!/^[a-f0-9]{64}$/.test(record.sha256))throw Error('Invalid original file identity.');
  let address=src;
  for(let i=0;i<3;i++){
    const response=await fetch(address,{redirect:'error',cache:i?'reload':'default',signal:AbortSignal.timeout(30000)});
    if(response.status===404&&address===src&&src.startsWith('/streetdesign-media-2/')&&i!==2){
      address=src.slice('/streetdesign-media-2'.length);
      continue;
    }
    if((response.status===429||response.status>=500)&&i!==2){
      await new Promise(resolve=>setTimeout(resolve,400*(i+1)));continue;
    }
    if(!response.ok)throw Error('Download failed for '+src+' ('+response.status+'). Try again.');
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length!==record.bytes||new TextDecoder().decode(bytes.subarray(0,6))!==record.version||
       await hash(bytes)!==record.sha256)throw Error('File changed. Review '+src+' before packaging.');
    return bytes;
  }
}
const contours={"2a7b24b2b7f149592c6532f6bb3af0171b00b58545958924f83262593fe8e90a":{"loops":[["#ffff00",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]]],"extent":13.5},"224e4de836667480294401d64099a50e9457c74bc933c53e86d1dbd38a6fc30b":{"loops":[["#ff0000",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]]],"extent":13.5},"3094fc3991bc0f646082eb1a6f9870f5231030a55bde106ac74ae058a3d3ebe5":{"loops":[["#ffff00",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]],["#ffff00",[[1.5,-7.6,0.414213562],[0,-6.1,0.414213562],[-1.5,-7.6,0.414213562],[0,-9.1,0.414213562]]],["#ffff00",[[-2.3,-3.8,0.414213562],[-3.8,-2.3,0.414213562],[-5.3,-3.8,0.414213562],[-3.8,-5.3,0.414213562]]],["#ffff00",[[5.3,-3.8,0.414213562],[3.8,-2.3,0.414213562],[2.3,-3.8,0.414213562],[3.8,-5.3,0.414213562]]],["#ffff00",[[-6.1,0,0.414213562],[-7.6,1.5,0.414213562],[-9.1,0,0.414213562],[-7.6,-1.5,0.414213562]]],["#ffff00",[[1.5,0,0.414213562],[0,1.5,0.414213562],[-1.5,0,0.414213562],[0,-1.5,0.414213562]]],["#ffff00",[[9.1,0,0.414213562],[7.6,1.5,0.414213562],[6.1,0,0.414213562],[7.6,-1.5,0.414213562]]],["#ffff00",[[-2.3,3.8,0.414213562],[-3.8,5.3,0.414213562],[-5.3,3.8,0.414213562],[-3.8,2.3,0.414213562]]],["#ffff00",[[5.3,3.8,0.414213562],[3.8,5.3,0.414213562],[2.3,3.8,0.414213562],[3.8,2.3,0.414213562]]],["#ffff00",[[1.5,7.6,0.414213562],[0,9.1,0.414213562],[-1.5,7.6,0.414213562],[0,6.1,0.414213562]]]],"extent":13.5},"a8a6ed1834987f48254b55a8327bbe7f7b2d1f18f714ff6ac19f935538ea6ef4":{"loops":[["#000000",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]],["#ffff00",[[1.5,-7.6,0.414213562],[0,-6.1,0.414213562],[-1.5,-7.6,0.414213562],[0,-9.1,0.414213562]]],["#ffff00",[[-2.3,-3.8,0.414213562],[-3.8,-2.3,0.414213562],[-5.3,-3.8,0.414213562],[-3.8,-5.3,0.414213562]]],["#ffff00",[[5.3,-3.8,0.414213562],[3.8,-2.3,0.414213562],[2.3,-3.8,0.414213562],[3.8,-5.3,0.414213562]]],["#ffff00",[[-6.1,0,0.414213562],[-7.6,1.5,0.414213562],[-9.1,0,0.414213562],[-7.6,-1.5,0.414213562]]],["#ffff00",[[1.5,0,0.414213562],[0,1.5,0.414213562],[-1.5,0,0.414213562],[0,-1.5,0.414213562]]],["#ffff00",[[9.1,0,0.414213562],[7.6,1.5,0.414213562],[6.1,0,0.414213562],[7.6,-1.5,0.414213562]]],["#ffff00",[[-2.3,3.8,0.414213562],[-3.8,5.3,0.414213562],[-5.3,3.8,0.414213562],[-3.8,2.3,0.414213562]]],["#ffff00",[[5.3,3.8,0.414213562],[3.8,5.3,0.414213562],[2.3,3.8,0.414213562],[3.8,2.3,0.414213562]]],["#ffff00",[[1.5,7.6,0.414213562],[0,9.1,0.414213562],[-1.5,7.6,0.414213562],[0,6.1,0.414213562]]]],"extent":13.5},"e8b638f0d68001e1c3e7e2f2bcda83dd1f8a23e2155a41e3f6fd12764926d0bd":{"loops":[["#ff0000",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]],["#ff0000",[[1.5,-7.6,0.414213562],[0,-6.1,0.414213562],[-1.5,-7.6,0.414213562],[0,-9.1,0.414213562]]],["#ff0000",[[-2.3,-3.8,0.414213562],[-3.8,-2.3,0.414213562],[-5.3,-3.8,0.414213562],[-3.8,-5.3,0.414213562]]],["#ff0000",[[5.3,-3.8,0.414213562],[3.8,-2.3,0.414213562],[2.3,-3.8,0.414213562],[3.8,-5.3,0.414213562]]],["#ff0000",[[-6.1,0,0.414213562],[-7.6,1.5,0.414213562],[-9.1,0,0.414213562],[-7.6,-1.5,0.414213562]]],["#ff0000",[[1.5,0,0.414213562],[0,1.5,0.414213562],[-1.5,0,0.414213562],[0,-1.5,0.414213562]]],["#ff0000",[[9.1,0,0.414213562],[7.6,1.5,0.414213562],[6.1,0,0.414213562],[7.6,-1.5,0.414213562]]],["#ff0000",[[-2.3,3.8,0.414213562],[-3.8,5.3,0.414213562],[-5.3,3.8,0.414213562],[-3.8,2.3,0.414213562]]],["#ff0000",[[5.3,3.8,0.414213562],[3.8,5.3,0.414213562],[2.3,3.8,0.414213562],[3.8,2.3,0.414213562]]],["#ff0000",[[1.5,7.6,0.414213562],[0,9.1,0.414213562],[-1.5,7.6,0.414213562],[0,6.1,0.414213562]]]],"extent":13.5},"a81f168a3fa28bd2420be7a7e3c5cb2d006b3af860035c705443fbd14de24ff8":{"loops":[["#000000",[[1.060660172,-11.66726189,0],[11.66726189,-1.060660172,0.414213562],[11.66726189,1.060660172,0],[1.060660172,11.66726189,0.414213562],[-1.060660172,11.66726189,0],[-11.66726189,1.060660172,0.414213562],[-11.66726189,-1.060660172,0],[-1.060660172,-11.66726189,0.414213562]]],["#ff0000",[[1.5,-7.6,0.414213562],[0,-6.1,0.414213562],[-1.5,-7.6,0.414213562],[0,-9.1,0.414213562]]],["#ff0000",[[-2.3,-3.8,0.414213562],[-3.8,-2.3,0.414213562],[-5.3,-3.8,0.414213562],[-3.8,-5.3,0.414213562]]],["#ff0000",[[5.3,-3.8,0.414213562],[3.8,-2.3,0.414213562],[2.3,-3.8,0.414213562],[3.8,-5.3,0.414213562]]],["#ff0000",[[-6.1,0,0.414213562],[-7.6,1.5,0.414213562],[-9.1,0,0.414213562],[-7.6,-1.5,0.414213562]]],["#ff0000",[[1.5,0,0.414213562],[0,1.5,0.414213562],[-1.5,0,0.414213562],[0,-1.5,0.414213562]]],["#ff0000",[[9.1,0,0.414213562],[7.6,1.5,0.414213562],[6.1,0,0.414213562],[7.6,-1.5,0.414213562]]],["#ff0000",[[-2.3,3.8,0.414213562],[-3.8,5.3,0.414213562],[-5.3,3.8,0.414213562],[-3.8,2.3,0.414213562]]],["#ff0000",[[5.3,3.8,0.414213562],[3.8,5.3,0.414213562],[2.3,3.8,0.414213562],[3.8,2.3,0.414213562]]],["#ff0000",[[1.5,7.6,0.414213562],[0,9.1,0.414213562],[-1.5,7.6,0.414213562],[0,6.1,0.414213562]]]],"extent":13.5},"bcb5603312c5d494154ce22f0e917398dd0ec3e1e1e1b5a8ea5305f6c8aed612":{"loops":[["#ffffff",[[-2,-6,0],[2,-6,0.414213562],[3,-5,0],[3,5,0.414213562],[2,6,0],[-2,6,0.414213562],[-3,5,0],[-3,-5,0.414213562]]],["#ffff00",[[1.5,-3.75,0.414213562],[0,-2.25,0.414213562],[-1.5,-3.75,0.414213562],[0,-5.25,0.414213562]]],["#ffff00",[[1.5,0,0.414213562],[0,1.5,0.414213562],[-1.5,0,0.414213562],[0,-1.5,0.414213562]]],["#ffff00",[[1.5,3.75,0.414213562],[0,5.25,0.414213562],[-1.5,3.75,0.414213562],[0,2.25,0.414213562]]]],"extent":6.6000000000000005},"a57408430ff4bc06af209abbf5c2ec100ee3bed9e43e2516b0b61928c6978590":{"loops":[["#ffff00",[[-2,-6,0],[2,-6,0.414213562],[3,-5,0],[3,5,0.414213562],[2,6,0],[-2,6,0.414213562],[-3,5,0],[-3,-5,0.414213562]]]],"extent":6.6000000000000005},"6b9104a11efa2601d1926552ef0aa01aa4494336f3f895a6532cc7b2b23cba9a":{"loops":[["#ffff00",[[-2,-9,0],[2,-9,0.414213562],[3,-8,0],[3,8,0.414213562],[2,9,0],[-2,9,0.414213562],[-3,8,0],[-3,-8,0.414213562]]],["#000000",[[-0.834922043,9,0],[-2,9,0.414213562],[-3,8,0],[-3,6.834922043,0]]],["#000000",[[2.926463234,8.376385277,0.305206133],[2,9,0],[1.285922043,9,0],[-3,4.714077957,0],[-3,2.449922043,0]]],["#000000",[[3,4.064922043,0],[3,6.329077957,0],[-3,0.329077957,0],[-3,-1.935077957,0]]],["#000000",[[3,-0.321077957,0],[3,1.943077957,0],[-3,-4.056922043,0],[-3,-6.321077957,0]]],["#000000",[[-2,-9,0],[-1.293922043,-9,0],[3,-4.706077957,0],[3,-2.441922043,0],[-2.928759879,-8.370681922,0.306887208]]],["#000000",[[0.827922043,-9,0],[2,-9,0.414213562],[3,-8,0],[3,-6.827922043,0]]]],"extent":9.9},"5975b228df5de311412749cec7f2817169d99e4a0bfd0d38da99b3d7e432b2dd":{"loops":[["#ffff00",[[-4.5,-18,0],[4.5,-18,0.414213562],[6,-16.5,0],[6,16.5,0.414213562],[4.5,18,0],[-4.5,18,0.414213562],[-6,16.5,0],[-6,-16.5,0.414213562]]],["#000000",[[-1.670844087,18,0],[-4.5,18,0.414213562],[-6,16.5,0],[-6,13.670844087,0]]],["#000000",[[5.956948533,16.856792619,0.345497568],[4.5,18,0],[2.571844087,18,0],[-6,9.428155913,0],[-6,4.899844087,0]]],["#000000",[[6,8.128844087,0],[6,12.657155913,0],[-6,0.657155913,0],[-6,-3.871155913,0]]],["#000000",[[6,-0.642155913,0],[6,3.886155913,0],[-6,-8.113844087,0],[-6,-12.642155913,0]]],["#000000",[[-4.5,-18,0],[-2.586844087,-18,0],[6,-9.413155913,0],[6,-4.884844087,0],[-5.95985664,-16.844700727,0.347819446]]],["#000000",[[1.655844087,-18,0],[4.5,-18,0.414213562],[6,-16.5,0],[6,-13.655844087,0]]]],"extent":19.8},"ec218dc8231a192e3a6db85847b1e76e2df4d621f391e4c632bcb3aded0fdfd2":{"loops":[["#ffff00",[[-2,-9,0],[2,-9,0.414213562],[3,-8,0],[3,8,0.414213562],[2,9,0],[-2,9,0.414213562],[-3,8,0],[-3,-8,0.414213562]]],["#000000",[[3,6.834922043,0],[3,8,0.414213562],[2,9,0],[0.834922043,9,0]]],["#000000",[[-3,6.834922043,0],[-0.834922043,9,0],[-2,9,0.414213562],[-3,8,0]]],["#000000",[[0,5.448922043,0],[3,2.448922043,0],[3,4.713077957,0],[0,7.713077957,0],[-3,4.713077957,0],[-3,2.448922043,0]]],["#000000",[[0,1.063922043,0],[3,-1.936077957,0],[3,0.328077957,0],[0,3.328077957,0],[-3,0.328077957,0],[-3,-1.936077957,0]]],["#000000",[[0,-3.321077957,0],[3,-6.321077957,0],[3,-4.056922043,0],[0,-1.056922043,0],[-3,-4.056922043,0],[-3,-6.321077957,0]]],["#000000",[[0,-7.706077957,0],[1.293922043,-9,0],[2,-9,0.306887208],[2.928759879,-8.370681922,0],[0,-5.441922043,0],[-2.928759879,-8.370681922,0.306887208],[-2,-9,0],[-1.293922043,-9,0]]]],"extent":9.9},"8dd9135ad5c9e7fadbee05758d37ce326fc7047b7c9477154e0ae722c458ac90":{"loops":[["#ffff00",[[-4.5,-18,0],[4.5,-18,0.414213562],[6,-16.5,0],[6,16.5,0.414213562],[4.5,18,0],[-4.5,18,0.414213562],[-6,16.5,0],[-6,-16.5,0.414213562]]],["#000000",[[6,13.670844087,0],[6,16.5,0.414213562],[4.5,18,0],[1.670844087,18,0]]],["#000000",[[-6,13.670844087,0],[-1.670844087,18,0],[-4.5,18,0.414213562],[-6,16.5,0]]],["#000000",[[0,10.899844087,0],[6,4.899844087,0],[6,9.428155913,0],[0,15.428155913,0],[-6,9.428155913,0],[-6,4.899844087,0]]],["#000000",[[0,2.128844087,0],[6,-3.871155913,0],[6,0.657155913,0],[0,6.657155913,0],[-6,0.657155913,0],[-6,-3.871155913,0]]],["#000000",[[0,-6.642155913,0],[6,-12.642155913,0],[6,-8.113844087,0],[0,-2.113844087,0],[-6,-8.113844087,0],[-6,-12.642155913,0]]],["#000000",[[0,-15.413155913,0],[2.586844087,-18,0],[4.5,-18,0.347819446],[5.95985664,-16.844700727,0],[0,-10.884844087,0],[-5.95985664,-16.844700727,0.347819446],[-4.5,-18,0],[-2.586844087,-18,0]]]],"extent":19.8},"e91bf1fa80a70ac1ff5bedc24e37e829b43712afee93ac308e4f605a290e41e1":{"loops":[["#ffff00",[[-2,-9,0],[2,-9,0.414213562],[3,-8,0],[3,8,0.414213562],[2,9,0],[-2,9,0.414213562],[-3,8,0],[-3,-8,0.414213562]]],["#000000",[[0.834922043,9,0],[3,6.834922043,0],[3,8,0.414213562],[2,9,0]]],["#000000",[[-2.926463234,8.376385277,0],[3,2.449922043,0],[3,4.714077957,0],[-1.285922043,9,0],[-2,9,0.305206133]]],["#000000",[[-3,4.064922043,0],[3,-1.935077957,0],[3,0.329077957,0],[-3,6.329077957,0]]],["#000000",[[-3,-0.321077957,0],[3,-6.321077957,0],[3,-4.056922043,0],[-3,1.943077957,0]]],["#000000",[[2,-9,0.306887208],[2.928759879,-8.370681922,0],[-3,-2.441922043,0],[-3,-4.706077957,0],[1.293922043,-9,0]]],["#000000",[[-0.827922043,-9,0],[-3,-6.827922043,0],[-3,-8,0.414213562],[-2,-9,0]]]],"extent":9.9},"46d07d104347cc1260823b00db73737eae13e0f1cad4c9f11bacce797c8d6df9":{"loops":[["#ffff00",[[-4.5,-18,0],[4.5,-18,0.414213562],[6,-16.5,0],[6,16.5,0.414213562],[4.5,18,0],[-4.5,18,0.414213562],[-6,16.5,0],[-6,-16.5,0.414213562]]],["#000000",[[1.670844087,18,0],[6,13.670844087,0],[6,16.5,0.414213562],[4.5,18,0]]],["#000000",[[-5.956948533,16.856792619,0],[6,4.899844087,0],[6,9.428155913,0],[-2.571844087,18,0],[-4.5,18,0.345497568]]],["#000000",[[-6,8.128844087,0],[6,-3.871155913,0],[6,0.657155913,0],[-6,12.657155913,0]]],["#000000",[[-6,-0.642155913,0],[6,-12.642155913,0],[6,-8.113844087,0],[-6,3.886155913,0]]],["#000000",[[4.5,-18,0.347819446],[5.95985664,-16.844700727,0],[-6,-4.884844087,0],[-6,-9.413155913,0],[2.586844087,-18,0]]],["#000000",[[-1.655844087,-18,0],[-6,-13.655844087,0],[-6,-16.5,0.414213562],[-4.5,-18,0]]]],"extent":19.8}};

// HATCH contours reopened from the released DWG. Preserve the draw order,
// each polyline bulge and drawing-unit origin. No issuer page is embedded.
function pathFor(points){
  const p=v=>Number(v.toFixed(9));
  let d='M'+p(points[0][0])+' '+p(points[0][1]);
  points.forEach(([x,y,b],i)=>{
    const [u,v]=points[(i+1)%points.length];
    if(!b){d+='L'+p(u)+' '+p(v);return}
    const r=p(Math.hypot(u-x,v-y)*(1+b*b)/(4*Math.abs(b)));
    d+='A'+r+' '+r+' 0 '+(Math.abs(b)>1?1:0)+' '+(b>0?1:0)+' '+p(u)+' '+p(v);
  });
  return d+'Z';
}
function symbolFor(row){
  const file=row.sourceFile;
  if(!file?.face)return '';
  if(file.purpose==='Full-size sign'){
    if(!/^[A-Za-z0-9+/]+=*$/.test(file.preview)||![0,90].includes(row.rotation))throw Error('Invalid preview.');
    return '<img width="72" height="72" alt="'+esc(row.line.code)+'" style="object-fit:contain;transform:rotate('+row.rotation+'deg)" src="data:image/png;base64,'+file.preview+'">';
  }
  const original=contours[file.sha256];
  if(!original)throw Error('Drawing preview changed. Review '+row.line.code+'.');
  const markup=original.loops.map(([fill,loop])=>'<path fill="'+fill+'" d="'+pathFor(loop)+'"/>').join('');
  // The thin viewing edge distinguishes same-color reflectors. The CAD
  // contains the corresponding zero-lineweight polyline for every hatch.
  const extent=original.extent;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="'+[-extent,-extent,2*extent,2*extent].join(' ')+
    '" role="img" aria-label="'+esc(row.line.code)+'"><g stroke="#353535" stroke-width="'+extent/65+'" transform="scale(1 -1) rotate('+row.rotation+')">'+markup+'</g></svg>';
}

function legend(rows){
  const manuals=new Map(rows.map(row=>[row.line.area,row.manual]));
  const refs=[...manuals].map(([area,m])=>'<li>'+esc(area)+' · <a href="'+esc(m.url)+'">'+esc(m.name)+'</a> · '+esc(m.date||'Date to confirm')+' · '+esc(m.scope)+'</li>').join('');
  const body=rows.map(row=>{
    const {line:r,qty,rotation,path,sourceFile,catalogOriginal,comparison}=row;
    const source=/^https:\/\//.test(r.source)?'<a href="'+esc(r.source)+'">'+esc(r.issuer)+'</a>':esc(r.issuer);
    const size=/^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/.test(r.size)?r.size+' in':r.size;
    const agencyFile=/^https:\/\//.test(r.file)?'<br><a href="'+esc(r.file)+'">Issuer '+esc(r.fileType)+'</a>':'';
    const file=path?'<a href="'+esc(path)+'">'+esc(path.slice(11))+'</a><br>'+
      (rotation?'Rotate '+rotation+'° at insertion. ':'')+esc(sourceFile.note):catalogOriginal?
        '<a href="https://streetdesignstudio.github.io'+esc(catalogOriginal)+'">Original catalog DWG</a><br>'+esc(comparison):
        'No matched SDS DWG';
    return '<tr><td>'+symbolFor(row)+'</td><td>'+esc(r.area)+' · '+source+'<br>'+esc(r.edition)+'</td><td><b>'+esc(r.code)+'</b><br>'+
      esc(r.title)+'</td><td>'+esc(size)+'</td><td>'+qty+'</td><td>'+
      esc([r.sheet,r.page?'p. '+r.page:'',r.warning].filter(Boolean).join(' · '))+'</td><td>'+file+agencyFile+'</td></tr>';
  });
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>Issuer sign legend</title><style>body{font:15px/1.4 system-ui;color:#173d38;max-width:1120px;margin:3% auto;padding:1em}'+
    'table{width:100%;border-collapse:collapse}th,td{padding:.65em;text-align:left;vertical-align:top;border-bottom:1px solid #a3c9be;overflow-wrap:anywhere}'+
    'th{background:#e6f2ee}a{color:#00584f}tr{break-inside:avoid}@media print{body{font:10pt/1.35 sans-serif;margin:0;padding:0}@page{size:landscape}}</style>'+
    '<h1>Issuer sign legend</h1><p>Confirm the edition, current adoption and size with each issuer. Review inspection findings in placements.json. Marker previews show actual CAD contours with thin viewing edges. Native insert and plot checks are pending.</p>'+
    '<table><thead><tr><th>DWG</th><th>Issuer</th><th>Sign</th><th>Size</th><th>Qty</th><th>Drawing and notes</th><th>Original file</th></tr></thead><tbody>'+body.join('')+'</tbody></table><h2>Manuals and rules</h2><p>Confirm applicability to the project date. Drawing revisions and local adoption can differ from the dates below.</p><ul>'+refs+'</ul></html>';
}
async function build(rows,csv,folder){
  const files=Object.create(null),byHash=new Map(),byName=new Map();
  if(!Array.isArray(rows)||!rows.length)throw Error('Add a sign first.');
  if(folder&&!SSSPalettePack.folderOk(folder))throw Error('Enter a full Windows folder or clear the palette folder.');
  for(const row of rows){
    const file=row.sourceFile;
    if(!file){row.path=null;continue}
    const base=file.url.split('/').pop(),name=base.toLowerCase();
    const prior=byHash.get(file.sha256);
    if((prior?.sourceFile.face||file.face)&&prior&&prior.sourceFile.face!==file.face)throw Error('Conflicting drawing identity.');
    if(byName.has(name)&&byName.get(name)!==file.sha256)throw Error('Two files claim '+base+'. Choose a single variant.');
    byName.set(name,file.sha256);
    row.path=prior?.path||'individual/'+base;
    if(!prior)byHash.set(file.sha256,row);
  }
  const unique=[...byHash.values()];
  if(!unique.length&&folder)throw Error('No matched DWGs for this palette. Clear the folder to save the legend.');
  let next=0;
  async function take(){
    while(next<unique.length){
      const row=unique[next++];
      files[row.path]=await fetchOriginal(row.sourceFile);
    }
  }
  await Promise.all(Array.from({length:Math.min(unique.length,4)},take));
  files['schedule.csv']=encode('\ufeff'+csv);
  files['legend.html']=encode(legend(rows));
  const fonts=unique.map(r=>r.sourceFile.font).filter(Boolean);
  const install=new Map();
  for(const f of fonts){
    if(!['SDS-SHS-C60-STOP.ttf','SDS-Issuer-fonts.zip'].includes(f.file)||
       install.has(f.file)&&install.get(f.file).sha256!==f.sha256)throw Error('Check sign font.');
    install.set(f.file,f);
  }
  for(const f of install.values()){
    const response=await fetch('/downloads/sign-faces/'+f.file,{redirect:'error',signal:AbortSignal.timeout(30000)});
    const data=new Uint8Array(await response.arrayBuffer());
    if(!response.ok||data.length!==f.bytes||await hash(data)!==f.sha256)throw Error('Check sign font download.');
    files[f.file]=data;
  }
  if(install.size)files['INSTALL-FONT.txt']=encode([...install.values()].map(f=>f.scope+'\r\n'+f.source).join('\r\n\r\n'));
  files['placements.json']=encode(JSON.stringify({units:'inches',origin:[0,0,0],nativeVerified:false,
    uniqueDWGs:unique.length,rows},null,2));
  if(folder){
    const tools=unique.map(r=>{
      const base=r.path.slice('individual/'.length),name=base.slice(0,-4);
      const labels=rows.filter(x=>x.path===r.path).map(x=>x.line.area+' '+x.line.code+' · '+x.line.size+(x.rotation?' · turn '+x.rotation+'°':''));
      return {name,label:name,description:r.sourceFile.purpose+' · '+labels.join(' / '),group:r.sourceFile.purpose,layer:'P-SIGN',scale:1,original:true,file:base};
    });
    tools.sort((a,b)=>a.group.localeCompare(b.group)||a.name.localeCompare(b.name));
    const pack=await SSSPalettePack.add(files,tools,{stem:'SDS-SIGNS',folder,title:'Issuer signs'});
    files['TOOL-PALETTES/README.txt']=encode('Use file scale in an inch drawing. Markers use physical inches. Catalog legend cells use plotted inches and cannot set construction dimensions. Apply rotations from the legend after insertion. Each tool uses one source DWG. Native verification pending.\r\n'+
      pack.text.split('\r\n').filter(s=>/^(?:[1-3]\.|Tool palette:)/.test(s)).join('\r\n'));
  }
  return {bytes:fflate.zipSync(files,{level:3,mtime:new Date(1980,0,1)}),count:unique.length,
    unmatched:rows.filter(x=>!x.path).length};
}
self.onmessage=async({data})=>{
  try{
    const {bytes,count,unmatched}=await build(data.rows,data.csv,data.folder);
    self.postMessage({bytes,count,unmatched},[bytes.buffer]);
  }catch(error){self.postMessage({error:error.message})}
};
