import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assetGroups,assetParts,assetExports,referenceMembers,selectionQuery,streetMembers,referenceSummary,requestedAssets} from '../public/js/map/asset-layers.js';
import {ROWS,agencySignFilter,inventoryFilter,panelEntries} from '../public/js/map/presentation.js';
import {collectCADLayers,matchesFilter} from '../public/js/map/cad-sources.js';
import {createProjector,prepareDrawing} from '../public/js/map/cad-geometry.js';
import {createMapDxf} from '../public/js/map/cad-writer.js';
import {layoutSheets,projectedBounds,buildSheetSet} from '../public/js/map/sheet-layout.js';
import {createSheetDxf} from '../public/js/map/sheet-dxf.js';
import {buildWorkspaceTransferPayload} from '../public/js/map/cad-export.js';
import {resolveTaskPreset} from '../public/js/map/task-presets.js';
import {pavementStatus} from '../public/js/map/la-review.js';

const read=async file=>JSON.parse(await readFile(new URL('../'+file,import.meta.url)));
const entries=panelEntries((await read('data/reference/map/basemap-layers-20261206.json')).layers);
const refs=new Map(entries.map(s=>[s.id,s]));
const references={isReady:id=>refs.has(id),subs:id=>[...new Set(refs.get(id).tiles.map(t=>t.sub).filter(Boolean))]};
const saved=await read('data/reference/map/street-layer-snapshot-20261205.json');
const old=saved.registry.layers.filter(s=>!['ladot_stop_yield','osm_control'].includes(s.id));
const current=[...ROWS.flatMap(g=>g.rows.flatMap(r=>r.data||[])),'socal_centerlines'].map(id=>({id}));
const registry=specs=>({specs:Object.fromEntries(specs.map(s=>[s.id,s])),isReady:()=>true,categories:()=>null,groupColor:()=>''});
const rowsFor=(specs,ref=references)=>assetGroups(ref,registry(specs)).flatMap(g=>g.rows);
const rows=rowsFor(current),row=id=>rows.find(r=>r.id===id);
const bounds=[-118.3377,34.2135,-118.3349,34.2157];

test('each ready member has exactly one owner. No layer or component depends on its source city',()=>{
  for(const specs of [old,current]){
    const data=registry(specs),groups=rowsFor(specs);
    assert.deepEqual(groups.flatMap(r=>r.ref).sort(),[...refs.keys()].sort());
    assert.deepEqual(groups.flatMap(r=>r.data).sort(),specs.map(s=>s.id).filter(id=>id!=='socal_centerlines').sort());
    for(const r of groups){
      const labels=assetParts(r,references,data).map(p=>p.label);
      assert.equal(new Set(labels).size,labels.length);
      assert.doesNotMatch([r.name,...labels].join('|'),/Burbank|Pasadena|Los Angeles|Other counties|Santa Monica|Glendale|county|agency|LADOT/i);
    }
  }
  for(const id of ['curbs','back_sidewalk','driveways','hydrants','street_trees','parcels','street_lights','utility_poles','red_curb','street_names','centerlines','parking_meters'])
    assert.deepEqual(assetParts(row(id),references,registry(current)),[],id);
  const signals=assetParts(row('signals'),references,registry(current));
  assert.deepEqual(signals.find(p=>p.label==='Signal poles and heads').targets.map(t=>t.id),['signals','burpas_signals']);
  assert.ok(signals.some(p=>p.label==='Signalized intersections'));
  assert.equal(assetParts(row('transit_stops'),references,registry(current)).find(p=>p.label==='Shelters').targets.length,2);
  assert.equal(rowsFor(current,null).find(r=>r.id==='centerlines').data[0],'socal_centerlines');
});

