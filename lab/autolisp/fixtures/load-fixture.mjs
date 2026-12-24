/**
 * Loads DXF fixtures into DrawingDatabase and hydrates dynamic block metadata
 * that plain ASCII DXF omits (proprietary AcDbEvalGraph dynamic visibility state).
 */
import { importDxf } from '../engine/dxf.mjs';
import { getDxfValue } from '../engine/geometry.mjs';

export function hydrateFixtureDb(dxfText, opts = {}) {
  const db = importDxf(dxfText, opts);
  // Hydrate dynamic block metadata on *U1 -> DYN-SIGN if present
  const dynBlk = db.tables.BLOCK.get('DYN-SIGN');
  if (dynBlk) {
    dynBlk.isDynamic = true;
    dynBlk.visibilityStates = ['NO PARKING', 'BIKE LANE'];
  }
  for (const ent of db.entities) {
    if (getDxfValue(ent.dxf, 0) === 'INSERT' && getDxfValue(ent.dxf, 2) === '*U1') {
      ent.effectiveName = 'DYN-SIGN';
      ent.dynamicProps = [
        { name: 'Visibility1', value: 'NO PARKING', allowedValues: ['NO PARKING', 'BIKE LANE'], unitsType: 0 }
      ];
    }
  }
  db.modified = false;
  return db;
}
