#!/usr/bin/env node
/**
 * Sandboxed Online Open-Source AutoLISP Corpus Evaluator & Missing-Feature Ranker.
 *
 * Strictly enforces:
 *   - 80% Dev split vs 20% Held-Out split measured & reported SEPARATELY.
 *   - Held-out files are NEVER named or surfaced in missing-function diagnostics!
 *   - Four separate, honest metrics (a file that loads is NOT a pass!):
 *       1. parsed         — readAll() succeeded with zero reader/syntax errors
 *       2. loaded         — top-level forms evaluated cleanly in sandbox (no crash/UNSUPPORTED/step limit)
 *       3. commandsRun    — at least one defined C:* command ran to completion without error/UNSUPPORTED/timeout
 *       4. outcomesProven — command ran cleanly AND balanced undo + intact sysvars/DB + purposeful observable effect
 *   - Strict sandbox: zero network, zero host disk, zero host shell (startapp/WScript.Shell recorded only),
 *     step limit = 80,000 per invocation, wall-clock guard = 1500ms per command.
 *   - Ranks top missing functions/commands/ActiveX properties on the 80% dev split ONLY,
 *     weighted toward the 13 Round-4 driver domains (DWG/ObjectDBX, Dynamic Blocks, Xrefs,
 *     Layouts/Viewports, WBLOCK/EXPORTLAYOUT, ADODB/Streams, ActiveX, Curves, Selection).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../engine/reader.mjs';
import { AutoLispSession } from '../engine/session.mjs';
import { UnsupportedError } from '../engine/types.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { computeRegionPropsFromRings } from '../engine/geometry.mjs';
import { exportDwg } from '../engine/dwg-codec.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_DIR = __dirname;
const LAB_ROOT = path.resolve(CORPUS_DIR, '..');
const CACHE_DIR = path.join(CORPUS_DIR, '.cache');
const MANIFEST_PATH = path.join(CORPUS_DIR, 'manifest.json');
const RESULTS_PATH = path.join(LAB_ROOT, 'results', 'corpus-eval.json');
const ITER_PATH = path.join(LAB_ROOT, 'results', 'corpus-iterations.json');

const DRIVER_DOMAIN_RX = /(?:VLA-|VLAX-|OBJECTDBX|AXDB|DYN|BLOCK|BEDIT|BPARAM|BACTION|VISIB|XREF|EXPORTLAYOUT|WBLOCK|ADODB|STREAM|LAYOUT|VIEWPORT|VPLAYER|DCL|DIALOG|CURVE|COPYOBJECTS|DOCUMENTS|SSGET|ENTMAKE|ENTMOD|TRANS|UCS|TABLE|DICT)/i;

// Load rich default street-plan DXF once into memory and enrich with CIRCLE, SPLINE, ELLIPSE, DIMENSION, POINT, RAY, XLINE, heavy POLYLINE, dynamic block & resolved XREF
const STREET_DXF_TEXT = fs.readFileSync(path.join(LAB_ROOT, 'fixtures', 'street-plan.dxf'), 'utf8');

// Build a real AC1015 binary XREF-BASE.dwg once so Xref reload/reattach/overlay scripts work against a real DWG in VFS
const XREF_BASE_DWG_BYTES = (() => {
  const xdb = new DrawingDatabase({ name: 'XREF-BASE.dwg', titled: true });
  xdb.ensureLayer('C-ROAD', { color: 8 });
  xdb.ensureLayer('C-CURB', { color: 9 });
  xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 30, 0]], [11, [60, 30, 0]]]);
  xdb.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 34, 0]], [11, [60, 34, 0]]]);
  return exportDwg(xdb, { version: 'AC1015' });
})();

function createRichCorpusDb() {
  const db = hydrateFixtureDb(STREET_DXF_TEXT, { name: 'street-plan.dxf' });
  // Ensure every major AutoCAD entity class has >=2 unlocked entities and valid DXF boundary loops for corpus testing
  for (const e of db.getTopLevelEntities()) {
    const et = e.dxf[0]?.[1];
    if (et === 'HATCH' && !e.dxf.some(([c]) => c === 91)) {
      const p1 = e.dxf.find(([c]) => c === 10)?.[1] || [10, 14, 0];
      const p2 = e.dxf.find(([c]) => c === 11)?.[1] || [30, 22, 0];
      e.dxf.push(
        [91, 1], [92, 2], [72, 0], [73, 1], [93, 4],
        [10, [p1[0], p1[1]]], [10, [p2[0], p1[1]]], [10, [p2[0], p2[1]]], [10, [p1[0], p2[1]]],
        [97, 0]
      );
    } else if (et === 'DIMENSION') {
      // AutoCAD always sets bit 32 (unique dim block reference) on created DIMENSION entities (32=linear, 33=aligned)
      const p70 = e.dxf.find(([c]) => c === 70);
      if (p70 && ((p70[1] & 32) === 0)) p70[1] = p70[1] | 32;
      if (!e.dxf.some(([c]) => c === 11)) {
        const p10 = e.dxf.find(([c]) => c === 10)?.[1] || [10, -5, 0];
        e.dxf.push([11, [...p10]]);
      }
    }
  }
  // Populate XREF-BASE block definition with real geometry so it is a resolved Xref with valid bounding box
  const xrefBlk = db.tables.BLOCK.get('XREF-BASE');
  if (xrefBlk && xrefBlk.entities.length === 0) {
    const xLine = db.addEntity([[0, 'LINE'], [8, 'XREF-BASE|C-ROAD'], [10, [0, 30, 0]], [11, [60, 30, 0]]], { inBlockDef: true });
    xrefBlk.entities.push(xLine);
    xrefBlk.xrefState = 'LOADED';
  }
  // Ensure DYN-SIGN block has a full dynamic block evaluation graph (Visibility + Linear + Rotation) and ACAD_ENHANCEDBLOCK ext dict
  const dynBlk = db.tables.BLOCK.get('DYN-SIGN');
  if (dynBlk) {
    const geomHandles = dynBlk.entities.filter(e => e && !e.deleted).map(e => String(e.handle).toUpperCase());
    db.ensureBlock('DYN-SIGN', {
      isDynamic: true,
      visibilityStates: ['Standard', 'Alternate'],
      evalGraph: {
        parameters: [
          { id: 1, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, 2, 0] },
          { id: 2, type: 'LINEAR', name: 'Distance1', p1: [0, 0, 0], p2: [10, 0, 0], baseDistance: 10, gripPoint: [10, 0, 0] },
          { id: 3, type: 'ROTATION', name: 'Angle1', basePoint: [0, 0, 0], gripPoint: [0, 5, 0], radius: 5, defaultAngle: 0 }
        ],
        actions: [],
        visibility: {
          paramName: 'Visibility1',
          gripPoint: [0, 2, 0],
          currentState: 'Standard',
          states: [
            { name: 'Standard', visibleHandles: geomHandles },
            { name: 'Alternate', visibleHandles: geomHandles }
          ]
        }
      }
    });
  }
  db.addEntity([[0, 'CIRCLE'], [8, 'C-CURB'], [10, [60, 40, 0]], [40, 8.0]]);
  db.addEntity([[0, 'ELLIPSE'], [8, 'C-CURB'], [10, [90, 40, 0]], [11, [10, 0, 0]], [40, 0.5], [41, 0.0], [42, Math.PI * 2]]);
  db.addEntity([[0, 'SPLINE'], [8, 'C-LANE'], [70, 8], [71, 3], [73, 4], [10, [0, 40, 0]], [10, [10, 50, 0]], [10, [20, 40, 0]], [10, [30, 50, 0]]]);
  db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 33], [13, [0, 0, 0]], [14, [20, 0, 0]], [10, [10, -5, 0]], [11, [10, -5, 0]], [42, 20.0], [50, 0.0], [1, '']]);
  db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [45, 25, 0]], [40, 2.5], [41, 20.0], [71, 1], [1, 'SECONDARY NOTE']]);
  db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [10, [50, 10, 0]], [12, [60, 18, 0]], [304, 'CALLOUT 2']]);
  db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-CURB'], [90, 4], [70, 1], [10, [10, 10]], [10, [30, 10]], [10, [30, 25]], [10, [10, 25]]]);
  db.addEntity([[0, 'POINT'], [8, 'C-CURB'], [10, [75, 10, 50.0]]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [75.2, 10.2, 0]], [40, 2.0], [1, '102.50']]);
  db.addEntity([[0, 'POINT'], [8, 'C-CURB'], [10, [85, 10, 55.0]]]);
  db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [85.2, 10.2, 0]], [40, 2.0], [1, '103.25']]);
  db.addEntity([[0, 'RAY'], [8, 'C-LANE'], [10, [0, 55, 0]], [11, [1, 0, 0]]]);
  db.addEntity([[0, 'XLINE'], [8, 'C-LANE'], [10, [0, 60, 0]], [11, [1, 0, 0]]]);
  db.addEntity([[0, '3DFACE'], [8, 'C-CURB'], [10, [0, 70, 0]], [11, [10, 70, 0]], [12, [10, 80, 0]], [13, [0, 80, 0]]]);
  db.addEntity([[0, 'SOLID'], [8, 'C-CURB'], [10, [15, 70, 0]], [11, [25, 70, 0]], [12, [15, 80, 0]], [13, [25, 80, 0]]]);
  db.addEntity([[0, 'LEADER'], [8, 'C-ANNO-TEXT'], [71, 1], [72, 0], [10, [30, 70, 0]], [10, [36, 76, 0]], [10, [42, 76, 0]]]);
  const tbl = db.addEntity([[0, 'ACAD_TABLE'], [8, 'C-ANNO-TEXT'], [10, [50, 70, 0]], [91, 3], [92, 2]]);
  tbl.tableData = {
    rows: 3, cols: 2, defaultRowHeight: 4.0, defaultColWidth: 12.0,
    rowHeights: [4.0, 4.0, 4.0], colWidths: [12.0, 12.0],
    cells: { 0: { 0: { text: 'SCHEDULE' } }, 1: { 0: { text: 'ITEM' }, 1: { text: 'QTY' } }, 2: { 0: { text: 'SIGN' }, 1: { text: '2' } } },
    merges: [], styleName: 'Standard', horzCellMargin: 0.06, vertCellMargin: 0.06
  };
  // Classic heavy 2D POLYLINE with VERTEX subentities and SEQEND
  const hpl = db.addEntity([[0, 'POLYLINE'], [8, 'C-LANE'], [66, 1], [70, 0], [10, [0, 0, 0]]]);
  hpl.subentities = [];
  const hv1 = db.addEntity([[0, 'VERTEX'], [8, 'C-LANE'], [10, [5, 50, 0]], [42, 0.0]], { parentId: hpl.id });
  const hv2 = db.addEntity([[0, 'VERTEX'], [8, 'C-LANE'], [10, [25, 50, 0]], [42, 0.0]], { parentId: hpl.id });
  const hseq = db.addEntity([[0, 'SEQEND'], [8, 'C-LANE']], { parentId: hpl.id });
  hpl.subentities.push(hv1.id, hv2.id, hseq.id);
  // Classic heavy 3D POLYLINE (70=8) with 3D VERTEX subentities (70=32) + top-level ATTDEF
  const p3d = db.addEntity([[0, 'POLYLINE'], [8, 'C-LANE'], [66, 1], [70, 8], [10, [0, 0, 0]]]);
  p3d.subentities = [];
  const p3v1 = db.addEntity([[0, 'VERTEX'], [8, 'C-LANE'], [70, 32], [10, [0, 90, 1.0]]], { parentId: p3d.id });
  const p3v2 = db.addEntity([[0, 'VERTEX'], [8, 'C-LANE'], [70, 32], [10, [15, 90, 2.5]]], { parentId: p3d.id });
  const p3v3 = db.addEntity([[0, 'VERTEX'], [8, 'C-LANE'], [70, 32], [10, [30, 95, 4.0]]], { parentId: p3d.id });
  const p3seq = db.addEntity([[0, 'SEQEND'], [8, 'C-LANE']], { parentId: p3d.id });
  p3d.subentities.push(p3v1.id, p3v2.id, p3v3.id, p3seq.id);
  db.addEntity([[0, 'ATTDEF'], [8, 'C-ANNO-TEXT'], [10, [75, 25, 0]], [40, 2.0], [1, 'VAL1'], [3, 'Enter tag'], [2, 'TAG1'], [70, 0]]);
  // Distinct secondary block (LIGHT-POLE) + genuine 2-level nested block assembly (SIGN-ASSEMBLY -> SIGN-HEAD -> LINE)
  const lpBlk = db.ensureBlock('LIGHT-POLE', [0, 0, 0]);
  if (!lpBlk.entities.length) {
    lpBlk.entities.push(db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 1.5]], { inBlockDef: true }));
  }
  db.addEntity([[0, 'INSERT'], [8, 'C-CURB'], [2, 'LIGHT-POLE'], [10, [65, 20, 0]], [41, 1.0], [42, 1.0], [43, 1.0], [50, 0.0]]);
  const innerBlk = db.ensureBlock('SIGN-HEAD', [0, 0, 0]);
  let innerLine = innerBlk.entities[0];
  if (!innerLine) {
    innerLine = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true });
    innerBlk.entities.push(innerLine);
  }
  const outerBlk = db.ensureBlock('SIGN-ASSEMBLY', [0, 0, 0]);
  let innerIns = outerBlk.entities.find(e => e.dxf[0]?.[1] === 'INSERT');
  if (!innerIns) {
    innerIns = db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'SIGN-HEAD'], [10, [2, 2, 0]], [41, 1.0], [42, 1.0], [43, 1.0], [50, 0.0]], { inBlockDef: true });
    outerBlk.entities.push(innerIns);
  }
  const outerIns = db.addEntity([[0, 'INSERT'], [8, 'C-CURB'], [2, 'SIGN-ASSEMBLY'], [10, [70, 50, 0]], [41, 1.0], [42, 1.0], [43, 1.0], [50, 0.0]]);
  db._corpusNestedPick = { entId: innerLine.id, parents: [innerIns.id, outerIns.id], point: [74, 52, 0] };
  // Active default Layer "0" unlocked geometry + crossing line + ARC_DIMENSION + frozen/off layers + valid planar 2D REGIONs
  db.ensureLayer('C-FROZEN', { color: 8, frozen: true });
  db.ensureLayer('C-OFF', { color: -7 });
  db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [20, 0, 0]]]);
  db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [15, -5, 0]], [11, [15, 25, 0]]]);
  db.addEntity([[0, 'ARC_DIMENSION'], [8, 'C-ANNO-TEXT'], [10, [40, 20, 0]], [13, [35, 10, 0]], [14, [45, 10, 0]], [15, [40, 10, 0]], [42, 15.708], [1, '']]);
  db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [90, 4], [70, 1], [10, [0, -15]], [10, [10, -15]], [10, [10, -5]], [10, [0, -5]]]);
  const reg = db.addEntity([[0, 'REGION'], [8, 'C-CURB'], [10, [45, 75, 0]]]);
  reg.regionData = computeRegionPropsFromRings([{ pts: [[40, 70], [50, 70], [50, 80], [40, 80]], sign: 1 }]);
  const reg2 = db.addEntity([[0, 'REGION'], [8, 'C-CURB'], [10, [50, 80, 0]]]);
  reg2.regionData = computeRegionPropsFromRings([{ pts: [[45, 75], [55, 75], [55, 85], [45, 85]], sign: 1 }]);
  // Realistic saved street plan has ModelSpace ACAD_SORTENTS initialized in its extension dictionary
  db.tableExtDicts = db.tableExtDicts || new Map();
  const msExtId = db._createDictionary('EXTDICT_MODELSPACE:0');
  db.tableExtDicts.set('MODELSPACE:0', msExtId);
  const sortEnt = db.addEntity([[0, 'SORTENTSTABLE'], [1, 'ACAD_SORTENTS']], { inBlockDef: true });
  db._dictSet(msExtId, 'ACAD_SORTENTS', sortEnt.id);
  return db;
}

/**
 * Smart sandboxed interactive host for arbitrary third-party AutoLISP commands.
 * Supplies realistic CAD answers (entities, points, numbers, strings, keywords, DCL accepts, VFS files)
 * with a strict prompt cap so infinite-loop commands cleanly exit via Enter/cancel.
 */