test('old source links expand in either direction, including mixed selections and both street catalogs',()=>{
  const ids=referenceMembers(['burpas_curbs','hydrants','burpas_lights','red_curb','curb_ramps']);
  for(const id of ['curbs','burpas_curbs','osm_kerbs','hydrants','burpas_hydrants','street_lights','burpas_lights','pasadena_curb_markings','burpas_curb_paint','burpas_curb_ramps'])assert.ok(ids.includes(id),id);
  assert.ok(!ids.includes('ramp_inventory'));
  assert.deepEqual(referenceMembers(['ramp_inventory']),['ramp_inventory']);
  const members=streetMembers(['smgov_meters','lacity_speeds'],registry(current).specs);
  assert.deepEqual(members.sort(),['socal_parking_meters','socal_speeds_combined']);
  const restored=streetMembers(members,registry(old).specs);
  assert.ok(restored.includes('pasadena_meters')&&restored.includes('ladot_meters')&&!restored.includes('pasadena_meter_districts'));
  assert.deepEqual(selectionQuery(ids,restored),{r:'curbs,hydrants,street_lights,red_curb,curb_ramps_standardized',l:'socal_speeds_combined,socal_parking_meters'});
  const signals=resolveTaskPreset('signals',{streetSpecs:registry(old).specs,streetReady:()=>true});
  assert.deepEqual(signals.street,['ladot_signals','county_signals']);
  assert.deepEqual(streetMembers(['ladot_stop_yield','osm_control'],registry(current).specs),[]);
});

test('missing inputs resolve to the matching asset without guessing at unrelated overlays',()=>{
  const requested=query=>[...requestedAssets(new URLSearchParams(query))];
  assert.deepEqual(requested('r=none&l=socal_signs,smgov_meters,socal_street_lights'),['signs','parking_meters','street_lights']);
  assert.deepEqual(requested('r=burpas_lights,curbs&l=socal_street_lights'),['street_lights','curbs']);
  assert.deepEqual(requested('r=ramp_inventory,pavement_markings&l=socal_transit_stops,ladot_stop_yield'),[]);
});

test('one visible record summary preserves separate source dates without claiming a unique asset count',()=>{
  const [one,...rest]=referenceSummary(['hydrants','burpas_hydrants'].map((id,i)=>({id,sourceDate:String(2020+i),count:2,
    kinds:[['fire_hydrant',2]],publishedCount:4,minzoom:16+i,belowMinZoom:i===1})));
  assert.equal(rest.length,0);assert.equal(one.title,'Fire hydrants');assert.equal(one.sources.length,2);
  assert.equal(one.count,4);assert.equal(one.publishedCount,null);
  assert.deepEqual(one.kinds,[['fire_hydrant',4]]);assert.equal(one.belowMinZoom,false);
});

test('one sign class switch works on both formats and retains the regional status screen',()=>{
  const p={label:'R1-1',asset_type:'mutcd_sign',sgn_code:'R1-1',status:'ACTIVE',sgn_status:'OPERATING'};
  const hidden=['Stop signs'];
  assert.ok(!refs.get('signs').tiles.some(t=>!hidden.includes(t.sub)&&matchesFilter(p,t.filter)));
  const filter=['all',inventoryFilter('socal_signs'),agencySignFilter(hidden)];
  assert.equal(matchesFilter(p,filter),false);
  assert.equal(matchesFilter({...p,sgn_code:'R2-1'},filter),true);
  assert.equal(matchesFilter({...p,sgn_code:'R2-1',status:'RETIRED'},filter),false);
});

