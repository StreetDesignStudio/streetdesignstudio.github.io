import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { importDwg, exportDwg, isDwgBinary } from '../engine/dwg-codec.mjs';
import { evaluateDynamicBlockLocal, buildDynamicPropsForBlock } from '../engine/dynamic-blocks.mjs';
import { getDxfValue } from '../engine/geometry.mjs';

const { LibreDwg, Dwg_File_Type } = await import(pathToFileURL(path.resolve('lab/autolisp/node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js')).href);
const libredwg = await LibreDwg.create();

// 1. DYNAMIC-SOURCE.dwg vs data/reference/dynamic-families.json
const dynSrcBytes = fs.readFileSync('build-kit/dynamic/DYNAMIC-SOURCE.dwg');
const dynDb = importDwg(dynSrcBytes, { name: 'DYNAMIC-SOURCE.dwg' });
const rootD = dynDb.dictionaries.get(dynDb.namedObjDictId);
const famEntry = rootD.entries.get('DYN_FAMILIES');
const famDict = famEntry ? dynDb.dictionaries.get(famEntry.enameId) : null;
const refFams = JSON.parse(fs.readFileSync('data/reference/dynamic-families.json', 'utf8'));
console.log('=== 1. DYNAMIC-SOURCE.dwg ===');
console.log('Entities:', dynDb.getTopLevelEntities().length, 'Blocks:', dynDb.tables.BLOCK.size, 'Layers:', dynDb.tables.LAYER.size);
console.log('DYN_FAMILIES entries:', famDict?.entries?.size, 'ref dynamic-families.json count:', Array.isArray(refFams) ? refFams.length : Object.keys(refFams).length);
const f0Rec = famDict ? dynDb.entityMap.get(famDict.entries.get('F000').enameId) : null;
console.log('F000 DXF sample:', f0Rec?.dxf?.slice(0, 10));

// 2. DYNBLK-ARROW-LT.dwg evaluation & property changes!
const arrowBytes = fs.readFileSync('public/blocklab/dwg/DYNBLK-ARROW-LT.dwg');
const arrowDb = importDwg(arrowBytes, { name: 'DYNBLK-ARROW-LT.dwg' });
const arrowBlk = arrowDb.tables.BLOCK.get('DYNBLK-ARROW-LT');
const arrowProps = buildDynamicPropsForBlock(arrowBlk);
console.log('\n=== 2. DYNBLK-ARROW-LT.dwg ===');
console.log('isDynamic:', arrowBlk.isDynamic, 'block entities:', arrowBlk.entities.length);
console.log('dynamic props:', arrowProps.map(p => ({ name: p.name, value: p.value, allowed: p.allowedValues?.length })));
const evalDefault = evaluateDynamicBlockLocal(arrowBlk, arrowProps);
const propsRot90 = arrowProps.map(p => p.paramType === 'ROTATION' ? { ...p, value: Math.PI / 2 } : p);
const evalRot90 = evaluateDynamicBlockLocal(arrowBlk, propsRot90);
const propsRight = arrowProps.map(p => p.paramType === 'VISIBILITY' ? { ...p, value: 'RIGHT TURN' } : p);
const evalRight = evaluateDynamicBlockLocal(arrowBlk, propsRight);
console.log('Default eval ents:', evalDefault.entities.length, 'grips:', evalDefault.grips.length, 'first pt:', evalDefault.entities[0]?.dxf?.find(p => p[0] === 10)?.[1]);
console.log('Rot90 eval ents:', evalRot90.entities.length, 'first pt:', evalRot90.entities[0]?.dxf?.find(p => p[0] === 10)?.[1]);
console.log('RIGHT TURN eval ents:', evalRight.entities.length, 'first pt:', evalRight.entities[0]?.dxf?.find(p => p[0] === 10)?.[1]);

// 3. Round-trip exportDwg -> importDwg + LibreDWG!
const exported = exportDwg(arrowDb, { version: 'AC1015' });
const rtDb = importDwg(exported);
const rtBlk = rtDb.tables.BLOCK.get('DYNBLK-ARROW-LT');
const rtProps = buildDynamicPropsForBlock(rtBlk);
const ab = exported.buffer.slice(exported.byteOffset, exported.byteOffset + exported.byteLength);
const ptr = libredwg.dwg_read_data(ab, Dwg_File_Type.DWG);
let lVer = null, lEnts = -1;
if (ptr) { lVer = libredwg.dwg_get_version_type(ptr)?.hdr; lEnts = libredwg.convert(ptr).entities?.length ?? 0; libredwg.dwg_free(ptr); }
console.log('\n=== 3. Round-Trip exportDwg(AC1015) ===');
console.log('isDwgBinary:', isDwgBinary(exported), 'bytes:', exported.length);
console.log('Re-imported via acad-ts: blocks=', rtDb.tables.BLOCK.size, 'DYNBLK-ARROW-LT isDynamic=', rtBlk?.isDynamic, 'props=', rtProps.map(p => p.name));
console.log('Verified via LibreDWG: ver=', lVer, 'modelSpace ents=', lEnts);
