#!/usr/bin/env node
/**
 * Generate original, small, clean DXF fixtures for the SDS AutoLISP Test Lab.
 * All traffic arrows strictly use verified CA MUTCD 2026 source contours from
 * data/illustrations/source-assets/mutcd-arrows.json (uniform scaling & rotation only).
 * Zero client/employer content, zero personal paths.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DrawingDatabase } from '../engine/database.mjs';
import { exportDxf } from '../engine/dxf.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const FIXTURE_DIR = __dirname;

// Load official CA MUTCD 2026 arrow contours from repo source catalog
const mutcdJson = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'data/illustrations/source-assets/mutcd-arrows.json'), 'utf8')
);

/**
 * Convert a verified MUTCD arrow symbol contour into a closed LWPOLYLINE block entity,
 * using strictly UNIFORM scale (source height 9200 units -> targetLen feet, e.g. 10.0 ft)
 * and Y-axis flip from SVG screen coords to CAD Y-up coords without distortion.
 */
function buildMutcdArrowPolyline(symbolKey, targetLengthFt = 10.0, layer = '0') {
  const sym = mutcdJson.symbols[symbolKey];
  if (!sym) throw new Error(`Missing MUTCD symbol ${symbolKey}`);
  const [minX, minY, maxX, maxY] = sym.source_bounds;
  const srcH = maxY - minY;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scale = targetLengthFt / srcH; // STRICTLY UNIFORM SCALE
  const pairs = [
    [0, 'LWPOLYLINE'],
    [8, layer],
    [70, 1], // closed
    [90, sym.points.length]
  ];
  for (const [px, py] of sym.points) {
    // Uniform scale, centered at (0,0), CAD Y-up (+Y = travel direction)
    pairs.push([10, [Number(((px - cx) * scale).toFixed(6)), Number(((cy - py) * scale).toFixed(6))]]);
  }
  return pairs;
}

