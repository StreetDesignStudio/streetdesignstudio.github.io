/**
 * AutoCAD ActiveX / Visual LISP object model (vla-*, vlax-*, vlax-curve-*)
 * wired directly over DrawingDatabase and VirtualFileSystem (zero desync).
 * Unimplemented methods or host-only COM interfaces throw UnsupportedError.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, VLAX_TRUE, VLAX_FALSE, VLAX_NULL, sym, makeInt, makeReal, makeStr,
  cons, arrayToList, listToArray, makeEname, makeVlaObject, makeVariant, makeSafearray,
  isNil, isNum, isTruthy, numVal, intVal, strVal, pointToJs, jsToPoint, formatLisp, LispError, UnsupportedError, CancelError
} from './types.mjs';
import {
  getDxfValue, curveStartParam, curveEndParam, curvePointAtParam, curveFirstDeriv,
  curveDistAtParam, curveParamAtDist, curveClosestPointTo, curveParamAtPoint, curveArea,
  intersectEntities, entityBoundingBox, extractLwPolyVerts, bulgeArcInfo, vSub, vAdd, vScale, vNorm, dist3,
  normAngle, ucsToWcs, wcsToUcs
} from './geometry.mjs';
import { DrawingDatabase, cloneDxfPairs } from './database.mjs';
import { importDrawing, exportDwg } from './dwg-codec.mjs';
import { cloneEvalGraph, buildDynamicPropsForBlock } from './dynamic-blocks.mjs';
import { adodbGetProperty, adodbPutProperty, adodbInvokeMethod, AdodbStream } from './adodb.mjs';
import { attachOrLoadXrefBlock, reloadXrefs, unloadXrefs, detachXrefs, bindXrefs } from './xref.mjs';

export const ACTIVEX_CONSTANTS = {
  ':VLAX-TRUE': VLAX_TRUE,
  ':VLAX-FALSE': VLAX_FALSE,
  ':VLAX-NULL': VLAX_NULL,
  'VLAX-VBDEMPTY': makeInt(0),
  'VLAX-VBNULL': makeInt(1),
  'VLAX-VBINTEGER': makeInt(2),
  'VLAX-VBLONG': makeInt(3),
  'VLAX-VBSINGLE': makeInt(4),
  'VLAX-VBDOUBLE': makeInt(5),
  'VLAX-VBSTRING': makeInt(8),
  'VLAX-VBOBJECT': makeInt(9),
  'VLAX-VBBOOLEAN': makeInt(11),
  'VLAX-VBVARIANT': makeInt(12),
  'VLAX-VBBYTE': makeInt(17),
  'ACEXTENDNONE': makeInt(0),
  'ACEXTENDTHISENTITY': makeInt(1),
  'ACEXTENDOTHERENTITY': makeInt(2),
  'ACEXTENDBOTH': makeInt(3),
  'ACRED': makeInt(1),
  'ACYELLOW': makeInt(2),
  'ACGREEN': makeInt(3),
  'ACCYAN': makeInt(4),
  'ACBLUE': makeInt(5),
  'ACMAGENTA': makeInt(6),
  'ACWHITE': makeInt(7),
  'ACBYBLOCK': makeInt(0),
  'ACBYLAYER': makeInt(256),
  'ACLNWTBYLAYER': makeInt(-1),
  'ACLNWTBYBLOCK': makeInt(-2),
  'ACLNWTBYLWDEFAULT': makeInt(-3),
  'ACALLVIEWPORTS': makeInt(1),
  'ACACTIVEVIEWPORT': makeInt(0),
  'ACHATCHPATTERNTYPEPREDEFINED': makeInt(1),
  'ACHATCHPATTERNTYPEUSERDEFINED': makeInt(0),
  'ACHATCHPATTERNTYPECUSTOMDEFINED': makeInt(2),
  'ACHATCHOBJECT': makeInt(0),
  'ACGRADIENTOBJECT': makeInt(1),
  'ACMODELSPACE': makeInt(1),
  'ACPAPERSPACE': makeInt(0),
  'ACMTEXTCONTENT': makeInt(2),
  'ACBLOCKCONTENT': makeInt(1),
  'ACNONECONTENT': makeInt(0),
  'ACNORM': makeInt(0)
};

function isVlaTrue(val) {
  if (val === VLAX_TRUE || val === T_SYM) return true;
  if (val === VLAX_FALSE || isNil(val)) return false;
  if (isNum(val)) return val.value !== 0;
  return isTruthy(val);
}

function setDxfPair(pairs, code, val) {
  const pair = pairs.find(p => p[0] === code);
  if (pair) pair[1] = val;
  else pairs.push([code, val]);
}

function getDocRefFromObj(obj, fallback = 0) {
  if (!obj) return fallback;
  if (obj.kind === 'DOCUMENT' || obj.kind === 'DBX_DOC' || obj.kind === 'BLOCKS' || obj.kind === 'LAYERS' ||
      obj.kind === 'LAYOUTS' || obj.kind === 'VIEWS' || obj.kind === 'UCSS' || obj.kind === 'SELECTIONSETS' ||
      obj.kind === 'MODELSPACE' || obj.kind === 'PAPERSPACE') {
    return obj.ref;
  }
  if (obj.meta && obj.meta.docRef !== undefined) return obj.meta.docRef;
  return fallback;
}

function resolveDocByRef(session, docRef) {
  if (typeof docRef === 'string' && docRef.startsWith('dbx:')) {
    const dbx = session.dbxDocs?.get(docRef);
    if (dbx) return dbx;
  }
  if (typeof docRef === 'number' && session.documents && session.documents[docRef]) {
    return session.documents[docRef];
  }
  return session.db;
}

function resolveDoc(session, obj) {
  return resolveDocByRef(session, getDocRefFromObj(obj, session.activeDocIndex || 0));
}

/**
 * Deep-clone a BLOCK definition (plus dependent layers, linetypes, styles, nested blocks,
 * and dynamic block evaluation graph with remapped handles) from srcDb into dstDb.
 */
function deepCopyBlockAcrossDbs(srcDb, srcBlk, dstDb, overwrite = true) {
  // Ensure dependent linetypes/styles/layers referenced by block entities exist in dstDb
  const ensureLayerFromSrc = (lyrName) => {
    if (!lyrName || dstDb.tables.LAYER.has(lyrName.toUpperCase())) return;
    const sl = srcDb.tables.LAYER.get(lyrName.toUpperCase());
    if (sl) {
      dstDb.ensureLayer(sl.name, {
        flags: getDxfValue(sl.dxf, 70) || 0,
        color: getDxfValue(sl.dxf, 62) ?? 7,
        linetype: getDxfValue(sl.dxf, 6) || 'Continuous',
        plottable: getDxfValue(sl.dxf, 290) ?? 1,
        lineweight: getDxfValue(sl.dxf, 370) ?? -3
      });
    } else {
      dstDb.ensureLayer(lyrName);
    }
  };

  // Clone nested block definitions first (avoiding cycles via visited set)
  const cloneRecursive = (blk, visited = new Set()) => {
    const key = blk.name.toUpperCase();
    if (visited.has(key)) return dstDb.tables.BLOCK.get(key);
    visited.add(key);

    for (const be of blk.entities || []) {
      if (!be || be.deleted || be.isBlockParamEntity) continue;
      if (getDxfValue(be.dxf, 0) === 'INSERT') {
        const subName = getDxfValue(be.dxf, 2) || '';
        const subBlk = srcDb.tables.BLOCK.get(subName.toUpperCase());
        if (subBlk && !subBlk.isLayout && !dstDb.tables.BLOCK.has(subBlk.name.toUpperCase())) {
          cloneRecursive(subBlk, visited);
        }
      }
    }

    const handleMap = new Map();
    const clonedEnts = [];
    for (const be of blk.entities || []) {
      if (!be || be.deleted || be.isBlockParamEntity) continue;
      ensureLayerFromSrc(getDxfValue(be.dxf, 8));
      const newRec = dstDb.addEntity(cloneDxfPairs(be.dxf), { inBlockDef: true, xdata: be.xdata });
      handleMap.set(String(be.handle).toUpperCase(), String(newRec.handle).toUpperCase());
      clonedEnts.push(newRec);
    }

    let clonedGraph = cloneEvalGraph(blk.evalGraph);
    if (clonedGraph) {
      const remap = (hs) => (hs || []).map(h => handleMap.get(String(h).toUpperCase()) || h);
      if (clonedGraph.visibility?.states) {
        for (const st of clonedGraph.visibility.states) {
          if (Array.isArray(st.visibleHandles)) st.visibleHandles = remap(st.visibleHandles);
        }
      }
      if (Array.isArray(clonedGraph.actions)) {
        for (const act of clonedGraph.actions) {
          if (Array.isArray(act.entityHandles)) act.entityHandles = remap(act.entityHandles);
        }
      }
    }

    const existing = dstDb.tables.BLOCK.get(key);
    if (existing && !overwrite) return existing;
    const dstBlk = dstDb.ensureBlock(blk.name, {
      basePoint: [...(blk.basePoint || [0, 0, 0])],
      flags: getDxfValue(blk.dxf, 70) || 0,
      isXref: blk.isXref,
      isOverlay: blk.isOverlay,
      xrefPath: blk.xrefPath,
      xrefState: blk.xrefState,
      isDynamic: blk.isDynamic,
      evalGraph: clonedGraph,
      visibilityStates: blk.visibilityStates ? [...blk.visibilityStates] : null,
      comments: blk.comments || '',
      entities: clonedEnts
    });
    dstBlk.evalGraph = clonedGraph;
    dstBlk.isDynamic = !!blk.isDynamic;
    dstBlk.visibilityStates = blk.visibilityStates ? [...blk.visibilityStates] : null;
    dstBlk.comments = blk.comments || '';

    // Refresh existing INSERT references in dstDb if block was redefined
    for (const ent of dstDb.entities) {
      if (ent.deleted || getDxfValue(ent.dxf, 0) !== 'INSERT') continue;
      const bn = (ent.effectiveName || getDxfValue(ent.dxf, 2) || '').toUpperCase();
      if (bn === key) {
        ent.effectiveName = dstBlk.name;
        ent.dynamicProps = dstBlk.isDynamic ? buildDynamicPropsForBlock(dstBlk, ent.dynamicProps) : null;
      }
    }
    dstDb.modified = true;
    return dstBlk;
  };

  return cloneRecursive(srcBlk);
}

function assertUnlocked(db, ent, prop) {
  if (!ent || ent.isTableRecord || ent.isDict) return;
  const lyr = getDxfValue(ent.dxf, 8);
  if (db.isLayerLocked(lyr)) {
    throw new LispError(`Automation Error. On locked layer (setting ${prop})`);
  }
}

function getEntityObjectName(ent) {
  const t = getDxfValue(ent.dxf, 0);
  const map = {
    LINE: 'AcDbLine',
    ARC: 'AcDbArc',
    CIRCLE: 'AcDbCircle',
    LWPOLYLINE: 'AcDbPolyline',
    POLYLINE: 'AcDb2dPolyline',
    TEXT: 'AcDbText',
    MTEXT: 'AcDbMText',
    INSERT: 'AcDbBlockReference',
    ATTRIB: 'AcDbAttribute',
    ATTDEF: 'AcDbAttributeDefinition',
    MULTILEADER: 'AcDbMLeader',
    LEADER: 'AcDbLeader',
    DIMENSION: 'AcDbAlignedDimension',
    HATCH: 'AcDbHatch',
    VIEWPORT: 'AcDbViewport',
    ELLIPSE: 'AcDbEllipse',
    SPLINE: 'AcDbSpline',
    IMAGE: 'AcDbRasterImage',
    WIPEOUT: 'AcDbWipeout',
    RAY: 'AcDbRay',
    XLINE: 'AcDbXline',
    LAYER: 'AcDbLayerTableRecord',
    BLOCK: 'AcDbBlockTableRecord'
  };
  return map[t] || `AcDb${t}`;
}

function getBlockRecordForInsert(db, ent) {
  const bname = ent.effectiveName || getDxfValue(ent.dxf, 2) || '';
  return db.tables.BLOCK.get(bname.toUpperCase()) || null;
}

function isEntityDynamicBlock(db, ent) {
  if (getDxfValue(ent.dxf, 0) !== 'INSERT') return false;
  if (ent.dynamicProps && ent.dynamicProps.length > 0) return true;
  const blk = getBlockRecordForInsert(db, ent);
  return !!(blk && blk.isDynamic);
}

/**
 * Resolve a property read on a VLA object.
 * rawMode = true (vlax-get) converts booleans to -1/0 and points/safearrays to plain AutoLISP lists.
 * rawMode = false (vla-get-* / vlax-get-property) returns :vlax-true/:vlax-false and Variants.
 */