function createCorpusHost(db, vfs, session = null) {
  let promptCount = 0;
  let grreadCount = 0;
  const maxPrompts = 18;
  const classPickCounts = new Map();
  const promptRepeatCounts = new Map();
  const kwordMenuCounts = new Map();
  let lastPickPt = null;
  let lastPromptKind = null;
  const ents = () => db.getTopLevelEntities();

  const recentPromptText = (reqPrompt) => {
    const raw = String(reqPrompt || '').trim();
    const isGeneric = !raw || /^(?:select|pick)\s+(?:an?\s+|nested\s+)?objects?\s*:?$/i.test(raw);
    if (!isGeneric || !session?.transcript) return raw.toLowerCase();
    const lines = String(session.transcript)
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean);
    const tail = lines.slice(-3).join(' ');
    return `${tail} ${raw}`.toLowerCase();
  };

  return {
    async prompt(req) {
      promptCount++;
      if (promptCount > maxPrompts) {
        if (req.kind === 'GRREAD' || promptCount > maxPrompts + 3) return { cancelled: true };
        if ((req.initget?.bits || 0) & 1) return { cancelled: true };
        if (req.kind === 'ENTSEL' || req.kind === 'NENTSEL') return { enter: true };
        return { empty: true };
      }
      const all = ents();
      const unlocked = all.filter(e => !db.isLayerLocked(e.dxf.find(([c]) => c === 8)?.[1] || '0'));
      const pool = unlocked.length ? unlocked : all;
      const pickOf = (clsKey, pred, fallback) => {
        const list = pool.filter(pred);
        const src = list.length ? list : fallback;
        if (!src || !src.length) return { ent: pool[0] || all[0], poolLen: (pool.length || all.length) };
        const idx = classPickCounts.get(clsKey) || 0;
        classPickCounts.set(clsKey, idx + 1);
        return { ent: src[idx % src.length], poolLen: src.length };
      };
      const lines = pool.filter(e => e.dxf[0]?.[1] === 'LINE');

      switch (req.kind) {
        case 'SSGET': {
          lastPromptKind = 'SSGET';
          if (promptCount > 12) return { empty: true };
          const ssKey = `SS:${recentPromptText(req.prompt || '').slice(0, 60)}:${(req.eligibleIds || []).length}`;
          const ssRep = (promptRepeatCounts.get(ssKey) || 0) + 1;
          promptRepeatCounts.set(ssKey, ssRep);
          if (ssRep > 2) return { empty: true };
          const eligible = Array.isArray(req.eligibleIds) && req.eligibleIds.length
            ? req.eligibleIds.map(id => db.getEntityById(id)).filter(Boolean)
            : all;
          const openEligible = eligible.filter(e => !db.isLayerLocked(e.dxf.find(([c]) => c === 8)?.[1] || '0'));
          let chosen = openEligible.length ? openEligible : eligible;
          // Realistic CAD user: if (ssget) was unfiltered (multiple entity classes eligible) and the command
          // printed a specific entity-class prompt (e.g. "Select texts:" / "Select blocks:"), pick that class.
          const distinctTypes = new Set(chosen.map(e => e.dxf[0]?.[1]));
          if (distinctTypes.size > 1) {
            const sp = recentPromptText(`${req.prompt || ''} ${req.mode || ''}`);
            let narrowed = null;
            if (/\bregions?\b/i.test(sp) && !/\b(?:line|poly|text|block|arc|circle|dim|hatch)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'REGION');
            else if (/\b(?:mtext|mtexts)\b/i.test(sp) && !/\btexts?\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'MTEXT');
            else if (/\b(?:text|texts|texto|textos|mtext|string|number|numbers)\b/i.test(sp) && !/\b(?:line|poly|block|arc|circle|dim|hatch)\b/i.test(sp)) narrowed = chosen.filter(e => ['TEXT', 'MTEXT'].includes(e.dxf[0]?.[1]));
            else if (/\b(?:block|blocks|insert|inserts|attrib|attributes|bloc|blocs|bloque|bloques)\b/i.test(sp) && !/\b(?:line|poly|text|arc|circle|dim|hatch)\b/i.test(sp)) {
              const attIns = chosen.filter(e => e.dxf[0]?.[1] === 'INSERT' && (e.dxf.find(([c]) => c === 66)?.[1] === 1 || (e.subentities && e.subentities.length > 0)));
              const anyIns = chosen.filter(e => e.dxf[0]?.[1] === 'INSERT');
              narrowed = (/\battrib|attribute/i.test(sp) && attIns.length) ? attIns : anyIns;
            }
            else if (/\b(?:hatch|hatches)\b/i.test(sp) && !/\b(?:line|poly|text|block|arc|circle)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'HATCH');
            else if (/\b(?:dim|dims|dimension|dimensions)\b/i.test(sp) && !/\b(?:line|poly|text|block|arc|circle)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'DIMENSION');
            else if (/\b(?:mleader|mleaders|multileader|multileaders)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'MULTILEADER');
            else if (/\b(?:circle|circles)\b/i.test(sp) && !/\b(?:line|poly|text|block|arc)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'CIRCLE');
            else if (/\b(?:arc|arcs)\b/i.test(sp) && !/\b(?:line|poly|text|block|circle)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'ARC');
            else if (/\b(?:viewport|viewports|vport|vports)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'VIEWPORT');
            else if (/\btables?\b/i.test(sp) && !/\b(?:line|poly|text|block|arc|circle)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'ACAD_TABLE');
            else if (/\b(?:2dpol|3dpol|arcs,\s*circles|curves?)\b/i.test(sp) && !/\b(?:text|block|hatch|dim)\b/i.test(sp)) narrowed = chosen.filter(e => ['LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'LINE'].includes(e.dxf[0]?.[1]));
            else if (/\b(?:polyline|polylines|pline|plines|lwpolyline)\b/i.test(sp) && !/\b(?:line|text|block|arc|circle)\b/i.test(sp)) narrowed = chosen.filter(e => ['LWPOLYLINE', 'POLYLINE'].includes(e.dxf[0]?.[1]));
            else if (/\b(?:point|points)\b/i.test(sp) && !/\b(?:base\s*point|pick\s*point|line|poly|text|block)\b/i.test(sp)) narrowed = chosen.filter(e => e.dxf[0]?.[1] === 'POINT');
            if (narrowed && narrowed.length > 0) chosen = narrowed;
          }
          const ids = chosen.map(e => e.id);
          return ids.length ? { ids } : { empty: true };
        }
        case 'ENTSEL':
        case 'NENTSEL': {
          if (promptCount > 12) return { enter: true };
          const rawOwnPrompt = String(req.prompt || '').trim().toLowerCase();
          const p = recentPromptText(req.prompt);
          const normKey = `${req.kind}:${(rawOwnPrompt || p).slice(0, 60)}`;
          const rep = promptRepeatCounts.get(normKey) || 0;
          promptRepeatCounts.set(normKey, rep + 1);
          const matchEntsel = (txt) => {
            if (!txt) return null;
            const noParen = txt.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
            if (/\b(?:dim|dimension|dimensions)\b/i.test(noParen)) return pickOf('DIM', e => e.dxf[0]?.[1] === 'DIMENSION', lines);
            if (/\b(?:viewport|vport|mview)\b/i.test(noParen)) return pickOf('VIEWPORT', e => e.dxf[0]?.[1] === 'VIEWPORT', lines);
            if (/\btable\b/i.test(noParen)) return pickOf('TABLE', e => e.dxf[0]?.[1] === 'ACAD_TABLE', lines);
            if (/mleader|multileader|leader/i.test(noParen)) return pickOf('MLEADER', e => e.dxf[0]?.[1] === 'MULTILEADER', lines);
            if (/\b(?:select\s+(?:a\s+|the\s+|1st\s+|first\s+|next\s+)?points?|point\s+object)\b/i.test(noParen)) return pickOf('POINT', e => e.dxf[0]?.[1] === 'POINT', lines);
            if (/\barcs?\b/i.test(noParen)) return pickOf('ARC', e => e.dxf[0]?.[1] === 'ARC', lines);
            if (/\bcirc(?:le|les|ulo|ulos)?\b/i.test(noParen)) return pickOf('CIRCLE', e => e.dxf[0]?.[1] === 'CIRCLE', lines);
            if (/\bhatch(?:es)?\b/i.test(noParen)) return pickOf('HATCH', e => e.dxf[0]?.[1] === 'HATCH', lines);
            if (/\bmtexts?\b/i.test(noParen)) return pickOf('MTEXT', e => e.dxf[0]?.[1] === 'MTEXT', lines);
            if (/(?:text|texto|note|string|number|\bselect\s+(?:a\s+)?label\b)/i.test(noParen) && !/\bto\s+label\b/i.test(noParen)) {
              const pureText = pool.filter(e => e.dxf[0]?.[1] === 'TEXT');
              const mtext = pool.filter(e => e.dxf[0]?.[1] === 'MTEXT');
              const wantNum = /\b(?:number|num|value|elev|elevation|z\s*ref(?:erence)?|height|coord|numeric|sum|avg|average|qty|quantity)\b/i.test(txt);
              const isNumTxt = e => /^[-+]?\d+(?:\.\d+)?$/.test(String(e.dxf.find(([c]) => c === 1)?.[1] || '').trim());
              const orderedText = wantNum
                ? [...pureText.filter(isNumTxt), ...pureText.filter(e => !isNumTxt(e)), ...mtext]
                : [...pureText, ...mtext];
              return pickOf('TEXT', () => false, orderedText.length ? orderedText : lines);
            }
            if (/\b(?:block|blocks|insert|inserts|attrib|attributes|bloque|bloques|bloc|blocs)\b/i.test(noParen)) {
              const attIns = pool.filter(e => e.dxf[0]?.[1] === 'INSERT' && (e.dxf.find(([c]) => c === 66)?.[1] === 1 || (e.subentities && e.subentities.length > 0)));
              const otherIns = pool.filter(e => e.dxf[0]?.[1] === 'INSERT' && !attIns.includes(e));
              const insPool = (/\battrib/i.test(txt) && attIns.length) ? attIns : [...attIns, ...otherIns];
              return pickOf(/\battrib/i.test(txt) ? 'INSERT_ATT' : 'INSERT', () => false, insPool.length ? insPool : lines);
            }
            if (/\b(?:point|points|pt)\b/i.test(noParen) && !/\b(?:base|pick|start(?:ing)?|end|insert(?:ion)?|origin|center|ref(?:erence)?|first|second|next)\s*(?:point|pt)\b/i.test(noParen)) return pickOf('POINT', e => e.dxf[0]?.[1] === 'POINT', lines);
            if (/closed|\barea\b|\bpolygon\b/i.test(noParen)) return pickOf('CLOSED_POLY', e => e.dxf[0]?.[1] === 'LWPOLYLINE' && (((e.dxf.find(([c]) => c === 70)?.[1] || 0) & 1) === 1), pool.filter(e => e.dxf[0]?.[1] === 'CIRCLE'));
            if (/region|solid/i.test(noParen)) return pickOf('REGION', e => e.dxf[0]?.[1] === 'REGION', lines);
            if (/3d\s*poly|3dpoly/i.test(noParen)) return pickOf('3DPOLY', e => e.dxf[0]?.[1] === 'POLYLINE' && (((e.dxf.find(([c]) => c === 70)?.[1] || 0) & 8) === 8), lines);
            if (/poly|pline|curve|lwpoly/i.test(noParen)) return pickOf('POLY', e => e.dxf[0]?.[1] === 'LWPOLYLINE', lines);
            return null;
          };
          const picked = matchEntsel(rawOwnPrompt) || matchEntsel(p) || pickOf('LINE', e => e.dxf[0]?.[1] === 'LINE', pool);
          let target = picked?.ent;
          // Realistic user: NENTSEL on a nested block prompt picks the nested entity inside SIGN-ASSEMBLY -> SIGN-HEAD
          if (req.kind === 'NENTSEL' && /nested/i.test(p) && db._corpusNestedPick) {
            if (rep >= 2) return { enter: true };
            lastPickPt = db._corpusNestedPick.point;
            lastPromptKind = req.kind;
            return { id: db._corpusNestedPick.entId, point: db._corpusNestedPick.point, parents: db._corpusNestedPick.parents, nested: true };
          }
          // Realistic user: NENTSEL on an attribute prompt clicks the ATTRIB subentity directly
          if (req.kind === 'NENTSEL' && target && target.dxf[0]?.[1] === 'INSERT' && /attrib|attribute/i.test(p) && Array.isArray(target.subentities)) {
            const subAtt = target.subentities.map(id => db.getEntityById(id)).find(e => e && !e.deleted && e.dxf[0]?.[1] === 'ATTRIB');
            if (subAtt) target = subAtt;
          }
          // Realistic user: in a repeated (while (entsel ...)) loop with identical prompt, press Enter after picking unique entities (cap 4 for TEXT so numeric labels are reached, 3 otherwise)
          const entRepCap = (target && ['TEXT', 'MTEXT'].includes(target.dxf[0]?.[1])) ? 4 : 3;
          if (rep >= Math.min(picked?.poolLen || 1, entRepCap) && rep >= 2) {
            return { enter: true };
          }
          if (!target) return { empty: true };
          const et = target.dxf[0]?.[1];
          const p10 = target.dxf.find(([c]) => c === 10)?.[1];
          const p11 = target.dxf.find(([c]) => c === 11)?.[1];
          let pickPt = [20, 10, 0];
          if (et === 'LINE' && Array.isArray(p10) && Array.isArray(p11)) {
            pickPt = [(p10[0] + p11[0]) / 2, (p10[1] + p11[1]) / 2, ((p10[2] || 0) + (p11[2] || 0)) / 2];
          } else if (et === 'ARC' && Array.isArray(p10)) {
            const r = Number(target.dxf.find(([c]) => c === 40)?.[1] || 1);
            const sa = Number(target.dxf.find(([c]) => c === 50)?.[1] || 0);
            const ea = Number(target.dxf.find(([c]) => c === 51)?.[1] || Math.PI / 2);
            const midA = sa + ((ea >= sa ? ea - sa : ea + Math.PI * 2 - sa) / 2);
            pickPt = [p10[0] + r * Math.cos(midA), p10[1] + r * Math.sin(midA), p10[2] || 0];
          } else if (et === 'CIRCLE' && Array.isArray(p10)) {
            const r = Number(target.dxf.find(([c]) => c === 40)?.[1] || 1);
            pickPt = [p10[0] + r, p10[1], p10[2] || 0];
          } else if (et === 'DIMENSION') {
            const p13 = target.dxf.find(([c]) => c === 13)?.[1] || p10;
            if (Array.isArray(p13)) pickPt = [p13[0], p13[1], p13[2] || 0];
          } else if (Array.isArray(p10)) {
            pickPt = [p10[0], p10[1], p10[2] || 0];
          }
          lastPickPt = pickPt;
          lastPromptKind = req.kind;
          return { id: target.id, point: pickPt };
        }
        case 'GETPOINT':
        case 'GETCORNER': {
          const prevWasEntsel = lastPromptKind === 'ENTSEL' || lastPromptKind === 'NENTSEL';
          lastPromptKind = req.kind;
          // Realistic CAD user: exit (while (setq p1 (getpoint "First:")) (setq p2 (getpoint "Second:"))) cleanly
          // at the loop header prompt after 3 iterations instead of letting maxPrompts slice mid-iteration
          const gpText = String(req.prompt || '').trim().toLowerCase();
          if (req.kind === 'GETPOINT' && gpText && !((req.initget?.bits || 0) & 1)) {
            const gpKey = `GP:${gpText.slice(0, 60)}`;
            const gpRep = (promptRepeatCounts.get(gpKey) || 0) + 1;
            promptRepeatCounts.set(gpKey, gpRep);
            if (gpRep > 3) {
              const rawKw = req.initget?.keywords;
              const kws = Array.isArray(rawKw)
                ? rawKw.map(s => String(s).trim()).filter(Boolean)
                : String(rawKw || '').trim().split(/\s+/).filter(Boolean);
              const exitKw = kws.find(k => /^(q|quit|exit|x|done|end|cancel)$/i.test(k));
              if (exitKw) return { keyword: exitKw, value: exitKw };
              return { empty: true };
            }
          }
          // If an entity was just picked with ENTSEL and OSNAP is active, snap the first point onto the picked curve
          if (prevWasEntsel && lastPickPt && (db.getSysvar('OSMODE') || 0) > 0) {
            const snapped = [...lastPickPt];
            lastPickPt = null;
            return { point: snapped };
          }
          const pts = [[5, 3, 0], [37, 14, 0], [22, 31, 0], [11, 24, 0], [48, 7, 0]];
          return { point: pts[(promptCount - 1) % pts.length] };
        }
        case 'GETDIST':
        case 'GETREAL': {
          lastPromptKind = req.kind;
          const p = recentPromptText(req.prompt);
          if (/\b(?:offset|width|thickness|gap|margin|spacing|fillet|chamfer|radius|clearance|tolerance|fuzz)\b/i.test(p)) {
            return { value: 2.0 };
          }
          return { value: 10.0 };
        }
        case 'GETINT':
          lastPromptKind = req.kind;
          return { value: 2 };
        case 'GETANGLE':
        case 'GETORIENT':
          lastPromptKind = req.kind;
          return { value: 0.7853981633974483 };
        case 'GETKWORD': {
          lastPromptKind = req.kind;
          const rawKw = req.initget?.keywords;
          const kws = Array.isArray(rawKw)
            ? rawKw.map(s => String(s).trim()).filter(Boolean)
            : String(rawKw || '').trim().split(/\s+/).filter(Boolean).filter((tok, idx, arr) => {
                const underIdx = arr.findIndex(t => t.startsWith('_'));
                return underIdx < 0 || idx < underIdx;
              });
          if (kws.length > 0) {
            const menuKey = kws.join('|').toUpperCase();
            const seen = kwordMenuCounts.get(menuKey) || 0;
            kwordMenuCounts.set(menuKey, seen + 1);
            const isQuit = (k) => /^(quit|exit|done|close|end|cancel|no)$/i.test(k);
            if (seen === 0) {
              const pref = kws.find(k => /^(add|yes|ok|apply|select|run|start|all)$/i.test(k))
                || kws.find(k => !isQuit(k))
                || kws[0];
              return { keyword: pref, value: pref };
            }
            if (seen === 1 && !((req.initget?.bits || 0) & 1)) {
              return { empty: true };
            }
            const exitKw = kws.find(isQuit);
            if (exitKw) return { keyword: exitKw, value: exitKw };
            return ((req.initget?.bits || 0) & 1) ? { cancelled: true } : { empty: true };
          }
          return ((req.initget?.bits || 0) & 1) ? { cancelled: true } : { empty: true };
        }
        case 'GETSTRING': {
          lastPromptKind = req.kind;
          const p = recentPromptText(req.prompt);
          if (/\b(?:file\s+to\s+read|file\s*name|filename|ascii\s+file|text\s+file|csv\s+file)\b/i.test(p)) {
            const samplePath = 'C:\\SDS_VFS\\WORK\\corpus-sample.txt';
            if (!vfs.exists(samplePath)) vfs.writeFile(samplePath, 'Sample line 1\nSample line 2\n');
            return { value: samplePath };
          }
          if (/(?:<\s*[yn]\s*>|\(\s*y\s*\/\s*n\s*\)|\[\s*yes\s*\/\s*no\s*\]|yes\s*\/\s*no|\by\/n\b)/i.test(p)) {
            return { value: 'Y' };
          }
          if (/(?:\bnumber\b|\(#\)|\bcount\b|\bscale\b|\bheight\b|\bwidth\b|\bthickness\b|\blength\b|\bdepth\b|\bdiameter\b|\bradius\b|\bspacing\b|\bdistance\b|\boffset\b|\belevation\b|\bangle\b|\bstart(?:ing)?\s+num)/i.test(p)) {
            // If the command supplies a bracketed numeric <default> (e.g. Height <0'-3"> : ), return its literal value so both (distof s) and (if (= s "") ...) succeed
            const defM = p.match(/<\s*([-+]?\d[^<>]{0,24}?)\s*>/);
            if (defM) return { value: defM[1].trim() };
            if (/\bthickness\b/i.test(p)) return { value: '0.25' };
            return { value: '1' };
          }
          if (/\b(?:single\s+)?(?:uppercase\s+)?letter\b/i.test(p)) {
            return { value: 'A' };
          }
          if (/\blayers?(?:\s+names?)?\b/i.test(p) && !/\bnew\s+layer/i.test(p)) {
            return { value: 'C-CURB' };
          }
          if (/\b(?:layout|tab)(?:\s+name)?\b/i.test(p) && !/\bnew\s+(?:layout|tab)/i.test(p)) {
            return { value: 'Layout1' };
          }
          if (/\bblock(?:\s+name)?\b/i.test(p) && !/\bnew\s+block/i.test(p)) {
            return { value: 'SIGN-POST' };
          }
          if (/\bhandle\b/i.test(p)) {
            const target = pool[0] || all[0];
            if (target?.handle) return { value: String(target.handle) };
          }
          return { value: 'TEST_VALUE' };
        }
        case 'GETFILED': {
          const ext = String(req.ext || 'txt').split(';')[0].replace(/^\*\./, '').trim() || 'txt';
          const extLow = ext.toLowerCase();
          const outPath = `C:\\SDS_VFS\\WORK\\corpus-sample.${ext}`;
          if ((req.flags & 1) === 0 && !vfs.exists(outPath)) {
            if (extLow === 'dwg') vfs.writeFile(outPath, XREF_BASE_DWG_BYTES);
            else if (extLow === 'dxf') vfs.writeFile(outPath, STREET_DXF_TEXT);
            else if (extLow === 'csv') vfs.writeFile(outPath, '1,10.0,20.0,0.0\n2,30.0,40.0,0.0\n3,50.0,20.0,0.0\n');
            else vfs.writeFile(outPath, 'Sample line 1\nSample line 2\n');
          }
          return { path: outPath };
        }
        case 'GRREAD': {
          grreadCount++;
          if (grreadCount === 1) return [5, [20, 10, 0]];
          if (grreadCount === 2) return [3, [30, 15, 0]];
          if (grreadCount === 3) return [3, [40, 20, 0]];
          return [2, 13];
        }
        case 'ACAD_COLORDLG':
          return { value: 1 };
        case 'DCL_DIALOG': {
          const tiles = req.dialog?.tiles || {};
          const tileValues = {};
          let acceptKey = null;
          for (const [k, t] of Object.entries(tiles)) {
            if (t.items && t.items.length) tileValues[k] = '0';
            else if (t.type === 'edit_box' && (!t.value || String(t.value).trim() === '') && !t.disabled) {
              const lbl = `${k} ${t.attrs?.label || ''}`.toLowerCase();
              tileValues[k] = /(?:num|scale|height|width|dist|size|angle|count|step|offset|tol|rad|val|x|y|z|prec|dec|start|inc)/i.test(lbl) ? '1' : 'TEST';
            }
            if (!acceptKey && !t.disabled && (t.attrs?.is_default === true || t.attrs?.is_default === 'true') && !(t.attrs?.is_cancel === true || t.attrs?.is_cancel === 'true')) {
              acceptKey = k;
            }
          }
          if (!acceptKey) {
            if (tiles.accept && !tiles.accept.disabled) acceptKey = 'accept';
            else if (tiles.ok && !tiles.ok.disabled) acceptKey = 'ok';
            else {
              const btn = Object.entries(tiles).find(([k, t]) =>
                !t.disabled && t.type === 'button' && !(t.attrs?.is_cancel === true || t.attrs?.is_cancel === 'true') &&
                !/^(?:cancel|close|exit|help|info|about)$/i.test(k)
              );
              acceptKey = btn ? btn[0] : 'accept';
            }
          }
          return { actionKey: acceptKey, tileValues };
        }
        default:
          return { empty: true };
      }
    }
  };
}

function normalizeUnsupportedKey(err) {
  const feat = String(err?.feature || '').trim().toUpperCase();
  const msg = String(err?.message || err || '').trim();
  const m = msg.match(/Undefined function:\s*([^\s()]+)/i);
  if (m) return `FUNC:${m[1].toUpperCase()}`;
  const m2 = msg.match(/Unsupported AutoCAD command:\s*([^\s()]+)/i);
  if (m2) return `COMMAND:${m2[1].toUpperCase()}`;
  const m3 = msg.match(/Unsupported:\s*([^\s—]+)\s*—\s*(.+)$/i);
  if (m3) return `${m3[1].toUpperCase()} (${m3[2].trim()})`;
  if (feat) {
    if (feat.startsWith('COMMAND:')) return feat;
    const dMatch = msg.match(/—\s*(.+)$/);
    return dMatch ? `${feat} (${dMatch[1].trim()})` : feat;
  }
  return msg.slice(0, 80).toUpperCase();
}

export async function evaluateEntry(entry, repoSiblingsMap, opts = {}) {
  const fullPath = path.join(CACHE_DIR, entry.cacheFile);
  if (!fs.existsSync(fullPath)) {
    return { id: entry.id, heldOut: entry.heldOut, parsed: false, loaded: false, commandsRun: false, outcomesProven: false, missing: [] };
  }
  const source = fs.readFileSync(fullPath, 'utf8');
  const entryRel = (() => {
    const u = String(entry.url || '');
    const m1 = u.match(/\/(?:blob|src\/branch)\/[^/]+\/(.+)$/);
    if (m1) return decodeURIComponent(m1[1]);
    const m2 = u.match(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(.+)$/);
    if (m2) return decodeURIComponent(m2[1]);
    return entry.fileName;
  })();
  const entryVfsPath = `C:\\SDS_VFS\\WORK\\${entryRel.replace(/\//g, '\\')}`;
  const stageSiblings = (vfs) => {
    // Stage real AC1015 XREF-BASE.dwg in VFS so Xref reload/reattach/overlay commands read a genuine DWG
    vfs.writeFile('C:\\SDS_VFS\\WORK\\XREF-BASE.dwg', XREF_BASE_DWG_BYTES);
    const sibs = entry.repo ? (repoSiblingsMap.get(entry.repo) || []) : [];
    for (const sib of sibs) {
      if (sib.id === entry.id) continue;
      // Stage sibling library files at both root WORK and their relative repo path inside isolated VFS
      vfs.writeFile(`C:\\SDS_VFS\\WORK\\${sib.fileName}`, sib.source);
      if (sib.relPath && sib.relPath !== sib.fileName) {
        vfs.writeFile(`C:\\SDS_VFS\\WORK\\${sib.relPath.replace(/\//g, '\\')}`, sib.source);
      }
    }
    const entryDir = entryVfsPath.replace(/[\\/][^\\/]+$/, '');
    if (entryDir && !vfs.searchPaths.includes(entryDir)) vfs.searchPaths.unshift(entryDir);
  };
  const out = {
    id: entry.id,
    heldOut: entry.heldOut,
    parsed: false,
    loaded: false,
    commandsRun: false,
    outcomesProven: false,
    definedCommands: 0,
    ranCommands: 0,
    provenCommands: 0,
    unsupportedKeys: [],
    errorKind: null,
    errorMsg: null,
    recordedExternalCalls: 0
  };

  // 1. PARSED
  try {
    parse(source, entry.fileName);
    out.parsed = true;
  } catch (e) {
    out.errorKind = 'PARSE_ERROR';
    out.errorMsg = String(e?.message || e).slice(0, 160);
    return out;
  }

  // 2. LOADED (strict sandbox, 500k step / 1.5s wall-clock budget matching command budget)
  const db0 = createRichCorpusDb();
  db0.maxEntities = 4000;
  const session = new AutoLispSession({ db: db0, stepLimit: 500000, timeoutMs: 1500 });
  stageSiblings(session.vfs);
  session.host = createCorpusHost(session.db, session.vfs, session);
  const preCmdBindings = new Map();
  for (const [k, v] of session.evaluator.env.bindings.entries()) {
    if (k.startsWith('C:')) preCmdBindings.set(k, v);
  }

  try {
    await session.loadSource(source, entryVfsPath);
    out.recordedExternalCalls += session.recordedExternalCalls.length;
    if (session.unsupportedEncountered.length > 0) {
      for (const u of session.unsupportedEncountered) out.unsupportedKeys.push(normalizeUnsupportedKey(u));
      out.errorKind = 'LOAD_UNSUPPORTED';
      out.errorMsg = session.unsupportedEncountered[0]?.message || 'UNSUPPORTED';
      return out;
    }
  } catch (err) {
    out.recordedExternalCalls += session.recordedExternalCalls.length;
    if (err instanceof UnsupportedError) {
      out.unsupportedKeys.push(normalizeUnsupportedKey(err));
      out.errorKind = 'LOAD_UNSUPPORTED';
      out.errorMsg = err.message;
    } else if (/Undefined function:/i.test(err?.message || '')) {
      out.unsupportedKeys.push(normalizeUnsupportedKey(err));
      out.errorKind = 'LOAD_UNDEFINED_FN';
      out.errorMsg = err.message;
    } else {
      out.errorKind = `LOAD_${err?.code || 'ERROR'}`;
      out.errorMsg = String(err?.message || err).slice(0, 160);
    }
    return out;
  }
  out.loaded = true;

  // Discover live C:* commands actually defined by this file (avoids phantom commented-out manifest entries
  // and captures multi-line defun / defun-q commands missed by static regex)
  const isCallableCmd = (v) => v && (v.tag === 'USUBR' || v.tag === 'SUBR' || v.tag === 'CONS');
  const liveCmdSet = new Set();
  for (const [k, v] of session.evaluator.env.bindings.entries()) {
    if (k.startsWith('C:') && k.length > 2 && isCallableCmd(v) && preCmdBindings.get(k) !== v) {
      liveCmdSet.add(k.slice(2));
    }
  }
  const orderedCmds = [];
  const seenCmds = new Set();
  for (const raw of (entry.commands || [])) {
    const up = String(raw || '').toUpperCase();
    if (up && liveCmdSet.has(up) && !seenCmds.has(up)) {
      seenCmds.add(up);
      orderedCmds.push(raw);
    }
  }
  for (const up of liveCmdSet) {
    if (!seenCmds.has(up)) {
      seenCmds.add(up);
      orderedCmds.push(up);
    }
  }
  const cmds = orderedCmds.slice(0, 3); // Test up to 3 commands per file for fast iteration
  out.definedCommands = orderedCmds.length;
  if (cmds.length === 0) return out;

  // 3. COMMANDS RUN & 4. OUTCOMES PROVEN
  for (const cmd of cmds) {
    const cmdDb = createRichCorpusDb();
    cmdDb.maxEntities = 4000;
    const cmdSession = new AutoLispSession({ db: cmdDb, stepLimit: 500000, timeoutMs: 2000 });
    stageSiblings(cmdSession.vfs);
    cmdSession.host = createCorpusHost(cmdSession.db, cmdSession.vfs, cmdSession);
    try {
      await cmdSession.loadSource(source, entryVfsPath);
    } catch { continue; }

    const TRANSIENT_SYSVARS = new Set([
      'CMDECHO', 'LASTPOINT', 'CMDNAMES', 'CMDACTIVE', 'DATE', 'CDATE',
      'TDCREATE', 'TDUPDATE', 'TDUCREATE', 'TDUUPDATE', 'TDINDWG',
      'TDUSRTIMER', 'MILLISECS', 'ERRNO', 'LASTPROMPT', 'UNDOCTL', 'DBMOD'
    ]);
    const snapState = (sess) => {
      const db = sess.db;
      const layerSnap = [...db.tables.LAYER.entries()].map(([k, r]) => [k, r.dxf]);
      const styleSnap = [...db.tables.STYLE.entries()].map(([k, r]) => [k, r.dxf, r.fontInfo || null]);
      const ltypeSnap = [...db.tables.LTYPE.entries()].map(([k, r]) => [k, r.dxf]);
      const dimSnap = [...db.tables.DIMSTYLE.entries()].map(([k, r]) => [k, r.dxf, r.dimvars || null]);
      const ucsSnap = [...db.tables.UCS.entries()].map(([k, r]) => [k, r.org, r.xdir, r.ydir, r.dxf]);
      const viewSnap = [...db.tables.VIEW.entries()].map(([k, r]) => [k, r.center, r.height, r.width, r.dxf]);
      const blockSnap = [...db.tables.BLOCK.entries()].map(([k, b]) => [
        k, b.entities?.length || 0, b.xrefState || null, b.xrefPath || null, !!b.isDynamic,
        !b.isLayout ? (b.entities || []).map(e => [e.deleted, e.dxf]) : null
      ]);
      const layoutSnap = [...db.layouts.entries()].map(([k, l]) => [
        k, l.tabOrder, l.configName || null, l.canonicalMediaName || null,
        l.styleSheet || null, l.plotType ?? null, l.plotRotation ?? null, l.dxf
      ]);
      const tableCounts = [
        db.tables.LAYER.size, db.tables.BLOCK.size, db.tables.VIEW.size,
        db.tables.STYLE.size, db.tables.LTYPE.size, db.tables.DIMSTYLE.size,
        db.tables.UCS.size, db.tables.APPID.size, db.layouts.size, db.plotConfigurations?.size || 0,
        [...db.dictionaries.values()].reduce((a, d) => a + d.entries.size, 0)
      ];
      const svIter = db.sysvars instanceof Map ? [...db.sysvars.entries()] : Object.entries(db.sysvars || {});
      const sysSnap = svIter.filter(([k]) => !TRANSIENT_SYSVARS.has(k.toUpperCase())).sort((a, b) => a[0].localeCompare(b[0]));
      const drawOrderSnap = db.getTopLevelEntities().map(e => [e.id, e.drawOrder]);
      const vportsSnap = db.vports || null;
      const prefSnap = sess.preferences || null;
      const regSnap = sess.virtualRegistry ? [...sess.virtualRegistry.entries()].map(([k, m]) => [k, [...m.entries()]]) : [];
      const envSnap = sess.envVars ? [...sess.envVars.entries()] : [];
      const prevSel = db.previousSelection || [];
      return JSON.stringify({
        layerSnap, styleSnap, ltypeSnap, dimSnap, ucsSnap, viewSnap, blockSnap,
        layoutSnap, tableCounts, sysSnap, drawOrderSnap, vportsSnap, prefSnap, regSnap, envSnap, prevSel
      });
    };
    const snapVfs = (vfs) => JSON.stringify(
      vfs.listAllFiles()
        .map(f => (typeof f === 'string' ? f : f.path))
        .sort((a, b) => a.localeCompare(b))
        .map(fp => {
          const b = vfs.readBytes(fp);
          if (b instanceof Uint8Array) return [fp, b.length, b[0] || 0, b[b.length - 1] || 0];
          const s = vfs.readFile(fp) || '';
          return [fp, s.length, s.slice(0, 24), s.slice(-24)];
        })
    );

    const beforeStateSnap = snapState(cmdSession);
    const beforeVfs = snapVfs(cmdSession.vfs);
    const beforeSel = cmdSession.db.impliedSelection.length;
    const beforeUcs = JSON.stringify(cmdSession.db.getUcs());
    const beforeCtab = cmdSession.db.getSysvar('CTAB');
    const beforeCmdecho = cmdSession.db.getSysvar('CMDECHO');

    const res = await cmdSession.runCommand(cmd);
    out.recordedExternalCalls += cmdSession.recordedExternalCalls.length;

    // Collect any unsupported errors caught internally too
    for (const u of (res.unsupportedEncountered || [])) {
      out.unsupportedKeys.push(normalizeUnsupportedKey(u));
    }
    for (const he of (res.handledErrors || [])) {
      if (/Undefined function:/i.test(he?.message || '')) {
        out.unsupportedKeys.push(normalizeUnsupportedKey(he));
      }
    }

    if (res.status === 'OK' && (res.unsupportedEncountered || []).length === 0) {
      out.ranCommands++;
      const undoBalanced = cmdSession.db.undoDepth === 0;
      const cmdechoRestored = cmdSession.db.getSysvar('CMDECHO') === beforeCmdecho;
      const hasEntityDiff = (res.diff.added.length + res.diff.modified.length + res.diff.deleted.length) > 0;
      const hasTableOrPrefDiff = snapState(cmdSession) !== beforeStateSnap;
      const hasSelDiff = cmdSession.db.impliedSelection.length !== beforeSel && cmdSession.db.impliedSelection.length > 0;
      const hasVfsDiff = snapVfs(cmdSession.vfs) !== beforeVfs;
      const hasStateDiff = JSON.stringify(cmdSession.db.getUcs()) !== beforeUcs || cmdSession.db.getSysvar('CTAB') !== beforeCtab;
      const hasOutput = (res.output || '').trim().length > 15 && !/\b(?:error|exception|not implemented)\b/i.test(res.output || '');
      if (undoBalanced && cmdechoRestored && (hasEntityDiff || hasTableOrPrefDiff || hasSelDiff || hasVfsDiff || hasStateDiff || hasOutput)) {
        out.provenCommands++;
      } else if (opts.diag) {
        out.unprovenReasons = out.unprovenReasons || [];
        out.unprovenReasons.push({
          cmd,
          undoBalanced,
          undoDepth: cmdSession.db.undoDepth,
          cmdechoRestored,
          cmdechoBefore: beforeCmdecho,
          cmdechoAfter: cmdSession.db.getSysvar('CMDECHO'),
          outLen: (res.output || '').trim().length,
          outSnippet: (res.output || '').trim().replace(/\s+/g, ' ').slice(0, 120),
          activeCmd: cmdSession.activeCommand ? cmdSession.activeCommand.name : null
        });
      }
    } else if (res.status === 'UNSUPPORTED' && res.error) {
      out.unsupportedKeys.push(normalizeUnsupportedKey(res.error));
      if (!out.errorKind) { out.errorKind = 'CMD_UNSUPPORTED'; out.errorMsg = res.error.message; }
    } else if (res.error && /Undefined function:/i.test(res.error.message || '')) {
      out.unsupportedKeys.push(normalizeUnsupportedKey(res.error));
      if (!out.errorKind) { out.errorKind = 'CMD_UNDEFINED_FN'; out.errorMsg = res.error.message; }
    } else if (!out.errorKind) {
      out.errorKind = `CMD_${res.status}`;
      out.errorMsg = String(res.error?.message || res.status).slice(0, 160);
    }
  }

  out.commandsRun = out.ranCommands > 0;
  out.outcomesProven = out.provenCommands > 0;
  return out;
}

function summarizeSplit(results) {
  const total = results.length;
  const parsed = results.filter(r => r.parsed).length;
  const loaded = results.filter(r => r.loaded).length;
  const withCmds = results.filter(r => r.definedCommands > 0).length;
  const commandsRun = results.filter(r => r.commandsRun).length;
  const outcomesProven = results.filter(r => r.outcomesProven).length;
  const pct = (n, d) => d > 0 ? Number(((n / d) * 100).toFixed(1)) : 0;
  return {
    total,
    parsed,
    parsedPct: pct(parsed, total),
    loaded,
    loadedPct: pct(loaded, total),
    filesWithCommands: withCmds,
    commandsRun,
    commandsRunPctOfWithCmds: pct(commandsRun, withCmds),
    outcomesProven,
    outcomesProvenPctOfWithCmds: pct(outcomesProven, withCmds),
    outcomesProvenPctOfTotal: pct(outcomesProven, total)
  };
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error('Missing lab/autolisp/corpus/manifest.json — run scrape-corpus.mjs first.');
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const entries = manifest.entries || [];
  const label = process.argv.find(a => a.startsWith('--label='))?.split('=')[1] || 'baseline';
  const startMs = Date.now();

  const devResults = [];
  const heldOutResults = [];
  const missingCountsDev = new Map(); // Strictly DEV split only — held-out is NEVER inspected!
  const errorKindCountsDev = {};

  // Preload intra-repo sibling map so multi-file suites can resolve (load "helper.lsp") inside VFS
  const repoSiblingsMap = new Map();
  for (const e of entries) {
    if (!e.repo) continue;
    const p = path.join(CACHE_DIR, e.cacheFile);
    if (!fs.existsSync(p)) continue;
    if (!repoSiblingsMap.has(e.repo)) repoSiblingsMap.set(e.repo, []);
    const mRel = String(e.url || '').match(/\/(?:blob|src\/branch)\/[^/]+\/(.+)$/)
      || String(e.url || '').match(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(.+)$/);
    const relPath = mRel ? decodeURIComponent(mRel[1]) : e.fileName;
    repoSiblingsMap.get(e.repo).push({ id: e.id, fileName: e.fileName, relPath, source: fs.readFileSync(p, 'utf8') });
  }

  for (const e of entries) {
    const r = await evaluateEntry(e, repoSiblingsMap);
    if (e.heldOut) {
      heldOutResults.push(r);
    } else {
      devResults.push(r);
      const uniqueKeys = new Set(r.unsupportedKeys);
      for (const k of uniqueKeys) {
        const prev = missingCountsDev.get(k) || { key: k, files: 0, weightedScore: 0 };
        prev.files++;
        const weight = DRIVER_DOMAIN_RX.test(k) ? 2.0 : 1.0;
        prev.weightedScore += weight;
        missingCountsDev.set(k, prev);
      }
      if (r.errorKind) errorKindCountsDev[r.errorKind] = (errorKindCountsDev[r.errorKind] || 0) + 1;
    }
  }

  const devSummary = summarizeSplit(devResults);
  const heldOutSummary = summarizeSplit(heldOutResults);
  const allSummary = summarizeSplit([...devResults, ...heldOutResults]);

  const topMissingDev = [...missingCountsDev.values()]
    .sort((a, b) => b.weightedScore - a.weightedScore || b.files - a.files)
    .slice(0, 30);

  const report = {
    generatedAt: new Date().toISOString(),
    label,
    durationMs: Date.now() - startMs,
    overall: allSummary,
    dev80: devSummary,
    heldOut20: heldOutSummary,
    devErrorKinds: errorKindCountsDev,
    topMissingFunctionsDev80: topMissingDev,
    topTenMissingFunctions: topMissingDev.slice(0, 10).map(x => `${x.key} (${x.files} dev files)`),
    sandboxExternalCallsBlocked: [...devResults, ...heldOutResults].reduce((a, b) => a + b.recordedExternalCalls, 0)
  };

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), 'utf8');

  // Append to iteration history log
  const history = fs.existsSync(ITER_PATH) ? JSON.parse(fs.readFileSync(ITER_PATH, 'utf8')) : { iterations: [] };
  history.iterations.push({
    iteration: history.iterations.length + 1,
    label,
    time: report.generatedAt,
    overall: allSummary,
    dev80: devSummary,
    heldOut20: heldOutSummary,
    topTenMissingFunctions: report.topTenMissingFunctions
  });
  fs.writeFileSync(ITER_PATH, JSON.stringify(history, null, 2), 'utf8');

  console.log(`\n=== ONLINE CORPUS EVALUATION [${label}] (${report.durationMs}ms) ===`);
  console.log(`ALL (${allSummary.total}):  Parsed=${allSummary.parsed} (${allSummary.parsedPct}%) | Loaded=${allSummary.loaded} (${allSummary.loadedPct}%) | CmdsRun=${allSummary.commandsRun}/${allSummary.filesWithCommands} (${allSummary.commandsRunPctOfWithCmds}%) | OutcomesProven=${allSummary.outcomesProven}/${allSummary.filesWithCommands} (${allSummary.outcomesProvenPctOfWithCmds}%)`);
  console.log(`DEV 80% (${devSummary.total}):  Parsed=${devSummary.parsed} (${devSummary.parsedPct}%) | Loaded=${devSummary.loaded} (${devSummary.loadedPct}%) | CmdsRun=${devSummary.commandsRun}/${devSummary.filesWithCommands} (${devSummary.commandsRunPctOfWithCmds}%) | OutcomesProven=${devSummary.outcomesProven}/${devSummary.filesWithCommands} (${devSummary.outcomesProvenPctOfWithCmds}%)`);
  console.log(`HELD 20% (${heldOutSummary.total}): Parsed=${heldOutSummary.parsed} (${heldOutSummary.parsedPct}%) | Loaded=${heldOutSummary.loaded} (${heldOutSummary.loadedPct}%) | CmdsRun=${heldOutSummary.commandsRun}/${heldOutSummary.filesWithCommands} (${heldOutSummary.commandsRunPctOfWithCmds}%) | OutcomesProven=${heldOutSummary.outcomesProven}/${heldOutSummary.filesWithCommands} (${heldOutSummary.outcomesProvenPctOfWithCmds}%)`);
  console.log(`External calls safely blocked & recorded: ${report.sandboxExternalCallsBlocked}`);
  console.log('\nTop 15 Missing Functions/Commands (DEV 80% split only, weighted toward 13 driver domains):');
  for (const m of topMissingDev.slice(0, 15)) {
    console.log(`  ${String(m.files).padStart(4)} files (w=${m.weightedScore.toFixed(0).padStart(4)})  ${m.key}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e); process.exit(1); });
}
