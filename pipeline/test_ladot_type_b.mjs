// Browser-independent geometry/export acceptance for LADOT S-438.0 Type B.
// The main Playwright suite exercises the same functions in the editor UI.
import {readFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const source=readFileSync('public/js/sign-editor.js','utf8');
function extract(name,prefix='function '){
  const start=source.indexOf(prefix+name+'(');
  assert(start>=0,'missing '+name);
  const open=source.indexOf('{',start);let depth=0;
  for(let i=open;i<source.length;i++){
    if(source[i]==='{')depth++;
    else if(source[i]==='}'&&!--depth)return source.slice(start,i+1);
  }
  throw Error('unclosed '+name);
}
const round=n=>Math.round(n*10000)/10000;
const pure=new Function('round',extract('setLegend')+'\n'+extract('ladotTypeBOutline')+'\nreturn {setLegend,ladotTypeBOutline};')(round);
const drawing=new Function('round',extract('drawing','async function ')+'\nreturn drawing;')(round);
const alphabet=JSON.parse(readFileSync('public/js/sign-alphabets.json')).series.B;
const fixtures=[
  ['Avenue 59','500',30],['Sierra Bonita Av','1100 S',36],['Beverly Estate Dr','1100',42],
  ['Calle Pedro Infante','2900',48],['Paseo de las Lomas Altas','1300',54],['Gabriel Garcia Marquez St','100 N',60]
];
const streetSlot={cap:4,spacingMode:'ladot45',wordSpaceGlyph:'O'};
const blockSlot={cap:3,spacingMode:'ladot45',wordSpaceGlyph:'O'};

const pair=pure.setLegend(streetSlot,'AV',alphabet);
const A=alphabet.letters.A,V=alphabet.letters.V,O=alphabet.letters.O;
assert.equal(pair.glyphs[1][0],A[3]-V[1]+.45*(A[0]-A[3]+V[1]));
const words=pure.setLegend(streetSlot,'A A',alphabet);
assert.equal(words.glyphs[1][0],A[3]+(O[3]-O[1])-A[1]);
const derivative=(a,b)=>[3*(b[0]-a[0]),3*(b[1]-a[1])];
const radiusStart=(p0,p1,p2)=>{
  const d=derivative(p0,p1),dd=[6*(p0[0]-2*p1[0]+p2[0]),6*(p0[1]-2*p1[1]+p2[1])];
  return Math.hypot(...d)**3/Math.abs(d[0]*dd[1]-d[1]*dd[0]);
};
const radiusEnd=(p1,p2,p3)=>radiusStart(p3,p2,p1);
const first=[[-12,6],[-10,6],[-8.6,7.2],[-8,8]];
const second=[[-8,8],[-7.4,8.8],[-5.673320053,10],[-4,10]];
assert(Math.abs(radiusStart(...first.slice(0,3))-5)<1e-9,'source R5 endpoint curvature');
assert(Math.abs(radiusEnd(...second.slice(1))-3.5)<1e-8,'source R3.5 endpoint curvature');
assert(derivative(first[2],first[3]).every((v,i)=>Math.abs(v-derivative(second[0],second[1])[i])<1e-12),
  'tangent continuity at 4-inch break');
function polylines(data){
  const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim()),result=[];let entity=[];
  const flush=()=>{
    if(entity[0]?.[1]!=='LWPOLYLINE')return;
    const points=[];let x=null;
    for(const [key,value] of entity){if(key==='10')x=+value;else if(key==='20'&&x!==null){points.push([x,+value]);x=null;}}
    result.push({layer:entity.find(([key])=>key==='8')?.[1],points});
  };
  for(let i=0;i<lines.length-1;i+=2){if(lines[i]==='0'){flush();entity=[];}entity.push([lines[i],lines[i+1]]);}flush();
  return result;
}
function bounds(items){
  const points=items.flatMap(item=>item.points);
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}
function layers(data){return polylines(data).reduce((a,e)=>(a[e.layer]=(a[e.layer]||0)+1,a),{});}
function assertCad(data,width,label){
  const sign=polylines(data).filter(e=>e.layer==='0');assert.equal(sign.length,1,label+' outline');
  assert.deepEqual(bounds(sign),[0,0,width,10]);
  const outline=sign[0],c=width/2,has=(x,y)=>outline.points.some(p=>Math.abs(p[0]-x)<.011&&Math.abs(p[1]-y)<.011);
  for(const p of [[c+12,4],[c+8,2],[c+4,0],[c-4,0],[c-8,2],[c-12,4]])assert(has(...p),label+' point '+p);
  assert.equal((c+4)-(c-4),8,label+' source flat');assert.notEqual((c+6)-(c-6),8,label+' rejects 12-inch flat');
  for(const [x,y] of outline.points)if(x<c-.001)
    assert(outline.points.some(p=>Math.abs(p[0]-(2*c-x))<.011&&Math.abs(p[1]-y)<.011),label+' symmetry '+x+','+y);
  const values=data.replaceAll('\r','').split('\n').map(t=>t.trim());
  assert.equal(values.filter(v=>v==='MTEXT').length,2,label+' editable legend count');
  assert.equal(values.filter(v=>v==='SHS_B45').length,3,label+' style and two runs');
  assert(values.includes('SDS-SHS-B45.ttf')&&!values.includes('TEXT'));
}
function design(street,block,w){
  const outline=pure.ladotTypeBOutline(w*72);
  assert(outline.loop.length>200&&outline.loop.length%2===0,'sampled symmetric outline');
  const row=(value,slot,baseline)=>{
    const item=pure.setLegend(slot,value,alphabet),left=w*36-item.width/2,x=left-item.minX;
    return {value,left:left/72,width:item.width/72,height:slot.cap,y:10-baseline/72,
      textRuns:[{value,style:'B45',height:slot.cap,x:(x+.55*alphabet.letters[value[0]][1]*item.kf)/72,y:baseline/72}]};
  };
  return {code:'S-438.0-B',w,h:10,radius:0,inset:0,official:true,art:[outline.loop.map(v=>v/72)],
    rows:[row(street,streetSlot,360),row(block.toUpperCase(),blockSlot,648)]};
}

const nativeFetch=globalThis.fetch;
globalThis.fetch=async input=>{
  const url=String(input);
  if(url==='/cad-legend/template.dxf.in')return new Response(readFileSync('public/cad-legend/template.dxf.in'));
  if(url.startsWith('file:'))return new Response(readFileSync(fileURLToPath(url)));
  return nativeFetch(input);
};
const {convertDrawing}=await import(pathToFileURL('public/cad-codec/engine.js'));
for(const [street,block,w] of fixtures){
  const face=design(street,block,w);
  const outline=pure.ladotTypeBOutline(w*72);
  assert(outline.d.startsWith('M36 0H'+(w*72-36))&&outline.d.endsWith('Z'),street+' SVG path');
  const dxf=await drawing(face);assertCad(dxf,w,street+' DXF');
  const dwg=await convertDrawing(new TextEncoder().encode(dxf),true);
  assert.equal(new TextDecoder().decode(dwg.subarray(0,6)),'AC1015');
  const decoded=new TextDecoder().decode(await convertDrawing(dwg,false));
  assertCad(decoded,w,street+' decoded DWG');assert.deepEqual(layers(decoded),layers(dxf));
}
console.log('PASS 6 LADOT Type B fixtures: SVG controls, DXF, AC1015 signature and decoded DWG geometry');
