import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {screens} from '../public/js/map/pilot-screen.js';
import {pilotDrawing,pilotData} from '../public/js/map/pilot-hold.js';
const read=file=>readFile(new URL('../public/poc/'+file,import.meta.url));
const records=s=>s.split('\n2\nENTITIES\n')[1].split('\n0\nENDSEC')[0]
  .split(/^0\n(?=LWPOLYLINE\n|CIRCLE\n|TEXT\n)/m).slice(1).map(v=>{
    const [kind,...fields]=v.trimEnd().split('\n'),out=[kind];
    for(let i=0;i<fields.length;i+=2)
      if(!['5','330','100'].includes(fields[i]))out.push(fields[i],fields[i+1]);
    return out.join('\n');
  });
for(const [slug,features,points,removed] of [
  ['westwood-blvd',658,489,2206],['sunset-blvd',8212,2982,13360],
  ['cesar-chavez-ave',1884,613,2956],['la-existing-conditions',51,62,91]
]){
  test(slug+' withholds paint and unresolved records and preserves every eligible DXF entity',async()=>{
    for(const [name,n] of [['existing-conditions',features],['raw-observations',points]]){
      const file=name+'.geojson',data=await read(slug+'/'+file);
      const raw=JSON.parse(data),clean=await pilotData(slug,file,data);
      assert.equal(clean.feature_count,n);
      assert.equal(clean.features.length,n);
      assert.deepEqual(clean.features,raw.features.filter(f=>!['pavement_marking','crosswalk'].includes(f.properties.asset_type)
        &&!(name==='raw-observations'&&f.properties.asset_type==='curb_ramp')
        &&!Object.hasOwn(screens[slug].issues,f.properties.id)));
    }
    const bytes=await read(slug+'/existing-conditions.dxf');
    const before=records(bytes.toString()),after=records(await pilotDrawing(slug,bytes));
    assert.equal(before.length-after.length,removed);
    const excluded=new Set(screens[slug].ranges.flatMap(([start,n])=>Array.from({length:n},(_,i)=>i+start)));
    assert.deepEqual(after,before.filter((s,i)=>!excluded.has(i)&&!s.includes('\n8\nE-STRP\n')));
    bytes[12]^=1;
    await assert.rejects(pilotDrawing(slug,bytes),/Changed pilot archive/);
  });
}
test('legacy inventory links to the city map without inspection tools or unfiltered export links',async()=>{
  const html=(await read('index.html')).toString();
  assert.equal(html.match(/data-section-identity=/g)?.length,1);
  assert.equal(html.match(/<main>[\s\S]*?<\/main>/)[0].match(/<h1>/g)?.length,1);
  assert.match(html,/href="\/map\/\?reach=city"/);
  assert.doesNotMatch(html,/\?review=|Review intersections/);
  assert.doesNotMatch(html,/\s(?:src|href)="(?:\$\{|[^"]+existing-conditions\.)/);
  await assert.rejects(pilotData('westwood-blvd','existing-conditions.geojson',new Uint8Array([1])),/Changed pilot/);
});
