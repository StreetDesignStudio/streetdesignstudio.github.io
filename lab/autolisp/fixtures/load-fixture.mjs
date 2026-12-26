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
      if (dynBlk && !db.tables.BLOCK.has('*U1')) {
        db.ensureBlock('*U1', {
          flags: 1,
          basePoint: dynBlk.basePoint || [0, 0, 0],
          isDynamic: true,
          visibilityStates: dynBlk.visibilityStates,
          entities: dynBlk.entities || []
        });
      }
      ent.effectiveName = 'DYN-SIGN';
      ent.dynamicProps = [
        { name: 'Visibility1', value: 'NO PARKING', allowedValues: ['NO PARKING', 'BIKE LANE'], unitsType: 0 }
      ];
    }
  }
  db.modified = false;
  return db;
}