function createStreetPlanFixture() {
  const db = new DrawingDatabase({ name: 'street-plan.dxf', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });

  // Standard street design layers + locked, frozen, off, no-plot, and xref-style layers
  db.ensureLayer('C-CURB', { color: 7, linetype: 'Continuous' });
  db.ensureLayer('C-LANE', { color: 2, linetype: 'DASHED' });
  db.ensureLayer('C-BIKE', { color: 3, linetype: 'Continuous' });
  db.ensureLayer('C-MRKG', { color: 7, linetype: 'Continuous' });
  db.ensureLayer('C-SIGN', { color: 1, linetype: 'Continuous' });
  db.ensureLayer('C-ANNO-TEXT', { color: 7, linetype: 'Continuous' });
  db.ensureLayer('C-ANNO-DIM', { color: 4, linetype: 'Continuous' });
  db.ensureLayer('C-HATCH', { color: 8, linetype: 'Continuous' });
  db.ensureLayer('C-LOCKED', { color: 5, flags: 4, linetype: 'Continuous' });
  db.ensureLayer('C-FROZEN', { color: 6, flags: 1, linetype: 'Continuous' });
  db.ensureLayer('C-OFF', { color: -3, linetype: 'Continuous' });
  db.ensureLayer('G-NOPLOT', { color: 8, plottable: 0, linetype: 'Continuous' });
  db.ensureLayer('C-VP', { color: 5, plottable: 0, linetype: 'Continuous' });
  db.ensureLayer('XREF-BASE|C-ROAD', { color: 8, linetype: 'Continuous' });
  db.ensureLayer('XREF-BASE|C-CURB', { color: 9, linetype: 'Continuous' });

  // Verified CA MUTCD Through Arrow block (CT-A24A-TYPE-I-10FT)
  const throughArrowEnt = db.addEntity(buildMutcdArrowPolyline('through', 10.0, '0'), { inBlockDef: true });
  db.ensureBlock('MUTCD-ARROW-THRU', { basePoint: [0, 0, 0], entities: [throughArrowEnt] });

  // Verified CA MUTCD Left Turn Arrow block (CT-A24A-TYPE-IV-L)
  const leftArrowEnt = db.addEntity(buildMutcdArrowPolyline('left', 8.0, '0'), { inBlockDef: true });
  db.ensureBlock('MUTCD-ARROW-LEFT', { basePoint: [0, 0, 0], entities: [leftArrowEnt] });

  // Standard sign post block with attribute definition
  const signCircle = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 1.0]], { inBlockDef: true });
  const signText = db.addEntity([[0, 'ATTDEF'], [8, '0'], [10, [1.5, 0, 0]], [40, 1.5], [1, 'R1-1'], [2, 'SIGN_CODE'], [3, 'Sign Code']], { inBlockDef: true });
  db.ensureBlock('SIGN-POST', { basePoint: [0, 0, 0], flags: 2, entities: [signCircle, signText] });

  // Tree symbol block
  const treeCircle = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 3.0]], { inBlockDef: true });
  db.ensureBlock('TREE-24', { basePoint: [0, 0, 0], entities: [treeCircle] });

  // Dynamic block with visibility state
  const dynBox = db.addEntity([
    [0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4],
    [10, [-1, -1]], [10, [1, -1]], [10, [1, 1]], [10, [-1, 1]]
  ], { inBlockDef: true });
  db.ensureBlock('DYN-SIGN', { basePoint: [0, 0, 0], isDynamic: true, visibilityStates: ['NO PARKING', 'BIKE LANE'], entities: [dynBox] });

  // Xref block definition
  db.ensureBlock('XREF-BASE', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\XREF-BASE.dwg', entities: [] });

  // ---- Roadway geometry (120 ft east-west arterial + north-south side street) ----
  // North curb line with R=20' curb return bulge (bulge = tan(90deg/4) = 0.4142135624)
  db.addEntity([
    [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 4],
    [10, [0, 24]],
    [10, [40, 24]], [42, Math.tan(Math.PI / 8)], // R=20' CCW quarter-circle to (60, 44)
    [10, [60, 44]],
    [10, [60, 80]]
  ]);

  // South curb line (straight segments + R=25' arc)
  db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 0, 0]], [11, [120, 0, 0]]]);
  db.addEntity([[0, 'ARC'], [8, 'C-CURB'], [10, [100, 49, 0]], [40, 25.0], [50, Math.PI], [51, 1.5 * Math.PI]]); // R=25' curb return
  db.addEntity([[0, 'ARC'], [8, 'C-CURB'], [10, [120, 274, 0]], [40, 250.0], [50, 1.45 * Math.PI], [51, 1.55 * Math.PI]]); // R=250' large radius

  // Lane centerlines & striping (with crossing lines for intersection tests)
  db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [6, 'DASHED'], [10, [0, 12, 0]], [11, [120, 12, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'C-BIKE'], [10, [0, 6, 0]], [11, [120, 6, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [10, [75, -10, 0]], [11, [75, 40, 0]]]); // crosses horizontal lines at y=0, 6, 12!

  // Stop bar (wide polyline, global width = 1.0 ft)
  db.addEntity([
    [0, 'LWPOLYLINE'], [8, 'C-MRKG'], [70, 0], [43, 1.0], [90, 2],
    [10, [35, 1]], [10, [35, 11]]
  ]);

  // Closed curb island polyline (sharp 90-degree corners for SUPERBREAK / BRKATANGLES)
  db.addEntity([
    [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 1], [90, 4],
    [10, [10, 14]], [10, [30, 14]], [10, [30, 22]], [10, [10, 22]]
  ]);

  // Locked layer line & text (must resist edits)
  db.addEntity([[0, 'LINE'], [8, 'C-LOCKED'], [10, [0, -8, 0]], [11, [120, -8, 0]]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-LOCKED'], [10, [10, -12, 0]], [40, 2.5], [1, 'LOCKED BASE NOTE'], [50, 0.0], [71, 0]]);

  // Frozen & off layer entities
  db.addEntity([[0, 'LINE'], [8, 'C-FROZEN'], [10, [0, -16, 0]], [11, [50, -16, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'C-OFF'], [10, [0, -20, 0]], [11, [50, -20, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'G-NOPLOT'], [10, [0, -24, 0]], [11, [50, -24, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'XREF-BASE|C-ROAD'], [10, [0, 30, 0]], [11, [120, 30, 0]]]);

  // Hatches (1 SOLID + 1 ANSI31)
  db.addEntity([[0, 'HATCH'], [8, 'C-HATCH'], [2, 'SOLID'], [70, 1], [41, 1.0], [10, [10, 14, 0]], [11, [30, 22, 0]]]);
  db.addEntity([[0, 'HATCH'], [8, 'C-HATCH'], [2, 'ANSI31'], [70, 0], [41, 2.0], [10, [85, 2, 0]], [11, [105, 10, 0]]]);

  // Circles, Ellipse, Spline
  db.addEntity([[0, 'CIRCLE'], [8, 'C-CURB'], [10, [90, 18, 0]], [40, 4.0]]);
  db.addEntity([[0, 'ELLIPSE'], [8, 'C-CURB'], [10, [110, 18, 0]], [11, [6, 0, 0]], [40, 0.5], [41, 0.0], [42, Math.PI * 2]]);
  db.addEntity([
    [0, 'SPLINE'], [8, 'C-CURB'], [70, 8], [71, 3],
    [40, 0], [40, 0], [40, 0], [40, 0], [40, 1], [40, 1], [40, 1], [40, 1],
    [10, [0, 34, 0]], [10, [12, 42, 0]], [10, [24, 34, 0]], [10, [36, 40, 0]]
  ]);

  // Block Inserts: MUTCD arrows (rotated -90 deg to point east along EB lane!), sign with attrib, trees, dynamic block, xref
  db.addEntity([[0, 'INSERT'], [8, 'C-MRKG'], [2, 'MUTCD-ARROW-THRU'], [10, [22, 9, 0]], [41, 1], [42, 1], [43, 1], [50, -Math.PI / 2]]);
  db.addEntity([[0, 'INSERT'], [8, 'C-MRKG'], [2, 'MUTCD-ARROW-LEFT'], [10, [48, 18, 0]], [41, 1], [42, 1], [43, 1], [50, -Math.PI / 2]]);

  // SIGN-POST with ATTRIB subentity
  const signIns = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'SIGN-POST'], [10, [38, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0], [66, 1]]);
  signIns.subentities = [];
  const signAtt = db.addEntity([[0, 'ATTRIB'], [8, 'C-SIGN'], [10, [39.5, 26, 0]], [40, 1.5], [1, 'R1-1'], [2, 'SIGN_CODE']], { parentId: signIns.id });
  const signSeq = db.addEntity([[0, 'SEQEND'], [8, 'C-SIGN']], { parentId: signIns.id });
  signIns.subentities.push(signAtt.id, signSeq.id);

  // Two TREE-24 inserts (one on visible layer, one on frozen layer)
  db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'TREE-24'], [10, [15, 30, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
  db.addEntity([[0, 'INSERT'], [8, 'C-FROZEN'], [2, 'TREE-24'], [10, [25, 30, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);

  // Dynamic block insert (anonymous *U1 with effectiveName DYN-SIGN)
  db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, '*U1'], [10, [52, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
    effectiveName: 'DYN-SIGN',
    dynamicProps: [{ name: 'Visibility1', value: 'NO PARKING', allowedValues: ['NO PARKING', 'BIKE LANE'], unitsType: 0 }]
  });

  // Xref insert (must be skipped by BQSELA)
  db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'XREF-BASE'], [10, [0, 0, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);

  // Annotation: TEXT, MTEXT, MULTILEADER, DIMENSION
  db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [12, 3, 0]], [40, 2.5], [1, 'MAIN ST'], [50, 0.0], [71, 0]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [65, 3, 0]], [40, 2.5], [1, 'BIKE LANE'], [50, 0.0], [71, 0]]);
  db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [85, 30, 0]], [40, 2.5], [41, 20.0], [1, 'INSTALL CURB RAMP'], [50, 0.0], [71, 1], [90, 0]]);
  db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [10, [40, 24, 0]], [12, [48, 34, 0]], [304, 'R=20 CURB RETURN'], [40, 2.5], [42, 0.0], [172, 2], [292, 0]]);
  db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-DIM'], [10, [5, 12, 0]], [11, [5, 6, 0]], [13, [5, 0, 0]], [14, [5, 12, 0]], [42, 12.0], [1, ''], [70, 1]]);
  db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-DIM'], [10, [55, 6, 0]], [11, [55, 3, 0]], [13, [55, 0, 0]], [14, [55, 6, 0]], [42, 6.0], [1, ''], [70, 1]]);

  // Image & Wipeout (for IMGSC / IMGD2B / D2B / D2F)
  db.addEntity([[0, 'IMAGE'], [8, 'C-HATCH'], [1, 'AERIAL_TILE'], [10, [0, -35, 0]], [11, [100, 0, 0]], [12, [0, 60, 0]], [40, 100.0]]);
  db.addEntity([[0, 'WIPEOUT'], [8, 'C-HATCH'], [10, [10, 40, 0]], [11, [20, 0, 0]], [12, [0, 10, 0]]]);

  // Paper Space Layouts & Viewports (Layout1 + Sheet-01)
  db.ensureLayout('Layout1', { tabOrder: 1 });
  db.ensureLayout('Sheet-01', { tabOrder: 2 });
  // Paper Space background viewport (id 69 = 1) + 2 user viewports
  db.addEntity([[0, 'VIEWPORT'], [8, 'C-VP'], [67, 1], [410, 'Layout1'], [10, [11, 8.5, 0]], [40, 22], [41, 17], [69, 1], [90, 0]], { space: 'Layout1' });
  db.addEntity([[0, 'VIEWPORT'], [8, 'C-VP'], [67, 1], [410, 'Layout1'], [10, [11, 8.5, 0]], [40, 18], [41, 12], [69, 2], [90, 0], [12, [60, 15, 0]], [45, 60]], { space: 'Layout1' });
  db.addEntity([[0, 'VIEWPORT'], [8, 'C-VP'], [67, 1], [410, 'Sheet-01'], [10, [11, 8.5, 0]], [40, 22], [41, 17], [69, 1], [90, 0]], { space: 'Sheet-01' });
  db.addEntity([[0, 'VIEWPORT'], [8, 'C-VP'], [67, 1], [410, 'Sheet-01'], [10, [11, 8.5, 0]], [40, 16], [41, 10], [69, 2], [90, 16384], [12, [60, 15, 0]], [45, 50]], { space: 'Sheet-01' });

  return db;
}