export function vlaGetProperty(session, obj, propName, rawMode = false) {
  if (!obj || obj.tag !== 'VLA-OBJECT') {
    throw new LispError(`bad argument type: VLA-OBJECT: ${obj?.tag || obj}`);
  }
  if (obj.released) throw new LispError('ActiveX object has been released');
  const prop = String(propName).toUpperCase();
  const db = resolveDoc(session, obj);
  const boolVal = (b) => rawMode ? makeInt(b ? -1 : 0) : (b ? VLAX_TRUE : VLAX_FALSE);
  const ptVal = (pt) => rawMode
    ? jsToPoint(pt)
    : makeVariant(8197, makeSafearray(5, [3], [pt[0], pt[1], pt[2] || 0]));

  // Application
  if (obj.kind === 'APPLICATION') {
    if (prop === 'ACTIVEDOCUMENT') return makeVlaObject('DOCUMENT', session.activeDocIndex || 0);
    if (prop === 'DOCUMENTS') return makeVlaObject('DOCUMENTS', 0);
    if (prop === 'MENUGROUPS') return makeVlaObject('MENUGROUPS', 0);
    if (prop === 'MENUBAR') return makeVlaObject('MENUBAR', 0);
    if (prop === 'PREFERENCES') return makeVlaObject('PREFERENCES', 0);
    if (prop === 'VERSION') return makeStr(db.getSysvar('ACADVER'));
    if (prop === 'NAME') return makeStr('AutoCAD');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Application.${prop}`);
  }

  if (obj.kind === 'PREFERENCES') {
    const sections = ['FILES', 'DISPLAY', 'DRAFTING', 'OPENSAVE', 'OUTPUT', 'SELECTION', 'SYSTEM', 'USER', 'PROFILES'];
    if (sections.includes(prop)) return makeVlaObject(`PREF_${prop}`, prop.toLowerCase());
    throw new UnsupportedError(`VLA-GET-${prop}`, `Preferences.${prop}`);
  }

  if (obj.kind.startsWith('PREF_')) {
    const secName = obj.kind.slice(5).toLowerCase();
    const sec = session.preferences?.[secName] || {};
    const entry = Object.entries(sec).find(([k]) => k.toUpperCase() === prop);
    if (entry) {
      const v = entry[1];
      if (typeof v === 'boolean') return boolVal(v);
      if (typeof v === 'number') return Number.isInteger(v) ? makeInt(v) : makeReal(v);
      return makeStr(String(v));
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Preferences.${secName}.${prop}`);
  }

  if (obj.kind === 'TEXTSTYLES') {
    if (prop === 'COUNT') return makeInt(db.tables.STYLE.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `TextStyles.${prop}`);
  }
  if (obj.kind === 'TEXTSTYLE') {
    const rec = db.tables.STYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`TextStyle not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'FONTFILE') return makeStr(getDxfValue(rec.dxf, 3) || 'txt.shx');
    if (prop === 'HEIGHT') return makeReal(getDxfValue(rec.dxf, 40) ?? 0);
    if (prop === 'WIDTH') return makeReal(getDxfValue(rec.dxf, 41) ?? 1);
    throw new UnsupportedError(`VLA-GET-${prop}`, `TextStyle.${prop}`);
  }
  if (obj.kind === 'LINETYPES') {
    if (prop === 'COUNT') return makeInt(db.tables.LTYPE.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Linetypes.${prop}`);
  }
  if (obj.kind === 'LINETYPE') {
    const rec = db.tables.LTYPE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`Linetype not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'DESCRIPTION') return makeStr(getDxfValue(rec.dxf, 3) || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Linetype.${prop}`);
  }
  if (obj.kind === 'DICTIONARIES') {
    if (prop === 'COUNT') return makeInt(db.dictionaries.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Dictionaries.${prop}`);
  }

  if (obj.kind === 'MENUGROUPS') {
    if (prop === 'COUNT') return makeInt(session.menuGroups.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `MenuGroups.${prop}`);
  }
  if (obj.kind === 'MENUGROUP') {
    const rec = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'MENUS') return makeVlaObject('MENUBAR', 0);
    throw new UnsupportedError(`VLA-GET-${prop}`, `MenuGroup.${prop}`);
  }
  if (obj.kind === 'MENUBAR') {
    if (prop === 'COUNT') return makeInt(session.menuGroups.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `MenuBar.${prop}`);
  }

  // Documents collection
  if (obj.kind === 'DOCUMENTS') {
    if (prop === 'COUNT') return makeInt(session.documents.length);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Documents.${prop}`);
  }

  // ADODB.Stream
  if (obj.kind === 'ADODB_STREAM') {
    return adodbGetProperty(session, obj, prop, rawMode);
  }

  // Document & ObjectDBX.AxDbDocument
  if (obj.kind === 'DOCUMENT' || obj.kind === 'DBX_DOC') {
    if (prop === 'MODELSPACE') return makeVlaObject('MODELSPACE', obj.ref);
    if (prop === 'PAPERSPACE') return makeVlaObject('PAPERSPACE', obj.ref);
    if (prop === 'BLOCKS') return makeVlaObject('BLOCKS', obj.ref);
    if (prop === 'LAYERS') return makeVlaObject('LAYERS', obj.ref);
    if (prop === 'LAYOUTS') return makeVlaObject('LAYOUTS', obj.ref);
    if (prop === 'VIEWS') return makeVlaObject('VIEWS', obj.ref);
    if (prop === 'USERCOORDINATESYSTEMS') return makeVlaObject('UCSS', obj.ref);
    if (prop === 'SELECTIONSETS') return makeVlaObject('SELECTIONSETS', obj.ref);
    if (prop === 'UTILITY') return makeVlaObject('UTILITY', obj.ref);
    if (prop === 'DICTIONARIES') return makeVlaObject('DICTIONARIES', obj.ref);
    if (prop === 'TEXTSTYLES') return makeVlaObject('TEXTSTYLES', obj.ref);
    if (prop === 'LINETYPES') return makeVlaObject('LINETYPES', obj.ref);
    if (prop === 'NAME') return makeStr(db.getSysvar('DWGNAME'));
    if (prop === 'FULLNAME') return makeStr((db.getSysvar('DWGPREFIX') || '') + (db.getSysvar('DWGNAME') || ''));
    if (prop === 'PATH') return makeStr(db.getSysvar('DWGPREFIX') || '');
    if (prop === 'SAVED') return boolVal(!db.modified);
    if (prop === 'READONLY') return boolVal(false);
    if (prop === 'ACTIVELAYOUT') {
      const cur = db.getSysvar('CTAB') || 'Model';
      return makeVlaObject('LAYOUT', cur, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Document.${prop}`);
  }

  // Collections
  if (obj.kind === 'MODELSPACE') {
    if (prop === 'COUNT') return makeInt(db.getTopLevelEntities().filter(e => e.space.toUpperCase() === 'MODEL').length);
    if (prop === 'NAME') return makeStr('*Model_Space');
    if (prop === 'ISLAYOUT') return boolVal(true);
    if (prop === 'ISXREF') return boolVal(false);
    throw new UnsupportedError(`VLA-GET-${prop}`, `ModelSpace.${prop}`);
  }
  if (obj.kind === 'PAPERSPACE') {
    const ctab = db.getSysvar('CTAB') || 'Layout1';
    if (prop === 'COUNT') return makeInt(db.getTopLevelEntities().filter(e => e.space.toUpperCase() === ctab.toUpperCase()).length);
    if (prop === 'NAME') return makeStr('*Paper_Space');
    if (prop === 'ISLAYOUT') return boolVal(true);
    if (prop === 'ISXREF') return boolVal(false);
    throw new UnsupportedError(`VLA-GET-${prop}`, `PaperSpace.${prop}`);
  }
  if (obj.kind === 'BLOCKS') {
    if (prop === 'COUNT') return makeInt(db.tables.BLOCK.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Blocks.${prop}`);
  }
  if (obj.kind === 'LAYERS') {
    if (prop === 'COUNT') return makeInt(db.tables.LAYER.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layers.${prop}`);
  }
  if (obj.kind === 'LAYOUTS') {
    if (prop === 'COUNT') return makeInt(db.layouts.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layouts.${prop}`);
  }
  if (obj.kind === 'VIEWS') {
    if (prop === 'COUNT') return makeInt(db.tables.VIEW.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Views.${prop}`);
  }
  if (obj.kind === 'UCSS') {
    if (prop === 'COUNT') return makeInt(db.tables.UCS.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `UCSs.${prop}`);
  }
  if (obj.kind === 'SELECTIONSETS') {
    if (prop === 'COUNT') return makeInt(session.namedSelectionSets.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `SelectionSets.${prop}`);
  }

  // Block Definition
  if (obj.kind === 'BLOCK') {
    const blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
    if (!blk) throw new LispError(`Block not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(blk.name);
    if (prop === 'ISLAYOUT') return boolVal(!!blk.isLayout);
    if (prop === 'ISXREF') return boolVal(!!blk.isXref);
    if (prop === 'ISDYNAMICBLOCK') return boolVal(!!blk.isDynamic);
    if (prop === 'COUNT') return makeInt(blk.entities.length);
    if (prop === 'COMMENTS') return makeStr(blk.comments || '');
    if (prop === 'HANDLE') return makeStr(blk.handle);
    if (prop === 'PATH') return makeStr(blk.xrefPath || '');
    if (prop === 'OBJECTNAME') return makeStr('AcDbBlockTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Block.${prop}`);
  }

  // Layer Table Record
  if (obj.kind === 'LAYER') {
    const lyr = db.tables.LAYER.get(String(obj.ref).toUpperCase());
    if (!lyr) throw new LispError(`Layer not found: ${obj.ref}`);
    const flags = getDxfValue(lyr.dxf, 70) || 0;
    const col = getDxfValue(lyr.dxf, 62) ?? 7;
    if (prop === 'NAME') return makeStr(lyr.name);
    if (prop === 'COLOR') return makeInt(Math.abs(col));
    if (prop === 'LAYERON') return boolVal(col >= 0);
    if (prop === 'FREEZE') return boolVal((flags & 1) === 1);
    if (prop === 'LOCK') return boolVal((flags & 4) === 4);
    if (prop === 'PLOTTABLE') return boolVal((getDxfValue(lyr.dxf, 290) ?? 1) !== 0);
    if (prop === 'LINETYPE') return makeStr(getDxfValue(lyr.dxf, 6) || 'Continuous');
    if (prop === 'LINEWEIGHT') return makeInt(getDxfValue(lyr.dxf, 370) ?? -3);
    if (prop === 'HANDLE') return makeStr(lyr.handle);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layer.${prop}`);
  }

  // Layout
  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(lay.name);
    if (prop === 'TABORDER') return makeInt(lay.tabOrder);
    if (prop === 'STYLESHEET') return makeStr(lay.styleSheet || '');
    if (prop === 'BLOCK') return makeVlaObject('BLOCK', lay.blockName, { docRef: obj.meta?.docRef ?? 0 });
    if (prop === 'PAPERUNITS') return makeInt(lay.paperUnits ?? 0);
    if (prop === 'CANONICALMEDIANAME') return makeStr(lay.canonicalMediaName || 'ANSI_D_(22.00_x_34.00_Inches)');
    if (prop === 'CENTERPLOT') return boolVal(lay.centerPlot ?? true);
    if (prop === 'PLOTROTATION') return makeInt(lay.plotRotation ?? 0);
    if (prop === 'CONFIGNAME') return makeStr(lay.configName || 'DWG To PDF.pc3');
    if (prop === 'PLOTTYPE') return makeInt(lay.plotType ?? 5);
    if (prop === 'STANDARDSCALE') return makeInt(lay.standardScale ?? 0);
    if (prop === 'USESTANDARDSCALE') return boolVal(lay.useStandardScale ?? true);
    if (prop === 'PLOTWITHPLOTSTYLES') return boolVal(lay.plotWithPlotStyles ?? true);
    if (prop === 'PLOTWITHLINEWEIGHTS') return boolVal(lay.plotWithLineweights ?? true);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layout.${prop}`);
  }

  if (obj.kind === 'DICTIONARY') {
    const dict = db.dictionaries.get(obj.ref);
    if (prop === 'NAME') return makeStr(dict ? dict.name : String(obj.ref));
    if (prop === 'COUNT') return makeInt(dict ? dict.entries.size : 0);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Dictionary.${prop}`);
  }

  // View
  if (obj.kind === 'VIEW') {
    const vw = db.tables.VIEW.get(String(obj.ref).toUpperCase());
    if (!vw) throw new LispError(`View not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(vw.name);
    if (prop === 'HEIGHT') return makeReal(vw.height ?? 10);
    if (prop === 'WIDTH') return makeReal(vw.width ?? 10);
    throw new UnsupportedError(`VLA-GET-${prop}`, `View.${prop}`);
  }

  // UCS
  if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(u.name);
    if (prop === 'ORIGIN') return rawMode ? arrayToList((u.org || [0, 0, 0]).map(makeReal)) : makeVariant(8197, makeSafearray(5, [3], (u.org || [0, 0, 0]).map(makeReal)));
    throw new UnsupportedError(`VLA-GET-${prop}`, `UCS.${prop}`);
  }

  // Dynamic Block Property
  if (obj.kind === 'DYNPROP') {
    const dp = obj.ref;
    if (prop === 'PROPERTYNAME') return makeStr(dp.name);
    if (prop === 'VALUE') {
      let v, vt;
      if (dp.paramType === 'FLIP') {
        v = makeInt(Math.trunc(Number(dp.value || 0)));
        vt = 2; // vbInteger
      } else if (typeof dp.value === 'number') {
        v = makeReal(dp.value);
        vt = 5; // vbDouble
      } else {
        v = makeStr(String(dp.value ?? ''));
        vt = 8; // vbString
      }
      return rawMode ? v : makeVariant(vt, v);
    }
    if (prop === 'UNITSTYPE') return makeInt(dp.unitsType ?? 0);
    if (prop === 'READONLY') return boolVal(!!dp.readOnly);
    if (prop === 'ALLOWEDVALUES') {
      const vals = (dp.allowedValues || []).map(x => typeof x === 'number' ? makeReal(x) : makeStr(String(x)));
      if (rawMode) return arrayToList(vals);
      return makeVariant(8204, makeSafearray(12, [vals.length], vals.map(x => makeVariant(x.tag === 'STR' ? 8 : 5, x))));
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `DynamicBlockReferenceProperty.${prop}`);
  }

  // VFS-backed Scripting.FileSystemObject File
  if (obj.kind === 'FSO_FILE') {
    const rec = session.vfs.stat(obj.ref);
    if (!rec) throw new LispError(`File not found: ${obj.ref}`);
    if (prop === 'DATELASTMODIFIED') return makeReal(session.vfs.msToOleDate(rec.mtimeMs));
    if (prop === 'SIZE') return makeInt(rec.size);
    if (prop === 'PATH') return makeStr(rec.path);
    if (prop === 'NAME') return makeStr(rec.path.split('\\').pop());
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO File.${prop}`);
  }

  // Entity VLA-OBJECT
  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    // Redirect table records if wrapped via vlax-ename->vla-object on tblobjname
    if (ent.isTableRecord && ent.tableType === 'LAYER') {
      return vlaGetProperty(session, makeVlaObject('LAYER', ent.name), prop, rawMode);
    }
    if (ent.isTableRecord && ent.tableType === 'BLOCK') {
      return vlaGetProperty(session, makeVlaObject('BLOCK', ent.name), prop, rawMode);
    }
    const type = getDxfValue(ent.dxf, 0);

    switch (prop) {
      case 'OBJECTNAME': return makeStr(getEntityObjectName(ent));
      case 'ENTITYNAME': return makeStr(getEntityObjectName(ent));
      case 'HANDLE': return makeStr(ent.handle);
      case 'OBJECTID': return makeInt(ent.id);
      case 'OWNERID': {
        const blkName = ent.space.toUpperCase() === 'MODEL' ? '*Model_Space' : '*Paper_Space';
        const blk = db.tables.BLOCK.get(blkName.toUpperCase());
        return makeInt(blk ? blk.id : 0);
      }
      case 'LAYER': return makeStr(getDxfValue(ent.dxf, 8) || '0');
      case 'COLOR': return makeInt(getDxfValue(ent.dxf, 62) ?? 256);
      case 'LINETYPE': return makeStr(getDxfValue(ent.dxf, 6) || 'ByLayer');
      case 'LINEWEIGHT': return makeInt(getDxfValue(ent.dxf, 370) ?? -1);
      case 'NAME':
        if (type === 'INSERT') return makeStr(getDxfValue(ent.dxf, 2) || '');
        if (type === 'IMAGE') return makeStr(getDxfValue(ent.dxf, 1) || 'Image');
        throw new LispError(`Unknown property Name on ${type}`);
      case 'EFFECTIVENAME':
        if (type !== 'INSERT') throw new LispError(`Unknown property EffectiveName on ${type}`);
        return makeStr(ent.effectiveName || getDxfValue(ent.dxf, 2) || '');
      case 'ISDYNAMICBLOCK':
        if (type !== 'INSERT') throw new LispError(`Unknown property IsDynamicBlock on ${type}`);
        return boolVal(isEntityDynamicBlock(db, ent));
      case 'HASATTRIBUTES':
        if (type !== 'INSERT') return boolVal(false);
        return boolVal((getDxfValue(ent.dxf, 66) === 1) || !!(ent.subentities && ent.subentities.some(sid => {
          const s = db.getEntityById(sid);
          return s && !s.deleted && getDxfValue(s.dxf, 0) === 'ATTRIB';
        })));
      case 'INSERTIONPOINT':
        return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'XSCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'YSCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 42) ?? 1.0);
      case 'ZSCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 43) ?? 1.0);
      case 'ROTATION': return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      case 'TEXTSTRING':
        if (type === 'MULTILEADER') return makeStr(getDxfValue(ent.dxf, 304) || '');
        return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'TEXTOVERRIDE':
        return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'MEASUREMENT':
        if (type === 'DIMENSION') {
          const m = getDxfValue(ent.dxf, 42);
          if (m !== undefined) return makeReal(m);
          const p13 = getDxfValue(ent.dxf, 13), p14 = getDxfValue(ent.dxf, 14);
          return makeReal(p13 && p14 ? dist3(p13, p14) : 0.0);
        }
        return makeReal(0.0);
      case 'HEIGHT': return makeReal(getDxfValue(ent.dxf, 40) ?? 2.5);
      case 'STYLENAME': return makeStr(getDxfValue(ent.dxf, 7) || getDxfValue(ent.dxf, 3) || 'Standard');
      case 'BACKGROUNDFILL':
        return boolVal(((getDxfValue(ent.dxf, 90) || 0) & 1) !== 0);
      case 'TEXTBACKGROUNDFILL':
        if (type === 'MULTILEADER') return boolVal((getDxfValue(ent.dxf, 292) || 0) !== 0);
        throw new LispError(`Property TextBackgroundFill not available on ${type}`);
      case 'TEXTBACKGROUNDSCALEFACTOR':
        if (type === 'MULTILEADER') return makeReal(getDxfValue(ent.dxf, 45) ?? 1.5);
        throw new LispError(`Property TextBackgroundScaleFactor not available on ${type}`);
      case 'TEXTROTATION':
        if (type === 'MULTILEADER') {
          if ((getDxfValue(ent.dxf, 172) ?? 2) === 1) {
            throw new LispError('TextRotation not available on block-content MULTILEADER');
          }
          return makeReal(getDxfValue(ent.dxf, 42) ?? 0.0);
        }
        return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      case 'CONTENTTYPE':
        if (type === 'MULTILEADER') return makeInt(getDxfValue(ent.dxf, 172) ?? 2);
        return makeInt(0);
      case 'DOGLEGLENGTH':
        return makeReal(getDxfValue(ent.dxf, 40) ?? 1.0);
      case 'LEADERLINECOUNT':
        return makeInt(type === 'MULTILEADER' ? 1 : 0);
      case 'DISPLAYLOCKED':
        if (type !== 'VIEWPORT') throw new LispError(`DisplayLocked not available on ${type}`);
        return boolVal(((getDxfValue(ent.dxf, 90) || 0) & 16384) !== 0);
      case 'CLOSED':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 1) === 1);
      case 'LENGTH': {
        const ep = curveEndParam(ent, db);
        return makeReal(ep !== null ? curveDistAtParam(ent, ep, db) : 0.0);
      }
      case 'AREA':
        return makeReal(curveArea(ent, db));
      case 'RADIUS':
        return makeReal(getDxfValue(ent.dxf, 40) || 0.0);
      case 'DOCUMENT':
        return makeVlaObject('DOCUMENT', obj.meta?.docRef ?? 0);
      case 'HASEXTENSIONDICTIONARY':
        return boolVal(ent.extDictId !== undefined && db.dictionaries.has(ent.extDictId));
      case 'CONSTANTWIDTH':
        return makeReal(getDxfValue(ent.dxf, 43) || 0.0);
      case 'PATTERNNAME':
        return makeStr(getDxfValue(ent.dxf, 2) || 'SOLID');
      case 'PATTERNSCALE':
        return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'ASSOCIATIVEHATCH':
        return boolVal((getDxfValue(ent.dxf, 71) || 0) !== 0);
      case 'HATCHOBJECTTYPE':
        return makeInt(getDxfValue(ent.dxf, 450) || 0);
      case 'TAGSTRING':
        return makeStr(getDxfValue(ent.dxf, 2) || '');
      case 'STARTPOINT': {
        const sp = curveStartParam(ent, db);
        return ptVal(sp !== null ? curvePointAtParam(ent, sp, db) : [0, 0, 0]);
      }
      case 'ENDPOINT': {
        const ep = curveEndParam(ent, db);
        return ptVal(ep !== null ? curvePointAtParam(ent, ep, db) : [0, 0, 0]);
      }
      case 'COORDINATES': {
        const { verts } = extractLwPolyVerts(ent.dxf);
        const flat = [];
        for (const v of verts) flat.push(v.x, v.y);
        return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      default:
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
    }
  }

  throw new UnsupportedError(`VLA-GET-${prop}`, `${obj.kind}.${prop}`);
}

export function vlaPutProperty(session, obj, propName, val) {
  if (!obj || obj.tag !== 'VLA-OBJECT') {
    throw new LispError(`bad argument type: VLA-OBJECT: ${obj?.tag || obj}`);
  }
  if (obj.released) throw new LispError('ActiveX object has been released');
  const prop = String(propName).toUpperCase();
  const db = resolveDoc(session, obj);

  if (obj.kind === 'APPLICATION') {
    if (prop === 'ACTIVEDOCUMENT') {
      if (val && val.tag === 'VLA-OBJECT' && val.kind === 'DOCUMENT') {
        session.activeDocIndex = val.ref;
        session.db = session.documents[val.ref];
        return NIL;
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Application.${prop}`);
  }

  if (obj.kind === 'LAYER') {
    const lyr = db.tables.LAYER.get(String(obj.ref).toUpperCase());
    if (!lyr) throw new LispError(`Layer not found: ${obj.ref}`);
    const flags = getDxfValue(lyr.dxf, 70) || 0;
    const col = getDxfValue(lyr.dxf, 62) ?? 7;
    if (prop === 'NAME') {
      const newName = strVal(val);
      db.tables.LAYER.delete(lyr.name.toUpperCase());
      const oldUpper = lyr.name.toUpperCase();
      lyr.name = newName;
      setDxfPair(lyr.dxf, 2, newName);
      db.tables.LAYER.set(newName.toUpperCase(), lyr);
      // Update entity layer references and CLAYER
      for (const e of db.entities) {
        const l = getDxfValue(e.dxf, 8);
        if (l && l.toUpperCase() === oldUpper) setDxfPair(e.dxf, 8, newName);
      }
      if ((db.getSysvar('CLAYER') || '').toUpperCase() === oldUpper) {
        db.sysvars.set('CLAYER', newName);
      }
      return NIL;
    }
    if (prop === 'LOCK') {
      const on = isVlaTrue(val);
      setDxfPair(lyr.dxf, 70, on ? (flags | 4) : (flags & ~4));
      return NIL;
    }
    if (prop === 'FREEZE') {
      const on = isVlaTrue(val);
      if (on && (db.getSysvar('CLAYER') || '').toUpperCase() === lyr.name.toUpperCase()) {
        throw new LispError('Cannot freeze current layer');
      }
      setDxfPair(lyr.dxf, 70, on ? (flags | 1) : (flags & ~1));
      return NIL;
    }
    if (prop === 'LAYERON') {
      const on = isVlaTrue(val);
      setDxfPair(lyr.dxf, 62, on ? Math.abs(col) : -Math.abs(col || 7));
      return NIL;
    }
    if (prop === 'COLOR') {
      const c = Math.abs(numVal(val));
      setDxfPair(lyr.dxf, 62, col < 0 ? -c : c);
      return NIL;
    }
    if (prop === 'PLOTTABLE') {
      setDxfPair(lyr.dxf, 290, isVlaTrue(val) ? 1 : 0);
      return NIL;
    }
    if (prop === 'LINETYPE') {
      setDxfPair(lyr.dxf, 6, strVal(val));
      return NIL;
    }
    if (prop === 'LINEWEIGHT') {
      setDxfPair(lyr.dxf, 370, numVal(val));
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Layer.${prop}`);
  }

  if (obj.kind === 'BLOCK') {
    const blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
    if (!blk) throw new LispError(`Block not found: ${obj.ref}`);
    if (prop === 'NAME') {
      const newName = strVal(val);
      db.tables.BLOCK.delete(blk.name.toUpperCase());
      const oldUpper = blk.name.toUpperCase();
      blk.name = newName;
      setDxfPair(blk.dxf, 2, newName);
      db.tables.BLOCK.set(newName.toUpperCase(), blk);
      obj.ref = newName;
      for (const e of db.entities) {
        if (getDxfValue(e.dxf, 0) === 'INSERT' && (getDxfValue(e.dxf, 2) || '').toUpperCase() === oldUpper) {
          setDxfPair(e.dxf, 2, newName);
        }
      }
      return NIL;
    }
    if (prop === 'COMMENTS') {
      blk.comments = strVal(val);
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Block.${prop}`);
  }

  if (obj.kind.startsWith('PREF_')) {
    const secName = obj.kind.slice(5).toLowerCase();
    if (!session.preferences[secName]) session.preferences[secName] = {};
    const existing = Object.keys(session.preferences[secName]).find(k => k.toUpperCase() === prop);
    const key = existing || prop.toLowerCase();
    const unwrapped = val.tag === 'VARIANT' ? val.value : val;
    if (unwrapped.tag === 'STR') session.preferences[secName][key] = unwrapped.value;
    else if (isNum(unwrapped)) session.preferences[secName][key] = unwrapped.value;
    else session.preferences[secName][key] = isVlaTrue(unwrapped);
    return NIL;
  }

  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (prop === 'STYLESHEET') { lay.styleSheet = strVal(val); return NIL; }
    if (prop === 'PAPERUNITS') { lay.paperUnits = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'CANONICALMEDIANAME') { lay.canonicalMediaName = strVal(val); return NIL; }
    if (prop === 'CENTERPLOT') { lay.centerPlot = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTROTATION') { lay.plotRotation = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'CONFIGNAME') { lay.configName = strVal(val); return NIL; }
    if (prop === 'PLOTTYPE') { lay.plotType = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'STANDARDSCALE') { lay.standardScale = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'USESTANDARDSCALE') { lay.useStandardScale = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHPLOTSTYLES') { lay.plotWithPlotStyles = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHLINEWEIGHTS') { lay.plotWithLineweights = isVlaTrue(val); return NIL; }
    if (prop === 'NAME') {
      const newName = strVal(val);
      db.layouts.delete(lay.name);
      lay.name = newName;
      db.layouts.set(newName, lay);
      obj.ref = newName;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Layout.${prop}`);
  }

  if (obj.kind === 'ADODB_STREAM') {
    return adodbPutProperty(session, obj, prop, val);
  }

  if (obj.kind === 'DYNPROP') {
    const dp = obj.ref;
    if (prop === 'VALUE') {
      if (dp.readOnly) throw new LispError(`Dynamic property "${dp.name}" is read-only`);
      const unwrapped = val.tag === 'VARIANT' ? val.value : val;
      if (dp.paramType === 'VISIBILITY' && Array.isArray(dp.allowedValues) && dp.allowedValues.length > 0) {
        const target = unwrapped.tag === 'STR' ? unwrapped.value : String(numVal(unwrapped));
        const match = dp.allowedValues.find(av => String(av).toUpperCase() === target.toUpperCase());
        if (!match) {
          throw new LispError(`Invalid visibility state "${target}" for "${dp.name}"`);
        }
        dp.value = match;
        return NIL;
      }
      dp.value = unwrapped.tag === 'STR' ? unwrapped.value : numVal(unwrapped);
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `DynamicBlockReferenceProperty.${prop}`);
  }

  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    if (ent.isTableRecord && ent.tableType === 'LAYER') {
      return vlaPutProperty(session, makeVlaObject('LAYER', ent.name), prop, val);
    }
    if (ent.isTableRecord && ent.tableType === 'BLOCK') {
      return vlaPutProperty(session, makeVlaObject('BLOCK', ent.name), prop, val);
    }
    assertUnlocked(db, ent, prop);
    const type = getDxfValue(ent.dxf, 0);
    db.modified = true;

    switch (prop) {
      case 'LAYER': {
        const lyr = strVal(val);
        if (lyr.toUpperCase() === 'DEFPOINTS' && !db.tables.LAYER.has('DEFPOINTS')) {
          db.ensureLayer('Defpoints', { color: 7, plottable: 0 });
        }
        if (!db.tables.LAYER.has(lyr.toUpperCase())) {
          throw new LispError(`Key not found (layer "${lyr}" does not exist)`);
        }
        setDxfPair(ent.dxf, 8, db.tables.LAYER.get(lyr.toUpperCase()).name);
        return NIL;
      }
      case 'COLOR':
        setDxfPair(ent.dxf, 62, Math.trunc(numVal(val)));
        return NIL;
      case 'LINETYPE':
        setDxfPair(ent.dxf, 6, strVal(val));
        return NIL;
      case 'LINEWEIGHT':
        setDxfPair(ent.dxf, 370, Math.trunc(numVal(val)));
        return NIL;
      case 'NAME':
        if (type === 'INSERT') {
          const newName = strVal(val);
          const targetBlk = db.tables.BLOCK.get(newName.toUpperCase());
          const finalName = targetBlk ? targetBlk.name : newName;
          setDxfPair(ent.dxf, 2, finalName);
          ent.effectiveName = finalName;
          // Match AutoCAD: changing INSERT Name resets dynamic properties to the new block's defaults
          if (targetBlk && targetBlk.isDynamic) {
            ent.dynamicProps = buildDynamicPropsForBlock(targetBlk, null);
          } else if (targetBlk) {
            ent.dynamicProps = null;
          }
          return NIL;
        }
        throw new LispError(`Cannot set Name on ${type}`);
      case 'TEXTSTRING':
        if (type === 'MULTILEADER') setDxfPair(ent.dxf, 304, strVal(val));
        else setDxfPair(ent.dxf, 1, strVal(val));
        return NIL;
      case 'TEXTOVERRIDE':
        setDxfPair(ent.dxf, 1, strVal(val));
        return NIL;
      case 'HEIGHT':
        setDxfPair(ent.dxf, 40, numVal(val));
        return NIL;
      case 'ROTATION':
        setDxfPair(ent.dxf, 50, numVal(val));
        return NIL;
      case 'TEXTROTATION':
        if (type === 'MULTILEADER') setDxfPair(ent.dxf, 42, numVal(val));
        else setDxfPair(ent.dxf, 50, numVal(val));
        return NIL;
      case 'BACKGROUNDFILL': {
        const on = isVlaTrue(val);
        setDxfPair(ent.dxf, 90, on ? 3 : 0);
        return NIL;
      }
      case 'TEXTBACKGROUNDFILL':
        setDxfPair(ent.dxf, 292, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'TEXTBACKGROUNDSCALEFACTOR':
        setDxfPair(ent.dxf, 45, numVal(val));
        return NIL;
      case 'DISPLAYLOCKED': {
        const cur = getDxfValue(ent.dxf, 90) || 0;
        setDxfPair(ent.dxf, 90, isVlaTrue(val) ? (cur | 16384) : (cur & ~16384));
        return NIL;
      }
      case 'XSCALEFACTOR': setDxfPair(ent.dxf, 41, numVal(val)); return NIL;
      case 'YSCALEFACTOR': setDxfPair(ent.dxf, 42, numVal(val)); return NIL;
      case 'ZSCALEFACTOR': setDxfPair(ent.dxf, 43, numVal(val)); return NIL;
      case 'CLOSED': {
        const cur = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (cur | 1) : (cur & ~1));
        return NIL;
      }
      case 'CONSTANTWIDTH':
        setDxfPair(ent.dxf, 43, numVal(val));
        return NIL;
      case 'PATTERNSCALE':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'ASSOCIATIVEHATCH':
        setDxfPair(ent.dxf, 71, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'HATCHOBJECTTYPE':
        setDxfPair(ent.dxf, 450, Math.trunc(numVal(val)));
        return NIL;
      case 'INSERTIONPOINT': {
        const pt = extractPtArg(val);
        setDxfPair(ent.dxf, 10, pt);
        return NIL;
      }
      default:
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
    }
  }

  throw new UnsupportedError(`VLA-PUT-${prop}`, `${obj.kind}.${prop}`);
}

function extractPtArg(v) {
  if (v && v.tag === 'VARIANT') v = v.value;
  if (v && v.tag === 'SAFEARRAY') return [v.data[0] || 0, v.data[1] || 0, v.data[2] || 0];
  return pointToJs(v);
}

export function vlaPropertyAvailable(session, obj, propName, checkWritable = false) {
  if (!obj || obj.tag !== 'VLA-OBJECT' || obj.released) return false;
  try {
    vlaGetProperty(session, obj, propName, true);
    return true;
  } catch {
    return false;
  }
}

export function vlaInvokeMethod(session, obj, methodName, args, rawMode = false) {
  if (!obj || obj.tag !== 'VLA-OBJECT') {
    throw new LispError(`bad argument type: VLA-OBJECT: ${obj?.tag || obj}`);
  }
  if (obj.released) throw new LispError('ActiveX object has been released');
  const m = String(methodName).toUpperCase();
  const db = resolveDoc(session, obj);

  // VFS-backed Scripting.FileSystemObject
  if (obj.kind === 'FSO') {
    if (m === 'GETFILE') {
      const fpath = strVal(args[0]);
      if (!session.vfs.exists(fpath)) throw new LispError(`File not found: ${fpath}`);
      return makeVlaObject('FSO_FILE', session.vfs.normalize(fpath));
    }
    if (m === 'FILEEXISTS') {
      return isTruthy(session.vfs.exists(strVal(args[0])) ? T_SYM : NIL) ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    if (m === 'FOLDEREXISTS') {
      return session.vfs.isDirectory(strVal(args[0])) ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    throw new UnsupportedError(`FSO.${m}`, `Scripting.FileSystemObject.${m}`);
  }

  // ADODB.Stream
  if (obj.kind === 'ADODB_STREAM') {
    return adodbInvokeMethod(session, obj, m, args, rawMode);
  }

  // Sandboxed WScript.Shell (records calls, NEVER executes host shell)
  if (obj.kind === 'WSCRIPT_SHELL') {
    if (m === 'RUN' || m === 'EXEC') {
      const cmdStr = args[0] ? strVal(args[0]) : '';
      session.recordedExternalCalls.push({ kind: `WScript.Shell.${m}`, command: cmdStr });
      return makeInt(0);
    }
    throw new UnsupportedError(`WSCRIPT.SHELL.${m}`, `WScript.Shell.${m}`);
  }

  // Application
  if (obj.kind === 'APPLICATION') {
    if (m === 'GETINTERFACEOBJECT') {
      const progId = strVal(args[0]);
      if (/^OBJECTDBX\.AXDBDOCUMENT/i.test(progId)) {
        const dbxKey = `dbx:${session.nextDbxId++}`;
        const dbxDb = new DrawingDatabase({ name: 'ObjectDBX.dwg', prefix: db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\', clockMs: session.clockMs });
        session.dbxDocs.set(dbxKey, dbxDb);
        return makeVlaObject('DBX_DOC', dbxKey);
      }
      throw new UnsupportedError(`COM:${progId}`, `vla-GetInterfaceObject "${progId}" is not implemented in emulator`);
    }
    if (m === 'ZOOMEXTENTS' || m === 'ZOOMWINDOW' || m === 'ZOOMALL') {
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Application.${m}`);
  }

  // Documents
  if (obj.kind === 'DOCUMENTS') {
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const idx = key.value;
        if (idx < 0 || idx >= session.documents.length) throw new LispError('Document index out of range');
        return makeVlaObject('DOCUMENT', idx);
      }
      const name = strVal(key).toUpperCase();
      const idx = session.documents.findIndex(d => (d.getSysvar('DWGNAME') || '').toUpperCase() === name);
      if (idx < 0) throw new LispError(`Document not found: ${name}`);
      return makeVlaObject('DOCUMENT', idx);
    }
    if (m === 'OPEN') {
      const fpath = strVal(args[0]);
      const resolved = session.vfs.exists(fpath) ? session.vfs.normalize(fpath) : session.vfs.findFile(fpath);
      if (!resolved) throw new LispError(`Documents.Open: File not found: ${fpath}`);
      const bytes = session.vfs.readBytes(resolved);
      const base = resolved.split('\\').pop();
      const pref = resolved.slice(0, resolved.length - base.length);
      const openedDb = importDrawing(bytes, { name: base, prefix: pref, titled: true, clockMs: session.clockMs });
      const newIdx = session.addDocument(openedDb);
      session.activeDocIndex = newIdx;
      session.db = openedDb;
      return makeVlaObject('DOCUMENT', newIdx);
    }
    throw new UnsupportedError(`VLA-${m}`, `Documents.${m}`);
  }

  // Document & ObjectDBX.AxDbDocument
  if (obj.kind === 'DOCUMENT' || obj.kind === 'DBX_DOC') {
    if (m === 'OPEN' && obj.kind === 'DBX_DOC') {
      const fpath = strVal(args[0]);
      const resolved = session.vfs.exists(fpath) ? session.vfs.normalize(fpath) : session.vfs.findFile(fpath);
      if (!resolved) throw new LispError(`AxDbDocument.Open: File not found: ${fpath}`);
      const bytes = session.vfs.readBytes(resolved);
      const base = resolved.split('\\').pop();
      const pref = resolved.slice(0, resolved.length - base.length);
      const loadedDb = importDrawing(bytes, { name: base, prefix: pref, titled: true, clockMs: session.clockMs });
      session.dbxDocs.set(obj.ref, loadedDb);
      return NIL;
    }
    if (m === 'SAVEAS') {
      const fpath = strVal(args[0]);
      const dwgBytes = exportDwg(db, { version: 'AC1015' });
      session.vfs.writeBytes(fpath, dwgBytes);
      db.modified = false;
      db.saved = true;
      return NIL;
    }
    if (m === 'STARTUNDOMARK') { db.beginUndoGroup(); return NIL; }
    if (m === 'ENDUNDOMARK') { db.endUndoGroup(); return NIL; }
    if (m === 'REGEN') return NIL;
    if (m === 'SAVE') {
      session.saveDrawingToVfs(db);
      return NIL;
    }
    if (m === 'CLOSE') {
      const saveChanges = args.length > 0 ? isVlaTrue(args[0]) : false;
      if (saveChanges) session.saveDrawingToVfs(db);
      if (obj.kind === 'DOCUMENT' && typeof obj.ref === 'number' && session.documents.length > 1) {
        session.documents.splice(obj.ref, 1);
        if (session.activeDocIndex >= session.documents.length) {
          session.activeDocIndex = session.documents.length - 1;
        }
        session.db = session.documents[session.activeDocIndex];
      }
      return NIL;
    }
    if (m === 'OBJECTIDTOOBJECT') {
      const id = numVal(args[0]);
      const rec = db.getEntityById(id);
      if (!rec) throw new LispError(`Invalid ObjectID: ${id}`);
      if (rec.isTableRecord && rec.tableType === 'BLOCK') return makeVlaObject('BLOCK', rec.name, { docRef: obj.ref });
      if (rec.isTableRecord && rec.tableType === 'LAYER') return makeVlaObject('LAYER', rec.name, { docRef: obj.ref });
      return makeVlaObject('ENTITY', rec.id, { docRef: obj.ref });
    }
    if (m === 'COPYOBJECTS') {
      // (vla-CopyObjects srcDoc objectsListOrSafeArray dstOwner)
      let items = args[0];
      let arr = [];
      if (items && items.tag === 'VARIANT') items = items.value;
      if (items && items.tag === 'SAFEARRAY') arr = items.data;
      else if (items && items.tag === 'CONS') arr = listToArray(items);
      const owner = args[1];
      const dstDocRef = getDocRefFromObj(owner, obj.ref);
      const dstDb = resolveDocByRef(session, dstDocRef);
      const copied = [];

      for (const it of arr) {
        if (!it || it.tag !== 'VLA-OBJECT') continue;
        if (it.kind === 'BLOCK') {
          const srcItemDb = resolveDoc(session, it);
          const srcBlk = srcItemDb.tables.BLOCK.get(String(it.ref).toUpperCase());
          if (!srcBlk) continue;
          const dstBlk = deepCopyBlockAcrossDbs(srcItemDb, srcBlk, dstDb, true);
          copied.push(makeVlaObject('BLOCK', dstBlk.name, { docRef: dstDocRef }));
        } else if (it.kind === 'ENTITY') {
          const srcItemDb = resolveDoc(session, it);
          const src = srcItemDb.getEntityById(it.ref);
          if (!src || src.deleted) continue;
          const targetBlk = (owner?.kind === 'BLOCK') ? dstDb.tables.BLOCK.get(String(owner.ref).toUpperCase()) : null;
          const intoBlockDef = !!(targetBlk && !targetBlk.isLayout);
          if (intoBlockDef) {
            const rec = dstDb.addEntity(cloneDxfPairs(src.dxf), { inBlockDef: true, xdata: src.xdata });
            targetBlk.entities.push(rec);
            copied.push(makeVlaObject('ENTITY', rec.id, { docRef: dstDocRef }));
          } else {
            const space = owner?.kind === 'PAPERSPACE' ? (dstDb.getSysvar('CTAB') || 'Layout1') : 'Model';
            const rec = dstDb.addEntity(cloneDxfPairs(src.dxf), {
              space, xdata: src.xdata, dynamicProps: src.dynamicProps, effectiveName: src.effectiveName
            });
            copied.push(makeVlaObject('ENTITY', rec.id, { docRef: dstDocRef }));
          }
        }
      }
      if (rawMode) return arrayToList(copied);
      return makeVariant(8201, makeSafearray(9, [copied.length], copied));
    }
    if (m === 'WBLOCK') {
      // (vla-WBlock doc outFilePath sset) -> writes real binary .dwg (AC1015) into VFS!
      const outPath = strVal(args[0]);
      const ssObj = args[1];
      let entIds = [];
      if (ssObj && ssObj.tag === 'VLA-OBJECT' && ssObj.kind === 'SELECTIONSET') {
        entIds = session.namedSelectionSets.get(ssObj.ref) || [];
      } else if (ssObj && ssObj.tag === 'PICKSET') {
        entIds = ssObj.ids || [];
      } else {
        entIds = db.getTopLevelEntities().map(e => e.id);
      }
      const baseName = outPath.split(/[\\/]/).pop() || 'wblock.dwg';
      const outPref = outPath.slice(0, outPath.length - baseName.length) || 'C:\\SDS_VFS\\WORK\\';
      const wbDb = new DrawingDatabase({ name: baseName, prefix: outPref, titled: true, clockMs: session.clockMs });

      for (const eid of entIds) {
        const src = db.getEntityById(eid);
        if (!src || src.deleted) continue;
        // Clone entity layer
        const lyrName = getDxfValue(src.dxf, 8) || '0';
        const srcLyr = db.tables.LAYER.get(lyrName.toUpperCase());
        if (srcLyr) {
          wbDb.ensureLayer(srcLyr.name, {
            flags: getDxfValue(srcLyr.dxf, 70) || 0,
            color: getDxfValue(srcLyr.dxf, 62) ?? 7,
            linetype: getDxfValue(srcLyr.dxf, 6) || 'Continuous',
            plottable: getDxfValue(srcLyr.dxf, 290) ?? 1,
            lineweight: getDxfValue(srcLyr.dxf, 370) ?? -3
          });
        }
        // Clone referenced block definition (and nested dependencies + dynamic evalGraph)
        if (getDxfValue(src.dxf, 0) === 'INSERT') {
          const bname = src.effectiveName || getDxfValue(src.dxf, 2) || '';
          const srcBlk = db.tables.BLOCK.get(bname.toUpperCase());
          if (srcBlk && !srcBlk.isLayout) {
            deepCopyBlockAcrossDbs(db, srcBlk, wbDb, true);
          }
        }
        const newPairs = cloneDxfPairs(src.dxf);
        setDxfPair(newPairs, 67, 0);
        setDxfPair(newPairs, 410, 'Model');
        wbDb.addEntity(newPairs, {
          space: 'Model',
          xdata: src.xdata,
          dynamicProps: src.dynamicProps ? src.dynamicProps.map(p => ({ ...p })) : null,
          effectiveName: src.effectiveName
        });
      }

      const dwgBytes = exportDwg(wbDb, { version: 'AC1015' });
      session.vfs.writeBytes(outPath, dwgBytes);
      return NIL;
    }
    if (m === 'PURGEALL') {
      // Purge unused layers/blocks/linetypes/styles safely
      const usedLayers = new Set(['0', (db.getSysvar('CLAYER') || '0').toUpperCase()]);
      const usedBlocks = new Set(['*MODEL_SPACE', '*PAPER_SPACE']);
      for (const e of db.getTopLevelEntities()) {
        usedLayers.add((getDxfValue(e.dxf, 8) || '0').toUpperCase());
        if (getDxfValue(e.dxf, 0) === 'INSERT') {
          usedBlocks.add((getDxfValue(e.dxf, 2) || '').toUpperCase());
        }
      }
      for (const k of [...db.tables.LAYER.keys()]) if (!usedLayers.has(k)) db.tables.LAYER.delete(k);
      for (const [k, b] of [...db.tables.BLOCK.entries()]) if (!b.isLayout && !usedBlocks.has(k)) db.tables.BLOCK.delete(k);
      return NIL;
    }
    if (m === 'SENDCOMMAND') {
      throw new UnsupportedError('VLA-SENDCOMMAND', 'Asynchronous AutoCAD command-queue dispatch via vla-SendCommand requires native AutoCAD');
    }
    throw new UnsupportedError(`VLA-${m}`, `Document.${m}`);
  }

  // Collections: ITEM & ADD
  if (obj.kind === 'LAYERS') {
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const vals = [...db.tables.LAYER.values()];
        if (key.value < 0 || key.value >= vals.length) throw new LispError('Layer index out of range');
        return makeVlaObject('LAYER', vals[key.value].name, { docRef: obj.ref });
      }
      const lyr = db.tables.LAYER.get(strVal(key).toUpperCase());
      if (!lyr) throw new LispError(`Layer not found: ${strVal(key)}`);
      return makeVlaObject('LAYER', lyr.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const lyr = db.ensureLayer(strVal(args[0]));
      return makeVlaObject('LAYER', lyr.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Layers.${m}`);
  }

  if (obj.kind === 'BLOCKS') {
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const vals = [...db.tables.BLOCK.values()];
        if (key.value < 0 || key.value >= vals.length) throw new LispError('Block index out of range');
        return makeVlaObject('BLOCK', vals[key.value].name, { docRef: obj.ref });
      }
      const blk = db.tables.BLOCK.get(strVal(key).toUpperCase());
      if (!blk) throw new LispError(`Block not found: ${strVal(key)}`);
      return makeVlaObject('BLOCK', blk.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const basePt = extractPtArg(args[0]);
      const name = strVal(args[1]);
      const blk = db.ensureBlock(name, { basePoint: basePt, entities: [] });
      return makeVlaObject('BLOCK', blk.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Blocks.${m}`);
  }

  if (obj.kind === 'LAYOUTS') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.layouts.values()];
      if (isNum(key)) {
        if (key.value < 0 || key.value >= vals.length) throw new LispError('Layout index out of range');
        return makeVlaObject('LAYOUT', vals[key.value].name, { docRef: obj.ref });
      }
      const lay = vals.find(l => l.name.toUpperCase() === strVal(key).toUpperCase());
      if (!lay) throw new LispError(`Layout not found: ${strVal(key)}`);
      return makeVlaObject('LAYOUT', lay.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const lay = db.ensureLayout(strVal(args[0]));
      return makeVlaObject('LAYOUT', lay.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Layouts.${m}`);
  }

  if (obj.kind === 'VIEWS') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.VIEW.values()];
      const rec = isNum(key) ? vals[key.value] : db.tables.VIEW.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`View not found`);
      return makeVlaObject('VIEW', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Views.${m}`);
  }

  if (obj.kind === 'UCSS') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.UCS.values()];
      const rec = isNum(key) ? vals[key.value] : db.tables.UCS.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`UCS not found`);
      return makeVlaObject('UCS', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `UCSs.${m}`);
  }

  if (obj.kind === 'SELECTIONSETS') {
    if (m === 'ADD') {
      const name = strVal(args[0]).toUpperCase();
      session.namedSelectionSets.set(name, []);
      return makeVlaObject('SELECTIONSET', name);
    }
    if (m === 'ITEM') {
      const name = strVal(args[0]).toUpperCase();
      if (!session.namedSelectionSets.has(name)) throw new LispError(`SelectionSet not found: ${name}`);
      return makeVlaObject('SELECTIONSET', name);
    }
    throw new UnsupportedError(`VLA-${m}`, `SelectionSets.${m}`);
  }

  if (obj.kind === 'SELECTIONSET') {
    if (m === 'DELETE') { session.namedSelectionSets.delete(obj.ref); return NIL; }
    if (m === 'ADDITEMS') {
      let arr = args[0];
      if (arr.tag === 'VARIANT') arr = arr.value;
      const items = arr.tag === 'SAFEARRAY' ? arr.data : (arr.tag === 'CONS' ? listToArray(arr) : []);
      const cur = session.namedSelectionSets.get(obj.ref) || [];
      for (const it of items) {
        if (it && it.tag === 'VLA-OBJECT' && it.kind === 'ENTITY') cur.push(it.ref);
      }
      session.namedSelectionSets.set(obj.ref, cur);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `SelectionSet.${m}`);
  }

  if (obj.kind === 'BLOCK') {
    const blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
    if (!blk) throw new LispError(`Block not found: ${obj.ref}`);
    if (m === 'RELOAD') {
      const res = reloadXrefs(session, db, blk.name);
      if (res.missing > 0) {
        throw new LispError(`Xref "${blk.name}" could not be reloaded (file not found: ${blk.xrefPath})`);
      }
      return NIL;
    }
    if (m === 'UNLOAD') {
      unloadXrefs(session, db, blk.name);
      return NIL;
    }
    if (m === 'DETACH') {
      detachXrefs(session, db, blk.name);
      return NIL;
    }
    if (m === 'BIND') {
      const insertStyle = args.length > 0 ? isVlaTrue(args[0]) : false;
      bindXrefs(session, db, blk.name, insertStyle);
      return NIL;
    }
    if (m === 'DELETE') {
      db.tables.BLOCK.delete(blk.name.toUpperCase());
      return NIL;
    }
    if (m === 'ITEM') {
      const idx = numVal(args[0]);
      const e = blk.entities[idx];
      if (!e) throw new LispError(`Block item out of range: ${idx}`);
      return makeVlaObject('ENTITY', e.id, { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'INSERTBLOCK') {
      return insertBlockHelper(db, blk.isLayout ? (blk.layoutName || 'Model') : null, blk, args);
    }
    const addedBlk = tryAddEntityOnContainer(db, blk.isLayout ? (blk.layoutName || 'Model') : null, blk, m, args, obj.meta?.docRef ?? 0);
    if (addedBlk) return addedBlk;
    throw new UnsupportedError(`VLA-${m}`, `Block.${m}`);
  }

  if (obj.kind === 'MODELSPACE' || obj.kind === 'PAPERSPACE') {
    const space = obj.kind === 'MODELSPACE' ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
    if (m === 'ITEM') {
      const idx = numVal(args[0]);
      const list = db.getTopLevelEntities().filter(e => e.space.toUpperCase() === space.toUpperCase());
      if (idx < 0 || idx >= list.length) throw new LispError(`Space item index out of range: ${idx}`);
      return makeVlaObject('ENTITY', list[idx].id, { docRef: obj.ref });
    }
    if (m === 'INSERTBLOCK') {
      return insertBlockHelper(db, space, null, args, obj.ref);
    }
    if (m === 'ATTACHEXTERNALREFERENCE') {
      const pathName = strVal(args[0]);
      const name = strVal(args[1]);
      const insPt = extractPtArg(args[2]);
      const xs = args[3] ? numVal(args[3]) : 1;
      const ys = args[4] ? numVal(args[4]) : 1;
      const rot = args[6] ? numVal(args[6]) : 0;
      const isOverlay = args[7] ? isVlaTrue(args[7]) : false;
      const res = attachOrLoadXrefBlock(session, db, pathName, { name, isOverlay, insPt, sx: xs, sy: ys, rot, placeInsert: true });
      return res.insert ? makeVlaObject('ENTITY', res.insert.id, { docRef: obj.ref }) : NIL;
    }
    const addedSp = tryAddEntityOnContainer(db, space, null, m, args, obj.ref);
    if (addedSp) return addedSp;
    throw new UnsupportedError(`VLA-${m}`, `${obj.kind}.${m}`);
  }

  if (obj.kind === 'UTILITY') {
    const ptWrap = (pt) => rawMode
      ? jsToPoint(pt)
      : makeVariant(8197, makeSafearray(5, [3], [pt[0], pt[1], pt[2] || 0]));
    switch (m) {
      case 'PROMPT':
        session.print(strVal(args[0]));
        return NIL;
      case 'ISURL': {
        const s = strVal(args[0]).trim();
        return /^(https?|ftp|file):\/\/\S+/i.test(s) ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
      }
      case 'INITIALIZEUSERINPUT': {
        const bits = args[0] ? Math.trunc(numVal(args[0])) : 0;
        const kws = args[1] && args[1].tag === 'STR' ? args[1].value : '';
        session.initget = { bits, keywords: kws };
        return NIL;
      }
      case 'ANGLEFROMXAXIS': {
        const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
        return makeReal(normAngle(Math.atan2(p2[1] - p1[1], p2[0] - p1[0])));
      }
      case 'POLARPOINT': {
        const p = extractPtArg(args[0]), a = numVal(args[1]), d = numVal(args[2]);
        return ptWrap([p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d, p[2] || 0]);
      }
      case 'TRANSLATECOORDINATES': {
        const pt = extractPtArg(args[0]);
        const fromCs = Math.trunc(numVal(args[1]));
        const toCs = Math.trunc(numVal(args[2]));
        const disp = args[3] ? isVlaTrue(args[3]) : false;
        const ucs = db.getUcs();
        let w = pt;
        if (fromCs === 1) w = ucsToWcs(pt, ucs, disp);
        const res = toCs === 1 ? wcsToUcs(w, ucs, disp) : w;
        return ptWrap(res);
      }
      case 'REALTOSTRING':
        return makeStr(numVal(args[0]).toFixed(args[2] ? Math.trunc(numVal(args[2])) : 4));
      case 'ANGLETOREAL':
        return makeReal((Number(strVal(args[0])) || 0) * Math.PI / 180);
      case 'ANGLETOSTRING':
        return makeStr(((numVal(args[0]) * 180) / Math.PI).toFixed(args[2] ? Math.trunc(numVal(args[2])) : 4));
      case 'DISTANCETOREAL':
        return makeReal(Number(strVal(args[0])) || 0);
      case 'GETPOINT': {
        const prompt = args[1]?.tag === 'STR' ? args[1].value : (args[0]?.tag === 'STR' ? args[0].value : '\nSpecify point: ');
        session.print(prompt);
        return session.host.prompt({ kind: 'GETPOINT', prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          if (!r || r.empty) return NIL;
          return ptWrap(r.point || [0, 0, 0]);
        });
      }
      case 'GETSTRING': {
        const prompt = args[1]?.tag === 'STR' ? args[1].value : (args[0]?.tag === 'STR' ? args[0].value : '\nEnter string: ');
        session.print(prompt);
        return session.host.prompt({ kind: 'GETSTRING', prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          return makeStr(String(r?.value ?? ''));
        });
      }
      case 'GETINTEGER': {
        const prompt = args[0]?.tag === 'STR' ? args[0].value : '\nEnter integer: ';
        session.print(prompt);
        return session.host.prompt({ kind: 'GETINT', prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          return makeInt(Math.trunc(Number(r?.value ?? 0)));
        });
      }
      case 'GETREAL':
      case 'GETDISTANCE':
      case 'GETANGLE': {
        const prompt = args[args.length - 1]?.tag === 'STR' ? args[args.length - 1].value : '\nEnter value: ';
        session.print(prompt);
        return session.host.prompt({ kind: m === 'GETANGLE' ? 'GETANGLE' : 'GETREAL', prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          return makeReal(Number(r?.value ?? 0));
        });
      }
      case 'GETKEYWORD': {
        const prompt = args[0]?.tag === 'STR' ? args[0].value : '\nEnter keyword: ';
        session.print(prompt);
        return session.host.prompt({ kind: 'GETKWORD', prompt, initget: session.initget }).then(r => {
          if (r?.cancelled) throw new CancelError();
          return makeStr(String(r?.keyword ?? r?.value ?? ''));
        });
      }
      case 'GETENTITY': {
        const outObjSym = args[0], outPtSym = args[1];
        const prompt = args[2]?.tag === 'STR' ? args[2].value : '\nSelect object: ';
        session.print(prompt);
        return session.host.prompt({ kind: 'ENTSEL', prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          const ent = r?.id !== undefined ? db.getEntityById(r.id) : null;
          if (!ent || ent.deleted) throw new LispError('User cancelled GetEntity');
          if (outObjSym?.tag === 'SYM') session.evaluator.setSymbol(outObjSym.name, makeVlaObject('ENTITY', ent.id, { docRef: obj.ref }));
          if (outPtSym?.tag === 'SYM') session.evaluator.setSymbol(outPtSym.name, ptWrap(r.point || [0, 0, 0]));
          return NIL;
        });
      }
      default:
        throw new UnsupportedError(`VLA-${m}`, `Utility.${m}`);
    }
  }

  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (m === 'GETPAPERSIZE') {
      const w = lay.paperUnits === 1 ? 863.6 : 34.0;
      const h = lay.paperUnits === 1 ? 558.8 : 22.0;
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeReal(w));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeReal(h));
      return NIL;
    }
    if (m === 'REFRESHPLOTDEVICEINFO') return NIL;
    if (m === 'GETCANONICALMEDIANAMES') {
      const names = ['ANSI_A_(8.50_x_11.00_Inches)', 'ANSI_B_(11.00_x_17.00_Inches)', 'ANSI_D_(22.00_x_34.00_Inches)', 'ARCH_D_(24.00_x_36.00_Inches)'];
      return rawMode ? arrayToList(names.map(makeStr)) : makeVariant(8200, makeSafearray(8, [names.length], names.map(makeStr)));
    }
    if (m === 'GETPLOTDEVICENAMES') {
      const devs = ['None', 'DWG To PDF.pc3', 'AutoCAD PDF (General Documentation).pc3'];
      return rawMode ? arrayToList(devs.map(makeStr)) : makeVariant(8200, makeSafearray(8, [devs.length], devs.map(makeStr)));
    }
    if (m === 'GETPLOTSTYLETABLENAMES') {
      const tbls = ['acad.ctb', 'monochrome.ctb', 'grayscale.ctb', 'acad.stb'];
      return rawMode ? arrayToList(tbls.map(makeStr)) : makeVariant(8200, makeSafearray(8, [tbls.length], tbls.map(makeStr)));
    }
    throw new UnsupportedError(`VLA-${m}`, `Layout.${m}`);
  }

  if (obj.kind === 'MENUGROUPS') {
    if (m === 'ITEM') {
      const list = [...session.menuGroups.values()];
      const key = args[0];
      const rec = isNum(key) ? list[Math.trunc(numVal(key))] : session.menuGroups.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`MenuGroup not found: ${key}`);
      return makeVlaObject('MENUGROUP', rec.name);
    }
    if (m === 'LOAD') {
      const fname = strVal(args[0]);
      const base = fname.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').toUpperCase();
      session.menuGroups.set(base, { name: base, fileName: fname });
      return makeVlaObject('MENUGROUP', base);
    }
    throw new UnsupportedError(`VLA-${m}`, `MenuGroups.${m}`);
  }

  if (obj.kind === 'LAYER') {
    if (m === 'DELETE') {
      const k = String(obj.ref).toUpperCase();
      if (k === '0' || k === (db.getSysvar('CLAYER') || '').toUpperCase()) {
        throw new LispError(`Cannot delete layer ${obj.ref}`);
      }
      db.tables.LAYER.delete(k);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Layer.${m}`);
  }

  // Entity Methods
  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    const type = getDxfValue(ent.dxf, 0);

    switch (m) {
      case 'DELETE':
        assertUnlocked(db, ent, 'Delete');
        db.entdel(ent.id, false);
        return NIL;
      case 'COPY': {
        const copy = db.cloneEntity(ent.id);
        return makeVlaObject('ENTITY', copy.id, { docRef: obj.meta?.docRef ?? 0 });
      }
      case 'GETEXTENSIONDICTIONARY': {
        if (ent.extDictId === undefined || !db.dictionaries.has(ent.extDictId)) {
          ent.extDictId = db._createDictionary(`EXTDICT_${ent.handle}`);
        }
        return makeVlaObject('DICTIONARY', ent.extDictId, { docRef: obj.meta?.docRef ?? 0 });
      }
      case 'MOVE': {
        assertUnlocked(db, ent, 'Move');
        const p1 = extractPtArg(args[0]);
        const p2 = extractPtArg(args[1]);
        db._translateDxfPairs(ent.dxf, p2[0] - p1[0], p2[1] - p1[1], (p2[2] || 0) - (p1[2] || 0));
        if (ent.subentities) {
          for (const sid of ent.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted) db._translateDxfPairs(sub.dxf, p2[0] - p1[0], p2[1] - p1[1], (p2[2] || 0) - (p1[2] || 0));
          }
        }
        db.modified = true;
        return NIL;
      }
      case 'GETBOUNDINGBOX': {
        const bb = entityBoundingBox(ent, db);
        if (!bb) throw new LispError('Entity has no bounding box');
        const minV = makeVariant(8197, makeSafearray(5, [3], bb.min));
        const maxV = makeVariant(8197, makeSafearray(5, [3], bb.max));
        // vla-GetBoundingBox accepts 2 output symbol references!
        if (args[0] && args[0].tag === 'SYM') session.evaluator.setSymbol(args[0].name, minV);
        if (args[1] && args[1].tag === 'SYM') session.evaluator.setSymbol(args[1].name, maxV);
        return NIL;
      }
      case 'INTERSECTWITH': {
        const other = args[0];
        if (!other || other.tag !== 'VLA-OBJECT' || other.kind !== 'ENTITY') {
          throw new LispError('vla-IntersectWith expects entity VLA-OBJECT');
        }
        const ent2 = db.getEntityById(other.ref);
        if (!ent2 || ent2.deleted) throw new LispError('Target entity was erased');
        const extOpt = args[1] ? numVal(args[1]) : 0;
        const pts = intersectEntities(ent, ent2, extOpt, db);
        const flat = [];
        for (const p of pts) flat.push(p[0], p[1], p[2] || 0);
        if (rawMode) return arrayToList(flat.map(makeReal));
        return makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'GETDYNAMICBLOCKPROPERTIES': {
        const blk = getBlockRecordForInsert(db, ent);
        if (blk && blk.isDynamic && (!ent.dynamicProps || ent.dynamicProps.length === 0)) {
          ent.dynamicProps = buildDynamicPropsForBlock(blk);
        }
        const props = (ent.dynamicProps || []).map(dp => makeVlaObject('DYNPROP', dp));
        if (rawMode) return arrayToList(props);
        return makeVariant(8201, makeSafearray(9, [props.length], props));
      }
      case 'GETATTRIBUTES': {
        const attrs = [];
        if (ent.subentities) {
          for (const sid of ent.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'ATTRIB') {
              attrs.push(makeVlaObject('ENTITY', sub.id));
            }
          }
        }
        if (rawMode) return arrayToList(attrs);
        return makeVariant(8201, makeSafearray(9, [attrs.length], attrs));
      }
      case 'GETLEADERLINEVERTICES': {
        const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const p1 = getDxfValue(ent.dxf, 12) || [10, 10, 0];
        const flat = [p0[0], p0[1], p0[2] || 0, p1[0], p1[1], p1[2] || 0];
        if (rawMode) return arrayToList(flat.map(makeReal));
        return makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'SETPATTERN': {
        assertUnlocked(db, ent, 'SetPattern');
        const patType = numVal(args[0]);
        const patName = strVal(args[1]);
        setDxfPair(ent.dxf, 76, patType);
        setDxfPair(ent.dxf, 2, patName);
        setDxfPair(ent.dxf, 70, patName.toUpperCase() === 'SOLID' ? 1 : 0);
        return NIL;
      }
      case 'OFFSET': {
        const dist = numVal(args[0]);
        const res = offsetEntity(db, ent, dist);
        const wrapped = res.map(e => makeVlaObject('ENTITY', e.id));
        if (rawMode) return arrayToList(wrapped);
        return makeVariant(8201, makeSafearray(9, [wrapped.length], wrapped));
      }
      case 'EXPLODE': {
        const res = explodeEntityToDb(db, ent);
        const wrapped = res.map(e => makeVlaObject('ENTITY', e.id));
        if (rawMode) return arrayToList(wrapped);
        return makeVariant(8201, makeSafearray(9, [wrapped.length], wrapped));
      }
      case 'ROTATE': {
        assertUnlocked(db, ent, 'Rotate');
        const bp = extractPtArg(args[0]);
        const ang = numVal(args[1]);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const mat = [
          [ca, -sa, 0, bp[0] - bp[0] * ca + bp[1] * sa],
          [sa,  ca, 0, bp[1] - bp[0] * sa - bp[1] * ca],
          [0,   0,  1, 0],
          [0,   0,  0, 1]
        ];
        db.transformEntityByMatrix(ent, mat);
        return NIL;
      }
      case 'SCALEENTITY': {
        assertUnlocked(db, ent, 'ScaleEntity');
        const bp = extractPtArg(args[0]);
        const s = numVal(args[1]);
        const mat = [
          [s, 0, 0, bp[0] * (1 - s)],
          [0, s, 0, bp[1] * (1 - s)],
          [0, 0, s, (bp[2] || 0) * (1 - s)],
          [0, 0, 0, 1]
        ];
        db.transformEntityByMatrix(ent, mat);
        return NIL;
      }
      case 'MIRROR': {
        const p1 = extractPtArg(args[0]);
        const p2 = extractPtArg(args[1]);
        const mirrored = db.mirrorEntity(ent.id, p1, p2, false);
        return mirrored ? makeVlaObject('ENTITY', mirrored.id, { docRef: obj.meta?.docRef ?? 0 }) : NIL;
      }
      case 'TRANSFORMBY': {
        assertUnlocked(db, ent, 'TransformBy');
        const mat = extractMatrix4Arg(args[0]);
        db.transformEntityByMatrix(ent, mat);
        return NIL;
      }
      case 'ARRAYRECTANGULAR': {
        const rows = Math.max(1, intVal(args[0]));
        const cols = Math.max(1, intVal(args[1]));
        const lvls = Math.max(1, intVal(args[2] || makeInt(1)));
        const rowDist = numVal(args[3]);
        const colDist = numVal(args[4]);
        const lvlDist = args[5] ? numVal(args[5]) : 0;
        const created = [];
        for (let l = 0; l < lvls; l++) {
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (l === 0 && r === 0 && c === 0) continue;
              const cp = db.cloneEntity(ent.id, { dx: c * colDist, dy: r * rowDist, dz: l * lvlDist });
              if (cp) created.push(makeVlaObject('ENTITY', cp.id, { docRef: obj.meta?.docRef ?? 0 }));
            }
          }
        }
        if (rawMode) return arrayToList(created);
        return makeVariant(8201, makeSafearray(9, [created.length], created));
      }
      case 'ARRAYPOLAR': {
        const count = Math.max(1, intVal(args[0]));
        const fillAng = numVal(args[1]);
        const center = extractPtArg(args[2]);
        const step = count > 1 ? (Math.abs(Math.abs(fillAng) - Math.PI * 2) < 1e-6 ? fillAng / count : fillAng / (count - 1)) : 0;
        const created = [];
        for (let k = 1; k < count; k++) {
          const cp = db.cloneEntity(ent.id);
          if (!cp) continue;
          const a = step * k;
          const ca = Math.cos(a), sa = Math.sin(a);
          db.transformEntityByMatrix(cp, [
            [ca, -sa, 0, center[0] - center[0] * ca + center[1] * sa],
            [sa,  ca, 0, center[1] - center[0] * sa - center[1] * ca],
            [0,   0,  1, 0],
            [0,   0,  0, 1]
          ]);
          created.push(makeVlaObject('ENTITY', cp.id, { docRef: obj.meta?.docRef ?? 0 }));
        }
        if (rawMode) return arrayToList(created);
        return makeVariant(8201, makeSafearray(9, [created.length], created));
      }
      case 'GETBULGE': {
        const idx = intVal(args[0]);
        const { verts } = extractLwPolyVerts(ent.dxf);
        return makeReal(verts[idx]?.bulge ?? 0.0);
      }
      case 'SETBULGE': {
        assertUnlocked(db, ent, 'SetBulge');
        const idx = intVal(args[0]);
        const bulge = numVal(args[1]);
        let vIdx = -1;
        for (let i = 0; i < ent.dxf.length; i++) {
          if (ent.dxf[i][0] === 10) {
            vIdx++;
            if (vIdx === idx) {
              // Update existing 42 before next 10, or insert after this 10
              let j = i + 1;
              while (j < ent.dxf.length && ent.dxf[j][0] !== 10 && ent.dxf[j][0] !== 42) j++;
              if (j < ent.dxf.length && ent.dxf[j][0] === 42) ent.dxf[j][1] = bulge;
              else ent.dxf.splice(i + 1, 0, [42, bulge]);
              db.modified = true;
              break;
            }
          }
        }
        return NIL;
      }
      case 'GETWIDTH': {
        const idx = intVal(args[0]);
        const { verts, constWidth } = extractLwPolyVerts(ent.dxf);
        const sw = makeReal(verts[idx]?.startWidth ?? constWidth ?? 0.0);
        const ew = makeReal(verts[idx]?.endWidth ?? constWidth ?? 0.0);
        if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, sw);
        if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, ew);
        return NIL;
      }
      case 'SETWIDTH': {
        assertUnlocked(db, ent, 'SetWidth');
        const sw = numVal(args[1]);
        const ew = numVal(args[2]);
        setDxfPair(ent.dxf, 43, (sw + ew) / 2);
        db.modified = true;
        return NIL;
      }
      case 'ADDVERTEX': {
        assertUnlocked(db, ent, 'AddVertex');
        const idx = intVal(args[0]);
        const pt = extractPtArg(args[1]);
        const vPositions = [];
        ent.dxf.forEach((p, i) => { if (p[0] === 10) vPositions.push(i); });
        const insertAt = idx < vPositions.length ? vPositions[idx] : ent.dxf.length;
        ent.dxf.splice(insertAt, 0, [10, [pt[0], pt[1]]]);
        setDxfPair(ent.dxf, 90, vPositions.length + 1);
        db.modified = true;
        return NIL;
      }
      case 'HIGHLIGHT':
        ent.highlighted = args.length > 0 ? isTruthy(args[0]) : true;
        return NIL;
      case 'UPDATE':
      case 'EVALUATE':
        return NIL;
      default:
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
    }
  }

  throw new UnsupportedError(`VLA-${m}`, `${obj.kind}.${m}`);
}

function extractFlatNums(arg) {
  let a = arg;
  if (a && a.tag === 'VARIANT') a = a.value;
  if (a && a.tag === 'SAFEARRAY') return a.data.map(Number);
  if (a && a.tag === 'CONS') return listToArray(a).map(x => numVal(x));
  return [];
}

function extractMatrix4Arg(arg) {
  let a = arg;
  if (a && a.tag === 'VARIANT') a = a.value;
  if (a && a.tag === 'SAFEARRAY') {
    const d = a.data.map(Number);
    if (d.length === 16) return [d.slice(0, 4), d.slice(4, 8), d.slice(8, 12), d.slice(12, 16)];
  }
  if (a && a.tag === 'CONS') {
    const rows = listToArray(a).map(r => listToArray(r).map(x => numVal(x)));
    if (rows.length === 4 && rows[0].length === 4) return rows;
  }
  return [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
}

function addEntToContainer(db, space, targetBlkDef, pairs, docRef) {
  const inBlk = !!targetBlkDef && !targetBlkDef.isLayout;
  const rec = db.addEntity(pairs, { space: space || 'Model', inBlockDef: inBlk });
  if (inBlk) targetBlkDef.entities.push(rec);
  return makeVlaObject('ENTITY', rec.id, { docRef });
}

function tryAddEntityOnContainer(db, space, targetBlkDef, m, args, docRef) {
  const lay = db.getSysvar('CLAYER') || '0';
  switch (m) {
    case 'ADDLINE': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'LINE'], [8, lay], [10, p1], [11, p2]], docRef);
    }
    case 'ADDCIRCLE': {
      const c = extractPtArg(args[0]), r = numVal(args[1]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'CIRCLE'], [8, lay], [10, c], [40, r]], docRef);
    }
    case 'ADDARC': {
      const c = extractPtArg(args[0]), r = numVal(args[1]), sa = numVal(args[2]), ea = numVal(args[3]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'ARC'], [8, lay], [10, c], [40, r], [50, sa], [51, ea]], docRef);
    }
    case 'ADDLIGHTWEIGHTPOLYLINE': {
      const flat = extractFlatNums(args[0]);
      const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 0], [90, Math.floor(flat.length / 2)]];
      for (let i = 0; i + 1 < flat.length; i += 2) pairs.push([10, [flat[i], flat[i + 1]]]);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDPOLYLINE': {
      const flat = extractFlatNums(args[0]);
      const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 0], [90, Math.floor(flat.length / 3)]];
      for (let i = 0; i + 2 < flat.length; i += 3) pairs.push([10, [flat[i], flat[i + 1]]]);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDPOINT': {
      const p = extractPtArg(args[0]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'POINT'], [8, lay], [10, p]], docRef);
    }
    case 'ADDELLIPSE': {
      const c = extractPtArg(args[0]), maj = extractPtArg(args[1]), ratio = numVal(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'ELLIPSE'], [8, lay], [10, c], [11, maj], [40, ratio], [41, 0.0], [42, Math.PI * 2]], docRef);
    }
    case 'ADDSPLINE': {
      const flat = extractFlatNums(args[0]);
      const pairs = [[0, 'SPLINE'], [8, lay], [70, 8], [71, 3]];
      for (let i = 0; i + 2 < flat.length; i += 3) pairs.push([10, [flat[i], flat[i + 1], flat[i + 2]]]);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDTEXT': {
      const txt = strVal(args[0]), p = extractPtArg(args[1]), h = numVal(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'TEXT'], [8, lay], [10, p], [40, h], [1, txt], [50, 0.0]], docRef);
    }
    case 'ADDMTEXT': {
      const p = extractPtArg(args[0]), w = numVal(args[1]), txt = strVal(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'MTEXT'], [8, lay], [10, p], [40, db.getSysvar('TEXTSIZE') || 2.5], [41, w], [1, txt]], docRef);
    }
    case 'ADDMLEADER': {
      const flat = extractFlatNums(args[0]);
      const p0 = flat.length >= 3 ? [flat[0], flat[1], flat[2]] : [0, 0, 0];
      const p1 = flat.length >= 6 ? [flat[flat.length - 3], flat[flat.length - 2], flat[flat.length - 1]] : [p0[0] + 5, p0[1] + 5, 0];
      return addEntToContainer(db, space, targetBlkDef, [[0, 'MULTILEADER'], [8, lay], [10, p0], [12, p1], [304, '']], docRef);
    }
    case 'ADDDIMALIGNED':
    case 'ADDDIMROTATED': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]), loc = extractPtArg(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'DIMENSION'], [8, lay], [10, loc], [11, loc], [13, p1], [14, p2], [70, m === 'ADDDIMALIGNED' ? 33 : 32]], docRef);
    }
    case 'ADDRAY': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'RAY'], [8, lay], [10, p1], [11, vNorm(vSub(p2, p1))]], docRef);
    }
    case 'ADDXLINE': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'XLINE'], [8, lay], [10, p1], [11, vNorm(vSub(p2, p1))]], docRef);
    }
    case 'ADDHATCH': {
      const patType = intVal(args[0]), patName = strVal(args[1]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'HATCH'], [8, lay], [2, patName], [70, patName.toUpperCase() === 'SOLID' ? 1 : 0], [76, patType]], docRef);
    }
    default:
      return null;
  }
}

function insertBlockHelper(db, space, targetBlkDef, args, docRef = 0) {
  const insPt = extractPtArg(args[0]);
  const bname = strVal(args[1]);
  const xs = args[2] ? numVal(args[2]) : 1.0;
  const ys = args[3] ? numVal(args[3]) : 1.0;
  const zs = args[4] ? numVal(args[4]) : 1.0;
  const rot = args[5] ? numVal(args[5]) : 0.0;
  const blk = db.tables.BLOCK.get(bname.toUpperCase());
  const pairs = [
    [0, 'INSERT'], [8, db.getSysvar('CLAYER') || '0'], [2, blk ? blk.name : bname],
    [10, insPt], [41, xs], [42, ys], [43, zs], [50, rot], [66, 0]
  ];
  const extra = {
    space: space || 'Model',
    inBlockDef: !!targetBlkDef && !targetBlkDef.isLayout,
    forceModelSpace: space === 'Model' && !targetBlkDef
  };
  if (blk && blk.isDynamic) {
    extra.effectiveName = blk.name;
    extra.dynamicProps = buildDynamicPropsForBlock(blk);
  }
  const rec = db.addEntity(pairs, extra);
  if (targetBlkDef && !targetBlkDef.isLayout) targetBlkDef.entities.push(rec);
  return makeVlaObject('ENTITY', rec.id, { docRef });
}

/**
 * Geometric offset for LINE, CIRCLE, ARC, LWPOLYLINE.
 */
export function offsetEntity(db, ent, dist) {
  const type = getDxfValue(ent.dxf, 0);
  if (type === 'LINE') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-12) return [];
    const nx = (-dy / len) * dist, ny = (dx / len) * dist;
    const pairs = cloneDxfPairs(ent.dxf);
    setDxfPair(pairs, 10, [p0[0] + nx, p0[1] + ny, p0[2] || 0]);
    setDxfPair(pairs, 11, [p1[0] + nx, p1[1] + ny, p1[2] || 0]);
    return [db.addEntity(pairs, { space: ent.space })];
  }
  if (type === 'CIRCLE' || type === 'ARC') {
    const r = (getDxfValue(ent.dxf, 40) || 0) + dist;
    if (r <= 1e-9) throw new LispError('Offset radius <= 0');
    const pairs = cloneDxfPairs(ent.dxf);
    setDxfPair(pairs, 40, r);
    return [db.addEntity(pairs, { space: ent.space })];
  }
  if (type === 'LWPOLYLINE') {
    const { verts, closed } = extractLwPolyVerts(ent.dxf);
    if (verts.length < 2) return [];
    const n = verts.length;
    const segCount = closed ? n : n - 1;
    // Offset each segment perpendicular to its direction (right/left normal based on sign of dist)
    const offSegs = [];
    for (let i = 0; i < segCount; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) continue;
      // Right-hand side for positive dist in AutoCAD vla-Offset on CCW/line direction:
      const nx = (dy / len) * dist, ny = (-dx / len) * dist;
      offSegs.push({ p0: [a.x + nx, a.y + ny], p1: [b.x + nx, b.y + ny], bulge: a.bulge || 0 });
    }
    if (offSegs.length === 0) return [];
    const newVerts = [];
    if (!closed) newVerts.push({ x: offSegs[0].p0[0], y: offSegs[0].p0[1], bulge: offSegs[0].bulge });
    for (let i = 0; i < offSegs.length - (closed ? 0 : 1); i++) {
      const s1 = offSegs[i], s2 = offSegs[(i + 1) % offSegs.length];
      const d1x = s1.p1[0] - s1.p0[0], d1y = s1.p1[1] - s1.p0[1];
      const d2x = s2.p1[0] - s2.p0[0], d2y = s2.p1[1] - s2.p0[1];
      const det = d1x * d2y - d1y * d2x;
      let pt;
      if (Math.abs(det) < 1e-10) {
        pt = s1.p1;
      } else {
        const t = ((s2.p0[0] - s1.p0[0]) * d2y - (s2.p0[1] - s1.p0[1]) * d2x) / det;
        pt = [s1.p0[0] + t * d1x, s1.p0[1] + t * d1y];
      }
      newVerts.push({ x: pt[0], y: pt[1], bulge: s2.bulge });
    }
    if (!closed) {
      const last = offSegs[offSegs.length - 1];
      newVerts.push({ x: last.p1[0], y: last.p1[1], bulge: 0 });
    }
    const header = ent.dxf.filter(([c]) => ![10, 40, 41, 42, 90, 5, -1].includes(c));
    header.push([90, newVerts.length]);
    for (const v of newVerts) {
      header.push([10, [v.x, v.y]]);
      if (Math.abs(v.bulge) > 1e-9) header.push([42, v.bulge]);
    }
    return [db.addEntity(header, { space: ent.space })];
  }
  throw new UnsupportedError('VLA-OFFSET', `Offset not implemented for ${type}`);
}

/**
 * Explode LWPOLYLINE or INSERT into constituent entities in the database.
 */
export function explodeEntityToDb(db, ent) {
  const type = getDxfValue(ent.dxf, 0);
  const layer = getDxfValue(ent.dxf, 8) || '0';
  const color = getDxfValue(ent.dxf, 62);
  const ltype = getDxfValue(ent.dxf, 6);
  const created = [];

  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const { verts, closed, elevation } = extractLwPolyVerts(ent.dxf);
    const n = verts.length;
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const info = bulgeArcInfo([a.x, a.y, elevation], [b.x, b.y, elevation], a.bulge || 0);
      const base = [[8, layer]];
      if (color !== undefined) base.push([62, color]);
      if (ltype !== undefined) base.push([6, ltype]);
      if (info.isArc) {
        let sa = info.startAngle, ea = info.endAngle;
        if (!info.ccw) { const tmp = sa; sa = ea; ea = tmp; }
        created.push(db.addEntity([[0, 'ARC'], ...base, [10, info.center], [40, info.radius], [50, sa], [51, ea]], { space: ent.space }));
      } else {
        created.push(db.addEntity([[0, 'LINE'], ...base, [10, [a.x, a.y, elevation]], [11, [b.x, b.y, elevation]]], { space: ent.space }));
      }
    }
    return created;
  }

  if (type === 'INSERT') {
    const bname = getDxfValue(ent.dxf, 2) || '';
    const blk = db.tables.BLOCK.get(bname.toUpperCase());
    if (!blk) return [];
    const ins = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const sx = getDxfValue(ent.dxf, 41) ?? 1;
    const sy = getDxfValue(ent.dxf, 42) ?? 1;
    const rot = getDxfValue(ent.dxf, 50) ?? 0;
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const xf = (p) => {
      const x = (p[0] - (blk.basePoint?.[0] || 0)) * sx;
      const y = (p[1] - (blk.basePoint?.[1] || 0)) * sy;
      return [ins[0] + x * ca - y * sa, ins[1] + x * sa + y * ca, (ins[2] || 0) + (p[2] || 0)];
    };
    for (const be of blk.entities) {
      const bt = getDxfValue(be.dxf, 0);
      if (bt === 'ATTDEF') continue;
      const pairs = cloneDxfPairs(be.dxf).filter(([c]) => c !== -1 && c !== 5);
      for (const pair of pairs) {
        if ((pair[0] === 10 || pair[0] === 11 || pair[0] === 12) && Array.isArray(pair[1])) {
          pair[1] = xf(pair[1]);
        } else if (pair[0] === 40 && (bt === 'CIRCLE' || bt === 'ARC' || bt === 'TEXT' || bt === 'MTEXT')) {
          pair[1] = pair[1] * Math.abs(sx);
        } else if (pair[0] === 50 && (bt === 'TEXT' || bt === 'MTEXT' || bt === 'INSERT')) {
          pair[1] = (pair[1] || 0) + rot;
        }
      }
      // Layer 0 inside block inherits insert layer
      const blyr = getDxfValue(pairs, 8);
      if (!blyr || blyr === '0') setDxfPair(pairs, 8, layer);
      created.push(db.addEntity(pairs, { space: ent.space }));
    }
    return created;
  }

  return [];
}

/**
 * Iterate items of a VLA collection for (vlax-for sym collection body...).
 */
export function getCollectionItems(session, colObj) {
  if (!colObj || colObj.tag !== 'VLA-OBJECT') {
    throw new LispError(`vlax-for expects VLA-OBJECT collection, got ${colObj?.tag}`);
  }
  const db = resolveDoc(session, colObj);
  switch (colObj.kind) {
    case 'DOCUMENTS':
      return session.documents.map((_, idx) => makeVlaObject('DOCUMENT', idx));
    case 'LAYERS':
      return [...db.tables.LAYER.values()].map(l => makeVlaObject('LAYER', l.name, { docRef: colObj.ref }));
    case 'BLOCKS':
      return [...db.tables.BLOCK.values()].map(b => makeVlaObject('BLOCK', b.name, { docRef: colObj.ref }));
    case 'LAYOUTS':
      return [...db.layouts.values()].map(l => makeVlaObject('LAYOUT', l.name, { docRef: colObj.ref }));
    case 'VIEWS':
      return [...db.tables.VIEW.values()].map(v => makeVlaObject('VIEW', v.name, { docRef: colObj.ref }));
    case 'UCSS':
      return [...db.tables.UCS.values()].map(u => makeVlaObject('UCS', u.name, { docRef: colObj.ref }));
    case 'MENUGROUPS':
    case 'MENUBAR':
      return [...session.menuGroups.values()].map(g => makeVlaObject('MENUGROUP', g.name));
    case 'TEXTSTYLES':
      return [...db.tables.STYLE.values()].map(st => makeVlaObject('TEXTSTYLE', st.name, { docRef: colObj.ref }));
    case 'LINETYPES':
      return [...db.tables.LTYPE.values()].map(lt => makeVlaObject('LINETYPE', lt.name, { docRef: colObj.ref }));
    case 'DICTIONARIES':
      return [...db.dictionaries.values()].map(d => makeVlaObject('DICTIONARY', d.id, { docRef: colObj.ref }));
    case 'DICTIONARY': {
      const dict = db.dictionaries.get(colObj.ref);
      if (!dict) return [];
      return [...dict.entries.values()].map(entry => makeVlaObject('ENTITY', entry.enameId, { docRef: colObj.meta?.docRef ?? 0 }));
    }
    case 'MODELSPACE':
      return db.getTopLevelEntities()
        .filter(e => e.space.toUpperCase() === 'MODEL')
        .map(e => makeVlaObject('ENTITY', e.id, { docRef: colObj.ref }));
    case 'PAPERSPACE': {
      const ctab = db.getSysvar('CTAB') || 'Layout1';
      return db.getTopLevelEntities()
        .filter(e => e.space.toUpperCase() === ctab.toUpperCase())
        .map(e => makeVlaObject('ENTITY', e.id, { docRef: colObj.ref }));
    }
    case 'BLOCK': {
      const blk = db.tables.BLOCK.get(String(colObj.ref).toUpperCase());
      if (!blk) return [];
      if (blk.isLayout) {
        const sp = blk.layoutName || (blk.name.toUpperCase() === '*MODEL_SPACE' ? 'Model' : 'Layout1');
        return db.getTopLevelEntities()
          .filter(e => e.space.toUpperCase() === sp.toUpperCase())
          .map(e => makeVlaObject('ENTITY', e.id, { docRef: colObj.meta?.docRef ?? 0 }));
      }
      return blk.entities.filter(e => !e.deleted).map(e => makeVlaObject('ENTITY', e.id, { docRef: colObj.meta?.docRef ?? 0 }));
    }
    default:
      throw new UnsupportedError('VLAX-FOR', `Iteration not implemented for ${colObj.kind}`);
  }
}

/**
 * Helper to resolve curve entity from ENAME or VLA-OBJECT.
 */
export function resolveCurveEntity(session, arg) {
  if (!arg) throw new LispError('vlax-curve-* expects entity or VLA-OBJECT');
  if (arg.tag === 'ENAME') {
    const e = session.db.getEntityById(arg.id);
    if (!e || e.deleted) throw new LispError('Curve entity erased or invalid');
    return e;
  }
  if (arg.tag === 'VLA-OBJECT' && arg.kind === 'ENTITY') {
    const e = session.db.getEntityById(arg.ref);
    if (!e || e.deleted) throw new LispError('Curve entity erased or invalid');
    return e;
  }
  throw new LispError(`vlax-curve-* bad argument type: ${arg.tag}`);
}

export function registerActiveXBuiltins(env, session) {
  const def = (name, fn) => env.setGlobal(name, { tag: 'SUBR', name: name.toUpperCase(), fn, special: false });

  // Constants
  for (const [k, v] of Object.entries(ACTIVEX_CONSTANTS)) {
    env.setGlobal(k, v);
  }

  def('VL-LOAD-COM', () => NIL);

  def('VLAX-GET-ACAD-OBJECT', () => makeVlaObject('APPLICATION', 0));
  def('VLAX-ENAME->VLA-OBJECT', ([en]) => {
    if (!en || en.tag !== 'ENAME') throw new LispError('vlax-ename->vla-object: bad argument type');
    const rec = session.db.getEntityById(en.id);
    if (!rec) throw new LispError('vlax-ename->vla-object: invalid entity');
    if (rec.isTableRecord && rec.tableType === 'LAYER') return makeVlaObject('LAYER', rec.name);
    if (rec.isTableRecord && rec.tableType === 'BLOCK') return makeVlaObject('BLOCK', rec.name);
    return makeVlaObject('ENTITY', rec.id);
  });
  def('VLAX-VLA-OBJECT->ENAME', ([obj]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT') throw new LispError('vlax-vla-object->ename: bad argument type');
    if (obj.kind === 'ENTITY') return makeEname(obj.ref);
    if (obj.kind === 'LAYER') {
      const l = session.db.tables.LAYER.get(String(obj.ref).toUpperCase());
      return l ? makeEname(l.id) : NIL;
    }
    if (obj.kind === 'BLOCK') {
      const b = session.db.tables.BLOCK.get(String(obj.ref).toUpperCase());
      return b ? makeEname(b.id) : NIL;
    }
    return NIL;
  });
  def('VLAX-ERASED-P', ([obj]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT') return T_SYM;
    if (obj.kind === 'ENTITY') {
      const e = session.db.getEntityById(obj.ref);
      return (!e || e.deleted) ? T_SYM : NIL;
    }
    return NIL;
  });
  def('VLAX-RELEASE-OBJECT', ([obj]) => {
    if (obj && obj.tag === 'VLA-OBJECT') {
      if (obj.kind === 'DBX_DOC') session.dbxDocs?.delete(obj.ref);
      if (obj.kind === 'ADODB_STREAM') session.adodbStreams?.delete(obj.ref);
      obj.released = true;
    }
    return makeInt(0);
  });
  def('VLAX-CREATE-OBJECT', ([progId]) => {
    const id = strVal(progId);
    const up = id.toUpperCase();
    if (up === 'SCRIPTING.FILESYSTEMOBJECT') {
      return makeVlaObject('FSO', 'VFS');
    }
    if (up === 'ADODB.STREAM') {
      const sid = session.nextStreamId++;
      session.adodbStreams.set(sid, new AdodbStream());
      return makeVlaObject('ADODB_STREAM', sid);
    }
    if (up === 'WSCRIPT.SHELL') {
      return makeVlaObject('WSCRIPT_SHELL', 'SANDBOX');
    }
    // Optional Excel export in QTYBASE is wrapped in vl-catch-all-apply with clean XML fallback
    const err = new UnsupportedError(`COM:${id}`, `Windows COM object "${id}" is not available in the emulator`);
    if (up === 'EXCEL.APPLICATION') err.allowCatchAllFallback = true;
    throw err;
  });
  def('VLAX-GET-OBJECT', ([progId]) => {
    const id = strVal(progId);
    throw new UnsupportedError(`COM:${id}`, `Windows COM object "${id}" is not available in the emulator`);
  });
  def('VLAX-GET-OR-CREATE-OBJECT', ([progId]) => {
    const id = strVal(progId);
    const up = id.toUpperCase();
    if (up === 'SCRIPTING.FILESYSTEMOBJECT') return makeVlaObject('FSO', 'VFS');
    if (up === 'ADODB.STREAM') {
      const sid = session.nextStreamId++;
      session.adodbStreams.set(sid, new AdodbStream());
      return makeVlaObject('ADODB_STREAM', sid);
    }
    if (up === 'WSCRIPT.SHELL') return makeVlaObject('WSCRIPT_SHELL', 'SANDBOX');
    throw new UnsupportedError(`COM:${id}`, `Windows COM object "${id}" is not available in the emulator`);
  });

  // Variants & Safearrays
  def('VLAX-3D-POINT', (args) => {
    let pt;
    if (args.length === 1 && args[0].tag === 'CONS') pt = pointToJs(args[0]);
    else pt = [numVal(args[0]), numVal(args[1]), args[2] ? numVal(args[2]) : 0.0];
    return makeVariant(8197, makeSafearray(5, [3], pt));
  });
  def('VLAX-MAKE-VARIANT', ([val, vtype]) => {
    const t = vtype ? numVal(vtype) : (val?.tag === 'SAFEARRAY' ? (8192 | val.vtype) : (val?.tag === 'STR' ? 8 : 5));
    return makeVariant(t, val ?? NIL);
  });
  def('VLAX-VARIANT-TYPE', ([v]) => makeInt(v?.tag === 'VARIANT' ? v.vtype : 0));
  def('VLAX-VARIANT-VALUE', ([v]) => {
    if (!v) return NIL;
    if (v.tag === 'VARIANT') return v.value;
    return v;
  });
  def('VLAX-MAKE-SAFEARRAY', ([vtype, ...bounds]) => {
    const vt = numVal(vtype);
    const dims = bounds.map(b => {
      if (b.tag === 'CONS') {
        const lo = numVal(b.car);
        const hi = numVal(b.cdr);
        return Math.max(0, hi - lo + 1);
      }
      return Math.max(0, numVal(b) + 1);
    });
    const total = dims.reduce((a, b) => a * b, 1);
    return makeSafearray(vt, dims, new Array(total).fill(NIL));
  });
  def('VLAX-SAFEARRAY-TYPE', ([sa]) => makeInt(sa?.tag === 'SAFEARRAY' ? sa.vtype : 0));
  def('VLAX-SAFEARRAY-GET-U-BOUND', ([sa, dim]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    const d = (dim ? numVal(dim) : 1) - 1;
    return makeInt((sa.dims[d] || 0) - 1);
  });
  def('VLAX-SAFEARRAY-GET-L-BOUND', () => makeInt(0));
  def('VLAX-SAFEARRAY-GET-ELEMENT', ([sa, ...idxs]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    const idx = numVal(idxs[0]);
    const val = sa.data[idx];
    if (typeof val === 'number') return sa.vtype === 5 ? makeReal(val) : makeInt(val);
    if (typeof val === 'string') return makeStr(val);
    return val ?? NIL;
  });
  def('VLAX-SAFEARRAY-PUT-ELEMENT', ([sa, idx, val]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    sa.data[numVal(idx)] = val;
    return val;
  });
  def('VLAX-SAFEARRAY-FILL', ([sa, lst]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    const items = listToArray(lst);
    for (let i = 0; i < Math.min(items.length, sa.data.length); i++) {
      sa.data[i] = (sa.vtype === 5 || sa.vtype === 3 || sa.vtype === 2) && isNum(items[i]) ? items[i].value : items[i];
    }
    return sa;
  });
  def('VLAX-SAFEARRAY->LIST', ([sa]) => {
    if (sa && sa.tag === 'VARIANT') sa = sa.value;
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('vlax-safearray->list: bad argument type');
    if (sa.data.length === 0) throw new LispError('ActiveX safearray is empty');
    return arrayToList(sa.data.map(x => {
      if (x && typeof x === 'object' && x.tag) return x;
      if (typeof x === 'number') return sa.vtype === 5 ? makeReal(x) : makeInt(x);
      if (typeof x === 'string') return makeStr(x);
      return NIL;
    }));
  });

  // Dynamic ActiveX property / method dispatchers
  def('VLAX-GET', ([obj, prop]) => vlaGetProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, true));
  def('VLAX-GET-PROPERTY', ([obj, prop]) => vlaGetProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, false));
  def('VLAX-PUT', ([obj, prop, val]) => vlaPutProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, val));
  def('VLAX-PUT-PROPERTY', ([obj, prop, val]) => vlaPutProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, val));
  def('VLAX-INVOKE', ([obj, method, ...rest]) => vlaInvokeMethod(session, obj, method.tag === 'STR' ? method.value : method.name, rest, true));
  def('VLAX-INVOKE-METHOD', ([obj, method, ...rest]) => vlaInvokeMethod(session, obj, method.tag === 'STR' ? method.value : method.name, rest, false));
  def('VLAX-PROPERTY-AVAILABLE-P', ([obj, prop, checkWrite]) =>
    vlaPropertyAvailable(session, obj, prop.tag === 'STR' ? prop.value : prop.name, isTruthy(checkWrite)) ? T_SYM : NIL
  );
  def('VLAX-METHOD-APPLICABLE-P', ([obj, method]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT' || obj.released) return NIL;
    const m = (method.tag === 'STR' ? method.value : method.name).toUpperCase();
    const common = new Set(['DELETE', 'COPY', 'MOVE', 'GETBOUNDINGBOX', 'INTERSECTWITH', 'OFFSET', 'EXPLODE', 'UPDATE']);
    if (obj.kind === 'ENTITY') return common.has(m) ? T_SYM : NIL;
    return NIL;
  });

  // vlax-curve-* family
  def('VLAX-CURVE-GETSTARTPARAM', ([c]) => {
    const p = curveStartParam(resolveCurveEntity(session, c), session.db);
    if (p === null) throw new LispError('Not a curve object');
    return makeReal(p);
  });
  def('VLAX-CURVE-GETENDPARAM', ([c]) => {
    const p = curveEndParam(resolveCurveEntity(session, c), session.db);
    if (p === null) throw new LispError('Not a curve object');
    return makeReal(p);
  });
  def('VLAX-CURVE-GETSTARTPOINT', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const sp = curveStartParam(ent, session.db);
    return jsToPoint(curvePointAtParam(ent, sp, session.db));
  });
  def('VLAX-CURVE-GETENDPOINT', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const ep = curveEndParam(ent, session.db);
    return jsToPoint(curvePointAtParam(ent, ep, session.db));
  });
  def('VLAX-CURVE-GETPOINTATPARAM', ([c, p]) => {
    const ent = resolveCurveEntity(session, c);
    const pt = curvePointAtParam(ent, numVal(p), session.db);
    return pt ? jsToPoint(pt) : NIL;
  });
  def('VLAX-CURVE-GETDISTATPARAM', ([c, p]) => {
    const ent = resolveCurveEntity(session, c);
    const d = curveDistAtParam(ent, numVal(p), session.db);
    return d !== null ? makeReal(d) : NIL;
  });
  def('VLAX-CURVE-GETPARAMATDIST', ([c, d]) => {
    const ent = resolveCurveEntity(session, c);
    const p = curveParamAtDist(ent, numVal(d), session.db);
    return p !== null ? makeReal(p) : NIL;
  });
  def('VLAX-CURVE-GETPOINTATDIST', ([c, d]) => {
    const ent = resolveCurveEntity(session, c);
    const p = curveParamAtDist(ent, numVal(d), session.db);
    if (p === null) return NIL;
    return jsToPoint(curvePointAtParam(ent, p, session.db));
  });
  def('VLAX-CURVE-GETDISTATPOINT', ([c, pt]) => {
    const ent = resolveCurveEntity(session, c);
    const p = curveParamAtPoint(ent, pointToJs(pt), session.db);
    if (p === null) return NIL;
    return makeReal(curveDistAtParam(ent, p, session.db));
  });
  def('VLAX-CURVE-GETPARAMATPOINT', ([c, pt]) => {
    const ent = resolveCurveEntity(session, c);
    const p = curveParamAtPoint(ent, pointToJs(pt), session.db);
    if (p === null) throw new LispError('Point does not lie on curve');
    return makeReal(p);
  });
  def('VLAX-CURVE-GETCLOSESTPOINTTO', ([c, pt, ext]) => {
    const ent = resolveCurveEntity(session, c);
    const res = curveClosestPointTo(ent, pointToJs(pt), isTruthy(ext), session.db);
    return res ? jsToPoint(res.point) : NIL;
  });
  def('VLAX-CURVE-GETFIRSTDERIV', ([c, p]) => {
    const ent = resolveCurveEntity(session, c);
    const d = curveFirstDeriv(ent, numVal(p), session.db);
    return d ? jsToPoint(d) : NIL;
  });
  def('VLAX-CURVE-GETAREA', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    return makeReal(curveArea(ent, session.db));
  });
  def('VLAX-CURVE-ISCLOSED', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const closed = ((getDxfValue(ent.dxf, 70) || 0) & 1) === 1 || getDxfValue(ent.dxf, 0) === 'CIRCLE';
    return closed ? T_SYM : NIL;
  });
  def('VLAX-CURVE-ISPLANAR', () => T_SYM);
  def('VLAX-CURVE-ISPERIODIC', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const t = getDxfValue(ent.dxf, 0);
    return (t === 'CIRCLE' || t === 'ELLIPSE') ? T_SYM : NIL;
  });
  def('VLAX-CURVE-GETSECONDDERIV', ([c, p]) => {
    const ent = resolveCurveEntity(session, c);
    const u = numVal(p);
    const h = 1e-4;
    const d1 = curveFirstDeriv(ent, u - h, session.db);
    const d2 = curveFirstDeriv(ent, u + h, session.db);
    if (!d1 || !d2) return jsToPoint([0, 0, 0]);
    return jsToPoint([(d2[0] - d1[0]) / (2 * h), (d2[1] - d1[1]) / (2 * h), ((d2[2] || 0) - (d1[2] || 0)) / (2 * h)]);
  });
  def('VLAX-CURVE-GETCLOSESTPOINTTOPROJECTION', ([c, pt, _norm, ext]) => {
    const ent = resolveCurveEntity(session, c);
    const res = curveClosestPointTo(ent, pointToJs(pt), isTruthy(ext), session.db);
    return res ? jsToPoint(res.point) : NIL;
  });

  // Additional Visual LISP ActiveX utilities & LDATA
  def('VLAX-2D-POINT', (args) => {
    const pt = args.length === 1 ? pointToJs(args[0]) : [numVal(args[0]), numVal(args[1])];
    return makeVariant(8197, makeSafearray(5, [2], [pt[0], pt[1]]));
  });
  def('VLAX-TMATRIX', ([matLisp]) => {
    const rows = listToArray(matLisp).map(r => listToArray(r).map(x => numVal(x)));
    const flat = [];
    for (const r of rows) flat.push(...r);
    return makeVariant(8197, makeSafearray(5, [4, 4], flat));
  });
  def('VLAX-LIST->SAFEARRAY', ([lst, vtype]) => {
    const items = isNil(lst) ? [] : listToArray(lst);
    const vt = vtype ? intVal(vtype) : 5;
    const data = vt === 5 || vt === 3 || vt === 2 ? items.map(x => numVal(x)) : items;
    return makeSafearray(vt, [data.length], data);
  });
  def('VLAX-VARIANT-CHANGE-TYPE', ([v, targetType]) => {
    if (!v || v.tag !== 'VARIANT') return makeVariant(intVal(targetType), v);
    return makeVariant(intVal(targetType), v.value);
  });
  def('VLAX-WRITE-ENABLED-P', ([obj]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT') return NIL;
    if (obj.kind === 'ENTITY') {
      const e = session.db.getEntityById(obj.ref);
      return (e && !e.deleted && !session.db.isLayerLocked(getDxfValue(e.dxf, 8))) ? T_SYM : NIL;
    }
    return T_SYM;
  });
  def('VLAX-READ-ENABLED-P', ([obj]) => (obj && obj.tag === 'VLA-OBJECT') ? T_SYM : NIL);
  def('VLAX-OBJECT-RELEASED-P', ([obj]) => (!obj || obj.tag !== 'VLA-OBJECT' || obj.released) ? T_SYM : NIL);
  def('VLAX-DUMP-OBJECT', ([obj, showMethods]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT') return NIL;
    session.print(`\n; VLA-OBJECT ${obj.kind} (ref=${obj.ref})\n`);
    if (obj.kind === 'ENTITY') {
      const e = session.db.getEntityById(obj.ref);
      if (e) session.print(`;   ObjectName = "${getEntityObjectName(e)}", Layer = "${getDxfValue(e.dxf, 8) || '0'}", Handle = "${e.handle}"\n`);
    }
    if (isTruthy(showMethods)) session.print(';   Methods: Copy, Delete, Move, Rotate, ScaleEntity, Mirror, TransformBy, Offset, Explode, GetBoundingBox, IntersectWith\n');
    return T_SYM;
  });

  // vlax-ldata-* persistent dictionary/entity LISP data
  const ldataKey = (dict) => {
    if (dict.tag === 'STR') return 'DICT:' + dict.value.toUpperCase();
    if (dict.tag === 'ENAME') return 'ENT:' + dict.id;
    if (dict.tag === 'VLA-OBJECT') return 'ENT:' + dict.ref;
    return 'DICT:DEFAULT';
  };
  def('VLAX-LDATA-PUT', ([dict, key, data]) => {
    const dk = ldataKey(dict);
    if (!session.ldataStore.has(dk)) session.ldataStore.set(dk, new Map());
    const k = strVal(key).toUpperCase();
    session.ldataStore.get(dk).set(k, { key: strVal(key), data: data ?? NIL });
    return data ?? NIL;
  });
  def('VLAX-LDATA-GET', ([dict, key, defVal]) => {
    const bucket = session.ldataStore.get(ldataKey(dict));
    if (!bucket) return defVal ?? NIL;
    const rec = bucket.get(strVal(key).toUpperCase());
    return rec ? rec.data : (defVal ?? NIL);
  });
  def('VLAX-LDATA-LIST', ([dict]) => {
    const bucket = session.ldataStore.get(ldataKey(dict));
    if (!bucket || bucket.size === 0) return NIL;
    return arrayToList([...bucket.values()].map(r => cons(makeStr(r.key), r.data)));
  });
  def('VLAX-LDATA-DELETE', ([dict, key]) => {
    const bucket = session.ldataStore.get(ldataKey(dict));
    if (!bucket) return NIL;
    return bucket.delete(strVal(key).toUpperCase()) ? T_SYM : NIL;
  });
  def('VLAX-LDATA-TEST', ([data]) => data !== undefined ? T_SYM : NIL);
}

/**
 * Dynamic fallback resolver for any VLA-GET-*, VLA-PUT-*, VLA-* call.
 * Called by evaluator when a symbol starts with VLA-.
 */
export function resolveVlaDynamicSubr(session, upperName) {
  if (upperName.startsWith('VLA-GET-')) {
    const prop = upperName.slice(8);
    return {
      tag: 'SUBR', name: upperName, special: false,
      fn: ([obj]) => vlaGetProperty(session, obj, prop, false)
    };
  }
  if (upperName.startsWith('VLA-PUT-')) {
    const prop = upperName.slice(8);
    return {
      tag: 'SUBR', name: upperName, special: false,
      fn: ([obj, val]) => vlaPutProperty(session, obj, prop, val)
    };
  }
  if (upperName.startsWith('VLA-')) {
    const method = upperName.slice(4);
    return {
      tag: 'SUBR', name: upperName, special: false,
      fn: ([obj, ...rest]) => vlaInvokeMethod(session, obj, method, rest, false)
    };
  }
  return null;
}
