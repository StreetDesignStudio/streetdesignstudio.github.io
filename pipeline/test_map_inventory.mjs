/* Exercise the registry adapter used by the map, without loading external tiles. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDataLayers} from '../public/js/map/layers.js';
import {inventoryFilter, SYMBOLS} from '../public/js/map/presentation.js';

async function fixture(t, images, id='socal_signs') {
  const source={name:'Test inventory',url:'https://example.org/signs'};
  const layer={id,group:'inventory',title:'Signs',geom:'point',source,style:{colorBy:'sgn_code',colors:{'R1-1':'red','R1-2':'orange'}}};
  const registry={since:'2021-01-01',groups:[{id:'inventory',title:'Inventory',color:'#123456'}],layers:[layer]};
  const index={[id]:{count:1,tiles:'signs.pmtiles',as_of:'2026-12-01'}};
  const data={'data/layers.json':registry,'data/layers/index.json':index,'js/map/display-policy.json':{sign_inventory:{deferred_layer_ids:['osm_control']}}};
  const url=path=>new URL(path,'https://example.org/').href;
  t.mock.method(globalThis,'fetch', async path=>Response.json(data[new URL(path).pathname.slice(1)]));
  globalThis.location=new URL(url('map/?since=2023'));
  globalThis.innerWidth=1440;
  t.after(()=>{delete globalThis.location;delete globalThis.innerWidth;});
  const elements=new Map(),styles=new Map();
  const root={querySelectorAll:()=>[],querySelector(key){
    if(!elements.has(key))elements.set(key,{
      querySelectorAll:()=>[],setAttribute(){},classList:{toggle(_,on){this.on=on;},contains(){return this.on;}}
    });
    return elements.get(key);
  }};
  const properties={sgn_code:'R1-1',source_id:'test-1',source_date:'2024-03-01',source_date_basis:'inspection'};
  let selection;
  const map={
    on(){},off(){},addSource(){},getZoom:()=>17,hasImage:key=>images.includes(key),
    getLayer:key=>styles.get(key),addLayer:style=>styles.set(style.id,style),
    setLayoutProperty:(key,name,value)=>styles.get(key).layout[name]=value,
    getLayoutProperty:(key,name)=>styles.get(key).layout[name],
    setFilter:(key,expr)=>styles.get(key).filter=expr,
    queryRenderedFeatures:()=>[{sourceLayer:id,properties,geometry:{type:'Point',coordinates:[-118.25,34.05]}}]
  };
  const ctl=await createDataLayers({root,map,siteURL:url,dataURL:url,catalogURL:url,setQuery(){},showRecord(){},
    selectPoint(){},setSelection(value){selection=value;}});
  t.after(()=>ctl.destroy());
  ctl.setVisible(id,true);
  return {ctl,id,styles,properties,selection:()=>selection};
}

test('a missing neutral post leaves a dot even if the directional sign and generic icons loaded',async t=>{
  const {styles}=await fixture(t,[SYMBOLS.mutcd_sign.key,'cad-sign']);
  assert.deepEqual([...styles.values()].map(s=>s.type),['circle']);
  assert.ok([...styles.values()][0].maxzoom>21);
});

test('all sign styles and CAD share operational and category filters, with the same year cutoff',async t=>{
  const {ctl,id,styles}=await fixture(t,[SYMBOLS.mutcd_sign.key,SYMBOLS.post.key]);
  assert.ok(styles.has('dl-socal_signs-cad-plain'));
  assert.deepEqual(ctl.getExportLayers()[0].tiles[0].filter,inventoryFilter(id));
  ctl.setHiddenValues(id,['R1-2']);
  const [{tiles:[tile],since}]=ctl.getExportLayers();
  assert.equal(since,2023);
  assert.deepEqual(tile.filter,['all',inventoryFilter(id),['!',['in',['to-string',['get','sgn_code']],['literal',['R1-2']]]]]);
  for(const style of styles.values()){
    assert.deepEqual(style.filter.at(-1),tile.filter);
    assert.deepEqual(style.filter.at(-2),['>=',['to-number',['get','year'],0],since]);
  }
});

test('a selected street record keeps its own source date separate from the layer snapshot',async t=>{
  const {ctl,selection,properties}=await fixture(t,[]);
  const hit=()=>ctl.hitTest({point:{x:0,y:0},lngLat:{lng:-118.25,lat:34.05}});
  assert.ok(hit());
  assert.equal(selection().sss.source_id,'test-1');
  assert.equal(selection().sss.source_date,'2024-03-01');
  assert.equal(selection().sss.source_date_basis,'inspection');
  assert.equal(selection().sss.layer_as_of,'2026-12-01');
  delete properties.source_date;
  assert.ok(hit());
  assert.equal(selection().sss.source_date,undefined);
});

test('agency control sites stay points even when the equipment and CAD symbols are available',async t=>{
  for(const id of ['socal_intersection_control','county_signals','ladot_signals']){
    await t.test(id,async t=>{
      const {ctl,styles}=await fixture(t,['blk-signal','blk-post','cad-signal','cad-sign'],id);
      assert.deepEqual([...styles.values()].map(s=>s.type),['circle']);
      assert.match(ctl.getExportLayers()[0].geometryRole,/reference site/);
    });
  }
});
