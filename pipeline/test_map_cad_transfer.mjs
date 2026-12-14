/* Unit tests for clipped, PROJ-verified Map-to-CAD workspace geometry transfer. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {buildWorkspaceTransferPayload} from '../public/js/map/cad-export.js';
import {createProjector,METRES_PER_US_SURVEY_FOOT} from '../public/js/map/cad-geometry.js';

const pasadenaBounds = [-118.148, 34.144, -118.142, 34.148];

test('rendered features are strictly clipped to bounds and projected via EPSG:2229 State Plane feet', () => {
  const renderedFeatures = [
    // Crosses west and east boundaries completely; must clip cleanly to [-118.148, -118.142]
    {
      layer: {id: 'ref-curb_face'},
      geometry: {type: 'LineString', coordinates: [[-118.160, 34.146], [-118.130, 34.146]]},
      properties: {name: 'Colorado Blvd Curb'}
    },
    // Completely outside bounds; must be skipped
    {
      layer: {id: 'ref-back_sidewalk'},
      geometry: {type: 'LineString', coordinates: [[-118.180, 34.146], [-118.170, 34.146]]},
      properties: {}
    },
    // Signal point inside bounds
    {
      layer: {id: 'dl-county_signals'},
      geometry: {type: 'Point', coordinates: [-118.145, 34.146]},
      properties: {name: 'Colorado & Lake'}
    },
    // Duplicate of the same curb feature (must deduplicate)
    {
      layer: {id: 'ref-curb_face'},
      geometry: {type: 'LineString', coordinates: [[-118.160, 34.146], [-118.130, 34.146]]},
      properties: {name: 'Colorado Blvd Curb dup'}
    },
    // Basemap layer (must be excluded)
    {
      layer: {id: 'sss-base-street'},
      geometry: {type: 'LineString', coordinates: [[-118.147, 34.145], [-118.143, 34.147]]},
      properties: {}
    },
  ];
  const sketchFeatures = [
    {type: 'Feature', geometry: {type: 'LineString', coordinates: [[-118.146, 34.145], [-118.144, 34.147]]}, properties: {}},
  ];

  const payload = buildWorkspaceTransferPayload({renderedFeatures, sketchFeatures, bounds: pasadenaBounds, crs: 'EPSG:2229'});

  assert.equal(payload.version, 2);
  assert.equal(payload.crs, 'EPSG:2229');
  assert.equal(payload.units, 'us-survey-feet');
  assert.equal(payload.clippedToBounds, true);
  assert.equal(payload.skippedOutsideBounds, 1);

  const curbItems = payload.items.filter(it => it.layer === 'E-CURB');
  assert.equal(curbItems.length, 1, 'duplicate clipped curb must be deduplicated');
  assert.equal(curbItems[0].pts.length, 2);

  // Verify exact State Plane width matches independent createProjector('EPSG:2229')
  const project = createProjector('EPSG:2229');
  const westXY = project([-118.148, 34.146]);
  const eastXY = project([-118.142, 34.146]);
  const expectedSpanFt = Math.hypot(eastXY[0] - westXY[0], eastXY[1] - westXY[1]);
  const actualSpanFt = Math.hypot(
    curbItems[0].pts[1][0] - curbItems[0].pts[0][0],
    curbItems[0].pts[1][1] - curbItems[0].pts[0][1]
  );
  assert.ok(Math.abs(actualSpanFt - expectedSpanFt) < 0.05, `Span mismatch: ${actualSpanFt} vs ${expectedSpanFt}`);

  // Verify signal point is at exact center [0, 0]
  const sig = payload.items.find(it => it.layer === 'E-SIGNAL');
  assert.ok(sig);
  assert.equal(sig.label, 'Colorado & Lake');
  assert.ok(Math.abs(sig.pt[0]) < 0.02 && Math.abs(sig.pt[1]) < 0.02);

  // Verify E-SKETCH and E-MAP-FRAME are included
  assert.equal(payload.layerCounts['E-SKETCH'], 1);
  assert.equal(payload.layerCounts['E-MAP-FRAME'], 1);
  assert.match(payload.accuracyNote, /EPSG:2229/);
  assert.match(payload.accuracyNote, /not survey-grade/i);
});

test('UTM Zone 11N (EPSG:32611) converts metres to US survey feet accurately', () => {
  const renderedFeatures = [{
    layer: {id: 'ref-driveway_sides'},
    geometry: {type: 'LineString', coordinates: [[-118.147, 34.146], [-118.143, 34.146]]},
    properties: {}
  }];
  const payload = buildWorkspaceTransferPayload({renderedFeatures, bounds: pasadenaBounds, crs: 'EPSG:32611'});
  assert.equal(payload.crs, 'EPSG:32611');
  assert.equal(payload.units, 'us-survey-feet');

  const project = createProjector('EPSG:32611');
  const a = project([-118.147, 34.146]), b = project([-118.143, 34.146]);
  const expectedFt = Math.hypot(b[0] - a[0], b[1] - a[1]) / METRES_PER_US_SURVEY_FOOT;
  const dw = payload.items.find(it => it.layer === 'E-DRIVEWAY');
  assert.ok(dw);
  const actualFt = Math.hypot(dw.pts[1][0] - dw.pts[0][0], dw.pts[1][1] - dw.pts[0][1]);
  assert.ok(Math.abs(actualFt - expectedFt) < 0.05, `UTM ft mismatch: ${actualFt} vs ${expectedFt}`);
});

test('workspace transfer excludes map overlays, hidden records and labels, and clips saved sketches once',()=>{
  const point={type:'Point',coordinates:[-118.145,34.146]};
  const line={type:'LineString',coordinates:[[-118.161,34.146],[-118.143,34.146]]};
  const renderedFeatures=['sds-reach','sds-check-pin','sss-selection','sss-sketch-line','sds-cad-selection',
    'sds-cad-sheets','atlas-selected-city-line','atlas-city-fill','atlas-city-line','atlas-county-line'].map(id=>({layer:{id},geometry:line}));
  renderedFeatures.push(
    {layer:{id:'dl-socal_intersection_control-pt'},geometry:point},
    {layer:{id:'dl-socal_signs-cad',layout:{visibility:'none'}},geometry:point},
    {layer:{id:'reference-street_names-0-0',layout:{'text-field':'Main'}},geometry:line}
  );
  const sketchFeatures=[{geometry:line},{geometry:{type:'Point',coordinates:[-118.2,34.146]}}];
  const payload=buildWorkspaceTransferPayload({renderedFeatures,sketchFeatures,bounds:pasadenaBounds});
  assert.deepEqual({...payload.layerCounts},{'E-CONTROL':1,'E-SKETCH':1,'E-MAP-FRAME':1});
  const drawn=payload.items.find(it=>it.layer==='E-SKETCH');
  const projected=createProjector('EPSG:2229')([-118.148,34.146]);
  assert.ok(Math.abs(drawn.pts[0][0]+payload.originProjected[0]-projected[0])<.02);
  assert.match(payload.accuracyNote,/Signal sites identify intersections/);
});

test('counts, stops and shelters stay on the intended CAD layers',()=>{
  const point={type:'Point',coordinates:[-118.145,34.146]};
  const renderedFeatures=['atlas-stops','dl-socal_counts_combined-pt','dl-socal_bus_shelters-pt']
    .map(id=>({layer:{id},source:id,geometry:point}));
  const payload=buildWorkspaceTransferPayload({renderedFeatures,bounds:pasadenaBounds});
  assert.deepEqual({...payload.layerCounts},{'E-COUNT':1,'E-TRANSIT':2,'E-MAP-FRAME':1});
});

test('distinct signs at one post survive while repeated style hits collapse',()=>{
  const sign={layer:{id:'reference-signs-0-0'},source:'reference-signs-0',sourceLayer:'physical_assets',
    geometry:{type:'Point',coordinates:[-118.145,34.146]},properties:{source_id:'101',label:'R1-1'}};
  const renderedFeatures=[sign,
    {...sign,layer:{id:'reference-signs-0-1'},properties:{label:'R1-1',source_id:'101'}},
    {...sign,properties:{source_id:'102',label:'R2-1'}},
    {...sign,properties:{source_id:'103',label:'R2-1'}}];
  const payload=buildWorkspaceTransferPayload({renderedFeatures,bounds:pasadenaBounds});
  const signs=payload.items.filter(item=>item.layer==='E-SIGN');
  assert.deepEqual(signs.map(s=>s.label),['R1-1','R2-1','R2-1']);
});
