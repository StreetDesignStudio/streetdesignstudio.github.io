import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const src=readFileSync('public/js/west-inspect.js','utf8');
const repair=runInNewContext(src+'\nrepairHatchWeights',{self:{},TextDecoder,Uint8Array});
const top=[[0,'SECTION'],[2,'ENTITIES'],[0,'HATCH'],[5,'1A2'],[100,'AcDbEntity'],[8,'PRØFILE'],[100,'AcDbHatch'],[91,1],[92,1],[93,1]];
const edge=[[72,4],[94,2],[73,1],[74,0],[95,6],[96,3],[40,0],[40,0],[40,0],[40,1],[40,1],[40,1],[10,1],[20,2],[40,1],[10,2],[20,3],[40,0.7071067811865475],[10,3],[20,2],[40,1],[97,0]];
const tail=[[97,0],[75,1],[76,1],[0,'ENDSEC'],[0,'EOF']];
const fixture=[...top,...edge,...tail];
const bytes=(list,eol='\n')=>new TextEncoder().encode(list.map(([k,v])=>String(k).padStart(3)+'\n'+v+'\n').join('').replaceAll('\n',eol));
const map=(n,k,v)=>fixture.map((p,i)=>i===n?[k,v]:p);
const unchanged=items=>{const src=bytes(items),backup=src.slice();assert.equal(repair(src),src);assert.deepEqual(src,backup)};
for(const eol of ['\n','\r\n']){
 const old=bytes(fixture,eol),saved=old.slice();
 const corrected=repair(old);assert.deepEqual(old,saved);
 assert.deepEqual(corrected,bytes(fixture.map(([k,v],i)=>[[24,27,30].includes(i)?42:k,v]),eol));
 assert.equal(repair(corrected),corrected);
}
const negatives=[
 map(1,2,'HEADER'),map(2,0,'LWPOLYLINE'),map(6,100,'AcDbSpline'),map(6,102,'{ACAD_REACTORS'),
 map(7,91,2),map(8,92,3),map(9,93,2),map(10,72,2),map(11,94,1),
 map(12,73,0),map(13,74,1),map(14,95,7),map(15,96,4),map(16,40,'NaN'),map(18,40,-1),
 map(22,10,'Infinity'),map(23,21,2),map(24,40,-1),map(27,40,0),map(30,42,1),map(31,97,2),map(32,97,1),
 map(33,75,4),fixture.slice(0,-1),fixture.slice(0,29),[...fixture,[0,'LINE']],
 [...map(9,93,2).slice(0,32),...edge.slice(0,-1),...tail],
 [...map(9,93,2).slice(0,32),...edge.map(([k,v],i)=>[i===20?42:k,v]),...tail]
];
for(const neg of negatives)unchanged(neg);
console.log('PASS',negatives.length,'non-matches, 2 newline forms, Unicode preservation, idempotence and original bytes');