function createEmptyModelFixture() {
  return new DrawingDatabase({ name: 'Drawing1.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', titled: false });
}

function createTextLeadersFixture() {
  const db = new DrawingDatabase({ name: 'text-and-leaders.dxf', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });
  db.ensureLayer('C-TEXT', { color: 7 });
  db.ensureLayer('C-NOTE', { color: 3 });
  db.ensureLayer('C-LOCKED', { color: 5, flags: 4 });
  db.addEntity([[0, 'TEXT'], [8, 'C-TEXT'], [10, [10, 20, 0]], [40, 2.5], [1, 'first line note'], [50, 0.0], [71, 0]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-TEXT'], [10, [10, 15, 0]], [40, 2.5], [1, 'second line note'], [50, 0.0], [71, 2]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-TEXT'], [10, [10, 10, 0]], [40, 2.5], [1, 'upside down text'], [50, 0.0], [71, 4]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-LOCKED'], [10, [10, 5, 0]], [40, 2.5], [1, 'locked text'], [50, 0.0], [71, 0]]);
  db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [50, 20, 0]], [40, 2.5], [41, 25.0], [1, 'REMOVE EXISTING\\PSTRIPE AND SIGN'], [50, 0.0], [71, 1], [90, 0]]);
  db.addEntity([[0, 'MULTILEADER'], [8, 'C-NOTE'], [10, [40, 10, 0]], [12, [55, 12, 0]], [304, 'INSTALL R1-1 STOP'], [40, 2.5], [42, 0.0], [172, 2], [292, 0]]);
  db.addEntity([[0, 'LINE'], [8, 'C-TEXT'], [10, [0, 0, 0]], [11, [20, 20, 0]]]); // 45 deg reference line
  return db;
}