test('one CAD layer retains source identity, stacked faces, input-specific dates and source flags',async()=>{
  const geometry={type:'Point',coordinates:[-118.336,34.214]};
  const feature=properties=>({type:'Feature',properties,geometry});
  const groups=assetExports(rows,[
    {id:'reference-signs',sourceDate:'2019',features:[feature({facing:0,label:'R1-1'}),feature({facing:180,label:'R1-1'}),feature({label:'R1-1',facing:0})]},
    {id:'street-socal_signs',since:2022,sourceDate:'2026',features:[feature({year:2018}),feature({year:2024,source_id:1,jurisdiction:'LA',qc_status:'flagged'})]},
    {id:'reference-street_names',tiles:[]}]);
  assert.equal(groups.length,1);
  const input=await collectCADLayers(groups,bounds);
  assert.deepEqual(input.sources.map(s=>[s.layerId,s.sourceDate,s.features]),[['asset-signs','2019',3],['asset-signs','2026',1]]);
  const drawing=prepareDrawing(input.layers,bounds);
  assert.equal(drawing.layers[0].features.length,3);
  assert.equal(drawing.stats.duplicatesRemoved,1);
  const {dxf,summary}=createMapDxf(drawing);
  assert.deepEqual(summary.layers.map(x=>x.name),['Signs']);
  const layout=layoutSheets(projectedBounds(bounds,'EPSG:2229'),'ansi-b',40);
  const sheet=createSheetDxf(buildSheetSet(layout,{drawing}));
  for(const output of [dxf,sheet.dxf]){
    for(const text of ['input=reference-signs','input=street-socal_signs','jurisdiction=LA','qc_status=flagged','facing=180'])
      assert.ok(output.includes(text),text);
    assert.equal((output.match(/layer=asset-signs/g)||[]).length,3);
  }
  await assert.rejects(collectCADLayers([{...groups[0],members:[...groups[0].members,{id:'missing',tiles:[]}]}],bounds),/no readable/);
});

test('source endpoints cannot extend a clipped curb past the drawing window',async()=>{
  const project=createProjector(),start=[-118.341,34.214],end=[-118.336,34.214];
  const [x,y]=project(start),[u,v]=project(end);
  const features=[{type:'Feature',geometry:{type:'LineString',coordinates:[start,end]},
    properties:{primitive:'line',p0_x_2229:x,p0_y_2229:y,p1_x_2229:u,p1_y_2229:v}}];
  const inputs=await collectCADLayers(assetExports(rows,[{id:'reference-burpas_curbs',features}]),bounds);
  const drawing=prepareDrawing(inputs.layers,bounds),{summary}=createMapDxf(drawing);
  assert.ok(Math.abs(summary.bounds[0]-project([bounds[0],34.214])[0])<1e-6);
  assert.equal(summary.layers[0].name,'Curb line');
});

test('CAD workspace uses asset-specific names across feeds and separates ramp counts from ramps',()=>{
  const renderedFeatures=['reference-burpas_lights-0-0','reference-street_lights-0-0','dl-socal_street_lights-pt',
    'reference-burpas_hydrants-0-0','dl-socal_caltrans_ramp_adt-0','dl-smgov_preferential-ln','reference-burpas_curb_ramps-0-0']
    .map(id=>({source:id,layer:{id},geometry:{type:'Point',coordinates:[-118.336,34.214]}}));
  const {layerCounts}=buildWorkspaceTransferPayload({renderedFeatures,bounds});
  assert.deepEqual({...layerCounts},{'E-LIGHT':3,'E-HYDRANT':1,'E-COUNT':1,'E-PARKING':1,'E-RAMP':1,'E-MAP-FRAME':1});
});

test('pavement status agrees with the frozen per-leg records, excluding curb paint and non-marking subjects',async()=>{
  const {markings}=await read('public/data/la-review/20261214/checks.json');
  const {sites,kinds}=await read('public/data/la-review/20261214/corridors.json');
  const p=pavementStatus(markings);
  const legs=sites.filter(s=>s.kind==='junction').flatMap(s=>s.legs);
  const nearby=legs.flatMap(l=>l[5]).filter(i=>!['curb','driveway','ramp','red_curb'].includes(kinds[i])).length;
  assert.deepEqual([p.rows.length,p.tasks,p.with_records,p.without_records,p.reviewed],[11,10714,3599,7115,0]);
  assert.equal(p.tasks,legs.length*11);assert.equal(p.with_records,nearby);
  assert.equal(markings.release_authorized,false);
  assert.equal(pavementStatus({by_kind:{}}),null);
});
