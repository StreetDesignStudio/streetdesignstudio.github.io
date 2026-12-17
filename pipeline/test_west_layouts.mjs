// Standalone, network-free DXF inventory regression. Run from repo root.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const worker=readFileSync('public/js/west-inspect.js','utf8');
const inventory=runInNewContext(worker+'\ninventory',{self:{},TextDecoder});
const cols=[1001,'ACAD',1000,'ACAD_MTEXT_COLUMNS_BEGIN',1005,'b',1000,'ACAD_MTEXT_COLUMNS_END'];
const data=[
  0,'SECTION',2,'TABLES',0,'LAYER',2,'0',
  0,'BLOCK_RECORD',5,'20',2,'*Paper_Space',340,'21',
  0,'BLOCK_RECORD',5,'30',2,'*Paper_Space17',340,'31',
  0,'BLOCK_RECORD',5,'40',2,'Detail',340,'0',
  0,'ENDSEC',0,'SECTION',2,'BLOCKS',
  0,'BLOCK',2,'Detail',330,'40',0,'LINE',5,'A0',67,1,0,'ENDBLK',
  0,'BLOCK',2,'*Paper_Space17',102,'{ACAD_REACTORS',330,'40',102,'}',330,'30',
  0,'INSERT',5,'A1',2,'Detail',0,'ATTRIB',5,'A2',0,'SEQEND',
  0,'VIEWPORT',5,'A3',0,'ENDBLK',0,'ENDSEC',
  0,'SECTION',2,'ENTITIES',0,'LINE',5,'C',8,'Road',
  0,'VIEWPORT',5,'a3',330,'30',
  0,'MTEXT',5,'A',67,1,...cols,
  0,'MTEXT',5,'B',330,'20',
  0,'ENDSEC',0,'SECTION',2,'OBJECTS',
  0,'LAYOUT',5,'31',100,'AcDbLayout',1,'Sheet B',71,2,
  0,'LAYOUT',5,'21',100,'AcDbPlotSettings',1,'Ignored',100,'AcDbLayout',1,'Sheet A',71,1,
  0,'ENDSEC',0,'EOF'
];
const parse=rows=>inventory(Buffer.from(rows.join('\r\n')+'\r\n'));
const got=parse(data);
assert.equal(got.paper,3);
assert.equal(got.model,1);
assert.equal(got.linkedColumns,1);
assert.deepEqual(Array.from(got.sheets,p=>Array.from(p)),[['Sheet A',1],['Sheet B',2]]);
// Ignore unrelated XDATA handles and links into other layouts.
for(const [from,to] of [['ACAD','OTHER'],['b','A1'],['b','A'],['ACAD_MTEXT_COLUMNS_BEGIN','OTHER']]){
  const result=parse(data.map(v=>v===from?to:v));
  assert.equal(result.linkedColumns,0);
  assert.equal(result.paper,4);
}
const separate=data.slice();
separate[separate.indexOf('B')+2]='30';
assert.equal(parse(separate).linkedColumns,0);
assert.throws(()=>parse(data.slice(0,-2)),/Incomplete drawing/);
console.log('PASS named layouts, tab order, nested blocks, repeated handles, reactors, linked columns and invalid references');

// Keep valid and out-of-range leaders distinct, including nested blocks.
for(const [value,blocked] of [['0',false],['-321.75',false],['5.3E+115',true],['-3E+137',true],['NaN',true]]){
  const sample=data.slice();
  sample.splice(sample.indexOf('ENDBLK')-1,0,0,'MULTILEADER',5,'CD',22,value);
  assert.equal(parse(sample).invalidLeader,blocked);
}
console.log('PASS malformed leader detection');