function createCurvesIntersectionsFixture() {
  const db = new DrawingDatabase({ name: 'curves-and-intersections.dxf', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });
  db.ensureLayer('C-CURB', { color: 7 });
  db.ensureLayer('C-LANE', { color: 2 });
  db.ensureLayer('C-LOCKED', { color: 5, flags: 4 });
  // L-shaped open polyline with a 90-degree corner at (20, 0) + horizontal crossing line y=10
  db.addEntity([
    [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 3],
    [10, [0, 0]], [10, [20, 0]], [10, [20, 20]]
  ]);
  // Horizontal line crossing the vertical leg of the polyline at (20, 10)
  db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [10, [10, 10, 0]], [11, [30, 10, 0]]]);
  // Locked cutting line crossing at (10, 0)
  db.addEntity([[0, 'LINE'], [8, 'C-LOCKED'], [10, [10, -5, 0]], [11, [10, 5, 0]]]);
  // Two arcs with exact radii: R=15' and R=25' (and R=2' below RADTAG default min 3')
  db.addEntity([[0, 'ARC'], [8, 'C-CURB'], [10, [50, 0, 0]], [40, 15.0], [50, 0.0], [51, Math.PI / 2]]);
  db.addEntity([[0, 'ARC'], [8, 'C-CURB'], [10, [90, 0, 0]], [40, 25.0], [50, 0.0], [51, Math.PI / 2]]);
  db.addEntity([[0, 'ARC'], [8, 'C-CURB'], [10, [120, 0, 0]], [40, 2.0], [50, 0.0], [51, Math.PI / 2]]);
  // Bulged polyline with R=20' quarter-circle (bulge = tan(pi/8))
  db.addEntity([
    [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2],
    [10, [140, 0]], [42, Math.tan(Math.PI / 8)], [10, [160, 20]]
  ]);
  return db;
}

const fixtures = [
  ['street-plan.dxf', createStreetPlanFixture()],
  ['empty-model.dxf', createEmptyModelFixture()],
  ['text-and-leaders.dxf', createTextLeadersFixture()],
  ['curves-and-intersections.dxf', createCurvesIntersectionsFixture()]
];

for (const [name, db] of fixtures) {
  const out = exportDxf(db);
  fs.writeFileSync(path.join(FIXTURE_DIR, name), out, 'utf8');
  console.log(`Wrote ${name} (${db.getTopLevelEntities().length} top-level entities, ${db.tables.LAYER.size} layers, ${db.tables.BLOCK.size} blocks, ${out.length} bytes)`);
}
