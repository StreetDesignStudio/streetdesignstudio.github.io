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
  getDxfValue, curveStartParam, curveEndParam, curveIsClosed, curvePointAtParam, curveFirstDeriv,
  curveDistAtParam, curveParamAtDist, curveClosestPointTo, curveClosestPointToProjection, curveParamAtPoint, curveArea, curveAreaCentroid,
  intersectEntities, entityBoundingBox, extractLwPolyVerts, bulgeArcInfo, vSub, vAdd, vScale, vNorm, dist3,
  normAngle, ucsToWcs, wcsToUcs, ocsToWcs, wcsToOcs,
  entityToPolygonRing, computeRegionPropsFromRings, computeRegionBoolean2D
} from './geometry.mjs';
import { DrawingDatabase, cloneDxfPairs } from './database.mjs';
import { exportDxf, importDxf } from './dxf.mjs';
import { importDrawing, exportDwg } from './dwg-codec.mjs';
import { cloneEvalGraph, buildDynamicPropsForBlock, evaluateDynamicBlockLocal } from './dynamic-blocks.mjs';
import { adodbGetProperty, adodbPutProperty, adodbInvokeMethod, AdodbStream } from './adodb.mjs';
import { attachOrLoadXrefBlock, reloadXrefs, unloadXrefs, detachXrefs, bindXrefs } from './xref.mjs';
import { compileFilter, entityInBox, entityInPolygon, entityHitByFence, entityNearPoint } from './selection.mjs';
import { fireObjectReactors } from './reactors.mjs';

export const ACTIVEX_CONSTANTS = {
  ':VLAX-TRUE': VLAX_TRUE,
  ':VLAX-FALSE': VLAX_FALSE,
  ':VLAX-NULL': VLAX_NULL,
  'VLAX-VBEMPTY': makeInt(0),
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
  'VLAX-VBARRAY': makeInt(8192),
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
  'ACCOLORMETHODBYLAYER': makeInt(192),
  'ACCOLORMETHODBYBLOCK': makeInt(193),
  'ACCOLORMETHODBYRGB': makeInt(194),
  'ACFIT': makeInt(0),
  'ACCONTROLVERTICES': makeInt(1),
  'ACCOLORMETHODBYACI': makeInt(195),
  'ACLNWTBYLAYER': makeInt(-1),
  'ACLNWTBYBLOCK': makeInt(-2),
  'ACLNWTBYLWDEFAULT': makeInt(-3),
  'ACLSNONE': makeInt(0),
  'ACLSON': makeInt(1),
  'ACLSFROZEN': makeInt(2),
  'ACLSLOCKED': makeInt(4),
  'ACLSPLOT': makeInt(8),
  'ACLSNEWVIEWPORT': makeInt(16),
  'ACLSCOLOR': makeInt(32),
  'ACLSLINETYPE': makeInt(64),
  'ACLSLINEWEIGHT': makeInt(128),
  'ACLSPLOTSTYLE': makeInt(256),
  'ACLSALL': makeInt(65535),
  'ACALLVIEWPORTS': makeInt(1),
  'ACACTIVEVIEWPORT': makeInt(0),
  'ACVIEWPORT2HORIZONTAL': makeInt(0),
  'ACVIEWPORT2VERTICAL': makeInt(1),
  'ACVIEWPORT3LEFT': makeInt(2),
  'ACVIEWPORT3RIGHT': makeInt(3),
  'ACVIEWPORT3HORIZONTAL': makeInt(4),
  'ACVIEWPORT3VERTICAL': makeInt(5),
  'ACVIEWPORT3ABOVE': makeInt(6),
  'ACVIEWPORT3BELOW': makeInt(7),
  'ACVIEWPORT4': makeInt(8),
  'ACATTACHMENTPOINTTOPLEFT': makeInt(1),
  'ACATTACHMENTPOINTTOPCENTER': makeInt(2),
  'ACATTACHMENTPOINTTOPRIGHT': makeInt(3),
  'ACATTACHMENTPOINTMIDDLELEFT': makeInt(4),
  'ACATTACHMENTPOINTMIDDLECENTER': makeInt(5),
  'ACATTACHMENTPOINTMIDDLERIGHT': makeInt(6),
  'ACATTACHMENTPOINTBOTTOMLEFT': makeInt(7),
  'ACATTACHMENTPOINTBOTTOMCENTER': makeInt(8),
  'ACATTACHMENTPOINTBOTTOMRIGHT': makeInt(9),
  'ACALIGNMENTLEFT': makeInt(0),
  'ACALIGNMENTCENTER': makeInt(1),
  'ACALIGNMENTRIGHT': makeInt(2),
  'ACALIGNMENTALIGNED': makeInt(3),
  'ACALIGNMENTMIDDLE': makeInt(4),
  'ACALIGNMENTFIT': makeInt(5),
  'ACALIGNMENTTOPLEFT': makeInt(6),
  'ACALIGNMENTTOPCENTER': makeInt(7),
  'ACALIGNMENTTOPRIGHT': makeInt(8),
  'ACALIGNMENTMIDDLELEFT': makeInt(9),
  'ACALIGNMENTMIDDLECENTER': makeInt(10),
  'ACALIGNMENTMIDDLERIGHT': makeInt(11),
  'ACALIGNMENTBOTTOMLEFT': makeInt(12),
  'ACALIGNMENTBOTTOMCENTER': makeInt(13),
  'ACALIGNMENTBOTTOMRIGHT': makeInt(14),
  'ACLEFTALIGNMENT': makeInt(0),
  'ACCENTERALIGNMENT': makeInt(1),
  'ACRIGHTALIGNMENT': makeInt(2),
  'ACTOPLEFT': makeInt(1),
  'ACTOPCENTER': makeInt(2),
  'ACTOPRIGHT': makeInt(3),
  'ACMIDDLELEFT': makeInt(4),
  'ACMIDDLECENTER': makeInt(5),
  'ACMIDDLERIGHT': makeInt(6),
  'ACBOTTOMLEFT': makeInt(7),
  'ACBOTTOMCENTER': makeInt(8),
  'ACBOTTOMRIGHT': makeInt(9),
  'ACUNKNOWNROW': makeInt(0),
  'ACDATAROW': makeInt(1),
  'ACTITLEROW': makeInt(2),
  'ACHEADERROW': makeInt(4),
  'ACTABLETOPTOBOTTOM': makeInt(0),
  'ACTABLEBOTTOMTOTOP': makeInt(1),
  'ACGRIDLINEALL': makeInt(63),
  'ACCELLMARGINTOP': makeInt(1),
  'ACCELLMARGINLEFT': makeInt(2),
  'ACCELLMARGINBOTTOM': makeInt(4),
  'ACCELLMARGINRIGHT': makeInt(8),
  'ACCELLMARGINHORZSPACING': makeInt(16),
  'ACCELLMARGINVERTSPACING': makeInt(32),
  'ACLINESPACINGSTYLEATLEAST': makeInt(1),
  'ACLINESPACINGSTYLEEXACTLY': makeInt(2),
  'ACLEFTTORIGHT': makeInt(1),
  'ACRIGHTTOLEFT': makeInt(2),
  'ACTOPTOBOTTOM': makeInt(3),
  'ACBOTTOMTOTOP': makeInt(4),
  'ACBYSTYLE': makeInt(5),
  'ACSELECTIONSETWINDOW': makeInt(0),
  'ACSELECTIONSETCROSSING': makeInt(1),
  'ACSELECTIONSETFENCE': makeInt(2),
  'ACSELECTIONSETPREVIOUS': makeInt(3),
  'ACSELECTIONSETLAST': makeInt(4),
  'ACSELECTIONSETALL': makeInt(5),
  'ACSELECTIONSETWINDOWPOLYGON': makeInt(6),
  'ACSELECTIONSETCROSSINGPOLYGON': makeInt(7),
  'ACINVISIBLELEADER': makeInt(0),
  'ACSTRAIGHTLEADER': makeInt(1),
  'ACSPLINELEADER': makeInt(2),
  'ACATTACHMENTHORIZONTAL': makeInt(0),
  'ACATTACHMENTVERTICAL': makeInt(1),
  'ACINSERTANGLE': makeInt(0),
  'ACHORIZONTALANGLE': makeInt(1),
  'ACALWAYSRIGHTREADINGANGLE': makeInt(2),
  'ACHATCHPATTERNTYPEPREDEFINED': makeInt(1),
  'ACATTRIBUTEMODENORMAL': makeInt(0),
  'ACATTRIBUTEMODEINVISIBLE': makeInt(1),
  'ACATTRIBUTEMODECONSTANT': makeInt(2),
  'AC0DEGREES': makeInt(0),
  'AC90DEGREES': makeInt(1),
  'AC180DEGREES': makeInt(2),
  'AC270DEGREES': makeInt(3),
  'ACATTRIBUTEMODEVERIFY': makeInt(4),
  'ACATTRIBUTEMODEPRESET': makeInt(8),
  'ACATTRIBUTEMODELOCKPOSITION': makeInt(16),
  'ACATTRIBUTEMODEMULTIPLELINE': makeInt(32),
  'ACHATCHPATTERNTYPEUSERDEFINED': makeInt(0),
  'ACHATCHPATTERNTYPECUSTOMDEFINED': makeInt(2),
  'ACHATCHOBJECT': makeInt(0),
  'ACGRADIENTOBJECT': makeInt(1),
  'ACMODELSPACE': makeInt(1),
  'ACPAPERSPACE': makeInt(0),
  'ACMTEXTCONTENT': makeInt(2),
  'ACBLOCKCONTENT': makeInt(1),
  'ACNONECONTENT': makeInt(0),
  'ACNORM': makeInt(0),
  // AcBooleanType constants (Autodesk ActiveX Reference)
  'ACUNION': makeInt(0),
  'ACINTERSECT': makeInt(1),
  'ACINTERSECTION': makeInt(1),
  'ACSUBTRACT': makeInt(2),
  'ACSUBTRACTION': makeInt(2),
  // AcCoordinateSystem constants (Autodesk ActiveX Reference)
  'ACWORLD': makeInt(0),
  'ACUCS': makeInt(1),
  'ACDISPLAYDCS': makeInt(2),
  'ACPAPERSPACEDCS': makeInt(3),
  'ACOCS': makeInt(4),
  // AcPlotPaperUnits constants (Autodesk ActiveX Reference)
  'ACINCHES': makeInt(0),
  'ACMILLIMETERS': makeInt(1),
  'ACPIXELS': makeInt(2),
  // AcPlotType constants (Autodesk ActiveX Reference)
  'ACDISPLAY': makeInt(0),
  'ACEXTENTS': makeInt(1),
  'ACLIMITS': makeInt(2),
  'ACVIEW': makeInt(3),
  'ACWINDOW': makeInt(4),
  'ACLAYOUT': makeInt(5),
  // AcPlotScale constants (Autodesk ActiveX Reference)
  'ACSCALETOFIT': makeInt(0),
  'AC1_128IN_1FT': makeInt(1),
  'AC1_64IN_1FT': makeInt(2),
  'AC1_32IN_1FT': makeInt(3),
  'AC1_16IN_1FT': makeInt(4),
  'AC3_32IN_1FT': makeInt(5),
  'AC1_8IN_1FT': makeInt(6),
  'AC3_16IN_1FT': makeInt(7),
  'AC1_4IN_1FT': makeInt(8),
  'AC3_8IN_1FT': makeInt(9),
  'AC1_2IN_1FT': makeInt(10),
  'AC3_4IN_1FT': makeInt(11),
  'AC1IN_1FT': makeInt(12),
  'AC3IN_1FT': makeInt(13),
  'AC6IN_1FT': makeInt(14),
  'AC1FT_1FT': makeInt(15),
  'AC1_1': makeInt(16),
  'AC1_2': makeInt(17),
  'AC1_4': makeInt(18),
  'AC1_8': makeInt(19),
  'AC1_10': makeInt(20),
  'AC1_16': makeInt(21),
  'AC1_20': makeInt(22),
  'AC1_30': makeInt(23),
  'AC1_40': makeInt(24),
  'AC1_50': makeInt(25),
  'AC1_100': makeInt(26),
  'AC2_1': makeInt(27),
  'AC4_1': makeInt(28),
  'AC8_1': makeInt(29),
  'AC10_1': makeInt(30),
  'AC100_1': makeInt(31),
  // AcViewportScale constants (Autodesk ActiveX Reference)
  'ACVPSCALETOFIT': makeInt(0),
  'ACVPCUSTOMSCALE': makeInt(1),
  'ACVP1_1': makeInt(2),
  'ACVP1_2': makeInt(3),
  'ACVP1_4': makeInt(4),
  'ACVP1_5': makeInt(5),
  'ACVP1_8': makeInt(6),
  'ACVP1_10': makeInt(7),
  'ACVP1_16': makeInt(8),
  'ACVP1_20': makeInt(9),
  'ACVP1_30': makeInt(10),
  'ACVP1_40': makeInt(11),
  'ACVP1_50': makeInt(12),
  'ACVP1_100': makeInt(13),
  'ACVP2_1': makeInt(14),
  'ACVP4_1': makeInt(15),
  'ACVP8_1': makeInt(16),
  'ACVP10_1': makeInt(17),
  'ACVP100_1': makeInt(18),
  // AcZoomScaleType constants (Autodesk ActiveX Reference)
  'ACZOOMSCALEDABSOLUTE': makeInt(0),
  'ACZOOMSCALEDRELATIVE': makeInt(1),
  'ACZOOMSCALEDRELATIVEPSPACE': makeInt(2),
  // AcCellType & AcCellState constants (Autodesk ActiveX Reference)
  'ACUNKNOWNCELL': makeInt(0),
  'ACTEXTCELL': makeInt(1),
  'ACBLOCKCELL': makeInt(2),
  'ACCELLSTATENONE': makeInt(0),
  'ACCELLSTATECONTENTLOCKED': makeInt(1),
  'ACCELLSTATECONTENTREADONLY': makeInt(2),
  'ACCELLSTATEFORMATLOCKED': makeInt(4),
  'ACCELLSTATEFORMATREADONLY': makeInt(8),
  'ACCELLSTATELINKED': makeInt(16),
  'ACCELLSTATECONTENTMODIFIED': makeInt(32),
  'ACCELLSTATEFORMATMODIFIED': makeInt(64),
  // AcGridLineType constants (Autodesk ActiveX Reference)
  'ACHORZTOP': makeInt(1),
  'ACHORZINSIDE': makeInt(2),
  'ACHORZBOTTOM': makeInt(4),
  'ACVERTLEFT': makeInt(8),
  'ACVERTINSIDE': makeInt(16),
  'ACVERTRIGHT': makeInt(32),
  // AcLeaderType, AcMenuFileType, AcWindowState constants (Autodesk ActiveX Reference)
  'ACLINENOARROW': makeInt(0),
  'ACSPLINENOARROW': makeInt(1),
  'ACLINEWITHARROW': makeInt(2),
  'ACSPLINEWITHARROW': makeInt(3),
  'ACMENUFILECOMPILED': makeInt(0),
  'ACMENUFILESOURCE': makeInt(1),
  'ACMIN': makeInt(1),
  'ACMAX': makeInt(2),
  // AcSaveAsType constants (Autodesk ActiveX Reference)
  'ACR12_DXF': makeInt(1),
  'AC2000_DWG': makeInt(12),
  'AC2000_DXF': makeInt(13),
  'AC2000_TEMPLATE': makeInt(14),
  'AC2004_DWG': makeInt(24),
  'AC2004_DXF': makeInt(25),
  'AC2004_TEMPLATE': makeInt(26),
  'AC2007_DWG': makeInt(36),
  'AC2007_DXF': makeInt(37),
  'AC2007_TEMPLATE': makeInt(38),
  'AC2010_DWG': makeInt(48),
  'AC2010_DXF': makeInt(49),
  'AC2010_TEMPLATE': makeInt(50),
  'AC2013_DWG': makeInt(60),
  'AC2013_DXF': makeInt(61),
  'AC2013_TEMPLATE': makeInt(62),
  'AC2018_DWG': makeInt(64),
  'AC2018_DXF': makeInt(65),
  'AC2018_TEMPLATE': makeInt(66),
  // AcLineWeight constants (Autodesk ActiveX Reference; ByLayer/ByBlock/ByLwDefault declared above)
  'ACLNWT000': makeInt(0),
  'ACLNWT005': makeInt(5),
  'ACLNWT009': makeInt(9),
  'ACLNWT013': makeInt(13),
  'ACLNWT015': makeInt(15),
  'ACLNWT018': makeInt(18),
  'ACLNWT020': makeInt(20),
  'ACLNWT025': makeInt(25),
  'ACLNWT030': makeInt(30),
  'ACLNWT035': makeInt(35),
  'ACLNWT040': makeInt(40),
  'ACLNWT050': makeInt(50),
  'ACLNWT053': makeInt(53),
  'ACLNWT060': makeInt(60),
  'ACLNWT070': makeInt(70),
  'ACLNWT080': makeInt(80),
  'ACLNWT090': makeInt(90),
  'ACLNWT100': makeInt(100),
  'ACLNWT106': makeInt(106),
  'ACLNWT120': makeInt(120),
  'ACLNWT140': makeInt(140),
  'ACLNWT158': makeInt(158),
  'ACLNWT200': makeInt(200),
  'ACLNWT211': makeInt(211),
  // AcDimArrowheadType constants (Autodesk ActiveX Reference)
  'ACARROWDEFAULT': makeInt(0),
  'ACARROWDOT': makeInt(1),
  'ACARROWDOTSMALL': makeInt(2),
  'ACARROWDOTBLANK': makeInt(3),
  'ACARROWORIGIN': makeInt(4),
  'ACARROWORIGIN2': makeInt(5),
  'ACARROWOPEN': makeInt(6),
  'ACARROWOPEN90': makeInt(7),
  'ACARROWOPEN30': makeInt(8),
  'ACARROWCLOSED': makeInt(9),
  'ACARROWSMALL': makeInt(10),
  'ACARROWNONE': makeInt(11),
  'ACARROWOBLIQUE': makeInt(12),
  'ACARROWBOXFILLED': makeInt(13),
  'ACARROWBOXBLANK': makeInt(14),
  'ACARROWCLOSEDBLANK': makeInt(15),
  'ACARROWDATUMFILLED': makeInt(16),
  'ACARROWDATUMBLANK': makeInt(17),
  'ACARROWINTEGRAL': makeInt(18),
  'ACARROWARCHTICK': makeInt(19),
  'ACARROWUSERDEFINED': makeInt(20)
};

function comStrVal(v) {
  if (v && v.tag === 'VARIANT') v = v.value;
  if (isNum(v)) return String(v.value);
  return strVal(v);
}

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
      obj.kind === 'LAYOUTS' || obj.kind === 'VIEWS' || obj.kind === 'VIEWPORTS' || obj.kind === 'UCSS' || obj.kind === 'SELECTIONSETS' ||
      obj.kind === 'REGAPPS' || obj.kind === 'MATERIALS' ||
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
export function deepCopyBlockAcrossDbs(srcDb, srcBlk, dstDb, overwrite = true) {
  // Ensure dependent linetypes/styles/layers referenced by block entities exist in dstDb
  const ensureLinetypeFromSrc = (ltName) => {
    if (!ltName || ltName.toUpperCase() === 'BYLAYER' || ltName.toUpperCase() === 'BYBLOCK') return;
    if (dstDb.tables.LTYPE.has(ltName.toUpperCase())) return;
    const slt = srcDb.tables.LTYPE.get(ltName.toUpperCase());
    if (slt) {
      const pat = slt.dxf.filter(([c]) => c === 49).map(([, v]) => Number(v) || 0);
      dstDb.ensureLinetype(slt.name, { description: getDxfValue(slt.dxf, 3) || '', pattern: pat });
    }
  };
  const ensureStyleFromSrc = (stName) => {
    if (!stName || dstDb.tables.STYLE.has(stName.toUpperCase())) return;
    const sst = srcDb.tables.STYLE.get(stName.toUpperCase());
    if (sst) {
      dstDb.ensureStyle(sst.name, {
        font: getDxfValue(sst.dxf, 3) || 'txt.shx',
        height: getDxfValue(sst.dxf, 40) ?? 0.0,
        widthFactor: getDxfValue(sst.dxf, 41) ?? 1.0,
        oblique: getDxfValue(sst.dxf, 50) ?? 0.0
      });
    }
  };
  const ensureLayerFromSrc = (lyrName) => {
    if (!lyrName || dstDb.tables.LAYER.has(lyrName.toUpperCase())) return;
    const sl = srcDb.tables.LAYER.get(lyrName.toUpperCase());
    if (sl) {
      const lt = getDxfValue(sl.dxf, 6) || 'Continuous';
      ensureLinetypeFromSrc(lt);
      dstDb.ensureLayer(sl.name, {
        flags: getDxfValue(sl.dxf, 70) || 0,
        color: getDxfValue(sl.dxf, 62) ?? 7,
        linetype: lt,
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
      ensureLinetypeFromSrc(getDxfValue(be.dxf, 6));
      ensureStyleFromSrc(getDxfValue(be.dxf, 7));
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

function getGroupMemberIds(db, grp) {
  const raw = Array.isArray(grp.groupMembers)
    ? grp.groupMembers
    : grp.dxf.filter(([c]) => c === 340).map(([, v]) => (typeof v === 'number' ? v : (v?.id || 0))).filter(Boolean);
  return raw.filter(id => { const e = db.getEntityById(id); return e && !e.deleted; });
}

function readMTextString(dxf) {
  let out = '';
  for (const [c, v] of dxf) if (c === 3 && typeof v === 'string') out += v;
  const tail = getDxfValue(dxf, 1);
  if (typeof tail === 'string') out += tail;
  return out;
}

function writeMTextString(dxf, str) {
  const s = String(str ?? '');
  for (let i = dxf.length - 1; i >= 0; i--) {
    if (dxf[i][0] === 3 || dxf[i][0] === 1 || dxf[i][0] === 42 || dxf[i][0] === 43) dxf.splice(i, 1);
  }
  let pos = 0;
  while (s.length - pos > 250) {
    dxf.push([3, s.slice(pos, pos + 250)]);
    pos += 250;
  }
  dxf.push([1, s.slice(pos)]);
}

function getMLeaderLines(ent) {
  if (!ent.mlProps) ent.mlProps = {};
  if (!Array.isArray(ent.mlProps.leaderLines)) {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 12) || [p0[0] + 10, p0[1] + 10, p0[2] || 0];
    ent.mlProps.leaderLines = [{
      index: 0,
      leaderIndex: 0,
      vertices: [
        [p0[0], p0[1], p0[2] || 0],
        [p1[0], p1[1], p1[2] || 0]
      ]
    }];
  }
  return ent.mlProps.leaderLines;
}

export function deepCopyEntityAcrossDbs(srcDb, srcEnt, dstDb, { space = 'Model', targetBlk = null, translate = null, forceModelSpace = false } = {}) {
  const ensureDeps = (dxf) => {
    const ltName = getDxfValue(dxf, 6);
    if (ltName && ltName.toUpperCase() !== 'BYLAYER' && ltName.toUpperCase() !== 'BYBLOCK' && !dstDb.tables.LTYPE.has(ltName.toUpperCase())) {
      const slt = srcDb.tables.LTYPE.get(ltName.toUpperCase());
      if (slt) dstDb.ensureLinetype(slt.name, { description: getDxfValue(slt.dxf, 3) || '', pattern: slt.dxf.filter(([c]) => c === 49).map(([, v]) => Number(v) || 0) });
    }
    const stName = getDxfValue(dxf, 7);
    if (stName && !dstDb.tables.STYLE.has(stName.toUpperCase())) {
      const sst = srcDb.tables.STYLE.get(stName.toUpperCase());
      if (sst) dstDb.ensureStyle(sst.name, { font: getDxfValue(sst.dxf, 3) || 'txt.shx', height: getDxfValue(sst.dxf, 40) ?? 0.0, widthFactor: getDxfValue(sst.dxf, 41) ?? 1.0, oblique: getDxfValue(sst.dxf, 50) ?? 0.0 });
    }
    const lyrName = getDxfValue(dxf, 8) || '0';
    if (!dstDb.tables.LAYER.has(lyrName.toUpperCase())) {
      const sl = srcDb.tables.LAYER.get(lyrName.toUpperCase());
      if (sl) {
        const llt = getDxfValue(sl.dxf, 6) || 'Continuous';
        if (llt && !dstDb.tables.LTYPE.has(llt.toUpperCase())) {
          const slt = srcDb.tables.LTYPE.get(llt.toUpperCase());
          if (slt) dstDb.ensureLinetype(slt.name, { description: getDxfValue(slt.dxf, 3) || '', pattern: slt.dxf.filter(([c]) => c === 49).map(([, v]) => Number(v) || 0) });
        }
        dstDb.ensureLayer(sl.name, {
          flags: getDxfValue(sl.dxf, 70) || 0,
          color: getDxfValue(sl.dxf, 62) ?? 7,
          linetype: llt,
          plottable: getDxfValue(sl.dxf, 290) ?? 1,
          lineweight: getDxfValue(sl.dxf, 370) ?? -3
        });
      } else {
        dstDb.ensureLayer(lyrName);
      }
    }
  };

  ensureDeps(srcEnt.dxf);
  if (getDxfValue(srcEnt.dxf, 0) === 'INSERT') {
    const bname = srcEnt.effectiveName || getDxfValue(srcEnt.dxf, 2) || '';
    const srcBlk = srcDb.tables.BLOCK.get(bname.toUpperCase());
    if (srcBlk && !srcBlk.isLayout && (!dstDb.tables.BLOCK.has(srcBlk.name.toUpperCase()) || srcDb !== dstDb)) {
      deepCopyBlockAcrossDbs(srcDb, srcBlk, dstDb, false);
    }
  }

  const newPairs = cloneDxfPairs(srcEnt.dxf);
  if (translate && (translate[0] || translate[1] || translate[2])) {
    dstDb._translateDxfPairs(newPairs, translate[0], translate[1], translate[2] || 0);
  }
  const intoBlockDef = !!(targetBlk && !targetBlk.isLayout);
  if (!intoBlockDef && (forceModelSpace || space)) {
    const destSpace = forceModelSpace ? 'Model' : space;
    setDxfPair(newPairs, 67, destSpace === 'Model' ? 0 : 1);
    setDxfPair(newPairs, 410, destSpace);
  }
  const rec = dstDb.addEntity(newPairs, {
    inBlockDef: intoBlockDef,
    space: intoBlockDef ? 'Model' : space,
    xdata: srcEnt.xdata,
    dynamicProps: srcEnt.dynamicProps ? srcEnt.dynamicProps.map(p => ({ ...p })) : null,
    effectiveName: srcEnt.effectiveName
  });
  if (srcEnt.mlProps) rec.mlProps = JSON.parse(JSON.stringify(srcEnt.mlProps));
  if (srcEnt.dimProps) rec.dimProps = { ...srcEnt.dimProps };
  if (srcEnt.subentities && srcEnt.subentities.length > 0) {
    rec.subentities = [];
    for (const sid of srcEnt.subentities) {
      const sub = srcDb.getEntityById(sid);
      if (!sub || sub.deleted) continue;
      ensureDeps(sub.dxf);
      const sp = cloneDxfPairs(sub.dxf);
      if (translate && (translate[0] || translate[1] || translate[2])) {
        dstDb._translateDxfPairs(sp, translate[0], translate[1], translate[2] || 0);
      }
      const subCopy = dstDb.addEntity(sp, { parentId: rec.id, space: rec.space, inBlockDef: intoBlockDef, xdata: sub.xdata });
      rec.subentities.push(subCopy.id);
    }
  }
  if (intoBlockDef) targetBlk.entities.push(rec);
  return rec;
}

function assertUnlocked(db, ent, prop) {
  if (!ent || ent.isTableRecord || ent.isDict) return;
  const lyr = getDxfValue(ent.dxf, 8);
  if (db.isLayerLocked(lyr)) {
    throw new LispError(`Automation Error. On locked layer (setting ${prop})`);
  }
}

function wrapDbRecordAsVla(rec, docMeta = { docRef: 0 }) {
  if (!rec) return null;
  if (rec.isDict) return makeVlaObject('DICTIONARY', rec.id, docMeta);
  const tblType = rec.isTableRecord ? (rec.tableType || getDxfValue(rec.dxf, 0)) : null;
  if (tblType === 'LAYER') return makeVlaObject('LAYER', rec.name, docMeta);
  if (tblType === 'BLOCK') return makeVlaObject('BLOCK', rec.name, docMeta);
  if (tblType === 'STYLE') return makeVlaObject('TEXTSTYLE', rec.name, docMeta);
  if (tblType === 'LTYPE') return makeVlaObject('LINETYPE', rec.name, docMeta);
  if (tblType === 'DIMSTYLE') return makeVlaObject('DIMSTYLE', rec.name, docMeta);
  if (tblType === 'UCS') return makeVlaObject('UCS', rec.name, docMeta);
  if (tblType === 'VIEW') return makeVlaObject('VIEW', rec.name, docMeta);
  if (tblType === 'APPID') return makeVlaObject('REGAPP', rec.name, docMeta);
  const et = getDxfValue(rec.dxf, 0);
  if (et === 'LAYOUT') return makeVlaObject('LAYOUT', rec.name || getDxfValue(rec.dxf, 1) || '', docMeta);
  if (et === 'GROUP') return makeVlaObject('GROUP', rec.id, docMeta);
  return makeVlaObject('ENTITY', rec.id, docMeta);
}

function getEntityObjectName(ent) {
  const t = getDxfValue(ent.dxf, 0);
  if (t === 'INSERT' && ((getDxfValue(ent.dxf, 70) || 1) > 1 || (getDxfValue(ent.dxf, 71) || 1) > 1)) {
    return 'AcDbMInsertBlock';
  }
  if (t === 'POLYLINE') {
    const f70 = getDxfValue(ent.dxf, 70) || 0;
    if (f70 & 64) return 'AcDbPolyFaceMesh';
    if (f70 & 16) return 'AcDbPolygonMesh';
    if (f70 & 8) return 'AcDb3dPolyline';
    return 'AcDb2dPolyline';
  }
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
    ARC_DIMENSION: 'AcDbArcDimension',
    HATCH: 'AcDbHatch',
    VIEWPORT: 'AcDbViewport',
    ELLIPSE: 'AcDbEllipse',
    SPLINE: 'AcDbSpline',
    IMAGE: 'AcDbRasterImage',
    WIPEOUT: 'AcDbWipeout',
    RAY: 'AcDbRay',
    XLINE: 'AcDbXline',
    POINT: 'AcDbPoint',
    SOLID: 'AcDbSolid',
    TRACE: 'AcDbTrace',
    '3DFACE': 'AcDbFace',
    REGION: 'AcDbRegion',
    XRECORD: 'AcDbXrecord',
    ACAD_TABLE: 'AcDbTable',
    TABLESTYLE: 'AcDbTableStyle',
    MLEADERSTYLE: 'AcDbMLeaderStyle',
    SORTENTSTABLE: 'AcDbSortentsTable',
    MLINE: 'AcDbMline',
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
// Official AutoCAD ActiveX properties genuinely implemented on at least one class in this emulator.
// When an AutoLISP routine invokes one of these on an incompatible object class (e.g. vla-get-IsXRef on an INSERT,
// vla-get-Transparency on a LAYER, vla-get-MVertexCount on a LINE, or vla-put-Plottable on a LAYOUT),
// real AutoCAD raises COM DISP_E_UNKNOWNNAME (catchable by vl-catch-all-apply), NOT "unimplemented in emulator".
const IMPLEMENTED_VLA_PROPS = new Set([
  'APPLICATION', 'DOCUMENT', 'OBJECTNAME', 'HANDLE', 'OBJECTID', 'OBJECTID32', 'OWNERID', 'OWNERID32', 'HASEXTENSIONDICTIONARY',
  'NAME', 'EFFECTIVENAME', 'ISXREF', 'ISLAYOUT', 'ISDYNAMICBLOCK', 'PATH', 'COMMENTS', 'UNITS', 'BLOCK',
  'LAYER', 'COLOR', 'TRUECOLOR', 'LINETYPE', 'LINETYPESCALE', 'LINEWEIGHT', 'VISIBLE', 'PLOTSTYLENAME',
  'ENTITYTRANSPARENCY', 'MATERIAL', 'HYPERLINKS', 'LAYERON', 'FREEZE', 'LOCK', 'PLOTTABLE', 'DESCRIPTION',
  'USED', 'VIEWPORTDEFAULT', 'TRANSPARENCY', 'CLIPPINGENABLED', 'BRIGHTNESS', 'CONTRAST', 'FADE', 'IMAGEFILE',
  'IMAGEWIDTH', 'IMAGEHEIGHT', 'SHOWROTATION', 'ORIGIN', 'CENTER', 'RADIUS', 'DIAMETER', 'CIRCUMFERENCE',
  'AREA', 'LENGTH', 'PERIMETER', 'CENTROID', 'MOMENTOFINERTIA', 'PRODUCTOFINERTIA', 'PRINCIPALMOMENTS',
  'PRINCIPALDIRECTIONS', 'RADIIOFGYRATION', 'RADIOFGYRATION', 'CLOSED', 'ELEVATION', 'THICKNESS', 'NORMAL',
  'STARTPOINT', 'ENDPOINT', 'DELTA', 'ANGLE', 'STARTANGLE', 'ENDANGLE', 'TOTALANGLE', 'ARCLENGTH',
  'MAJORAXIS', 'MINORAXIS', 'MAJORRADIUS', 'MINORRADIUS', 'RADIUSRATIO', 'STARTPARAMETER', 'ENDPARAMETER',
  'COORDINATE', 'COORDINATES', 'CONTROLPOINTS', 'FITPOINTS', 'DEGREE', 'NUMBEROFCONTROLPOINTS', 'NUMBEROFFITPOINTS',
  'NUMBEROFVERTICES', 'ISRATIONAL', 'ISPERIODIC', 'ISPLANAR', 'MVERTEXCOUNT', 'NVERTEXCOUNT', 'CONSTANTWIDTH',
  'INSERTIONPOINT', 'TEXTALIGNMENTPOINT', 'TEXTSTRING', 'HEIGHT', 'WIDTH', 'ROTATION', 'SCALEFACTOR',
  'OBLIQUEANGLE', 'STYLENAME', 'ALIGNMENT', 'HORIZONTALALIGNMENT', 'VERTICALALIGNMENT', 'ATTACHMENTPOINT',
  'DRAWINGDIRECTION', 'LINESPACINGFACTOR', 'LINESPACINGSTYLE', 'LINESPACINGDISTANCE', 'BACKGROUNDFILL', 'TEXTBACKGROUNDFILL',
  'TEXTGENERATIONFLAG', 'UPSIDEDOWN', 'BACKWARDS', 'BACKWARD', 'TAGSTRING', 'PROMPTSTRING', 'FIELDLENGTH', 'INVISIBLE',
  'CONSTANT', 'PRESET', 'VERIFY', 'LOCKPOSITION', 'MTEXTATTRIBUTE', 'MTEXTATTRIBUTECONTENT', 'MTEXTBOUNDARYWIDTH',
  'XSCALEFACTOR', 'YSCALEFACTOR', 'ZSCALEFACTOR', 'XEFFECTIVESCALEFACTOR', 'YEFFECTIVESCALEFACTOR',
  'ZEFFECTIVESCALEFACTOR', 'HASATTRIBUTES', 'ROWS', 'COLUMNS', 'ROWSPACING', 'COLUMNSPACING',
  'MEASUREMENT', 'TEXTOVERRIDE', 'TEXTPOSITION', 'TEXTROTATION', 'EXTLINE1POINT', 'EXTLINE2POINT',
  'ARROWHEAD1TYPE', 'ARROWHEAD2TYPE', 'ARROWHEADTYPE', 'ARROWHEADSIZE', 'ARROWHEAD1BLOCK', 'ARROWHEAD2BLOCK',
  'ARROWHEADBLOCK', 'ARROWSIZE', 'ARROWSYMBOL', 'TEXTHEIGHT', 'TEXTSTYLE', 'TEXTSTYLENAME', 'TEXTCOLOR',
  'TEXTWIDTH', 'TEXTGAP', 'TEXTPREFIX', 'TEXTSUFFIX', 'TEXTMOVEMENT', 'TEXTINSIDE', 'TEXTINSIDEALIGN',
  'TEXTOUTSIDEALIGN', 'TEXTJUSTIFY', 'TEXTALIGNMENTTYPE', 'TEXTANGLETYPE', 'TEXTATTACHMENTDIRECTION',
  'TEXTBACKGROUNDSCALEFACTOR', 'TEXTBOTTOMATTACHMENTTYPE', 'TEXTFRAMEDISPLAY', 'TEXTLEFTATTACHMENTTYPE',
  'TEXTLINESPACINGFACTOR', 'TEXTRIGHTATTACHMENTTYPE', 'TEXTTOPATTACHMENTTYPE', 'HORIZONTALTEXTPOSITION',
  'VERTICALTEXTPOSITION', 'DIMLINE1SUPPRESS', 'DIMLINE2SUPPRESS', 'DIMENSIONLINECOLOR', 'EXTENSIONLINECOLOR',
  'EXTENSIONLINEEXTEND', 'EXTENSIONLINEOFFSET', 'EXTLINE1SUPPRESS', 'EXTLINE2SUPPRESS', 'EXTLINEFIXEDLEN',
  'EXTLINEFIXEDLENSUPPRESS', 'PRIMARYUNITSPRECISION', 'UNITSFORMAT', 'LINEARSCALEFACTOR', 'DECIMALSEPARATOR',
  'SUPPRESSLEADINGZEROS', 'SUPPRESSTRAILINGZEROS', 'ALTUNITS', 'ALTUNITSPRECISION', 'ALTUNITSSCALE',
  'TOLERANCEDISPLAY', 'TOLERANCEHEIGHTSCALE', 'TOLERANCEJUSTIFICATION', 'TOLERANCELOWERLIMIT', 'TOLERANCEPRECISION',
  'TOLERANCESUPPRESSLEADINGZEROS', 'TOLERANCESUPPRESSTRAILINGZEROS', 'TOLERANCEUPPERLIMIT',
  'LEADERTYPE', 'LEADERCOUNT', 'LEADERLENGTH', 'LEADERLINECOLOR', 'LEADERLINECOUNT', 'LEADERLINETYPE',
  'LEADERLINETYPEID', 'LEADERLINEWEIGHT', 'CONTENTTYPE', 'CONTENTBLOCKNAME', 'DOGLEGLENGTH', 'DOGLEGGED',
  'DRAWLEADERORDERTYPE', 'DRAWMLEADERORDERTYPE', 'ENABLEBLOCKROTATION', 'ENABLEBLOCKSCALE', 'ENABLEBREAK',
  'ENABLEDOGLEG', 'ENABLEFRAMETEXT', 'ENABLELANDING', 'LANDINGGAP', 'MAXLEADERSEGMENTSPOINTS',
  'FIRSTSEGMENTANGLECONSTRAINT', 'SECONDSEGMENTANGLECONSTRAINT', 'BLOCKCOLOR', 'BLOCKCONNECTIONTYPE',
  'BLOCKROTATION', 'BLOCKSCALE', 'BLOCKSCALING', 'ANNOTATION', 'ANNOTATIVE',
  'PATTERNNAME', 'PATTERNTYPE', 'PATTERNSCALE', 'PATTERNANGLE', 'PATTERNDOUBLE', 'PATTERNSPACE',
  'ASSOCIATIVEHATCH', 'HATCHSTYLE', 'HATCHOBJECTTYPE', 'NUMBEROFLOOPS', 'GRADIENTANGLE', 'GRADIENTCENTERED',
  'GRADIENTCOLOR1', 'GRADIENTCOLOR2', 'GRADIENTNAME', 'LINETYPEGENERATION', 'EXPLODABLE', 'ENTITYNAME',
  'CUSTOMSCALE', 'STANDARDSCALE', 'TWISTANGLE', 'DISPLAYLOCKED', 'VIEWPORTON', 'TARGET', 'DIRECTION',
  'DIRECTIONVECTOR', 'SECONDPOINT', 'BASEPOINT', 'CLIPPED', 'GRIDON', 'SNAPON', 'ORTHOON', 'UCSICONON',
  'TABORDER', 'CONFIGNAME', 'CANONICALMEDIANAME', 'STYLESHEET', 'PAPERUNITS', 'PLOTROTATION', 'PLOTTYPE',
  'CENTERPLOT', 'PLOTORIGIN', 'USESTANDARDSCALE', 'PLOTWITHPLOTSTYLES', 'PLOTWITHLINEWEIGHTS', 'PLOTHIDDEN',
  'SHOWPLOTSTYLES', 'SCALELINEWEIGHTS', 'PLOTVIEWPORTBORDERS', 'PLOTVIEWPORTSFIRST', 'PLOTPAPERSPACELAST',
  'PLOTWITHTRANSPARENCY', 'VIEWTOPLOT', 'MODELTYPE', 'MLINESCALE', 'JUSTIFICATION', 'FONTFILE', 'BIGFONTFILE',
  'LASTHEIGHT', 'BOLD', 'ITALIC', 'WINDOWSTATE', 'WINDOWLEFT', 'WINDOWTOP', 'LEFT', 'TOP', 'HWND', 'VERSION',
  'CAPTION', 'COUNT', 'FULLNAME', 'SAVED', 'READONLY', 'ACTIVE', 'ACTIVEDOCUMENT', 'ACTIVEDIMSTYLE',
  'ACTIVELAYER', 'ACTIVELAYOUT', 'ACTIVELINETYPE', 'ACTIVEMATERIAL', 'ACTIVEPVIEWPORT', 'ACTIVESELECTIONSET',
  'ACTIVESPACE', 'ACTIVETEXTSTYLE', 'ACTIVEUCS', 'ACTIVEVIEWPORT', 'BLOCKS', 'LAYERS', 'LAYOUTS', 'LINETYPES',
  'TEXTSTYLES', 'DIMSTYLES', 'VIEWS', 'VIEWPORTS', 'GROUPS', 'DICTIONARIES', 'USERCOORDINATESYSTEMS',
  'DOCUMENTS', 'MODELSPACE', 'PAPERSPACE', 'SELECTIONSETS', 'PICKFIRSTSELECTIONSET', 'PLOTCONFIGURATIONS',
  'MATERIALS', 'REGISTEREDAPPLICATIONS', 'MENUGROUPS', 'MENUBAR', 'MENUS', 'TOOLBARS', 'PREFERENCES',
  'SUMMARYINFO', 'UTILITY', 'PLOT', 'DATABASE', 'LIMITS', 'MSPACE', 'ELEVATIONMODELSPACE', 'ELEVATIONPAPERSPACE',
  'LOWERLEFTCORNER', 'UPPERRIGHTCORNER', 'UNDORECORDING', 'NUMCUSTOMINFO', 'NUMBEROFCOPIES', 'QUIETERRORMODE',
  'BATCHPLOTPROGRESS', 'INSUNITS', 'INSUNITSFACTOR', 'SELECTABLE', 'PROPERTYNAME', 'VALUE', 'ALLOWEDVALUES',
  'UNITSTYPE', 'DYNAMICBLOCKREFERENCEPROPERTIES', 'VISIBILITYEDGE1', 'VISIBILITYEDGE2', 'VISIBILITYEDGE3',
  'VISIBILITYEDGE4', 'IMAGEVISIBILITY', 'STARTTANGENT', 'ENDTANGENT', 'FITTOLERANCE', 'KNOTS', 'WEIGHTS',
  'SPLINEMETHOD', 'XVECTOR', 'YVECTOR', 'COLORINDEX', 'COLORMETHOD', 'COLORNAME', 'BOOKNAME', 'ENTITYCOLOR',
  'RED', 'GREEN', 'BLUE', 'URL', 'URLDESCRIPTION', 'URLNAMEDLOCATION', 'ALLOWMANUALHEIGHTS', 'ALLOWMANUALPOSITIONS',
  'BREAKFLOWDIRECTION', 'BREAKSIZE', 'BREAKSPACING', 'TABLEBREAKFLOWDIRECTION', 'TABLEBREAKHEIGHT',
  'TABLEBREAKSPACING', 'FLOWDIRECTION', 'HEADERSUPPRESSED', 'TITLESUPPRESSED', 'HORZCELLMARGIN', 'VERTCELLMARGIN',
  'REGENERATETABLESUPPRESSED', 'REPEATBOTTOMLABELS', 'REPEATTOPLABELS', 'ROWHEIGHT', 'COLUMNWIDTH', 'ALIGNSPACE',
  'BITFLAGS', 'DOCKSTATUS', 'ENABLE', 'FLOATINGROWS', 'HELPSTRING', 'INDEX', 'LABEL', 'MACRO', 'MENUFILENAME',
  'NAMENOMNEMONIC', 'CAPTIONNOMNEMONIC', 'ONMENUBAR', 'SHORTCUTMENU', 'SUBMENU', 'TYPE', 'CHECK', 'CHECKED',
  'LAYERSTATEMANAGER', 'GEODATAOBJECT', 'PARENTWINDOW', 'CLIPBOARDDATA', 'GUID', 'GLOBAL', 'IGNORECASE',
  'MULTILINE', 'PATTERN', 'FIRSTINDEX', 'SUBMATCHES', 'ATENDOFLINE', 'ATENDOFSTREAM', 'LINE', 'COLUMN',
  'ATTRIBUTES', 'AVAILABLESPACE', 'DATECREATED', 'DATELASTACCESSED', 'DATELASTMODIFIED', 'DRIVE', 'DRIVELETTER',
  'DRIVETYPE', 'FILES', 'FILESYSTEM', 'FREESPACE', 'ISREADY', 'ISROOTFOLDER', 'PARENTFOLDER', 'ROOTFOLDER',
  'SERIALNUMBER', 'SHARENAME', 'SHORTNAME', 'SHORTPATH', 'SIZE', 'SUBFOLDERS', 'TOTALSIZE', 'VOLUMENAME',
  'COMPAREMODE', 'ITEM', 'MASK', 'MODE', 'BACKGROUNDCOLOR',
  'DISPLAY', 'PROFILES', 'DRAFTING', 'OPENSAVE', 'OUTPUT', 'SELECTION', 'SYSTEM', 'USER', 'FILES',
  'ACTIVEPROFILE', 'SUPPORTPATH', 'MODELCROSSHAIRCOLOR', 'LAYOUTCROSSHAIRCOLOR',
  'GRAPHICSWINMODELBACKGRNDCOLOR', 'GRAPHICSWINLAYOUTBACKGRNDCOLOR', 'TEXTWINBACKGRNDCOLOR', 'TEXTWINTEXTCOLOR',
  'AUTOSNAPMARKERCOLOR', 'AUTOTRACKINGVECCOLOR', 'AUTOSNAPMARKERSIZE', 'PRINTERSTYLESHEETPATH',
  'PRINTERCONFIGPATH', 'PRINTERDESCPATH', 'TEMPLATEDWGPATH', 'TOOLPALETTEPATH', 'DEFAULTOUTPUTDEVICE',
  'SAVEASTYPE', 'LAYOUTDISPLAYPAPER', 'LAYOUTDISPLAYMARGINS', 'LAYOUTSHOWPLOTSETUP',
  'LAYOUTCREATEVIEWPORT', 'DISPLAYLAYOUTTABS'
]);

const isVlaClassMismatch = (err) => (
  err instanceof UnsupportedError && /^VLA-(?!SENDCOMMAND\b)/i.test(String(err.feature || ''))
);

const parseObjId = (v) => {
  const raw = v?.tag === 'VARIANT' ? v.value : v;
  if (raw?.tag === 'STR') {
    const s = raw.value.trim();
    if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
    const n = Number(s);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return Math.trunc(numVal(raw));
};

export function vlaGetProperty(session, obj, propName, rawMode = false, extraArgs = []) {
  try {
    return vlaGetPropertyImpl(session, obj, propName, rawMode, extraArgs);
  } catch (err) {
    if (isVlaClassMismatch(err) && IMPLEMENTED_VLA_PROPS.has(String(propName).toUpperCase())) {
      throw new LispError(`ActiveX Server returned the error: unknown name: ${propName}`);
    }
    throw err;
  }
}

function vlaGetPropertyImpl(session, obj, propName, rawMode = false, extraArgs = []) {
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

  // AcadObject ExtensionDictionary on any symbol table collection or table record (e.g. Layers.GetExtensionDictionary for ACAD_LAYERFILTERS)
  const EXT_DICT_KINDS = new Set(['DOCUMENT', 'DBX_DOC', 'LAYERS', 'BLOCKS', 'LAYOUTS', 'LINETYPES', 'TEXTSTYLES', 'DIMSTYLES', 'VIEWS', 'UCSS', 'GROUPS', 'DICTIONARIES', 'MODELSPACE', 'PAPERSPACE', 'LAYER', 'BLOCK', 'LAYOUT', 'LINETYPE', 'TEXTSTYLE', 'DIMSTYLE', 'GROUP', 'DICTIONARY']);
  if (prop === 'HASEXTENSIONDICTIONARY' && EXT_DICT_KINDS.has(obj.kind)) {
    const extKey = `${obj.kind}:${String(obj.ref).toUpperCase()}`;
    return boolVal(db.tableExtDicts?.has(extKey) && db.dictionaries.has(db.tableExtDicts.get(extKey)));
  }
  // Universal IAcadObject.Document & IAcadObject.Application on all AutoCAD database collections, records, and entities
  const ACAD_OBJ_KINDS = new Set([
    'MODELSPACE', 'PAPERSPACE', 'BLOCKS', 'BLOCK', 'LAYERS', 'LAYER', 'LAYOUTS', 'LAYOUT',
    'VIEWS', 'VIEW', 'UCSS', 'UCS', 'GROUPS', 'GROUP', 'DICTIONARIES', 'DICTIONARY',
    'DIMSTYLES', 'DIMSTYLE', 'TEXTSTYLES', 'TEXTSTYLE', 'LINETYPES', 'LINETYPE',
    'VIEWPORTS', 'VIEWPORT', 'PLOTCONFIGURATIONS', 'PLOTCONFIGURATION',
    'SELECTIONSETS', 'SELECTIONSET', 'REGAPPS', 'REGAPP', 'MATERIALS', 'MATERIAL', 'ENTITY'
  ]);
  if (ACAD_OBJ_KINDS.has(obj.kind)) {
    if (prop === 'DOCUMENT') {
      const docRef = (obj.kind === 'MODELSPACE' || obj.kind === 'PAPERSPACE')
        ? obj.ref
        : (obj.meta?.docRef ?? session.activeDocIndex ?? 0);
      return typeof docRef === 'string'
        ? makeVlaObject('DBX_DOC', docRef)
        : makeVlaObject('DOCUMENT', docRef);
    }
    if (prop === 'APPLICATION') {
      return makeVlaObject('APPLICATION', 0);
    }
  }

  // Application
  if (obj.kind === 'APPLICATION') {
    if (prop === 'APPLICATION') return obj;
    if (prop === 'OBJECTNAME') return makeStr('AcadApplication');
    if (prop === 'ACTIVEDOCUMENT') return makeVlaObject('DOCUMENT', session.activeDocIndex || 0);
    if (prop === 'DOCUMENTS') return makeVlaObject('DOCUMENTS', 0);
    if (prop === 'MENUGROUPS') return makeVlaObject('MENUGROUPS', 0);
    if (prop === 'MENUBAR') return makeVlaObject('MENUBAR', 0);
    if (prop === 'PREFERENCES') return makeVlaObject('PREFERENCES', 0);
    if (prop === 'VERSION') return makeStr(db.getSysvar('ACADVER'));
    if (prop === 'NAME') return makeStr('AutoCAD');
    if (prop === 'CAPTION') return makeStr('AutoCAD');
    if (prop === 'PATH') return makeStr('C:\\SDS_VFS\\ACAD');
    if (prop === 'FULLNAME') return makeStr('C:\\SDS_VFS\\ACAD\\acad.exe');
    if (prop === 'VISIBLE') return boolVal(session.appVisible !== false);
    if (prop === 'WINDOWSTATE') return makeInt(session.windowState ?? 3);
    if (prop === 'WIDTH') return makeInt(session.appWindow?.width ?? 1440);
    if (prop === 'HEIGHT') return makeInt(session.appWindow?.height ?? 900);
    if (prop === 'WINDOWLEFT') return makeInt(session.appWindow?.left ?? 0);
    if (prop === 'WINDOWTOP') return makeInt(session.appWindow?.top ?? 0);
    if (prop === 'HWND') return makeInt(1000);
    if (prop === 'DOCUMENT') throw new LispError('ActiveX Server returned the error: unknown name: Document');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Application.${prop}`);
  }

  if (obj.kind === 'PREFERENCES') {
    const sections = ['FILES', 'DISPLAY', 'DRAFTING', 'OPENSAVE', 'OUTPUT', 'SELECTION', 'SYSTEM', 'USER', 'PROFILES'];
    if (sections.includes(prop)) return makeVlaObject(`PREF_${prop}`, prop.toLowerCase());
    throw new UnsupportedError(`VLA-GET-${prop}`, `Preferences.${prop}`);
  }

  if (obj.kind.startsWith('PREF_')) {
    const rawSec = obj.kind.slice(5);
    const secKey = Object.keys(session.preferences || {}).find(k => k.toUpperCase() === rawSec) || rawSec.toLowerCase();
    const sec = session.preferences?.[secKey] || {};
    const entry = Object.entries(sec).find(([k]) => k.toUpperCase() === prop);
    if (entry) {
      const v = entry[1];
      if (typeof v === 'boolean') return boolVal(v);
      if (typeof v === 'number') return Number.isInteger(v) ? makeInt(v) : makeReal(v);
      return makeStr(String(v));
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Preferences.${secKey}.${prop}`);
  }

  if (obj.kind === 'TEXTSTYLES') {
    if (prop === 'COUNT') return makeInt(db.tables.STYLE.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbTextStyleTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `TextStyles.${prop}`);
  }
  if (obj.kind === 'TEXTSTYLE') {
    const rec = db.tables.STYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`TextStyle not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'FONTFILE') return makeStr(getDxfValue(rec.dxf, 3) ?? 'txt.shx');
    if (prop === 'BIGFONTFILE') return makeStr(getDxfValue(rec.dxf, 4) ?? '');
    if (prop === 'HEIGHT') return makeReal(getDxfValue(rec.dxf, 40) ?? 0);
    if (prop === 'LASTHEIGHT') return makeReal(rec.lastHeight ?? getDxfValue(rec.dxf, 42) ?? 0.2);
    if (prop === 'WIDTH') return makeReal(getDxfValue(rec.dxf, 41) ?? 1);
    if (prop === 'OBLIQUEANGLE') return makeReal(getDxfValue(rec.dxf, 50) ?? 0);
    if (prop === 'TEXTGENERATIONFLAG') return makeInt(getDxfValue(rec.dxf, 71) ?? 0);
    if (prop === 'BOLD') return boolVal(!!(rec.fontInfo?.bold ?? rec.bold));
    if (prop === 'ITALIC') return boolVal(!!(rec.fontInfo?.italic ?? rec.italic));
    if (prop === 'ANNOTATIVE') return boolVal(!!rec.annotative);
    if (prop === 'HANDLE') return makeStr(rec.handle || '');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(rec.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbTextStyleTableRecord');
    if (prop === 'DOCUMENT') return makeVlaObject('DOCUMENT', obj.meta?.docRef ?? 0);
    if (prop === 'APPLICATION') return makeVlaObject('APPLICATION', 'ACAD');
    throw new UnsupportedError(`VLA-GET-${prop}`, `TextStyle.${prop}`);
  }
  if (obj.kind === 'LINETYPES') {
    if (prop === 'COUNT') return makeInt(db.tables.LTYPE.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbLinetypeTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Linetypes.${prop}`);
  }
  if (obj.kind === 'LINETYPE') {
    const rec = db.tables.LTYPE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`Linetype not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'DESCRIPTION') return makeStr(getDxfValue(rec.dxf, 3) || '');
    if (prop === 'HANDLE') return makeStr(rec.handle || '');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(rec.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbLinetypeTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Linetype.${prop}`);
  }
  if (obj.kind === 'DICTIONARIES') {
    if (prop === 'COUNT') return makeInt(db.dictionaries.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDictionary');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(db.namedObjDictId || 0);
    if (prop === 'HANDLE') return makeStr(db.namedObjDictHandle || 'C');
    if (prop === 'DOCUMENT') return makeVlaObject('DOCUMENT', obj.ref ?? 0);
    if (prop === 'APPLICATION') return makeVlaObject('APPLICATION', 'ACAD');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Dictionaries.${prop}`);
  }
  if (obj.kind === 'REGAPPS') {
    if (prop === 'COUNT') return makeInt(db.tables.APPID.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbRegAppTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `RegisteredApplications.${prop}`);
  }
  if (obj.kind === 'REGAPP') {
    const rec = db.tables.APPID.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`RegisteredApplication not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'HANDLE') return makeStr(rec.handle || '');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(rec.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbRegAppTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `RegisteredApplication.${prop}`);
  }
  if (obj.kind === 'MATERIALS') {
    db.materials ||= new Map([['GLOBAL', { name: 'Global', description: '' }], ['BYLAYER', { name: 'ByLayer', description: '' }], ['BYBLOCK', { name: 'ByBlock', description: '' }]]);
    if (prop === 'COUNT') return makeInt(db.materials.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDictionary');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Materials.${prop}`);
  }
  if (obj.kind === 'MATERIAL') {
    db.materials ||= new Map([['GLOBAL', { name: 'Global', description: '' }], ['BYLAYER', { name: 'ByLayer', description: '' }], ['BYBLOCK', { name: 'ByBlock', description: '' }]]);
    const rec = db.materials.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`Material not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'DESCRIPTION') return makeStr(rec.description || '');
    if (prop === 'OBJECTNAME') return makeStr('AcDbMaterial');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Material.${prop}`);
  }

  if (obj.kind === 'MENUGROUPS') {
    if (prop === 'COUNT') return makeInt(session.menuGroups.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `MenuGroups.${prop}`);
  }
  if (obj.kind === 'MENUGROUP') {
    const rec = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'NAMENOMNEMONIC') return makeStr(rec.name.replace(/&/g, ''));
    if (prop === 'MENUFILENAME') return makeStr(rec.fileName || `${rec.name.toLowerCase()}.cuix`);
    if (prop === 'MENUS') return makeVlaObject('POPUPMENUS', rec.name);
    if (prop === 'TOOLBARS') return makeVlaObject('TOOLBARS', rec.name);
    throw new UnsupportedError(`VLA-GET-${prop}`, `MenuGroup.${prop}`);
  }
  if (obj.kind === 'POPUPMENUS') {
    const mg = session.menuGroups.get(String(obj.ref).toUpperCase());
    const ms = mg?.menus || new Map();
    if (prop === 'COUNT') return makeInt(ms.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `PopupMenus.${prop}`);
  }
  if (obj.kind === 'POPUPMENU') {
    const pm = obj.ref;
    if (prop === 'NAME') return makeStr(pm.name);
    if (prop === 'NAMENOMNEMONIC') return makeStr(pm.name.replace(/&/g, ''));
    if (prop === 'COUNT') return makeInt((pm.items || []).length);
    if (prop === 'ONMENUBAR') return boolVal((session.menuBar || []).includes(pm));
    if (prop === 'SHORTCUTMENU') return boolVal(!!pm.shortcutMenu);
    if (prop === 'TAGSTRING') return makeStr(pm.tagString || pm.name);
    throw new UnsupportedError(`VLA-GET-${prop}`, `PopupMenu.${prop}`);
  }
  if (obj.kind === 'POPUPMENUITEM') {
    const it = obj.ref;
    if (prop === 'LABEL') return makeStr(it.label || '');
    if (prop === 'CAPTION') return makeStr(it.label || '');
    if (prop === 'CAPTIONNOMNEMONIC') return makeStr((it.label || '').replace(/&/g, ''));
    if (prop === 'MACRO') return makeStr(it.macro || '');
    if (prop === 'HELPSTRING') return makeStr(it.helpString || '');
    if (prop === 'CHECK') return boolVal(!!it.check);
    if (prop === 'ENABLE') return boolVal(it.enable !== false);
    if (prop === 'INDEX') return makeInt(it.index ?? 0);
    if (prop === 'TYPE') return makeInt(it.type ?? 0);
    if (prop === 'SUBMENU') return it.subMenu ? makeVlaObject('POPUPMENU', it.subMenu) : NIL;
    throw new UnsupportedError(`VLA-GET-${prop}`, `PopupMenuItem.${prop}`);
  }
  if (obj.kind === 'TOOLBARS') {
    const mg = session.menuGroups.get(String(obj.ref).toUpperCase());
    const tbs = mg?.toolbars || new Map();
    if (prop === 'COUNT') return makeInt(tbs.size);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Toolbars.${prop}`);
  }
  if (obj.kind === 'TOOLBAR') {
    const tb = obj.ref;
    if (prop === 'NAME') return makeStr(tb.name);
    if (prop === 'VISIBLE') return boolVal(tb.visible !== false);
    if (prop === 'HELPSTRING') return makeStr(tb.helpString || '');
    if (prop === 'COUNT') return makeInt((tb.items || []).length);
    if (prop === 'DOCKSTATUS') return makeInt(tb.dockStatus ?? 0);
    if (prop === 'LEFT') return makeInt(tb.left ?? 0);
    if (prop === 'TOP') return makeInt(tb.top ?? 0);
    if (prop === 'FLOATINGROWS') return makeInt(tb.floatingRows ?? 1);
    if (prop === 'OBJECTNAME') return makeStr('AcadToolbar');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Toolbar.${prop}`);
  }
  if (obj.kind === 'TOOLBARITEM') {
    const it = obj.ref;
    if (prop === 'NAME') return makeStr(it.name || '');
    if (prop === 'LABEL') return makeStr(it.label ?? it.name ?? '');
    if (prop === 'MACRO') return makeStr(it.macro || '');
    if (prop === 'HELPSTRING') return makeStr(it.helpString || '');
    if (prop === 'TYPE') return makeInt(it.type ?? (it.separator ? 1 : 0));
    if (prop === 'INDEX') return makeInt(it.index ?? 0);
    if (prop === 'TAGSTRING') return makeStr(it.tagString || '');
    if (prop === 'OBJECTNAME') return makeStr('AcadToolbarItem');
    throw new UnsupportedError(`VLA-GET-${prop}`, `ToolbarItem.${prop}`);
  }
  if (obj.kind === 'PLOTCONFIGURATIONS') {
    if (prop === 'COUNT') return makeInt(db.plotConfigurations ? db.plotConfigurations.size : 0);
    throw new UnsupportedError(`VLA-GET-${prop}`, `PlotConfigurations.${prop}`);
  }
  if (obj.kind === 'PLOTCONFIGURATION') {
    const pc = db.plotConfigurations?.get(String(obj.ref).toUpperCase());
    if (!pc) throw new LispError(`PlotConfiguration not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(pc.name);
    if (prop === 'CONFIGNAME') return makeStr(pc.configName || 'DWG To PDF.pc3');
    if (prop === 'CANONICALMEDIANAME') return makeStr(pc.canonicalMediaName || 'ANSI_D_(22.00_x_34.00_Inches)');
    if (prop === 'STYLESHEET') return makeStr(pc.styleSheet || 'acad.ctb');
    if (prop === 'PLOTTYPE') return makeInt(pc.plotType ?? 5);
    if (prop === 'PAPERUNITS') return makeInt(pc.paperUnits ?? 0);
    if (prop === 'PLOTROTATION') return makeInt(pc.plotRotation ?? 0);
    if (prop === 'CENTERPLOT') return boolVal(pc.centerPlot ?? true);
    if (prop === 'STANDARDSCALE') return makeInt(pc.standardScale ?? 0);
    if (prop === 'USESTANDARDSCALE') return boolVal(pc.useStandardScale ?? true);
    if (prop === 'PLOTWITHPLOTSTYLES') return boolVal(pc.plotWithPlotStyles ?? true);
    if (prop === 'PLOTWITHLINEWEIGHTS') return boolVal(pc.plotWithLineweights ?? true);
    if (prop === 'PLOTHIDDEN') return boolVal(pc.plotHidden ?? false);
    if (prop === 'SHOWPLOTSTYLES') return boolVal(pc.showPlotStyles ?? false);
    if (prop === 'SCALELINEWEIGHTS') return boolVal(pc.scaleLineweights ?? false);
    if (prop === 'PLOTVIEWPORTBORDERS') return boolVal(pc.plotViewportBorders ?? false);
    if (prop === 'PLOTVIEWPORTSFIRST') return boolVal(pc.plotViewportsFirst ?? true);
    if (prop === 'PLOTPAPERSPACELAST') return boolVal(pc.plotPaperSpaceLast ?? true);
    if (prop === 'PLOTWITHTRANSPARENCY') return boolVal(pc.plotWithTransparency ?? false);
    if (prop === 'VIEWTOPLOT') return makeStr(pc.viewToPlot || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `PlotConfiguration.${prop}`);
  }
  if (obj.kind === 'MENUGROUP') {
    const rec = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    if (m === 'SAVE' || m === 'SAVEAS') {
      const outPath = (m === 'SAVEAS' && args[0]) ? strVal(args[0]) : (rec.fileName || `C:\\SDS_VFS\\SUPPORT\\${rec.name.toLowerCase()}.cuix`);
      const fullPath = /[\\/]/.test(outPath) ? outPath : `C:\\SDS_VFS\\SUPPORT\\${outPath}`;
      session.vfs.writeFile(fullPath, `<?xml version="1.0" encoding="utf-8"?><CustomizationSection Name="${rec.name}"/>\n`);
      if (m === 'SAVEAS') rec.fileName = fullPath;
      return NIL;
    }
    if (m === 'UNLOAD') {
      session.menuGroups.delete(rec.name.toUpperCase());
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `MenuGroup.${m}`);
  }

  if (obj.kind === 'MENUBAR') {
    if (prop === 'COUNT') return makeInt((session.menuBar || []).length);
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

  // AutoCAD.AcCmColor (TrueColor COM object)
  if (obj.kind === 'ACCMCOLOR') {
    const c = obj.ref;
    if (prop === 'COLORMETHOD') return makeInt(c.colorMethod);
    if (prop === 'COLORINDEX') return makeInt(c.colorIndex);
    if (prop === 'RED') return makeInt(c.red);
    if (prop === 'GREEN') return makeInt(c.green);
    if (prop === 'BLUE') return makeInt(c.blue);
    if (prop === 'ENTITYCOLOR') {
      const low24 = c.colorMethod === 194
        ? ((c.red & 255) << 16) | ((c.green & 255) << 8) | (c.blue & 255)
        : (c.colorMethod === 195 ? (c.colorIndex & 255) : 0);
      return makeInt(((c.colorMethod & 255) << 24) | low24);
    }
    if (prop === 'COLORNAME') return makeStr(c.colorName || '');
    if (prop === 'BOOKNAME') return makeStr(c.bookName || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `AcCmColor.${prop}`);
  }

  // Sandboxed pure-JS VBScript.RegExp COM object
  if (obj.kind === 'VBS_REGEXP') {
    const rx = obj.ref;
    if (prop === 'PATTERN') return makeStr(rx.pattern || '');
    if (prop === 'GLOBAL') return boolVal(!!rx.global);
    if (prop === 'IGNORECASE') return boolVal(!!rx.ignoreCase);
    if (prop === 'MULTILINE') return boolVal(!!rx.multiline);
    throw new UnsupportedError(`VLA-GET-${prop}`, `RegExp.${prop}`);
  }
  if (obj.kind === 'VBS_MATCHES') {
    if (prop === 'COUNT') return makeInt(obj.ref.length);
    if (prop === 'ITEM') {
      const i = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
      return obj.ref[i] ? makeVlaObject('VBS_MATCH', obj.ref[i]) : NIL;
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `MatchCollection.${prop}`);
  }
  if (obj.kind === 'VBS_MATCH') {
    if (prop === 'VALUE') return makeStr(obj.ref.value);
    if (prop === 'FIRSTINDEX') return makeInt(obj.ref.index);
    if (prop === 'LENGTH') return makeInt(obj.ref.value.length);
    if (prop === 'SUBMATCHES') return makeVlaObject('VBS_SUBMATCHES', obj.ref.groups || []);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Match.${prop}`);
  }
  if (obj.kind === 'VBS_SUBMATCHES') {
    if (prop === 'COUNT') return makeInt(obj.ref.length);
    if (prop === 'ITEM') {
      const i = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
      return makeStr(obj.ref[i] ?? '');
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `SubMatches.${prop}`);
  }

  if (obj.kind === 'SCRIPT_DICT') {
    const d = obj.ref;
    if (prop === 'COUNT') return makeInt(d.map.size);
    if (prop === 'COMPAREMODE') return makeInt(d.compareMode ?? 0);
    if (prop === 'ITEM') {
      const k = extraArgs.length > 0 ? strVal(extraArgs[0]) : '';
      const mk = d.compareMode ? k.toUpperCase() : k;
      return d.map.has(mk) ? d.map.get(mk).val : NIL;
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Scripting.Dictionary.${prop}`);
  }
  if (obj.kind === 'SCRIPTLET_TYPELIB') {
    if (prop === 'GUID') return makeStr(obj.ref.guid);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Scriptlet.TypeLib.${prop}`);
  }
  if (obj.kind === 'HYPERLINKS') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    if (prop === 'COUNT') return makeInt((ent.hyperlinks || []).length);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Hyperlinks.${prop}`);
  }
  if (obj.kind === 'HYPERLINK') {
    const hl = obj.ref;
    if (prop === 'URL') return makeStr(hl.url || '');
    if (prop === 'URLDESCRIPTION') return makeStr(hl.description || '');
    if (prop === 'URLNAMEDLOCATION') return makeStr(hl.urlNamedLocation || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Hyperlink.${prop}`);
  }
  if (obj.kind === 'LAYERSTATEMANAGER') {
    const targetDb = resolveDocByRef(session, obj.ref?.docRef ?? obj.meta?.docRef ?? 0);
    if (prop === 'MASK') {
      const name = extraArgs.length > 0 ? strVal(extraArgs[0]).toUpperCase() : '';
      const st = targetDb.layerStates?.get(name);
      if (!st) throw new LispError(`Layer state not found: ${name}`);
      return makeInt(st.mask ?? 65535);
    }
    if (prop === 'OBJECTNAME') return makeStr('AcadLayerStateManager');
    throw new UnsupportedError(`VLA-GET-${prop}`, `LayerStateManager.${prop}`);
  }

  // Document & ObjectDBX.AxDbDocument
  if (obj.kind === 'DOCUMENT' || obj.kind === 'DBX_DOC') {
    if (prop === 'APPLICATION') return makeVlaObject('APPLICATION', 0);
    if (prop === 'DATABASE') return makeVlaObject(obj.kind, obj.ref);
    if (prop === 'MODELSPACE') return makeVlaObject('MODELSPACE', obj.ref);
    if (prop === 'PAPERSPACE') return makeVlaObject('PAPERSPACE', obj.ref);
    if (prop === 'BLOCKS') return makeVlaObject('BLOCKS', obj.ref);
    if (prop === 'LAYERS') return makeVlaObject('LAYERS', obj.ref);
    if (prop === 'LAYOUTS') return makeVlaObject('LAYOUTS', obj.ref);
    if (prop === 'VIEWS') return makeVlaObject('VIEWS', obj.ref);
    if (prop === 'VIEWPORTS') return makeVlaObject('VIEWPORTS', obj.ref);
    if (prop === 'USERCOORDINATESYSTEMS') return makeVlaObject('UCSS', obj.ref);
    if (prop === 'SELECTIONSETS') return makeVlaObject('SELECTIONSETS', obj.ref);
    if (prop === 'ACTIVESELECTIONSET') return makeVlaObject('SELECTIONSET', '__ACTIVE__', { docRef: obj.ref });
    if (prop === 'PICKFIRSTSELECTIONSET') return makeVlaObject('SELECTIONSET', '__PICKFIRST__', { docRef: obj.ref });
    if (prop === 'PLOT') return makeVlaObject('PLOT', obj.ref);
    if (prop === 'UTILITY') return makeVlaObject('UTILITY', obj.ref);
    if (prop === 'DICTIONARIES') return makeVlaObject('DICTIONARIES', obj.ref);
    if (prop === 'GROUPS') return makeVlaObject('GROUPS', obj.ref);
    if (prop === 'TEXTSTYLES') return makeVlaObject('TEXTSTYLES', obj.ref);
    if (prop === 'LINETYPES') return makeVlaObject('LINETYPES', obj.ref);
    if (prop === 'DIMSTYLES') return makeVlaObject('DIMSTYLES', obj.ref);
    if (prop === 'REGISTEREDAPPLICATIONS') return makeVlaObject('REGAPPS', obj.ref);
    if (prop === 'MATERIALS') return makeVlaObject('MATERIALS', obj.ref);
    if (prop === 'PLOTCONFIGURATIONS') return makeVlaObject('PLOTCONFIGURATIONS', obj.ref);
    if (prop === 'LAYERSTATEMANAGER') return makeVlaObject('LAYERSTATEMANAGER', { docRef: obj.ref }, { docRef: obj.ref });
    if (prop === 'SUMMARYINFO') return makeVlaObject('SUMMARYINFO', obj.ref);
    if (prop === 'GEODATAOBJECT') return VLAX_NULL;
    if (prop === 'HWND') return makeInt(1001);
    if (prop === 'UNDORECORDING') return boolVal((db.getSysvar('UNDOCTL') & 1) !== 0);
    if (prop === 'MSPACE') return boolVal(db.getSysvar('TILEMODE') === 0 && (db.getSysvar('CVPORT') || 1) > 1);
    if (prop === 'ACTIVEDIMSTYLE') {
      const ds = db.getSysvar('DIMSTYLE') || 'Standard';
      const rec = db.ensureDimStyle(ds);
      return makeVlaObject('DIMSTYLE', rec.name, { docRef: obj.ref });
    }
    if (prop === 'ACTIVEUCS') {
      const u = db.getUcs();
      const rec = db.ensureUcsRecord('*ACTIVE', u.org, u.xdir, u.ydir);
      return makeVlaObject('UCS', rec.name, { docRef: obj.ref });
    }
    if (prop === 'NAME') return makeStr(db.getSysvar('DWGNAME'));
    if (prop === 'FULLNAME') return makeStr((db.getSysvar('DWGPREFIX') || '') + (db.getSysvar('DWGNAME') || ''));
    if (prop === 'PATH') return makeStr(db.getSysvar('DWGPREFIX') || '');
    if (prop === 'SAVED') return boolVal(!db.modified);
    if (prop === 'ACTIVE') return boolVal(db === session.db);
    if (prop === 'READONLY') return boolVal(false);
    if (prop === 'ACTIVELAYOUT') {
      const cur = db.getSysvar('CTAB') || 'Model';
      return makeVlaObject('LAYOUT', cur, { docRef: obj.ref });
    }
    if (prop === 'ACTIVELAYER') {
      return makeVlaObject('LAYER', db.getSysvar('CLAYER') || '0', { docRef: obj.ref });
    }
    if (prop === 'ACTIVEMATERIAL') {
      return makeStr(db.activeMaterial || 'ByLayer');
    }
    if (prop === 'ACTIVETEXTSTYLE') {
      return makeVlaObject('TEXTSTYLE', db.getSysvar('TEXTSTYLE') || 'Standard', { docRef: obj.ref });
    }
    if (prop === 'ACTIVELINETYPE') {
      const lt = db.getSysvar('CELTYPE') || 'ByLayer';
      const rec = db.tables.LTYPE.get(lt.toUpperCase()) || db.tables.LTYPE.get('CONTINUOUS');
      return makeVlaObject('LINETYPE', rec ? rec.name : 'Continuous', { docRef: obj.ref });
    }
    if (prop === 'ACTIVEVIEWPORT') {
      if (!db.vports || db.vports.length === 0) {
        db.vports = [{ name: '*Active', center: db.getSysvar('VIEWCTR') || [0, 0, 0], height: db.getSysvar('VIEWSIZE') || 200.0, width: (db.getSysvar('VIEWSIZE') || 200.0) * 1.5, direction: db.getSysvar('VIEWDIR') || [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
      }
      return makeVlaObject('ACTIVEVPORT', db.activeVportIdx || 0, { docRef: obj.ref });
    }
    if (prop === 'ACTIVEPVIEWPORT') {
      const ctab = (db.getSysvar('CTAB') || 'Layout1').toUpperCase();
      const cvport = Number(db.getSysvar('CVPORT')) || 2;
      const vps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && (getDxfValue(e.dxf, 69) || 0) > 1);
      const vp = vps.find(e => e.space.toUpperCase() === ctab && getDxfValue(e.dxf, 69) === cvport)
        || vps.find(e => e.space.toUpperCase() === ctab)
        || vps[0];
      if (vp) return makeVlaObject('ENTITY', vp.id, { docRef: obj.ref });
      return makeVlaObject('ACTIVEVPORT', db.activeVportIdx || 0, { docRef: obj.ref });
    }
    if (prop === 'ACTIVESPACE') {
      return makeInt(db.getSysvar('TILEMODE') === 1 ? 1 : 0);
    }
    if (prop === 'ELEVATIONMODELSPACE') {
      const ev = db.getSysvar('TILEMODE') === 1 ? db.getSysvar('ELEVATION') : (db._elevModel ?? db.getSysvar('ELEVATION'));
      return makeReal(Number(ev ?? 0));
    }
    if (prop === 'ELEVATIONPAPERSPACE') {
      const ev = db.getSysvar('TILEMODE') === 0 ? db.getSysvar('ELEVATION') : (db._elevPaper ?? 0);
      return makeReal(Number(ev ?? 0));
    }
    if (prop === 'LIMITS') {
      const mn = db.getSysvar('LIMMIN') || [0, 0];
      const mx = db.getSysvar('LIMMAX') || [12, 9];
      const vals = [Number(mn[0]) || 0, Number(mn[1]) || 0, Number(mx[0]) || 0, Number(mx[1]) || 0];
      return rawMode ? arrayToList(vals.map(makeReal)) : makeVariant(8197, makeSafearray(5, [4], vals));
    }
    if (prop === 'WINDOWSTATE') {
      return makeInt(session.windowState ?? 3);
    }
    if (prop === 'MENUBAR' || prop === 'OBJECTID' || prop === 'OBJECTID32') {
      throw new LispError(`ActiveX Server returned the error: unknown name: ${prop}`);
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Document.${prop}`);
  }

  // Active Model-Space Viewport (AcadViewport)
  if (obj.kind === 'VIEWPORTS') {
    if (!db.vports || db.vports.length === 0) {
      db.vports = [{ name: '*Active', center: db.getSysvar('VIEWCTR') || [0, 0, 0], height: db.getSysvar('VIEWSIZE') || 200.0, width: (db.getSysvar('VIEWSIZE') || 200.0) * 1.5, direction: db.getSysvar('VIEWDIR') || [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
    }
    if (prop === 'COUNT') return makeInt(db.vports.length);
    if (prop === 'OBJECTNAME') return makeStr('AcDbViewportTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Viewports.${prop}`);
  }
  if (obj.kind === 'ACTIVEVPORT') {
    const vpRec = (db.vports && db.vports[obj.ref]) || null;
    if (prop === 'NAME') return makeStr(vpRec?.name || '*Active');
    if (prop === 'CENTER') return ptVal(vpRec?.center || db.getSysvar('VIEWCTR') || [0, 0, 0]);
    if (prop === 'HEIGHT') return makeReal(vpRec?.height ?? (db.getSysvar('VIEWSIZE') || 200.0));
    if (prop === 'WIDTH') return makeReal(vpRec?.width ?? ((db.getSysvar('VIEWSIZE') || 200.0) * 1.5));
    if (prop === 'GRIDON') return boolVal(!!(db.getSysvar('GRIDMODE') || 0));
    if (prop === 'SNAPON') return boolVal(!!(db.getSysvar('SNAPMODE') || 0));
    if (prop === 'ORTHOON') return boolVal(!!(db.getSysvar('ORTHOMODE') || 0));
    if (prop === 'UCSICONON') return boolVal(vpRec?.ucsIconOn !== undefined ? !!vpRec.ucsIconOn : ((db.getSysvar('UCSICON') ?? 3) & 1) !== 0);
    if (prop === 'DIRECTION') return ptVal(vpRec?.direction || db.getSysvar('VIEWDIR') || [0, 0, 1]);
    if (prop === 'TARGET') return ptVal(vpRec?.target || [0, 0, 0]);
    if (prop === 'LOWERLEFTCORNER') return rawMode ? arrayToList((vpRec?.lowerLeft || [0, 0]).map(makeReal)) : makeVariant(8197, makeSafearray(5, [2], vpRec?.lowerLeft || [0, 0]));
    if (prop === 'UPPERRIGHTCORNER') return rawMode ? arrayToList((vpRec?.upperRight || [1, 1]).map(makeReal)) : makeVariant(8197, makeSafearray(5, [2], vpRec?.upperRight || [1, 1]));
    throw new UnsupportedError(`VLA-GET-${prop}`, `ActiveViewport.${prop}`);
  }

  // AcadPlot
  if (obj.kind === 'PLOT') {
    const ps = session.plotState || { numberOfCopies: 1, quietErrorMode: true, batchPlotProgress: false };
    if (prop === 'NUMBEROFCOPIES') return makeInt(ps.numberOfCopies ?? 1);
    if (prop === 'QUIETERRORMODE') return boolVal(ps.quietErrorMode ?? true);
    if (prop === 'BATCHPLOTPROGRESS') return boolVal(ps.batchPlotProgress ?? false);
    throw new UnsupportedError(`VLA-GET-${prop}`, `Plot.${prop}`);
  }

  // Sandboxed htmlfile COM object (in-memory clipboard only; zero host OS access)
  if (obj.kind === 'HTMLFILE') {
    if (prop === 'PARENTWINDOW') return makeVlaObject('HTMLWINDOW', 0);
    throw new UnsupportedError(`VLA-GET-${prop}`, `HTMLDocument.${prop}`);
  }
  if (obj.kind === 'HTMLWINDOW') {
    if (prop === 'CLIPBOARDDATA') return makeVlaObject('HTMLCLIPBOARD', 0);
    throw new UnsupportedError(`VLA-GET-${prop}`, `HTMLWindow.${prop}`);
  }

  // AcadSelectionSet
  if (obj.kind === 'SELECTIONSET') {
    const ids = obj.ref === '__PICKFIRST__'
      ? db.impliedSelection
      : obj.ref === '__ACTIVE__'
        ? (db.impliedSelection.length ? db.impliedSelection : db.previousSelection)
        : (session.namedSelectionSets.get(obj.ref) || []);
    if (prop === 'NAME') return makeStr(String(obj.ref));
    if (prop === 'COUNT') return makeInt(ids.length);
    throw new UnsupportedError(`VLA-GET-${prop}`, `SelectionSet.${prop}`);
  }

  // Collections
  if (obj.kind === 'MODELSPACE') {
    if (prop === 'COUNT') return makeInt(db.getTopLevelEntities().filter(e => e.space.toUpperCase() === 'MODEL').length);
    if (prop === 'NAME') return makeStr('*Model_Space');
    if (prop === 'ISLAYOUT') return boolVal(true);
    if (prop === 'ISXREF') return boolVal(false);
    if (prop === 'LAYOUT') return makeVlaObject('LAYOUT', 'Model', { docRef: obj.ref });
    if (prop === 'ORIGIN') return ptVal([0, 0, 0]);
    if (prop === 'HANDLE') return makeStr(db.tables.BLOCK.get('*MODEL_SPACE')?.handle || '1F');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(db.tables.BLOCK.get('*MODEL_SPACE')?.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbBlockTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `ModelSpace.${prop}`);
  }
  if (obj.kind === 'PAPERSPACE') {
    const ctab = db.getSysvar('CTAB') || 'Layout1';
    const psLayout = ctab.toUpperCase() === 'MODEL'
      ? ([...db.layouts.values()].find(l => l.name.toUpperCase() !== 'MODEL')?.name || 'Layout1')
      : ctab;
    if (prop === 'COUNT') return makeInt(db.getTopLevelEntities().filter(e => e.space.toUpperCase() === psLayout.toUpperCase()).length);
    if (prop === 'NAME') return makeStr('*Paper_Space');
    if (prop === 'ISLAYOUT') return boolVal(true);
    if (prop === 'ISXREF') return boolVal(false);
    if (prop === 'LAYOUT') return makeVlaObject('LAYOUT', psLayout, { docRef: obj.ref });
    if (prop === 'ORIGIN') return ptVal([0, 0, 0]);
    if (prop === 'HANDLE') return makeStr(db.tables.BLOCK.get('*PAPER_SPACE')?.handle || '1B');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(db.tables.BLOCK.get('*PAPER_SPACE')?.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbBlockTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `PaperSpace.${prop}`);
  }
  if (obj.kind === 'BLOCKS') {
    if (prop === 'COUNT') return makeInt(db.tables.BLOCK.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbBlockTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Blocks.${prop}`);
  }
  if (obj.kind === 'LAYERS') {
    if (prop === 'COUNT') return makeInt(db.tables.LAYER.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbLayerTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layers.${prop}`);
  }
  if (obj.kind === 'LAYOUTS') {
    if (prop === 'COUNT') return makeInt(db.layouts.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDictionary');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layouts.${prop}`);
  }
  if (obj.kind === 'VIEWS') {
    if (prop === 'COUNT') return makeInt(db.tables.VIEW.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbViewTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Views.${prop}`);
  }
  if (obj.kind === 'UCSS') {
    if (prop === 'COUNT') return makeInt(db.tables.UCS.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbUCSTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `UCSs.${prop}`);
  }
  if (obj.kind === 'SELECTIONSETS') {
    if (prop === 'COUNT') return makeInt(session.namedSelectionSets.size);
    if (prop === 'OBJECTNAME') return makeStr('AcadSelectionSets');
    throw new UnsupportedError(`VLA-GET-${prop}`, `SelectionSets.${prop}`);
  }
  if (obj.kind === 'GROUPS') {
    const gDict = db.dictionaries.get(db.groupDictId);
    if (prop === 'COUNT') return makeInt(gDict ? gDict.entries.size : 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDictionary');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Groups.${prop}`);
  }
  if (obj.kind === 'DIMSTYLES') {
    if (prop === 'COUNT') return makeInt(db.tables.DIMSTYLE.size);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDimStyleTable');
    throw new UnsupportedError(`VLA-GET-${prop}`, `DimStyles.${prop}`);
  }

  if (obj.kind === 'DIMSTYLE') {
    const rec = db.tables.DIMSTYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`DimStyle not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(rec.name);
    if (prop === 'HANDLE') return makeStr(rec.handle);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(rec.id);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDimStyleTableRecord');
    throw new UnsupportedError(`VLA-GET-${prop}`, `DimStyle.${prop}`);
  }
  if (obj.kind === 'SUMMARYINFO') {
    const si = db.summaryInfo || {};
    if (prop === 'NUMCUSTOMINFO') return makeInt(si.custom ? si.custom.size : 0);
    const map = { AUTHOR: 'author', COMMENTS: 'comments', HYPERLINKBASE: 'hyperlinkBase', KEYWORDS: 'keywords', LASTSAVEDBY: 'lastSavedBy', REVISIONNUMBER: 'revisionNumber', SUBJECT: 'subject', TITLE: 'title' };
    if (prop in map) return makeStr(si[map[prop]] || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `SummaryInfo.${prop}`);
  }
  if (obj.kind === 'GROUP') {
    const grp = db.getEntityById(obj.ref);
    if (!grp || grp.deleted) throw new LispError(`Group not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(grp.groupName || getDxfValue(grp.dxf, 300) || '');
    if (prop === 'DESCRIPTION') return makeStr(getDxfValue(grp.dxf, 300) || grp.description || '');
    if (prop === 'SELECTABLE') return boolVal((getDxfValue(grp.dxf, 71) ?? 1) !== 0);
    if (prop === 'COUNT') return makeInt(getGroupMemberIds(db, grp).length);
    if (prop === 'HANDLE') return makeStr(grp.handle);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(grp.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbGroup');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Group.${prop}`);
  }

  // Block Definition
  if (obj.kind === 'BLOCK') {
    let blk = null;
    for (const b of db.tables.BLOCK.values()) {
      if (b.name === String(obj.ref)) { blk = b; break; }
    }
    if (!blk) blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
    if (!blk) throw new LispError(`Block not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(blk.name);
    if (prop === 'ISLAYOUT') return boolVal(!!blk.isLayout);
    if (prop === 'ISXREF') return boolVal(!!blk.isXref);
    if (prop === 'ISDYNAMICBLOCK') return boolVal(!!blk.isDynamic);
    if (prop === 'EXPLODABLE') return boolVal(blk.explodable !== false);
    if (prop === 'BLOCKSCALING') return makeInt(blk.blockScaling ?? 0);
    if (prop === 'COUNT') {
      if (blk.isLayout) {
        const sp = blk.layoutName || (blk.name.toUpperCase() === '*MODEL_SPACE' ? 'Model' : 'Layout1');
        return makeInt(db.getTopLevelEntities().filter(e => e.space.toUpperCase() === sp.toUpperCase()).length);
      }
      return makeInt(blk.entities.length);
    }
    if (prop === 'COMMENTS') return makeStr(blk.comments || '');
    if (prop === 'HANDLE') return makeStr(blk.handle);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(blk.id || 0);
    if (prop === 'OWNERID' || prop === 'OWNERID32') return makeInt(0);
    if (prop === 'UNITS') return makeInt(blk.units ?? (db.getSysvar('INSUNITS') || 0));
    if (prop === 'ORIGIN') return ptVal(blk.basePoint || [0, 0, 0]);
    if (prop === 'LAYOUT') {
      const lay = [...db.layouts.values()].find(l => l.blockName.toUpperCase() === blk.name.toUpperCase());
      if (!lay) throw new LispError(`Block "${blk.name}" is not a layout block`);
      return makeVlaObject('LAYOUT', lay.name, { docRef: obj.meta?.docRef ?? 0 });
    }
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
    if (prop === 'VIEWPORTDEFAULT') return boolVal((flags & 2) === 2);
    if (prop === 'LOCK') return boolVal((flags & 4) === 4);
    if (prop === 'PLOTTABLE') return boolVal((getDxfValue(lyr.dxf, 290) ?? 1) !== 0);
    if (prop === 'LINETYPE') return makeStr(getDxfValue(lyr.dxf, 6) || 'Continuous');
    if (prop === 'LINEWEIGHT') return makeInt(getDxfValue(lyr.dxf, 370) ?? -3);
    if (prop === 'DESCRIPTION') return makeStr(lyr.description || '');
    if (prop === 'USED') {
      const k = lyr.name.toUpperCase();
      let isUsed = k === '0' || k === String(db.getSysvar('CLAYER') || '0').toUpperCase();
      if (!isUsed) {
        const checkEnt = (e) => {
          if (!e || e.deleted) return false;
          if (String(getDxfValue(e.dxf, 8) || '0').toUpperCase() === k) return true;
          for (const sid of (e.subentities || [])) if (checkEnt(db.getEntityById(sid))) return true;
          return false;
        };
        for (const e of db.entities) { if (checkEnt(e)) { isUsed = true; break; } }
        if (!isUsed) {
          for (const blk of db.tables.BLOCK.values()) {
            for (const be of (blk.entities || [])) { if (checkEnt(be)) { isUsed = true; break; } }
            if (isUsed) break;
          }
        }
      }
      return boolVal(isUsed);
    }
    if (prop === 'PLOTSTYLENAME') return makeStr(lyr.plotStyleName || `Color_${Math.abs(col)}`);
    if (prop === 'HANDLE') return makeStr(lyr.handle);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(lyr.id);
    if (prop === 'OWNERID' || prop === 'OWNERID32') return makeInt(0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbLayerTableRecord');
    if (prop === 'ENTITYTRANSPARENCY') throw new LispError('ActiveX Server returned the error: unknown name: EntityTransparency');
    if (prop === 'TRUECOLOR') {
      const rgb = getDxfValue(lyr.dxf, 420);
      const cb = getDxfValue(lyr.dxf, 430) || '';
      const [bookName, colorName] = cb.includes('$') ? cb.split('$', 2) : ['', cb];
      const aci = Math.abs(col);
      if (rgb !== undefined) {
        return makeVlaObject('ACCMCOLOR', { colorMethod: 194, colorIndex: aci, red: (rgb >> 16) & 255, green: (rgb >> 8) & 255, blue: rgb & 255, colorName, bookName });
      }
      return makeVlaObject('ACCMCOLOR', { colorMethod: 195, colorIndex: aci, red: 0, green: 0, blue: 0, colorName, bookName });
    }
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layer.${prop}`);
  }

  // Layout
  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(lay.name);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(lay.id || 0);
    if (prop === 'OWNERID' || prop === 'OWNERID32') return makeInt(0);
    if (prop === 'HANDLE') return makeStr(lay.handle || '');
    if (prop === 'OBJECTNAME') return makeStr('AcDbLayout');
    if (prop === 'MODELTYPE') return boolVal(lay.name.toUpperCase() === 'MODEL');
    if (prop === 'TABORDER') return makeInt(lay.tabOrder);
    if (prop === 'PLOTORIGIN') return rawMode ? arrayToList((lay.plotOrigin || [0, 0]).map(makeReal)) : makeVariant(8197, makeSafearray(5, [2], (lay.plotOrigin || [0, 0]).map(makeReal)));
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
    if (prop === 'PLOTHIDDEN') return boolVal(lay.plotHidden ?? false);
    if (prop === 'SHOWPLOTSTYLES') return boolVal(lay.showPlotStyles ?? false);
    if (prop === 'SCALELINEWEIGHTS') return boolVal(lay.scaleLineweights ?? false);
    if (prop === 'PLOTVIEWPORTBORDERS') return boolVal(lay.plotViewportBorders ?? false);
    if (prop === 'PLOTVIEWPORTSFIRST') return boolVal(lay.plotViewportsFirst ?? true);
    if (prop === 'PLOTPAPERSPACELAST') return boolVal(lay.plotPaperSpaceLast ?? true);
    if (prop === 'PLOTWITHTRANSPARENCY') return boolVal(lay.plotWithTransparency ?? false);
    if (prop === 'VIEWTOPLOT') return makeStr(lay.viewToPlot || '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Layout.${prop}`);
  }

  if (obj.kind === 'DICTIONARY') {
    const dict = db.dictionaries.get(obj.ref);
    if (prop === 'OBJECTNAME') return makeStr('AcDbDictionary');
    if (prop === 'NAME') return makeStr(dict ? dict.name : String(obj.ref));
    if (prop === 'COUNT') return makeInt(dict ? dict.entries.size : 0);
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(dict ? dict.id : 0);
    if (prop === 'HANDLE') return makeStr(dict ? (dict.handle || '') : '');
    throw new UnsupportedError(`VLA-GET-${prop}`, `Dictionary.${prop}`);
  }

  // View
  if (obj.kind === 'VIEW') {
    const vw = db.tables.VIEW.get(String(obj.ref).toUpperCase());
    if (!vw) throw new LispError(`View not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(vw.name);
    if (prop === 'HEIGHT') return makeReal(vw.height ?? 10);
    if (prop === 'WIDTH') return makeReal(vw.width ?? 10);
    if (prop === 'CENTER') return ptVal(vw.center || [0, 0, 0]);
    if (prop === 'TARGET') return ptVal(vw.target || [0, 0, 0]);
    if (prop === 'DIRECTION') return ptVal(vw.direction || [0, 0, 1]);
    throw new UnsupportedError(`VLA-GET-${prop}`, `View.${prop}`);
  }

  // UCS
  if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (prop === 'NAME') return makeStr(u.name);
    if (prop === 'HANDLE') return makeStr(u.handle || '');
    if (prop === 'OBJECTID' || prop === 'OBJECTID32') return makeInt(u.id || 0);
    if (prop === 'OBJECTNAME') return makeStr('AcDbUCSTableRecord');
    if (prop === 'ORIGIN') return ptVal(u.org || [0, 0, 0]);
    if (prop === 'XVECTOR') return ptVal(u.xdir || [1, 0, 0]);
    if (prop === 'YVECTOR') return ptVal(u.ydir || [0, 1, 0]);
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

  // VFS-backed Scripting.FileSystemObject File / Folder / Collections / Drive
  if (obj.kind === 'FSO_FILE') {
    const rec = session.vfs.stat(obj.ref);
    if (!rec) throw new LispError(`File not found: ${obj.ref}`);
    if (prop === 'DATELASTMODIFIED' || prop === 'DATECREATED' || prop === 'DATELASTACCESSED') return makeReal(session.vfs.msToOleDate(rec.mtimeMs));
    if (prop === 'SIZE') return makeInt(rec.size);
    if (prop === 'PATH' || prop === 'SHORTPATH') return makeStr(rec.path);
    if (prop === 'NAME' || prop === 'SHORTNAME') return makeStr(rec.path.split('\\').pop());
    if (prop === 'ATTRIBUTES') return makeInt(rec.readOnly ? 1 : 0);
    if (prop === 'TYPE') return makeStr('File');
    if (prop === 'PARENTFOLDER') {
      const i = rec.path.lastIndexOf('\\');
      const pdir = i > 2 ? rec.path.slice(0, i) : 'C:\\';
      return makeVlaObject('FSO_FOLDER', pdir);
    }
    if (prop === 'DRIVE') return makeVlaObject('FSO_DRIVE', (rec.path.slice(0, 1) || 'C').toUpperCase());
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO File.${prop}`);
  }
  if (obj.kind === 'FSO_FOLDER') {
    const fpath = String(obj.ref || 'C:\\');
    if (!session.vfs.isDirectory(fpath)) throw new LispError(`Path not found: ${fpath}`);
    const clean = fpath.replace(/\\+$/, '') || 'C:\\';
    const isRoot = /^[a-zA-Z]:\\?$/.test(fpath);
    if (prop === 'PATH' || prop === 'SHORTPATH') return makeStr(isRoot ? `${clean.slice(0, 2)}\\` : clean);
    if (prop === 'NAME' || prop === 'SHORTNAME') return makeStr(isRoot ? '' : clean.split('\\').pop());
    if (prop === 'FILES') return makeVlaObject('FSO_FILES', isRoot ? `${clean.slice(0, 2)}\\` : clean);
    if (prop === 'SUBFOLDERS') return makeVlaObject('FSO_FOLDERS', isRoot ? `${clean.slice(0, 2)}\\` : clean);
    if (prop === 'ISROOTFOLDER') return boolVal(isRoot);
    if (prop === 'PARENTFOLDER') {
      if (isRoot) return NIL;
      const i = clean.lastIndexOf('\\');
      return makeVlaObject('FSO_FOLDER', i > 2 ? clean.slice(0, i) : `${clean.slice(0, 2)}\\`);
    }
    if (prop === 'DRIVE') return makeVlaObject('FSO_DRIVE', (clean.slice(0, 1) || 'C').toUpperCase());
    if (prop === 'SIZE') return makeInt(session.vfs.dirSize(clean));
    if (prop === 'ATTRIBUTES') return makeInt(16);
    if (prop === 'TYPE') return makeStr('File Folder');
    if (prop === 'DATECREATED' || prop === 'DATELASTMODIFIED' || prop === 'DATELASTACCESSED') {
      return makeReal(session.vfs.msToOleDate(session.vfs.nowMs()));
    }
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO Folder.${prop}`);
  }
  if (obj.kind === 'FSO_FILES') {
    const list = session.vfs.listDirectory(obj.ref, '*', 1) || [];
    if (prop === 'COUNT') return makeInt(list.length);
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO Files.${prop}`);
  }
  if (obj.kind === 'FSO_FOLDERS') {
    const list = session.vfs.listDirectory(obj.ref, '*', -1) || [];
    if (prop === 'COUNT') return makeInt(list.length);
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO Folders.${prop}`);
  }
  if (obj.kind === 'FSO_DRIVE') {
    const letter = String(obj.ref || 'C').slice(0, 1).toUpperCase();
    if (prop === 'DRIVELETTER') return makeStr(letter);
    if (prop === 'PATH') return makeStr(`${letter}:`);
    if (prop === 'ROOTFOLDER') return makeVlaObject('FSO_FOLDER', `${letter}:\\`);
    if (prop === 'ISREADY') return boolVal(letter === 'C');
    if (prop === 'DRIVETYPE') return makeInt(2); // Fixed
    if (prop === 'VOLUMENAME') return makeStr('SDS_VFS');
    if (prop === 'FILESYSTEM') return makeStr('NTFS');
    if (prop === 'SERIALNUMBER') return makeInt(123456789);
    if (prop === 'TOTALSIZE') return makeReal(1073741824.0);
    if (prop === 'FREESPACE' || prop === 'AVAILABLESPACE') return makeReal(536870912.0);
    if (prop === 'SHARENAME') return makeStr('');
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO Drive.${prop}`);
  }
  if (obj.kind === 'FSO_TEXTSTREAM') {
    const ts = obj.ref;
    if (prop === 'ATENDOFSTREAM') return boolVal(ts.pos >= ts.lines.length);
    if (prop === 'ATENDOFLINE') return boolVal(ts.pos >= ts.lines.length);
    if (prop === 'LINE') return makeInt(ts.pos + 1);
    if (prop === 'COLUMN') return makeInt(1);
    throw new UnsupportedError(`VLAX-GET-PROPERTY:${prop}`, `FSO TextStream.${prop}`);
  }

  // Entity VLA-OBJECT
  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    // Redirect table records, dictionaries, layouts & groups if wrapped as ENTITY
    const effDocRef = obj.meta?.docRef ?? session.activeDocIndex ?? 0;
    const wrapped = wrapDbRecordAsVla(ent, { docRef: effDocRef });
    if (wrapped && wrapped.kind !== 'ENTITY') {
      return vlaGetProperty(session, wrapped, prop, rawMode, extraArgs);
    }
    const type = getDxfValue(ent.dxf, 0);

    switch (prop) {
      case 'OBJECTNAME': return makeStr(getEntityObjectName(ent));
      case 'ENTITYNAME': return makeStr(getEntityObjectName(ent));
      case 'HANDLE': return makeStr(ent.handle);
      case 'HYPERLINKS': return makeVlaObject('HYPERLINKS', ent.id, { docRef: obj.meta?.docRef ?? 0 });
      case 'OBJECTID':
      case 'OBJECTID32':
        return makeInt(ent.id);
      case 'BASEPOINT':
        return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'MTEXTBOUNDARYWIDTH':
      case 'TEXTWIDTH':
        return makeReal(getDxfValue(ent.dxf, 41) ?? 0.0);
      case 'TEXTGENERATIONFLAG':
        return makeInt(getDxfValue(ent.dxf, 71) ?? 0);
      case 'BITFLAGS':
        if (type === 'TABLESTYLE') return makeInt(ent.tableStyle?.bitFlags ?? 0);
        if (type === 'MLEADERSTYLE') return makeInt(ent.mleaderStyle?.bitFlags ?? 0);
        if (type === 'MULTILEADER') return makeInt(ent.mlProps?.bitFlags ?? 0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ALIGNSPACE':
        if (type === 'MLEADERSTYLE') return makeReal(ent.mleaderStyle?.alignSpace ?? 4.0);
        if (type === 'MULTILEADER') return makeReal(ent.mlProps?.alignSpace ?? 4.0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'DRAWLEADERORDERTYPE':
        if (type === 'MLEADERSTYLE') return makeInt(ent.mleaderStyle?.drawLeaderOrderType ?? 0);
        if (type === 'MULTILEADER') return makeInt(ent.mlProps?.drawLeaderOrderType ?? 0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'DRAWMLEADERORDERTYPE':
        if (type === 'MLEADERSTYLE') return makeInt(ent.mleaderStyle?.drawMLeaderOrderType ?? 1);
        if (type === 'MULTILEADER') return makeInt(ent.mlProps?.drawMLeaderOrderType ?? 1);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'LEADERLINETYPEID':
        if (type === 'MLEADERSTYLE') return makeStr(ent.mleaderStyle?.leaderLineTypeId ?? 'ByLayer');
        if (type === 'MULTILEADER') return makeStr(ent.mlProps?.leaderLineTypeId ?? 'ByLayer');
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'DOGLEGGED':
        return boolVal(ent.mlProps?.doglegged !== false);
      case 'CONTROLPOINTS': {
        const pts = ent.dxf.filter(p => p[0] === 10).map(p => p[1]);
        const flat = [];
        for (const pt of pts) flat.push(pt[0] || 0, pt[1] || 0, pt[2] || 0);
        return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'NUMBEROFCONTROLPOINTS':
        return makeInt(ent.dxf.filter(p => p[0] === 10).length);
      case 'FITPOINTS': {
        const pts = ent.dxf.filter(p => p[0] === 11).map(p => p[1]);
        const flat = [];
        for (const pt of pts) flat.push(pt[0] || 0, pt[1] || 0, pt[2] || 0);
        return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'NUMBEROFFITPOINTS':
        return makeInt(ent.dxf.filter(p => p[0] === 11).length);
      case 'DEGREE':
        return makeInt(getDxfValue(ent.dxf, 71) ?? 3);
      case 'KNOTS': {
        const ks = ent.dxf.filter(p => p[0] === 40).map(p => Number(p[1]) || 0);
        return rawMode ? arrayToList(ks.map(makeReal)) : makeVariant(8197, makeSafearray(5, [ks.length], ks));
      }
      case 'WEIGHTS': {
        const cnt = ent.dxf.filter(p => p[0] === 10).length;
        const rawW = ent.dxf.filter(p => p[0] === 41).map(p => Number(p[1]) || 1.0);
        const ws = rawW.length === cnt ? rawW : Array.from({ length: cnt }, (_, i) => rawW[i] ?? 1.0);
        return rawMode ? arrayToList(ws.map(makeReal)) : makeVariant(8197, makeSafearray(5, [ws.length], ws));
      }
      case 'STARTTANGENT':
        return ptVal(getDxfValue(ent.dxf, 12) || [0, 0, 0]);
      case 'ENDTANGENT':
        return ptVal(getDxfValue(ent.dxf, 13) || [0, 0, 0]);
      case 'FITTOLERANCE':
        return makeReal(getDxfValue(ent.dxf, 44) ?? 0.0);
      case 'SPLINEMETHOD':
        if (type !== 'SPLINE') throw new UnsupportedError('VLA-GET-SPLINEMETHOD', `${getEntityObjectName(ent)}.SplineMethod`);
        return makeInt(ent.splineMethod ?? (ent.dxf.some(p => p[0] === 11) ? 0 : 1));
      case 'ISRATIONAL':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 4) !== 0);
      case 'ISPERIODIC':
        if (type === 'CIRCLE') return boolVal(true);
        if (type === 'ELLIPSE') return boolVal(curveIsClosed(ent, db));
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 2) !== 0);
      case 'ISPLANAR':
        return boolVal(true);
      case 'ATTRIBUTES':
        if (type === 'INSERT') throw new LispError('ActiveX Server returned the error: unknown name: Attributes');
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'JUSTIFICATION':
        return makeInt(getDxfValue(ent.dxf, type === 'MLINE' ? 70 : 71) ?? 1);
      case 'OWNERID':
      case 'OWNERID32': {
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
        if (type === 'TABLESTYLE') return makeStr(ent.tableStyle?.name || getDxfValue(ent.dxf, 3) || getDxfValue(ent.dxf, 1) || 'Standard');
        if (type === 'MLEADERSTYLE') return makeStr(ent.mleaderStyle?.name || getDxfValue(ent.dxf, 3) || getDxfValue(ent.dxf, 1) || 'Standard');
        if (type === 'MLINESTYLE') return makeStr(getDxfValue(ent.dxf, 2) || 'Standard');
        throw new LispError(`Unknown property Name on ${type}`);
      case 'DESCRIPTION':
        if (type === 'TABLESTYLE') return makeStr(ent.tableStyle?.description || '');
        return makeStr(ent.description || '');
      case 'HORZCELLMARGIN':
        if (type === 'TABLESTYLE') return makeReal(ent.tableStyle?.horzCellMargin ?? 0.06);
        if (type === 'ACAD_TABLE') return makeReal(ent.tableData?.horzCellMargin ?? 0.06);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'VERTCELLMARGIN':
        if (type === 'TABLESTYLE') return makeReal(ent.tableStyle?.vertCellMargin ?? 0.06);
        if (type === 'ACAD_TABLE') return makeReal(ent.tableData?.vertCellMargin ?? 0.06);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'FLOWDIRECTION':
        if (type === 'TABLESTYLE') return makeInt(ent.tableStyle?.flowDirection ?? 0);
        if (type === 'ACAD_TABLE') return makeInt(ent.tableData?.flowDirection ?? 0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TITLESUPPRESSED':
        if (type === 'TABLESTYLE') return boolVal(!!ent.tableStyle?.titleSuppressed);
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.titleSuppressed);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'HEADERSUPPRESSED':
        if (type === 'TABLESTYLE') return boolVal(!!ent.tableStyle?.headerSuppressed);
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.headerSuppressed);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REGENERATETABLESUPPRESSED':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.regenSuppressed);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ENABLEBREAK':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.enableBreak);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ALLOWMANUALHEIGHTS':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.allowManualHeights);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ALLOWMANUALPOSITIONS':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.allowManualPositions);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REPEATTOPLABELS':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.repeatTopLabels);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REPEATBOTTOMLABELS':
        if (type === 'ACAD_TABLE') return boolVal(!!ent.tableData?.repeatBottomLabels);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'BREAKFLOWDIRECTION':
        if (type === 'ACAD_TABLE') return makeInt(ent.tableData?.breakFlowDirection ?? 1);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'BREAKSPACING':
        if (type === 'ACAD_TABLE') return makeReal(ent.tableData?.breakSpacing ?? 0.5);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ROWS':
        if (type === 'ACAD_TABLE') return makeInt(ent.tableData?.rows ?? 0);
        if (type === 'INSERT') return makeInt(getDxfValue(ent.dxf, 71) ?? 1);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'COLUMNS':
        if (type === 'ACAD_TABLE') return makeInt(ent.tableData?.cols ?? 0);
        if (type === 'INSERT') return makeInt(getDxfValue(ent.dxf, 70) ?? 1);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ROWSPACING':
        if (type === 'INSERT') return makeReal(getDxfValue(ent.dxf, 45) ?? 0.0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'COLUMNSPACING':
        if (type === 'INSERT') return makeReal(getDxfValue(ent.dxf, 44) ?? 0.0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'WIDTH':
        if (type === 'ACAD_TABLE') return makeReal((ent.tableData?.colWidths || []).reduce((a, b) => a + b, 0));
        if (type === 'VIEWPORT') return makeReal(getDxfValue(ent.dxf, 40) ?? 0.0);
        return makeReal(getDxfValue(ent.dxf, 41) ?? 0.0);
      case 'DIRECTION':
        if (type === 'ACAD_TABLE') return ptVal(ent.tableData?.direction || [1, 0, 0]);
        if (type === 'VIEWPORT') return ptVal(getDxfValue(ent.dxf, 16) || [0, 0, 1]);
        return ptVal(getDxfValue(ent.dxf, 11) || [1, 0, 0]);
      case 'EFFECTIVENAME':
        if (type !== 'INSERT') throw new LispError(`Unknown property EffectiveName on ${type}`);
        return makeStr(ent.effectiveName || getDxfValue(ent.dxf, 2) || '');
      case 'ISDYNAMICBLOCK':
        if (type !== 'INSERT') throw new LispError(`Unknown property IsDynamicBlock on ${type}`);
        return boolVal(isEntityDynamicBlock(db, ent));
      case 'DYNAMICBLOCKREFERENCEPROPERTIES': {
        if (type !== 'INSERT') throw new LispError(`Unknown property DynamicBlockReferenceProperties on ${type}`);
        const blk = getBlockRecordForInsert(db, ent);
        if (blk && blk.isDynamic && (!ent.dynamicProps || ent.dynamicProps.length === 0)) {
          ent.dynamicProps = buildDynamicPropsForBlock(blk);
        }
        return makeVlaObject('DYNPROPS', ent.id, { docRef: obj.meta?.docRef ?? 0 });
      }
      case 'HASATTRIBUTES':
        if (type !== 'INSERT') return boolVal(false);
        return boolVal((getDxfValue(ent.dxf, 66) === 1) || !!(ent.subentities && ent.subentities.some(sid => {
          const s = db.getEntityById(sid);
          return s && !s.deleted && getDxfValue(s.dxf, 0) === 'ATTRIB';
        })));
      case 'INSERTIONPOINT':
        return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'XSCALEFACTOR':
      case 'XEFFECTIVESCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'YSCALEFACTOR':
      case 'YEFFECTIVESCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 42) ?? 1.0);
      case 'ZSCALEFACTOR':
      case 'ZEFFECTIVESCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 43) ?? 1.0);
      case 'INSUNITS': {
        const uNames = ['Unitless','Inches','Feet','Miles','Millimeters','Centimeters','Meters','Kilometers','Microinches','Mils','Yards','Angstroms','Nanometers','Microns','Decimeters','Decameters','Hectometers','Gigameters','Astronomical Units','Light Years','Parsecs','US Survey Feet','US Survey Inches','US Survey Yards','US Survey Miles'];
        const bName = String(getDxfValue(ent.dxf, 2) || '').toUpperCase();
        const blk = db.tables.BLOCK.get(bName);
        const code = blk?.units ?? (db.getSysvar('INSUNITS') || 0);
        return makeStr(uNames[code] || 'Unitless');
      }
      case 'INSUNITSFACTOR': {
        const metersPerUnit = { 1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1.0, 7: 1000.0, 8: 2.54e-8, 9: 2.54e-5, 10: 0.9144, 14: 0.1, 15: 10.0, 16: 100.0, 21: 1200 / 3937 };
        const bName = String(getDxfValue(ent.dxf, 2) || '').toUpperCase();
        const blk = db.tables.BLOCK.get(bName);
        const blkU = blk?.units ?? 0;
        const dwgU = Number(db.getSysvar('INSUNITS') || 0);
        if (!blkU || !dwgU || blkU === dwgU || !metersPerUnit[blkU] || !metersPerUnit[dwgU]) return makeReal(1.0);
        return makeReal(metersPerUnit[blkU] / metersPerUnit[dwgU]);
      }
      case 'ROTATION': return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      case 'TEXTSTRING':
        if (type === 'MULTILEADER') return makeStr(getDxfValue(ent.dxf, 304) || '');
        if (type === 'MTEXT') return makeStr(readMTextString(ent.dxf));
        return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'TEXTOVERRIDE':
        return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'MEASUREMENT':
        if (type === 'DIMENSION' || type === 'ARC_DIMENSION') {
          const m = getDxfValue(ent.dxf, 42);
          if (m !== undefined && m > 0) return makeReal(m);
          const dType = (getDxfValue(ent.dxf, 70) || 0) & 7;
          if (dType === 3 || dType === 4) {
            const p10 = getDxfValue(ent.dxf, 10), p15 = getDxfValue(ent.dxf, 15);
            return makeReal(p10 && p15 ? dist3(p10, p15) : 0.0);
          }
          if (dType === 6) {
            const p13 = getDxfValue(ent.dxf, 13) || [0, 0, 0];
            const isX = ((getDxfValue(ent.dxf, 70) || 0) & 64) !== 0;
            return makeReal(Math.abs(isX ? p13[0] : p13[1]));
          }
          if (dType === 2 || dType === 5) {
            const p13 = getDxfValue(ent.dxf, 13), p14 = getDxfValue(ent.dxf, 14), p15 = getDxfValue(ent.dxf, 15);
            if (p13 && p14 && p15) {
              const a1 = Math.atan2(p13[1] - p15[1], p13[0] - p15[0]);
              const a2 = Math.atan2(p14[1] - p15[1], p14[0] - p15[0]);
              return makeReal(normAngle(a2 - a1));
            }
          }
          const p13 = getDxfValue(ent.dxf, 13), p14 = getDxfValue(ent.dxf, 14);
          if (!p13 || !p14) return makeReal(0.0);
          if (dType === 0) {
            const rot = getDxfValue(ent.dxf, 50) || 0.0;
            return makeReal(Math.abs((p14[0] - p13[0]) * Math.cos(rot) + (p14[1] - p13[1]) * Math.sin(rot)));
          }
          return makeReal(dist3(p13, p14));
        }
        return makeReal(0.0);
      case 'HEIGHT':
        if (type === 'VIEWPORT') return makeReal(getDxfValue(ent.dxf, 41) ?? 0.0);
        return makeReal(getDxfValue(ent.dxf, 40) ?? 2.5);
      case 'STYLENAME': return makeStr(getDxfValue(ent.dxf, 7) || getDxfValue(ent.dxf, 3) || 'Standard');
      case 'BACKGROUNDFILL':
        return boolVal(((getDxfValue(ent.dxf, 90) || 0) & 1) !== 0);
      case 'TEXTBACKGROUNDFILL':
        if (type === 'MLEADERSTYLE') return boolVal(!!ent.mleaderStyle?.textBackgroundFill);
        if (type === 'MULTILEADER') return boolVal((getDxfValue(ent.dxf, 292) || 0) !== 0 || !!ent.mlProps?.textBackgroundFill);
        throw new LispError(`Property TextBackgroundFill not available on ${type}`);
      case 'TEXTFRAMEDISPLAY':
        if (type === 'MLEADERSTYLE') return boolVal(!!ent.mleaderStyle?.textFrameDisplay);
        if (type === 'MULTILEADER') return boolVal(!!ent.mlProps?.textFrameDisplay || (getDxfValue(ent.dxf, 293) || 0) !== 0);
        throw new UnsupportedError('VLA-GET-TEXTFRAMEDISPLAY', `${getEntityObjectName(ent)}.TextFrameDisplay`);
      case 'LEADERTYPE':
        if (type === 'MLEADERSTYLE') return makeInt(ent.mleaderStyle?.leaderType ?? 1);
        if (type === 'MULTILEADER') return makeInt(ent.mlProps?.leaderType ?? getDxfValue(ent.dxf, 170) ?? 1);
        throw new UnsupportedError('VLA-GET-LEADERTYPE', `${getEntityObjectName(ent)}.LeaderType`);
      case 'ANNOTATION': {
        if (type !== 'LEADER') throw new UnsupportedError('VLA-GET-ANNOTATION', `${getEntityObjectName(ent)}.Annotation`);
        const annId = getDxfValue(ent.dxf, 340);
        const annEnt = annId ? db.getEntityById(annId) : null;
        if (!annEnt || annEnt.deleted) return VLAX_NULL;
        return makeVlaObject('ENTITY', annEnt.id, { docRef: obj.meta?.docRef ?? 0 });
      }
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
        if (type === 'MLEADERSTYLE') return makeInt(ent.mleaderStyle?.contentType ?? 2);
        return makeInt(0);
      case 'DOGLEGLENGTH':
        if (type === 'MLEADERSTYLE') return makeReal(ent.mleaderStyle?.doglegLength ?? 0.36);
        return makeReal(ent.mlProps?.doglegLength ?? getDxfValue(ent.dxf, 40) ?? 1.0);
      case 'LEADERLINECOUNT':
        return makeInt(type === 'MULTILEADER' ? getMLeaderLines(ent).length : 0);
      case 'LEADERLINETYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.leaderLineType : ent.mlProps?.leaderLineType) ?? 1);
      case 'MAXLEADERSEGMENTSPOINTS':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.maxLeaderSegmentsPoints : ent.mlProps?.maxLeaderSegmentsPoints) ?? 2);
      case 'ENABLELANDING':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.enableLanding : ent.mlProps?.enableLanding) ?? true);
      case 'ENABLEDOGLEG':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.enableDogleg : ent.mlProps?.enableDogleg) ?? true);
      case 'ENABLEFRAMETEXT':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.enableFrameText : ent.mlProps?.enableFrameText) ?? false);
      case 'ANNOTATIVE':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.annotative : ent.mlProps?.annotative) ?? false);
      case 'TEXTHEIGHT':
        if (type === 'MLEADERSTYLE') return makeReal(ent.mleaderStyle?.textHeight ?? 0.18);
        if (type === 'MULTILEADER') return makeReal(ent.mlProps?.textHeight ?? getDxfValue(ent.dxf, 41) ?? 2.5);
        return makeReal(getDxfValue(ent.dxf, 40) ?? 2.5);
      case 'ARROWSIZE':
      case 'ARROWHEADSIZE':
        return makeReal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.arrowSize : ent.mlProps?.arrowSize) ?? 0.18);
      case 'ARROWSYMBOL':
        return makeStr((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.arrowSymbol : ent.mlProps?.arrowSymbol) ?? '');
      case 'LANDINGGAP':
        return makeReal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.landingGap : ent.mlProps?.landingGap) ?? 0.09);
      case 'TEXTLEFTATTACHMENTTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textLeftAttachmentType : ent.mlProps?.textLeftAttachmentType) ?? 1);
      case 'TEXTRIGHTATTACHMENTTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textRightAttachmentType : ent.mlProps?.textRightAttachmentType) ?? 1);
      case 'TEXTSTYLE':
      case 'TEXTSTYLENAME':
        return makeStr((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textStyleName : ent.mlProps?.textStyleName) ?? getDxfValue(ent.dxf, 7) ?? 'Standard');
      case 'IMAGEVISIBILITY':
        return boolVal(ent.imageVisibility !== false);
      case 'VERTICALALIGNMENT': {
        const vCode = (type === 'ATTRIB' || type === 'ATTDEF') ? 74 : 73;
        return makeInt(getDxfValue(ent.dxf, vCode) ?? getDxfValue(ent.dxf, 73) ?? 0);
      }
      case 'HORIZONTALALIGNMENT':
        return makeInt(getDxfValue(ent.dxf, 72) ?? 0);
      case 'TEXTJUSTIFY':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textJustify : ent.mlProps?.textJustify) ?? 1);
      case 'TEXTALIGNMENTTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textAlignmentType : (ent.mlProps?.textAlignmentType ?? getDxfValue(ent.dxf, 171))) ?? 0);
      case 'TEXTANGLETYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textAngleType : (ent.mlProps?.textAngleType ?? getDxfValue(ent.dxf, 175))) ?? 1);
      case 'TEXTATTACHMENTDIRECTION':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textAttachmentDirection : (ent.mlProps?.textAttachmentDirection ?? getDxfValue(ent.dxf, 271))) ?? 0);
      case 'TEXTTOPATTACHMENTTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textTopAttachmentType : ent.mlProps?.textTopAttachmentType) ?? 9);
      case 'TEXTBOTTOMATTACHMENTTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textBottomAttachmentType : ent.mlProps?.textBottomAttachmentType) ?? 9);
      case 'BLOCK':
        return makeStr((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.block : ent.mlProps?.block) ?? '');
      case 'BLOCKCONNECTIONTYPE':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.blockConnectionType : ent.mlProps?.blockConnectionType) ?? 0);
      case 'FIRSTSEGMENTANGLECONSTRAINT':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.firstSegmentAngleConstraint : ent.mlProps?.firstSegmentAngleConstraint) ?? 0);
      case 'SECONDSEGMENTANGLECONSTRAINT':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.secondSegmentAngleConstraint : ent.mlProps?.secondSegmentAngleConstraint) ?? 0);
      case 'BREAKSIZE':
        return makeReal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.breakSize : ent.mlProps?.breakSize) ?? 0.125);
      case 'TEXTCOLOR': {
        if (type === 'MLEADERSTYLE' || type === 'MULTILEADER') {
          const tc = (type === 'MLEADERSTYLE' ? ent.mleaderStyle?.textColor : ent.mlProps?.textColor) || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
          return makeVlaObject('ACCMCOLOR', { ...tc });
        }
        return makeInt(ent.dimProps?.textColor ?? 256);
      }
      case 'LEADERLINECOLOR': {
        const lc = (type === 'MLEADERSTYLE' ? ent.mleaderStyle?.leaderLineColor : ent.mlProps?.leaderLineColor) || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...lc });
      }
      case 'LEADERLINEWEIGHT':
        return makeInt((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.leaderLineWeight : ent.mlProps?.leaderLineWeight) ?? -1);
      case 'BLOCKCOLOR': {
        const bc = (type === 'MLEADERSTYLE' ? ent.mleaderStyle?.blockColor : ent.mlProps?.blockColor) || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...bc });
      }
      case 'BLOCKSCALE':
        return makeReal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.blockScale : ent.mlProps?.blockScale) ?? 1.0);
      case 'BLOCKROTATION':
        return makeReal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.blockRotation : ent.mlProps?.blockRotation) ?? 0.0);
      case 'ENABLEBLOCKSCALE':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.enableBlockScale : ent.mlProps?.enableBlockScale) ?? true);
      case 'ENABLEBLOCKROTATION':
        return boolVal((type === 'MLEADERSTYLE' ? ent.mleaderStyle?.enableBlockRotation : ent.mlProps?.enableBlockRotation) ?? true);
      case 'DISPLAYLOCKED':
        if (type !== 'VIEWPORT') throw new LispError(`DisplayLocked not available on ${type}`);
        return boolVal(((getDxfValue(ent.dxf, 90) || 0) & 16384) !== 0);
      case 'CUSTOMSCALE': {
        if (type !== 'VIEWPORT') throw new LispError(`CustomScale not available on ${type}`);
        const ph = getDxfValue(ent.dxf, 41) || 12.0;
        const mh = getDxfValue(ent.dxf, 45) || ph;
        return makeReal(mh > 1e-12 ? ph / mh : 1.0);
      }
      case 'STANDARDSCALE':
        if (type !== 'VIEWPORT') throw new LispError(`StandardScale not available on ${type}`);
        return makeInt(ent.vpStandardScale ?? 0);
      case 'TWISTANGLE':
        if (type !== 'VIEWPORT') throw new LispError(`TwistAngle not available on ${type}`);
        return makeReal(getDxfValue(ent.dxf, 51) ?? 0.0);
      case 'TARGET':
        if (type !== 'VIEWPORT') throw new LispError(`Target not available on ${type}`);
        return ptVal(getDxfValue(ent.dxf, 17) || [0, 0, 0]);
      case 'VIEWPORTON':
        if (type !== 'VIEWPORT') throw new LispError(`ViewportOn not available on ${type}`);
        return boolVal((getDxfValue(ent.dxf, 68) ?? 1) > 0);
      case 'SNAPON':
        if (type !== 'VIEWPORT') throw new LispError(`SnapOn not available on ${type}`);
        return boolVal((getDxfValue(ent.dxf, 75) || 0) !== 0);
      case 'GRIDON':
        if (type !== 'VIEWPORT') throw new LispError(`GridOn not available on ${type}`);
        return boolVal((getDxfValue(ent.dxf, 76) || 0) !== 0);
      case 'UCSICONON':
        if (type !== 'VIEWPORT') throw new LispError(`UCSIconOn not available on ${type}`);
        return boolVal(((getDxfValue(ent.dxf, 90) || 0) & 32) !== 0);
      case 'CLIPPED':
        if (type !== 'VIEWPORT') throw new LispError(`Clipped not available on ${type}`);
        return boolVal(Boolean(getDxfValue(ent.dxf, 340)));
      case 'CLOSED':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 1) === 1);
      case 'LINETYPEGENERATION':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 128) !== 0);
      case 'MATERIAL':
        return makeStr(ent.material || 'ByLayer');
      case 'IMAGEWIDTH':
        return makeReal(ent.imageWidth ?? (getDxfValue(ent.dxf, 13)?.[0] ?? 10.0));
      case 'IMAGEHEIGHT':
        return makeReal(ent.imageHeight ?? (getDxfValue(ent.dxf, 13)?.[1] ?? 10.0));
      case 'IMAGEFILE':
        return makeStr(ent.imagePath || getDxfValue(ent.dxf, 1) || '');
      case 'ORIGIN':
        if (type === 'IMAGE' || type === 'WIPEOUT' || type === 'HATCH' || type === 'RAY' || type === 'XLINE') {
          return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'FADE':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return makeInt(getDxfValue(ent.dxf, 283) ?? 0);
      case 'BRIGHTNESS':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return makeInt(getDxfValue(ent.dxf, 281) ?? 50);
      case 'CONTRAST':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return makeInt(getDxfValue(ent.dxf, 282) ?? 50);
      case 'TRANSPARENCY':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 8) !== 0);
      case 'CLIPPINGENABLED':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 4) !== 0);
      case 'SHOWROTATION':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 2) !== 0);
      case 'LENGTH': {
        const ep = curveEndParam(ent, db);
        return makeReal(ep !== null ? curveDistAtParam(ent, ep, db) : 0.0);
      }
      case 'AREA':
        if (type === 'REGION') return makeReal(ent.regionData?.area ?? 0.0);
        return makeReal(type === 'HATCH' && ent.computedHatchArea !== undefined ? ent.computedHatchArea : curveArea(ent, db));
      case 'RADIUS':
        return makeReal(getDxfValue(ent.dxf, 40) || 0.0);
      case 'DOCUMENT':
        return makeVlaObject('DOCUMENT', obj.meta?.docRef ?? 0);
      case 'HASEXTENSIONDICTIONARY':
        return boolVal(ent.extDictId !== undefined && db.dictionaries.has(ent.extDictId));
      case 'VISIBLE':
        return boolVal((getDxfValue(ent.dxf, 60) || 0) === 0);
      case 'LINETYPESCALE':
        return makeReal(getDxfValue(ent.dxf, 48) ?? 1.0);
      case 'NORMAL':
        return ptVal(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      case 'ELEVATION':
        return makeReal(getDxfValue(ent.dxf, 38) ?? 0.0);
      case 'THICKNESS':
        return makeReal(getDxfValue(ent.dxf, 39) ?? 0.0);
      case 'PLOTSTYLENAME':
        return makeStr(ent.plotStyleName || 'ByLayer');
      case 'ENTITYTRANSPARENCY': {
        if (ent.entityTransparency) return makeStr(ent.entityTransparency);
        const c440 = getDxfValue(ent.dxf, 440);
        if (c440 === 0x01000000) return makeStr('ByBlock');
        if (typeof c440 === 'number' && (c440 & 0x02000000)) {
          const pct = Math.max(0, Math.min(90, Math.round(100 - ((c440 & 0xFF) / 2.55))));
          return makeStr(String(pct));
        }
        return makeStr('ByLayer');
      }
      case 'DIMENSIONLINECOLOR':
        return makeInt(ent.dimProps?.dimensionLineColor ?? 256);
      case 'EXTENSIONLINECOLOR':
        return makeInt(ent.dimProps?.extensionLineColor ?? 256);
      case 'PRIMARYUNITSPRECISION':
        return makeInt(ent.dimProps?.primaryUnitsPrecision ?? (db.getSysvar('DIMDEC') ?? 4));
      case 'EXTLINEFIXEDLENSUPPRESS':
        return boolVal(!!ent.dimProps?.extLineFixedLenSuppress);
      case 'EXTLINEFIXEDLEN':
        return makeReal(ent.dimProps?.extLineFixedLen ?? 1.0);
      case 'EXTLINE1POINT':
        return ptVal(getDxfValue(ent.dxf, 13) || [0, 0, 0]);
      case 'EXTLINE2POINT':
        return ptVal(getDxfValue(ent.dxf, 14) || [0, 0, 0]);
      case 'TEXTLINESPACINGFACTOR':
        return makeReal(getDxfValue(ent.dxf, 44) ?? ent.dimProps?.textLineSpacingFactor ?? 1.0);
      case 'LINESPACINGSTYLE':
        return makeInt(getDxfValue(ent.dxf, 73) ?? 1);
      case 'LINESPACINGFACTOR':
        return makeReal(getDxfValue(ent.dxf, 44) ?? 1.0);
      case 'LINESPACINGDISTANCE': {
        const h = getDxfValue(ent.dxf, 40) ?? 2.5;
        const f = getDxfValue(ent.dxf, 44) ?? 1.0;
        return makeReal(h * (5 / 3) * f);
      }
      case 'DRAWINGDIRECTION':
        return makeInt(getDxfValue(ent.dxf, 72) ?? 1);
      case 'MLINESCALE':
        return makeReal(getDxfValue(ent.dxf, 40) ?? 1.0);
      case 'LINEARSCALEFACTOR':
        return makeReal(ent.dimProps?.linearScaleFactor ?? (db.getSysvar('DIMLFAC') ?? 1.0));
      case 'UNITSFORMAT':
        return makeInt(ent.dimProps?.unitsFormat ?? (db.getSysvar('DIMLUNIT') ?? 2));
      case 'TEXTPOSITION':
        return ptVal(getDxfValue(ent.dxf, 11) || getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'TRUECOLOR': {
        const rgb = getDxfValue(ent.dxf, 420);
        const cb = getDxfValue(ent.dxf, 430) || '';
        const [bookName, colorName] = cb.includes('$') ? cb.split('$', 2) : ['', cb];
        const aci = getDxfValue(ent.dxf, 62) ?? 256;
        if (rgb !== undefined) {
          return makeVlaObject('ACCMCOLOR', { colorMethod: 194, colorIndex: aci, red: (rgb >> 16) & 255, green: (rgb >> 8) & 255, blue: rgb & 255, colorName, bookName });
        }
        const cm = aci === 256 ? 192 : (aci === 0 ? 193 : 195);
        return makeVlaObject('ACCMCOLOR', { colorMethod: cm, colorIndex: aci, red: 0, green: 0, blue: 0, colorName, bookName });
      }
      case 'LEADERLENGTH':
        return makeReal(getDxfValue(ent.dxf, 40) ?? 0.0);
      case 'CENTER':
        return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'CIRCUMFERENCE':
        return makeReal(2 * Math.PI * (getDxfValue(ent.dxf, 40) || 0.0));
      case 'DIAMETER':
        return makeReal(2 * (getDxfValue(ent.dxf, 40) || 0.0));
      case 'STARTANGLE':
        if (type === 'ELLIPSE') {
          const u = getDxfValue(ent.dxf, 41) ?? 0.0;
          const r = getDxfValue(ent.dxf, 40) ?? 1.0;
          return makeReal(normAngle(Math.atan2(r * Math.sin(u), Math.cos(u))));
        }
        return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      case 'ENDANGLE':
        if (type === 'ELLIPSE') {
          const u = getDxfValue(ent.dxf, 42) ?? (Math.PI * 2);
          const r = getDxfValue(ent.dxf, 40) ?? 1.0;
          if (Math.abs(u - Math.PI * 2) < 1e-9) return makeReal(Math.PI * 2);
          return makeReal(normAngle(Math.atan2(r * Math.sin(u), Math.cos(u))));
        }
        return makeReal(getDxfValue(ent.dxf, 51) ?? (Math.PI * 2));
      case 'DIRECTIONVECTOR':
        return ptVal(getDxfValue(ent.dxf, 11) || [1, 0, 0]);
      case 'SECONDPOINT': {
        const bp = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const dv = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        return ptVal([bp[0] + dv[0], bp[1] + dv[1], (bp[2] || 0) + (dv[2] || 0)]);
      }
      case 'TYPE':
        if (type === 'LEADER') {
          const arr = (getDxfValue(ent.dxf, 71) ?? 1) !== 0 ? 2 : 0;
          const spl = (getDxfValue(ent.dxf, 72) ?? 0) !== 0 ? 1 : 0;
          return makeInt(arr | spl);
        }
        if (type === 'POLYLINE') {
          const st = getDxfValue(ent.dxf, 75) ?? 0;
          const fl = getDxfValue(ent.dxf, 70) ?? 0;
          if (fl & 8) return makeInt(st === 5 ? 1 : (st === 6 ? 2 : 0)); // 3DPolyline: 0=Simple, 1=Quad, 2=Cubic
          if (fl & 2) return makeInt(1); // FitCurvePoly
          if (st === 5) return makeInt(2); // QuadSplinePoly
          if (st === 6) return makeInt(3); // CubicSplinePoly
          return makeInt(0);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TOTALANGLE': {
        const sa = getDxfValue(ent.dxf, 50) ?? 0.0;
        const ea = getDxfValue(ent.dxf, 51) ?? 0.0;
        let d = ea - sa;
        while (d <= 0) d += Math.PI * 2;
        return makeReal(d);
      }
      case 'ARCLENGTH': {
        const r = getDxfValue(ent.dxf, 40) || 0.0;
        const sa = getDxfValue(ent.dxf, 50) ?? 0.0;
        const ea = getDxfValue(ent.dxf, 51) ?? 0.0;
        let d = ea - sa;
        while (d <= 0) d += Math.PI * 2;
        return makeReal(r * d);
      }
      case 'ANGLE': {
        const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
        return makeReal(normAngle(Math.atan2(p1[1] - p0[1], p1[0] - p0[0])));
      }
      case 'DELTA': {
        const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
        return ptVal([p1[0] - p0[0], p1[1] - p0[1], (p1[2] || 0) - (p0[2] || 0)]);
      }
      case 'NUMBEROFVERTICES':
        if (type === 'POLYLINE') {
          return makeInt((ent.subentities || []).filter(sid => {
            const s = db.getEntityById(sid);
            return s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX';
          }).length);
        }
        return makeInt(type === 'LWPOLYLINE' ? extractLwPolyVerts(ent.dxf).verts.length : 0);
      case 'CONSTANTWIDTH':
        return makeReal(getDxfValue(ent.dxf, 43) || 0.0);
      case 'PATTERNNAME':
        return makeStr(getDxfValue(ent.dxf, 2) || 'SOLID');
      case 'PATTERNSCALE':
      case 'PATTERNSPACE':
        return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'PATTERNANGLE':
        return makeReal(getDxfValue(ent.dxf, 52) ?? 0.0);
      case 'PATTERNTYPE':
        return makeInt(getDxfValue(ent.dxf, 76) ?? 1);
      case 'HATCHSTYLE':
        return makeInt(getDxfValue(ent.dxf, 75) ?? 0);
      case 'PATTERNDOUBLE':
        return boolVal((getDxfValue(ent.dxf, 77) || 0) !== 0);
      case 'NUMBEROFLOOPS':
        return makeInt((ent.hatchLoops || []).length);
      case 'ASSOCIATIVEHATCH':
        return boolVal((getDxfValue(ent.dxf, 71) || 0) !== 0);
      case 'HATCHOBJECTTYPE':
        return makeInt(getDxfValue(ent.dxf, 450) || 0);
      case 'TAGSTRING':
        return makeStr(getDxfValue(ent.dxf, 2) || '');
      case 'FIELDLENGTH':
        if (type !== 'ATTDEF' && type !== 'ATTRIB') throw new UnsupportedError('VLA-GET-FIELDLENGTH', `${type}.FieldLength`);
        return makeInt(getDxfValue(ent.dxf, 73) ?? 0);
      case 'PROMPTSTRING':
        return makeStr(getDxfValue(ent.dxf, 3) || '');
      case 'INVISIBLE':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 1) !== 0);
      case 'CONSTANT':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 2) !== 0);
      case 'VERIFY':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 4) !== 0);
      case 'PRESET':
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & 8) !== 0);
      case 'MODE':
        return makeInt(getDxfValue(ent.dxf, 70) || 0);
      case 'LOCKPOSITION':
        return boolVal((getDxfValue(ent.dxf, 280) ?? 0) !== 0 || (((getDxfValue(ent.dxf, 70) || 0) & 16) !== 0));
      case 'MTEXTATTRIBUTE':
        return boolVal(!!ent.mtextAttribute);
      case 'MTEXTATTRIBUTECONTENT':
        return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'OBLIQUEANGLE':
        return makeReal(getDxfValue(ent.dxf, 51) ?? 0.0);
      case 'SCALEFACTOR':
        if (type === 'IMAGE') return makeReal(ent.imageScale ?? 1.0);
        if (type === 'MLEADERSTYLE') return makeReal(ent.mleaderStyle?.scaleFactor ?? 1.0);
        if (type === 'MULTILEADER') return makeReal(ent.mlProps?.scaleFactor ?? 1.0);
        return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'BACKWARD':
        return boolVal(((getDxfValue(ent.dxf, 71) || 0) & 2) !== 0);
      case 'UPSIDEDOWN':
        return boolVal(((getDxfValue(ent.dxf, 71) || 0) & 4) !== 0);
      case 'ALIGNMENT': {
        const h = getDxfValue(ent.dxf, 72) || 0;
        const v = (type === 'ATTRIB' || type === 'ATTDEF')
          ? (getDxfValue(ent.dxf, 74) ?? 0)
          : (getDxfValue(ent.dxf, 73) ?? 0);
        if (v === 3) return makeInt(6 + Math.max(0, Math.min(2, h)));
        if (v === 2) return makeInt(9 + Math.max(0, Math.min(2, h)));
        if (v === 1) return makeInt(12 + Math.max(0, Math.min(2, h)));
        return makeInt(Math.max(0, Math.min(5, h)));
      }
      case 'ATTACHMENTPOINT':
        return makeInt(getDxfValue(ent.dxf, 71) || 1);
      case 'VERTICALTEXTPOSITION':
        return makeInt(ent.dimProps?.verticalTextPosition ?? 0);
      case 'HORIZONTALTEXTPOSITION':
        return makeInt(ent.dimProps?.horizontalTextPosition ?? 0);
      case 'TEXTGAP':
        return makeReal(ent.dimProps?.textGap ?? 0.09);
      case 'EXTENSIONLINEEXTEND':
        return makeReal(ent.dimProps?.extensionLineExtend ?? 0.18);
      case 'EXTENSIONLINEOFFSET':
        return makeReal(ent.dimProps?.extensionLineOffset ?? 0.0625);
      case 'TEXTALIGNMENTPOINT':
        return ptVal(getDxfValue(ent.dxf, 11) || getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'STARTPOINT': {
        const sp = curveStartParam(ent, db);
        return ptVal(sp !== null ? curvePointAtParam(ent, sp, db) : [0, 0, 0]);
      }
      case 'ENDPOINT': {
        const ep = curveEndParam(ent, db);
        return ptVal(ep !== null ? curvePointAtParam(ent, ep, db) : [0, 0, 0]);
      }
      case 'COORDINATES': {
        if (type === 'POINT') {
          return ptVal(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
        }
        if (type === '3DFACE' || type === 'SOLID' || type === 'TRACE') {
          const flat = [];
          for (const c of [10, 11, 12, 13]) {
            const p = getDxfValue(ent.dxf, c) || getDxfValue(ent.dxf, 12) || [0, 0, 0];
            flat.push(p[0], p[1], p[2] || 0);
          }
          return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
        }
        if (type === 'POLYLINE') {
          const flat = [];
          for (const sid of (ent.subentities || [])) {
            const s = db.getEntityById(sid);
            if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') {
              const p = getDxfValue(s.dxf, 10) || [0, 0, 0];
              flat.push(p[0], p[1], p[2] || 0);
            }
          }
          return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
        }
        if (type === 'LEADER') {
          const flat = [];
          for (const [c, v] of ent.dxf) {
            if (c === 10 && Array.isArray(v)) flat.push(v[0], v[1], v[2] || 0);
          }
          return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
        }
        const { verts } = extractLwPolyVerts(ent.dxf);
        const flat = [];
        for (const v of verts) flat.push(v.x, v.y);
        return rawMode ? arrayToList(flat.map(makeReal)) : makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'VISIBILITYEDGE1':
      case 'VISIBILITYEDGE2':
      case 'VISIBILITYEDGE3':
      case 'VISIBILITYEDGE4': {
        if (type !== '3DFACE') throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const bit = 1 << (Number(prop.slice(-1)) - 1);
        return boolVal(((getDxfValue(ent.dxf, 70) || 0) & bit) === 0);
      }
      case 'COORDINATE': {
        const idx = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
        if (type === 'LEADER') {
          const pts = ent.dxf.filter(([c]) => c === 10).map(([, v]) => v);
          const p = pts[idx] || [0, 0, 0];
          return ptVal(p);
        }
        if (type === 'LWPOLYLINE') {
          const { verts } = extractLwPolyVerts(ent.dxf);
          const v = verts[idx] || { x: 0, y: 0 };
          return rawMode ? arrayToList([makeReal(v.x), makeReal(v.y)]) : makeVariant(8197, makeSafearray(5, [2], [v.x, v.y]));
        }
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          const p = vs[idx] ? (getDxfValue(vs[idx].dxf, 10) || [0, 0, 0]) : [0, 0, 0];
          return ptVal(p);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'MAJORAXIS': {
        const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        return ptVal(maj);
      }
      case 'MINORAXIS': {
        const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
        const n = vNorm(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
        const cx = (n[1] * (maj[2] || 0) - n[2] * maj[1]) * ratio;
        const cy = (n[2] * maj[0] - n[0] * (maj[2] || 0)) * ratio;
        const cz = (n[0] * maj[1] - n[1] * maj[0]) * ratio;
        return ptVal([cx, cy, cz]);
      }
      case 'MAJORRADIUS': {
        const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        return makeReal(Math.hypot(maj[0], maj[1], maj[2] || 0));
      }
      case 'MINORRADIUS': {
        const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
        return makeReal(Math.hypot(maj[0], maj[1], maj[2] || 0) * ratio);
      }
      case 'RADIUSRATIO':
        return makeReal(getDxfValue(ent.dxf, 40) ?? 1.0);
      case 'STARTPARAMETER':
        return makeReal(getDxfValue(ent.dxf, 41) ?? 0.0);
      case 'ENDPARAMETER':
        return makeReal(getDxfValue(ent.dxf, 42) ?? (Math.PI * 2));
      case 'CONTENTBLOCKNAME':
        return makeStr(ent.mlProps?.block || '');
      case 'LEADERCOUNT': {
        const lines = getMLeaderLines(ent);
        const leaders = new Set(lines.map(l => l.leaderIndex ?? 0));
        return makeInt(leaders.size);
      }
      case 'BACKGROUNDCOLOR': {
        const bc = ent.hatchBgColor || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...bc });
      }
      case 'TEXTPREFIX':
        return makeStr(ent.dimProps?.textPrefix || '');
      case 'TEXTSUFFIX':
        return makeStr(ent.dimProps?.textSuffix || '');
      case 'ARROWHEAD1TYPE':
        return makeInt(ent.dimProps?.arrowhead1Type ?? 0);
      case 'ARROWHEAD2TYPE':
        return makeInt(ent.dimProps?.arrowhead2Type ?? 0);
      case 'ARROWHEADTYPE':
        return makeInt(ent.dimProps?.arrowheadType ?? ent.dimProps?.arrowhead1Type ?? 0);
      case 'ARROWHEADBLOCK':
        return makeStr(ent.dimProps?.arrowheadBlock || '');
      case 'ARROWHEAD1BLOCK':
        return makeStr(ent.dimProps?.arrowhead1Block || ent.dimProps?.arrowheadBlock || '');
      case 'ARROWHEAD2BLOCK':
        return makeStr(ent.dimProps?.arrowhead2Block || ent.dimProps?.arrowheadBlock || '');
      case 'DECIMALSEPARATOR':
        return makeStr(ent.dimProps?.decimalSeparator || '.');
      case 'SUPPRESSLEADINGZEROS':
        return boolVal(!!ent.dimProps?.suppressLeadingZeros);
      case 'SUPPRESSTRAILINGZEROS':
        return boolVal(!!ent.dimProps?.suppressTrailingZeros);
      case 'ALTUNITS':
        return boolVal(!!ent.dimProps?.altUnits);
      case 'ALTUNITSPRECISION':
        return makeInt(ent.dimProps?.altUnitsPrecision ?? 2);
      case 'ALTUNITSSCALE':
        return makeReal(ent.dimProps?.altUnitsScale ?? 25.4);
      case 'TOLERANCEDISPLAY':
        return makeInt(ent.dimProps?.toleranceDisplay ?? 0);
      case 'TOLERANCELOWERLIMIT':
        return makeReal(ent.dimProps?.toleranceLowerLimit ?? 0.0);
      case 'TOLERANCEUPPERLIMIT':
        return makeReal(ent.dimProps?.toleranceUpperLimit ?? 0.0);
      case 'TOLERANCEPRECISION':
        return makeInt(ent.dimProps?.tolerancePrecision ?? 4);
      case 'TOLERANCEHEIGHTSCALE':
        return makeReal(ent.dimProps?.toleranceHeightScale ?? 1.0);
      case 'TOLERANCEJUSTIFICATION':
        return makeInt(ent.dimProps?.toleranceJustification ?? 1);
      case 'TOLERANCESUPPRESSLEADINGZEROS':
        return boolVal(!!ent.dimProps?.toleranceSuppressLeadingZeros);
      case 'TOLERANCESUPPRESSTRAILINGZEROS':
        return boolVal(!!ent.dimProps?.toleranceSuppressTrailingZeros);
      case 'GRADIENTNAME':
        return makeStr(ent.hatchGradient?.name || 'LINEAR');
      case 'GRADIENTANGLE':
        return makeReal(ent.hatchGradient?.angle ?? 0.0);
      case 'GRADIENTCENTERED':
        return boolVal(ent.hatchGradient?.centered !== false);
      case 'GRADIENTCOLOR1':
        return makeVlaObject('ACCMCOLOR', { ...(ent.hatchGradient?.color1 || { colorMethod: 194, colorIndex: 5, red: 0, green: 0, blue: 255, colorName: '', bookName: '' }) });
      case 'GRADIENTCOLOR2':
        return makeVlaObject('ACCMCOLOR', { ...(ent.hatchGradient?.color2 || { colorMethod: 194, colorIndex: 2, red: 255, green: 255, blue: 0, colorName: '', bookName: '' }) });
      case 'TEXTMOVEMENT':
        return makeInt(ent.dimProps?.textMovement ?? 0);
      case 'TEXTINSIDE':
        return boolVal(!!ent.dimProps?.textInside);
      case 'TEXTINSIDEALIGN':
        return boolVal(ent.dimProps?.textInsideAlign !== false);
      case 'TEXTOUTSIDEALIGN':
        return boolVal(ent.dimProps?.textOutsideAlign !== false);
      case 'EXTLINE1SUPPRESS':
        return boolVal(!!ent.dimProps?.extLine1Suppress);
      case 'EXTLINE2SUPPRESS':
        return boolVal(!!ent.dimProps?.extLine2Suppress);
      case 'DIMLINE1SUPPRESS':
        return boolVal(!!ent.dimProps?.dimLine1Suppress);
      case 'DIMLINE2SUPPRESS':
        return boolVal(!!ent.dimProps?.dimLine2Suppress);
      case 'PERIMETER': {
        if (type === 'REGION') return makeReal(ent.regionData?.perimeter ?? 0.0);
        if (type === 'HATCH') return makeReal(ent.hatchPerimeter ?? 0.0);
        if (type === 'LWPOLYLINE' || type === 'POLYLINE' || type === 'CIRCLE' || type === 'ELLIPSE' || type === 'ARC' || type === 'LINE') {
          const ep = curveEndParam(ent, db);
          return makeReal(ep !== null ? (curveDistAtParam(ent, ep, db) || 0.0) : 0.0);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'MVERTEXCOUNT':
        if (type === 'POLYLINE') return makeInt(getDxfValue(ent.dxf, 71) ?? 0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'NVERTEXCOUNT':
        if (type === 'POLYLINE') return makeInt(getDxfValue(ent.dxf, 72) ?? 0);
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'CENTROID': {
        if (type === 'REGION') {
          const c = ent.regionData?.centroid || [0, 0];
          return rawMode ? arrayToList([makeReal(c[0]), makeReal(c[1])]) : makeVariant(8197, makeSafearray(5, [2], [c[0], c[1]]));
        }
        throw new LispError(`ActiveX Server returned the error: unknown name: Centroid`);
      }
      case 'MOMENTOFINERTIA': {
        if (type === 'REGION') {
          const m = ent.regionData?.momentOfInertia || [0, 0];
          return rawMode ? arrayToList([makeReal(m[0]), makeReal(m[1])]) : makeVariant(8197, makeSafearray(5, [2], [m[0], m[1]]));
        }
        throw new LispError(`ActiveX Server returned the error: unknown name: MomentOfInertia`);
      }
      case 'PRODUCTOFINERTIA': {
        if (type === 'REGION') return makeReal(ent.regionData?.productOfInertia ?? 0.0);
        throw new LispError(`ActiveX Server returned the error: unknown name: ProductOfInertia`);
      }
      case 'PRINCIPALMOMENTS': {
        if (type === 'REGION') {
          const pm = ent.regionData?.principalMoments || [0, 0];
          return rawMode ? arrayToList([makeReal(pm[0]), makeReal(pm[1])]) : makeVariant(8197, makeSafearray(5, [2], [pm[0], pm[1]]));
        }
        throw new LispError(`ActiveX Server returned the error: unknown name: PrincipalMoments`);
      }
      case 'PRINCIPALDIRECTIONS': {
        if (type === 'REGION') {
          const pd = ent.regionData?.principalDirections || [1, 0, 0, 1];
          return rawMode ? arrayToList(pd.map(makeReal)) : makeVariant(8197, makeSafearray(5, [4], pd));
        }
        throw new LispError(`ActiveX Server returned the error: unknown name: PrincipalDirections`);
      }
      case 'RADIOFGYRATION':
      case 'RADIIOFGYRATION': {
        if (type === 'REGION') {
          const rg = ent.regionData?.radiiOfGyration || [0, 0];
          return rawMode ? arrayToList([makeReal(rg[0]), makeReal(rg[1])]) : makeVariant(8197, makeSafearray(5, [2], [rg[0], rg[1]]));
        }
        throw new LispError(`ActiveX Server returned the error: unknown name: RadiiOfGyration`);
      }
      case 'COLORINDEX':
        throw new LispError(`ActiveX Server returned the error: unknown name: ColorIndex`);
      case 'COLUMNWIDTH': {
        if (type === 'ACAD_TABLE') {
          const col = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
          return makeReal(ent.tableData?.colWidths?.[col] ?? ent.tableData?.defaultColWidth ?? 2.5);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'ROWHEIGHT': {
        if (type === 'ACAD_TABLE') {
          const row = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
          return makeReal(ent.tableData?.rowHeights?.[row] ?? ent.tableData?.defaultRowHeight ?? 0.5);
        }
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      default:
        throw new UnsupportedError(`VLA-GET-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
    }
  }

  throw new UnsupportedError(`VLA-GET-${prop}`, `${obj.kind}.${prop}`);
}

export function vlaPutProperty(session, obj, propName, val, extraArgs = []) {
  try {
    return vlaPutPropertyImpl(session, obj, propName, val, extraArgs);
  } catch (err) {
    if (isVlaClassMismatch(err) && IMPLEMENTED_VLA_PROPS.has(String(propName).toUpperCase())) {
      throw new LispError(`ActiveX Server returned the error: unknown name: ${propName}`);
    }
    throw err;
  }
}

function vlaPutPropertyImpl(session, obj, propName, val, extraArgs = []) {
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
    if (prop === 'WINDOWSTATE') { session.windowState = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'WIDTH') { (session.appWindow ||= { width: 1440, height: 900, left: 0, top: 0 }).width = Math.max(100, Math.trunc(numVal(val))); return NIL; }
    if (prop === 'HEIGHT') { (session.appWindow ||= { width: 1440, height: 900, left: 0, top: 0 }).height = Math.max(100, Math.trunc(numVal(val))); return NIL; }
    if (prop === 'WINDOWLEFT') { (session.appWindow ||= { width: 1440, height: 900, left: 0, top: 0 }).left = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'WINDOWTOP') { (session.appWindow ||= { width: 1440, height: 900, left: 0, top: 0 }).top = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'VISIBLE') { session.appVisible = isVlaTrue(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Application.${prop}`);
  }

  if (obj.kind === 'HYPERLINK') {
    const hl = obj.ref;
    if (prop === 'URL') { hl.url = strVal(val); return NIL; }
    if (prop === 'URLDESCRIPTION') { hl.description = strVal(val); return NIL; }
    if (prop === 'URLNAMEDLOCATION') { hl.urlNamedLocation = strVal(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Hyperlink.${prop}`);
  }
  if (obj.kind === 'LAYERSTATEMANAGER') {
    const targetDb = resolveDocByRef(session, obj.ref?.docRef ?? obj.meta?.docRef ?? 0);
    if (prop === 'MASK') {
      const name = extraArgs.length > 0 ? strVal(extraArgs[0]).toUpperCase() : '';
      const st = targetDb.layerStates?.get(name);
      if (!st) throw new LispError(`Layer state not found: ${name}`);
      st.mask = Math.trunc(numVal(val));
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `LayerStateManager.${prop}`);
  }

  if (obj.kind === 'MATERIAL') {
    db.materials ||= new Map([['GLOBAL', { name: 'Global', description: '' }], ['BYLAYER', { name: 'ByLayer', description: '' }], ['BYBLOCK', { name: 'ByBlock', description: '' }]]);
    const key = String(obj.ref).toUpperCase();
    const rec = db.materials.get(key);
    if (!rec) throw new LispError(`Material not found: ${obj.ref}`);
    if (prop === 'DESCRIPTION') { rec.description = strVal(val); db.modified = true; return NIL; }
    if (prop === 'NAME') {
      const n = strVal(val);
      db.materials.delete(key);
      rec.name = n;
      db.materials.set(n.toUpperCase(), rec);
      obj.ref = n;
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Material.${prop}`);
  }

  if (obj.kind === 'LAYER') {
    const lyr = db.tables.LAYER.get(String(obj.ref).toUpperCase());
    if (!lyr) throw new LispError(`Layer not found: ${obj.ref}`);
    const flags = getDxfValue(lyr.dxf, 70) || 0;
    const col = getDxfValue(lyr.dxf, 62) ?? 7;
    if (prop === 'NAME') {
      const newName = strVal(val);
      const oldUpper = lyr.name.toUpperCase();
      const newUpper = newName.toUpperCase();
      if (oldUpper === '0' && newUpper !== '0') {
        throw new LispError('Cannot rename layer 0');
      }
      const existing = db.tables.LAYER.get(newUpper);
      if (existing && existing !== lyr) {
        throw new LispError(`Automation Error. Duplicate key: ${newName}`);
      }
      db.tables.LAYER.delete(oldUpper);
      lyr.name = newName;
      setDxfPair(lyr.dxf, 2, newName);
      db.tables.LAYER.set(newUpper, lyr);
      obj.ref = newName;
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
    if (prop === 'VIEWPORTDEFAULT') {
      const on = isVlaTrue(val);
      setDxfPair(lyr.dxf, 70, on ? (flags | 2) : (flags & ~2));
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
      const rawC = (val?.tag === 'STR' && val.value.trim() !== '' && Number.isFinite(Number(val.value))) ? Number(val.value) : numVal(val);
      const c = Math.abs(Math.trunc(rawC));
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
      const rawLw = (val?.tag === 'STR' && val.value.trim() !== '' && Number.isFinite(Number(val.value))) ? Number(val.value) : numVal(val);
      setDxfPair(lyr.dxf, 370, Math.trunc(rawLw));
      return NIL;
    }
    if (prop === 'DESCRIPTION') {
      lyr.description = strVal(val);
      return NIL;
    }
    if (prop === 'PLOTSTYLENAME') {
      lyr.plotStyleName = strVal(val);
      return NIL;
    }
    if (prop === 'TRUECOLOR' && val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') {
      const c = val.ref;
      const curCol = getDxfValue(lyr.dxf, 62) ?? 7;
      const sign = curCol < 0 ? -1 : 1;
      if (c.colorMethod === 194) {
        setDxfPair(lyr.dxf, 420, ((c.red & 255) << 16) | ((c.green & 255) << 8) | (c.blue & 255));
        if (c.bookName || c.colorName) setDxfPair(lyr.dxf, 430, `${c.bookName || ''}$${c.colorName || ''}`);
        else lyr.dxf = lyr.dxf.filter(([k]) => k !== 430);
      } else {
        lyr.dxf = lyr.dxf.filter(([k]) => k !== 420 && k !== 430);
        const ci = Math.max(1, Math.min(255, Math.abs(c.colorIndex || 7)));
        setDxfPair(lyr.dxf, 62, sign * ci);
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Layer.${prop}`);
  }

  if (obj.kind === 'BLOCK') {
    let blk = null;
    for (const b of db.tables.BLOCK.values()) {
      if (b.name === String(obj.ref)) { blk = b; break; }
    }
    if (!blk) blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
    if (!blk) throw new LispError(`Block not found: ${obj.ref}`);
    if (prop === 'NAME') {
      const newName = strVal(val);
      const oldUpper = blk.name.toUpperCase();
      const newUpper = newName.toUpperCase();
      const existing = db.tables.BLOCK.get(newUpper);
      if (existing && existing !== blk) {
        throw new LispError(`Automation Error. Duplicate key: ${newName}`);
      }
      for (const [k, v] of db.tables.BLOCK.entries()) {
        if (v === blk) { db.tables.BLOCK.delete(k); break; }
      }
      blk.name = newName;
      setDxfPair(blk.dxf, 2, newName);
      db.tables.BLOCK.set(newUpper, blk);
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
    if (prop === 'EXPLODABLE') {
      blk.explodable = isVlaTrue(val);
      return NIL;
    }
    if (prop === 'BLOCKSCALING') {
      blk.blockScaling = Math.trunc(numVal(val)) ? 1 : 0;
      return NIL;
    }
    if (prop === 'UNITS') {
      blk.units = Math.trunc(numVal(val));
      return NIL;
    }
    if (prop === 'ORIGIN') {
      blk.basePoint = extractPtArg(val);
      setDxfPair(blk.dxf, 10, blk.basePoint);
      return NIL;
    }
    if (prop === 'PATH') {
      if (!blk.isXref && ((getDxfValue(blk.dxf, 70) || 0) & 4) === 0) {
        throw new LispError(`Block "${blk.name}" is not an Xref; Path property is read-only`);
      }
      const nextPath = strVal(val);
      blk.xrefPath = nextPath;
      setDxfPair(blk.dxf, 1, nextPath);
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Block.${prop}`);
  }

  if (obj.kind.startsWith('PREF_')) {
    const rawSec = obj.kind.slice(5);
    const secKey = Object.keys(session.preferences || {}).find(k => k.toUpperCase() === rawSec) || rawSec.toLowerCase();
    if (!session.preferences[secKey]) session.preferences[secKey] = {};
    const existing = Object.keys(session.preferences[secKey]).find(k => k.toUpperCase() === prop);
    const key = existing || prop.toLowerCase();
    const unwrapped = val.tag === 'VARIANT' ? val.value : val;
    if (unwrapped.tag === 'STR') session.preferences[secKey][key] = unwrapped.value;
    else if (isNum(unwrapped)) session.preferences[secKey][key] = unwrapped.value;
    else session.preferences[secKey][key] = isVlaTrue(unwrapped);
    if (secKey === 'files' && key.toUpperCase() === 'SUPPORTPATH' && typeof session.preferences[secKey][key] === 'string') {
      const sp = session.preferences[secKey][key];
      const parts = sp.split(';').map(s => s.trim()).filter(Boolean);
      if (parts.length && session.vfs) session.vfs.searchPaths = parts;
      session.db.setSysvar('ACADPREFIX', sp);
    }
    if (secKey === 'display' && key.toUpperCase() === 'HISTORYLINES' && session.envVars) {
      session.envVars.set('CMDHISTLINES', String(Math.trunc(Number(session.preferences[secKey][key]) || 400)));
    }
    return NIL;
  }

  if (obj.kind === 'TOOLBAR') {
    const tb = obj.ref;
    if (prop === 'VISIBLE') { tb.visible = isVlaTrue(val); return NIL; }
    if (prop === 'HELPSTRING') { tb.helpString = strVal(val); return NIL; }
    if (prop === 'NAME') { tb.name = strVal(val); return NIL; }
    if (prop === 'LEFT') { tb.left = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'TOP') { tb.top = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'FLOATINGROWS') { tb.floatingRows = Math.trunc(numVal(val)); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Toolbar.${prop}`);
  }
  if (obj.kind === 'TOOLBARITEM') {
    const it = obj.ref;
    if (prop === 'NAME') { it.name = strVal(val); return NIL; }
    if (prop === 'LABEL') { it.label = strVal(val); return NIL; }
    if (prop === 'MACRO') { it.macro = strVal(val); return NIL; }
    if (prop === 'HELPSTRING') { it.helpString = strVal(val); return NIL; }
    if (prop === 'TAGSTRING') { it.tagString = strVal(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `ToolbarItem.${prop}`);
  }
  if (obj.kind === 'POPUPMENU') {
    const pm = obj.ref;
    if (prop === 'NAME') { pm.name = strVal(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `PopupMenu.${prop}`);
  }
  if (obj.kind === 'POPUPMENUITEM') {
    const it = obj.ref;
    if (prop === 'LABEL') { it.label = strVal(val); return NIL; }
    if (prop === 'MACRO') { it.macro = strVal(val); return NIL; }
    if (prop === 'HELPSTRING') { it.helpString = strVal(val); return NIL; }
    if (prop === 'CHECK') { it.check = isVlaTrue(val); return NIL; }
    if (prop === 'ENABLE') { it.enable = isVlaTrue(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `PopupMenuItem.${prop}`);
  }

  if (obj.kind === 'PLOTCONFIGURATION') {
    const pc = db.plotConfigurations?.get(String(obj.ref).toUpperCase());
    if (!pc) throw new LispError(`PlotConfiguration not found: ${obj.ref}`);
    if (prop === 'CONFIGNAME') { pc.configName = strVal(val); return NIL; }
    if (prop === 'CANONICALMEDIANAME') { pc.canonicalMediaName = strVal(val); return NIL; }
    if (prop === 'STYLESHEET') { pc.styleSheet = strVal(val); return NIL; }
    if (prop === 'PLOTTYPE') { pc.plotType = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'PAPERUNITS') { pc.paperUnits = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'PLOTROTATION') { pc.plotRotation = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'CENTERPLOT') { pc.centerPlot = isVlaTrue(val); return NIL; }
    if (prop === 'STANDARDSCALE') { pc.standardScale = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'USESTANDARDSCALE') { pc.useStandardScale = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHPLOTSTYLES') { pc.plotWithPlotStyles = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHLINEWEIGHTS') { pc.plotWithLineweights = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTHIDDEN') { pc.plotHidden = isVlaTrue(val); return NIL; }
    if (prop === 'SHOWPLOTSTYLES') { pc.showPlotStyles = isVlaTrue(val); return NIL; }
    if (prop === 'SCALELINEWEIGHTS') { pc.scaleLineweights = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTVIEWPORTBORDERS') { pc.plotViewportBorders = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTVIEWPORTSFIRST') { pc.plotViewportsFirst = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTPAPERSPACELAST') { pc.plotPaperSpaceLast = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHTRANSPARENCY') { pc.plotWithTransparency = isVlaTrue(val); return NIL; }
    if (prop === 'VIEWTOPLOT') { pc.viewToPlot = strVal(val); return NIL; }
    if (prop === 'NAME') {
      const nn = strVal(val);
      db.plotConfigurations.delete(pc.name.toUpperCase());
      pc.name = nn;
      db.plotConfigurations.set(nn.toUpperCase(), pc);
      obj.ref = nn;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `PlotConfiguration.${prop}`);
  }

  if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (prop === 'ORIGIN') { u.org = extractPtArg(val); setDxfPair(u.dxf, 10, u.org); db.modified = true; return NIL; }
    if (prop === 'XVECTOR') { u.xdir = extractPtArg(val); setDxfPair(u.dxf, 11, u.xdir); db.modified = true; return NIL; }
    if (prop === 'YVECTOR') { u.ydir = extractPtArg(val); setDxfPair(u.dxf, 12, u.ydir); db.modified = true; return NIL; }
    if (prop === 'NAME') {
      const nn = strVal(val);
      db.tables.UCS.delete(u.name.toUpperCase());
      u.name = nn;
      setDxfPair(u.dxf, 2, nn);
      db.tables.UCS.set(nn.toUpperCase(), u);
      obj.ref = nn;
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `UCS.${prop}`);
  }

  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (prop === 'TABORDER') {
      lay.tabOrder = Math.max(0, Math.trunc(numVal(val)));
      db.modified = true;
      return NIL;
    }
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
    if (prop === 'PLOTHIDDEN') { lay.plotHidden = isVlaTrue(val); return NIL; }
    if (prop === 'SHOWPLOTSTYLES') { lay.showPlotStyles = isVlaTrue(val); return NIL; }
    if (prop === 'SCALELINEWEIGHTS') { lay.scaleLineweights = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTVIEWPORTBORDERS') { lay.plotViewportBorders = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTVIEWPORTSFIRST') { lay.plotViewportsFirst = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTPAPERSPACELAST') { lay.plotPaperSpaceLast = isVlaTrue(val); return NIL; }
    if (prop === 'PLOTWITHTRANSPARENCY') { lay.plotWithTransparency = isVlaTrue(val); return NIL; }
    if (prop === 'VIEWTOPLOT') { lay.viewToPlot = strVal(val); return NIL; }
    if (prop === 'PLOTORIGIN') { lay.plotOrigin = extractPtArg(val).slice(0, 2); return NIL; }
    if (prop === 'NAME') {
      const newName = strVal(val);
      const oldUpper = lay.name.toUpperCase();
      db.layouts.delete(lay.name);
      lay.name = newName;
      db.layouts.set(newName, lay);
      obj.ref = newName;
      for (const e of db.entities) {
        if ((e.space || '').toUpperCase() === oldUpper) {
          e.space = newName;
          setDxfPair(e.dxf, 410, newName);
        }
      }
      if ((db.getSysvar('CTAB') || '').toUpperCase() === oldUpper) db.sysvars.set('CTAB', newName);
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Layout.${prop}`);
  }

  if (obj.kind === 'DOCUMENT' || obj.kind === 'DBX_DOC') {
    if (prop === 'ACTIVESPACE') {
      const nextTile = Math.trunc(numVal(val)) === 1 ? 1 : 0;
      const prevTile = db.getSysvar('TILEMODE') === 1 ? 1 : 0;
      if (nextTile !== prevTile) {
        if (prevTile === 1) db._elevModel = Number(db.getSysvar('ELEVATION') ?? 0);
        else db._elevPaper = Number(db.getSysvar('ELEVATION') ?? 0);
        db.setSysvar('TILEMODE', nextTile);
        if (nextTile === 1 && db._elevModel !== undefined) db.setSysvar('ELEVATION', db._elevModel);
        else if (nextTile === 0 && db._elevPaper !== undefined) db.setSysvar('ELEVATION', db._elevPaper);
      } else {
        db.setSysvar('TILEMODE', nextTile);
      }
      return NIL;
    }
    if (prop === 'ACTIVELAYER') {
      const lyrName = val?.tag === 'VLA-OBJECT' && val.kind === 'LAYER' ? String(val.ref) : strVal(val);
      if (!db.tables.LAYER.has(lyrName.toUpperCase())) throw new LispError(`Layer not found: ${lyrName}`);
      db.setSysvar('CLAYER', db.tables.LAYER.get(lyrName.toUpperCase()).name);
      return NIL;
    }
    if (prop === 'ACTIVEMATERIAL') {
      db.activeMaterial = strVal(val);
      return NIL;
    }
    if (prop === 'ACTIVETEXTSTYLE') {
      const stName = val?.tag === 'VLA-OBJECT' && val.kind === 'TEXTSTYLE' ? String(val.ref) : strVal(val);
      if (!db.tables.STYLE.has(stName.toUpperCase())) throw new LispError(`TextStyle not found: ${stName}`);
      db.setSysvar('TEXTSTYLE', db.tables.STYLE.get(stName.toUpperCase()).name);
      return NIL;
    }
    if (prop === 'ACTIVELINETYPE') {
      const ltName = val?.tag === 'VLA-OBJECT' && val.kind === 'LINETYPE' ? String(val.ref) : strVal(val);
      db.setSysvar('CELTYPE', ltName);
      return NIL;
    }
    if (prop === 'ACTIVELAYOUT') {
      const layName = val?.tag === 'VLA-OBJECT' && val.kind === 'LAYOUT' ? String(val.ref) : strVal(val);
      const nextTile = layName.toUpperCase() === 'MODEL' ? 1 : 0;
      const prevTile = db.getSysvar('TILEMODE') === 1 ? 1 : 0;
      if (nextTile !== prevTile) {
        if (prevTile === 1) db._elevModel = Number(db.getSysvar('ELEVATION') ?? 0);
        else db._elevPaper = Number(db.getSysvar('ELEVATION') ?? 0);
      }
      db.setSysvar('TILEMODE', nextTile);
      db.setSysvar('CTAB', layName);
      if (nextTile !== prevTile) {
        if (nextTile === 1 && db._elevModel !== undefined) db.setSysvar('ELEVATION', db._elevModel);
        else if (nextTile === 0 && db._elevPaper !== undefined) db.setSysvar('ELEVATION', db._elevPaper);
      }
      return NIL;
    }
    if (prop === 'MSPACE') {
      if (db.getSysvar('TILEMODE') === 0) {
        db.setSysvar('CVPORT', isVlaTrue(val) ? 2 : 1);
      }
      return NIL;
    }
    if (prop === 'ACTIVEDIMSTYLE') {
      const dsName = val?.tag === 'VLA-OBJECT' && val.kind === 'DIMSTYLE' ? String(val.ref) : strVal(val);
      const rec = db.ensureDimStyle(dsName);
      db.setSysvar('DIMSTYLE', rec.name);
      if (rec.dimvars) {
        for (const [k, v] of Object.entries(rec.dimvars)) {
          db.setSysvar(k, Array.isArray(v) ? [...v] : v);
        }
      }
      return NIL;
    }
    if (prop === 'ACTIVEUCS') {
      const uName = val?.tag === 'VLA-OBJECT' && val.kind === 'UCS' ? String(val.ref) : strVal(val);
      const rec = db.tables.UCS.get(uName.toUpperCase());
      if (rec) db.setUcs(rec.org, rec.xdir, rec.ydir);
      return NIL;
    }
    if (prop === 'ACTIVEVIEWPORT') {
      if (val?.tag === 'VLA-OBJECT' && val.kind === 'ACTIVEVPORT') {
        db.activeVportIdx = typeof val.ref === 'number' ? val.ref : 0;
        const vpRec = db.vports?.[db.activeVportIdx];
        if (vpRec) {
          if (vpRec.center) db.setSysvar('VIEWCTR', vpRec.center);
          if (vpRec.height) db.setSysvar('VIEWSIZE', vpRec.height);
          if (vpRec.direction) db.setSysvar('VIEWDIR', vpRec.direction);
        }
      }
      return NIL;
    }
    if (prop === 'WINDOWSTATE') {
      session.windowState = Math.trunc(numVal(val));
      return NIL;
    }
    if (prop === 'ELEVATIONMODELSPACE') {
      const ev = numVal(val);
      db._elevModel = ev;
      if (db.getSysvar('TILEMODE') === 1) db.setSysvar('ELEVATION', ev);
      db.modified = true;
      return NIL;
    }
    if (prop === 'ELEVATIONPAPERSPACE') {
      const ev = numVal(val);
      db._elevPaper = ev;
      if (db.getSysvar('TILEMODE') === 0) db.setSysvar('ELEVATION', ev);
      db.modified = true;
      return NIL;
    }
    if (prop === 'LIMITS') {
      let raw = val;
      if (raw && raw.tag === 'VARIANT') raw = raw.value;
      let arr = [];
      if (raw?.tag === 'SAFEARRAY') arr = raw.data.map(x => (x && isNum(x)) ? x.value : Number(x));
      else if (raw?.tag === 'CONS') arr = listToArray(raw).map(numVal);
      if (arr.length < 4 || arr.slice(0, 4).some(n => !Number.isFinite(n))) {
        throw new LispError('Document.Limits requires 4 numeric coordinates (minX minY maxX maxY)');
      }
      db.setSysvar('LIMMIN', [arr[0], arr[1]]);
      db.setSysvar('LIMMAX', [arr[2], arr[3]]);
      db.modified = true;
      return NIL;
    }
  }

  if (obj.kind === 'SUMMARYINFO') {
    if (!db.summaryInfo) db.summaryInfo = { custom: new Map() };
    const map = { AUTHOR: 'author', COMMENTS: 'comments', HYPERLINKBASE: 'hyperlinkBase', KEYWORDS: 'keywords', LASTSAVEDBY: 'lastSavedBy', REVISIONNUMBER: 'revisionNumber', SUBJECT: 'subject', TITLE: 'title' };
    if (prop in map) { db.summaryInfo[map[prop]] = strVal(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `SummaryInfo.${prop}`);
  }

  if (obj.kind === 'ACTIVEVPORT') {
    if (!db.vports || db.vports.length === 0) {
      db.vports = [{ name: '*Active', center: db.getSysvar('VIEWCTR') || [0, 0, 0], height: db.getSysvar('VIEWSIZE') || 200.0, width: (db.getSysvar('VIEWSIZE') || 200.0) * 1.5, direction: db.getSysvar('VIEWDIR') || [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
    }
    const vpRec = db.vports[obj.ref] || db.vports[0];
    if (prop === 'CENTER') { const p = extractPtArg(val); vpRec.center = p; db.setSysvar('VIEWCTR', p); return NIL; }
    if (prop === 'HEIGHT') { const h = numVal(val); vpRec.height = h; db.setSysvar('VIEWSIZE', h); return NIL; }
    if (prop === 'WIDTH') { vpRec.width = numVal(val); return NIL; }
    if (prop === 'DIRECTION') { const d = extractPtArg(val); vpRec.direction = d; db.setSysvar('VIEWDIR', d); return NIL; }
    if (prop === 'TARGET') { vpRec.target = extractPtArg(val); return NIL; }
    if (prop === 'GRIDON') { db.setSysvar('GRIDMODE', isVlaTrue(val) ? 1 : 0); return NIL; }
    if (prop === 'SNAPON') { db.setSysvar('SNAPMODE', isVlaTrue(val) ? 1 : 0); return NIL; }
    if (prop === 'ORTHOON') { db.setSysvar('ORTHOMODE', isVlaTrue(val) ? 1 : 0); return NIL; }
    if (prop === 'UCSICONON') {
      const on = isVlaTrue(val);
      vpRec.ucsIconOn = on;
      const cur = db.getSysvar('UCSICON') ?? 3;
      db.setSysvar('UCSICON', on ? (cur | 1) : (cur & ~1));
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `ActiveViewport.${prop}`);
  }

  if (obj.kind === 'VIEW') {
    const vw = db.tables.VIEW.get(String(obj.ref).toUpperCase());
    if (!vw) throw new LispError(`View not found: ${obj.ref}`);
    if (prop === 'HEIGHT') { vw.height = numVal(val); return NIL; }
    if (prop === 'WIDTH') { vw.width = numVal(val); return NIL; }
    if (prop === 'CENTER') { vw.center = extractPtArg(val); return NIL; }
    if (prop === 'TARGET') { vw.target = extractPtArg(val); return NIL; }
    if (prop === 'DIRECTION') { vw.direction = extractPtArg(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `View.${prop}`);
  }

  if (obj.kind === 'PLOT') {
    if (!session.plotState) session.plotState = { numberOfCopies: 1, quietErrorMode: true, batchPlotProgress: false, layoutsToPlot: [] };
    if (prop === 'NUMBEROFCOPIES') { session.plotState.numberOfCopies = Math.max(1, Math.trunc(numVal(val))); return NIL; }
    if (prop === 'QUIETERRORMODE') { session.plotState.quietErrorMode = isVlaTrue(val); return NIL; }
    if (prop === 'BATCHPLOTPROGRESS') { session.plotState.batchPlotProgress = isVlaTrue(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Plot.${prop}`);
  }

  if (obj.kind === 'TEXTSTYLE') {
    const rec = db.tables.STYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`TextStyle not found: ${obj.ref}`);
    if (prop === 'NAME') {
      const newName = strVal(val);
      const oldUpper = rec.name.toUpperCase();
      const newUpper = newName.toUpperCase();
      if (oldUpper === 'STANDARD' && newUpper !== 'STANDARD') {
        throw new LispError('Cannot rename Standard text style');
      }
      const existing = db.tables.STYLE.get(newUpper);
      if (existing && existing !== rec) {
        throw new LispError(`Automation Error. Duplicate key: ${newName}`);
      }
      db.tables.STYLE.delete(oldUpper);
      rec.name = newName;
      setDxfPair(rec.dxf, 2, newName);
      db.tables.STYLE.set(newUpper, rec);
      obj.ref = newName;
      for (const e of db.entities) {
        const st = getDxfValue(e.dxf, 7);
        if (st && st.toUpperCase() === oldUpper) setDxfPair(e.dxf, 7, newName);
      }
      if ((db.getSysvar('TEXTSTYLE') || '').toUpperCase() === oldUpper) {
        db.setSysvar('TEXTSTYLE', newName);
      }
      return NIL;
    }
    if (prop === 'FONTFILE') { setDxfPair(rec.dxf, 3, strVal(val)); return NIL; }
    if (prop === 'BIGFONTFILE') { setDxfPair(rec.dxf, 4, strVal(val)); return NIL; }
    if (prop === 'HEIGHT') { setDxfPair(rec.dxf, 40, numVal(val)); return NIL; }
    if (prop === 'LASTHEIGHT') { rec.lastHeight = numVal(val); setDxfPair(rec.dxf, 42, rec.lastHeight); return NIL; }
    if (prop === 'WIDTH') { setDxfPair(rec.dxf, 41, numVal(val)); return NIL; }
    if (prop === 'OBLIQUEANGLE') { setDxfPair(rec.dxf, 50, numVal(val)); return NIL; }
    if (prop === 'TEXTGENERATIONFLAG') { setDxfPair(rec.dxf, 71, Math.trunc(numVal(val))); return NIL; }
    if (prop === 'BOLD') { rec.bold = isVlaTrue(val); if (rec.fontInfo) rec.fontInfo.bold = rec.bold; return NIL; }
    if (prop === 'ITALIC') { rec.italic = isVlaTrue(val); if (rec.fontInfo) rec.fontInfo.italic = rec.italic; return NIL; }
    if (prop === 'ANNOTATIVE') { rec.annotative = isVlaTrue(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `TextStyle.${prop}`);
  }

  if (obj.kind === 'ACCMCOLOR') {
    const c = obj.ref;
    if (prop === 'COLORMETHOD') { c.colorMethod = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'COLORINDEX') {
      const ci = Math.trunc(numVal(val));
      c.colorIndex = ci;
      c.colorMethod = ci === 256 ? 192 : (ci === 0 ? 193 : 195);
      c.colorName = ''; c.bookName = '';
      return NIL;
    }
    if (prop === 'ENTITYCOLOR') {
      const n = Math.trunc(numVal(val));
      const cm = (n >>> 24) & 255;
      if (cm >= 192 && cm <= 198) c.colorMethod = cm;
      if (c.colorMethod === 195) { c.colorIndex = n & 255; }
      else if (c.colorMethod === 192) { c.colorIndex = 256; }
      else if (c.colorMethod === 193) { c.colorIndex = 0; }
      else { c.red = (n >> 16) & 255; c.green = (n >> 8) & 255; c.blue = n & 255; }
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `AcCmColor.${prop}`);
  }

  if (obj.kind === 'VBS_REGEXP') {
    const rx = obj.ref;
    if (prop === 'PATTERN') { rx.pattern = strVal(val); return NIL; }
    if (prop === 'GLOBAL') { rx.global = isVlaTrue(val); return NIL; }
    if (prop === 'IGNORECASE') { rx.ignoreCase = isVlaTrue(val); return NIL; }
    if (prop === 'MULTILINE') { rx.multiline = isVlaTrue(val); return NIL; }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `RegExp.${prop}`);
  }

  if (obj.kind === 'SCRIPT_DICT') {
    const d = obj.ref;
    if (prop === 'COMPAREMODE') { d.compareMode = Math.trunc(numVal(val)); return NIL; }
    if (prop === 'ITEM') {
      const k = extraArgs.length > 0 ? strVal(extraArgs[0]) : '';
      const mk = d.compareMode ? k.toUpperCase() : k;
      d.map.set(mk, { key: k, val });
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Scripting.Dictionary.${prop}`);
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

  if (obj.kind === 'GROUP') {
    const grp = db.getEntityById(obj.ref);
    if (!grp || grp.deleted) throw new LispError(`Group not found: ${obj.ref}`);
    if (prop === 'NAME') {
      const nn = strVal(val);
      const gDict = db.dictionaries.get(db.groupDictId);
      if (gDict) {
        for (const [k, ent] of [...gDict.entries.entries()]) {
          if (ent.enameId === grp.id) { gDict.entries.delete(k); gDict.entries.set(nn.toUpperCase(), { name: nn, enameId: grp.id }); break; }
        }
      }
      grp.groupName = nn;
      db.modified = true;
      return NIL;
    }
    if (prop === 'DESCRIPTION') { grp.description = strVal(val); setDxfPair(grp.dxf, 300, strVal(val)); db.modified = true; return NIL; }
    if (prop === 'SELECTABLE') { setDxfPair(grp.dxf, 71, isVlaTrue(val) ? 1 : 0); db.modified = true; return NIL; }
    if (prop === 'VISIBLE' || prop === 'LAYER' || prop === 'COLOR' || prop === 'LINETYPE' || prop === 'LINETYPESCALE' || prop === 'LINEWEIGHT') {
      for (const id of getGroupMemberIds(db, grp)) {
        vlaPutProperty(session, makeVlaObject('ENTITY', id, { docRef: obj.meta?.docRef ?? 0 }), prop, val);
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `Group.${prop}`);
  }

  if (obj.kind === 'DIMSTYLE') {
    if (prop === 'NAME') {
      const rec = db.tables.DIMSTYLE.get(String(obj.ref).toUpperCase());
      if (!rec) throw new LispError(`DimStyle not found: ${obj.ref}`);
      const nn = strVal(val);
      const oldUpper = rec.name.toUpperCase();
      db.tables.DIMSTYLE.delete(oldUpper);
      rec.name = nn;
      setDxfPair(rec.dxf, 2, nn);
      db.tables.DIMSTYLE.set(nn.toUpperCase(), rec);
      obj.ref = nn;
      for (const e of db.entities) {
        if (getDxfValue(e.dxf, 0) === 'DIMENSION' && (getDxfValue(e.dxf, 3) || '').toUpperCase() === oldUpper) {
          setDxfPair(e.dxf, 3, nn);
        }
      }
      if ((db.getSysvar('DIMSTYLE') || '').toUpperCase() === oldUpper) {
        db.setSysvar('DIMSTYLE', nn);
      }
      return NIL;
    }
    throw new LispError(`ActiveX Server returned the error: unknown name: ${prop}`);
  }

  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    const wrappedPut = wrapDbRecordAsVla(ent, { docRef: obj.meta?.docRef ?? session.activeDocIndex ?? 0 });
    if (wrappedPut && wrappedPut.kind !== 'ENTITY') {
      return vlaPutProperty(session, wrappedPut, prop, val, extraArgs);
    }
    assertUnlocked(db, ent, prop);
    const type = getDxfValue(ent.dxf, 0);
    db.modified = true;

    switch (prop) {
      case 'TEXTGENERATIONFLAG':
        setDxfPair(ent.dxf, 71, Math.trunc(numVal(val)));
        return NIL;
      case 'TEXTWIDTH':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'BITFLAGS':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).bitFlags = Math.trunc(numVal(val)); return NIL; }
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).bitFlags = Math.trunc(numVal(val)); return NIL; }
        if (type === 'MULTILEADER') { (ent.mlProps ||= {}).bitFlags = Math.trunc(numVal(val)); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'DOGLEGGED':
        (ent.mlProps ||= {}).doglegged = isVlaTrue(val);
        return NIL;
      case 'CONTROLPOINTS': {
        let v = val?.tag === 'VARIANT' ? val.value : val;
        const raw = v?.tag === 'SAFEARRAY' ? v.data : (v?.tag === 'CONS' ? listToArray(v).map(x => numVal(x)) : []);
        const nums = raw.map(x => typeof x === 'number' ? x : numVal(x));
        ent.dxf = ent.dxf.filter(p => p[0] !== 10);
        for (let i = 0; i + 2 < nums.length; i += 3) {
          ent.dxf.push([10, [nums[i], nums[i + 1], nums[i + 2]]]);
        }
        setDxfPair(ent.dxf, 73, Math.floor(nums.length / 3));
        return NIL;
      }
      case 'FITPOINTS': {
        const nums = extractFlatNums(val);
        ent.dxf = ent.dxf.filter(p => p[0] !== 11);
        for (let i = 0; i + 2 < nums.length; i += 3) {
          ent.dxf.push([11, [nums[i], nums[i + 1], nums[i + 2]]]);
        }
        setDxfPair(ent.dxf, 74, Math.floor(nums.length / 3));
        return NIL;
      }
      case 'STARTTANGENT':
        setDxfPair(ent.dxf, 12, extractPtArg(val));
        return NIL;
      case 'ENDTANGENT':
        setDxfPair(ent.dxf, 13, extractPtArg(val));
        return NIL;
      case 'FITTOLERANCE':
        setDxfPair(ent.dxf, 44, numVal(val));
        return NIL;
      case 'SPLINEMETHOD':
        if (type !== 'SPLINE') throw new UnsupportedError('VLA-PUT-SPLINEMETHOD', `${getEntityObjectName(ent)}.SplineMethod`);
        ent.splineMethod = Math.trunc(numVal(val)) === 1 ? 1 : 0;
        return NIL;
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
      case 'VISIBLE':
        setDxfPair(ent.dxf, 60, isVlaTrue(val) ? 0 : 1);
        return NIL;
      case 'XEFFECTIVESCALEFACTOR':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'YEFFECTIVESCALEFACTOR':
        setDxfPair(ent.dxf, 42, numVal(val));
        return NIL;
      case 'ZEFFECTIVESCALEFACTOR':
        setDxfPair(ent.dxf, 43, numVal(val));
        return NIL;
      case 'ENTITYTRANSPARENCY': {
        const raw = comStrVal(val).trim();
        const up = raw.toUpperCase();
        if (up === 'BYLAYER') {
          ent.entityTransparency = 'ByLayer';
          ent.dxf = ent.dxf.filter(([c]) => c !== 440);
        } else if (up === 'BYBLOCK') {
          ent.entityTransparency = 'ByBlock';
          setDxfPair(ent.dxf, 440, 0x01000000);
        } else {
          const pct = Math.max(0, Math.min(90, Math.round(Number(raw) || 0)));
          ent.entityTransparency = String(pct);
          const alpha = Math.max(0, Math.min(255, Math.round((100 - pct) * 2.55)));
          setDxfPair(ent.dxf, 440, 0x02000000 | alpha);
        }
        return NIL;
      }
      case 'PLOTSTYLENAME':
        ent.plotStyleName = strVal(val);
        return NIL;
      case 'DIMENSIONLINECOLOR':
        (ent.dimProps ||= {}).dimensionLineColor = Math.trunc(numVal(val));
        return NIL;
      case 'EXTENSIONLINECOLOR':
        (ent.dimProps ||= {}).extensionLineColor = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTCOLOR': {
        if (type === 'MLEADERSTYLE' || type === 'MULTILEADER') {
          const colObj = val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR' ? { ...val.ref } : { colorMethod: 192, colorIndex: isNum(val) ? Math.trunc(val.value) : 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
          if (type === 'MLEADERSTYLE') (ent.mleaderStyle ||= {}).textColor = colObj;
          else (ent.mlProps ||= {}).textColor = colObj;
          return NIL;
        }
        const ci = (val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') ? (val.ref.colorIndex ?? 256) : Math.trunc(numVal(val));
        (ent.dimProps ||= {}).textColor = ci;
        return NIL;
      }
      case 'PRIMARYUNITSPRECISION':
        (ent.dimProps ||= {}).primaryUnitsPrecision = Math.trunc(numVal(val));
        return NIL;
      case 'LINEARSCALEFACTOR':
        (ent.dimProps ||= {}).linearScaleFactor = numVal(val);
        return NIL;
      case 'UNITSFORMAT':
        (ent.dimProps ||= {}).unitsFormat = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTPOSITION':
        setDxfPair(ent.dxf, 11, extractPtArg(val));
        return NIL;
      case 'INVISIBLE': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 1) : (fl & ~1));
        return NIL;
      }
      case 'VERIFY': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 4) : (fl & ~4));
        return NIL;
      }
      case 'PRESET': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 8) : (fl & ~8));
        return NIL;
      }
      case 'MODE':
        setDxfPair(ent.dxf, 70, Math.trunc(numVal(val)));
        return NIL;
      case 'PROMPTSTRING':
        setDxfPair(ent.dxf, 3, strVal(val));
        return NIL;
      case 'OBLIQUEANGLE':
        setDxfPair(ent.dxf, 51, numVal(val));
        return NIL;
      case 'SCALEFACTOR':
        if (type === 'IMAGE') { ent.imageScale = numVal(val); return NIL; }
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).scaleFactor = numVal(val); return NIL; }
        if (type === 'MULTILEADER') { (ent.mlProps ||= {}).scaleFactor = numVal(val); return NIL; }
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'CONTENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).contentType = Math.trunc(numVal(val)); return NIL; }
        setDxfPair(ent.dxf, 172, Math.trunc(numVal(val)));
        return NIL;
      case 'LEADERLINETYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).leaderLineType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).leaderLineType = Math.trunc(numVal(val));
        return NIL;
      case 'MAXLEADERSEGMENTSPOINTS':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).maxLeaderSegmentsPoints = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).maxLeaderSegmentsPoints = Math.trunc(numVal(val));
        return NIL;
      case 'ENABLELANDING':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).enableLanding = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).enableLanding = isVlaTrue(val);
        return NIL;
      case 'ENABLEDOGLEG':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).enableDogleg = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).enableDogleg = isVlaTrue(val);
        return NIL;
      case 'ENABLEFRAMETEXT':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).enableFrameText = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).enableFrameText = isVlaTrue(val);
        return NIL;
      case 'ANNOTATIVE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).annotative = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).annotative = isVlaTrue(val);
        return NIL;
      case 'TEXTHEIGHT':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textHeight = numVal(val); return NIL; }
        if (type === 'MULTILEADER') { const th = numVal(val); (ent.mlProps ||= {}).textHeight = th; setDxfPair(ent.dxf, 41, th); return NIL; }
        setDxfPair(ent.dxf, 40, numVal(val));
        return NIL;
      case 'ARROWSIZE':
      case 'ARROWHEADSIZE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).arrowSize = numVal(val); return NIL; }
        (ent.mlProps ||= {}).arrowSize = numVal(val);
        return NIL;
      case 'ARROWSYMBOL': {
        const ARROW_MAP = ['', '_Dot', '_DotSmall', '_DotBlank', '_Origin', '_Origin2', '_Open', '_Open90', '_Open30', '_Closed', '_Small', '_None', '_Oblique', '_BoxFilled', '_BoxBlank', '_ClosedBlank', '_DatumFilled', '_DatumBlank', '_Integral', '_ArchTick', ''];
        const symStr = isNum(val) ? (ARROW_MAP[Math.trunc(val.value)] ?? '') : strVal(val);
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).arrowSymbol = symStr; return NIL; }
        (ent.mlProps ||= {}).arrowSymbol = symStr;
        return NIL;
      }
      case 'DOGLEGLENGTH':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).doglegLength = numVal(val); return NIL; }
        { const dl = numVal(val); (ent.mlProps ||= {}).doglegLength = dl; setDxfPair(ent.dxf, 40, dl); }
        return NIL;
      case 'LANDINGGAP':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).landingGap = numVal(val); return NIL; }
        (ent.mlProps ||= {}).landingGap = numVal(val);
        return NIL;
      case 'TEXTLEFTATTACHMENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textLeftAttachmentType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textLeftAttachmentType = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTRIGHTATTACHMENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textRightAttachmentType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textRightAttachmentType = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTSTYLE':
      case 'TEXTSTYLENAME':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textStyleName = strVal(val); return NIL; }
        (ent.mlProps ||= {}).textStyleName = strVal(val);
        setDxfPair(ent.dxf, 7, strVal(val));
        return NIL;
      case 'IMAGEVISIBILITY':
        ent.imageVisibility = isVlaTrue(val);
        return NIL;
      case 'VERTICALALIGNMENT': {
        const vCode = (type === 'ATTRIB' || type === 'ATTDEF') ? 74 : 73;
        setDxfPair(ent.dxf, vCode, Math.trunc(numVal(val)));
        return NIL;
      }
      case 'HORIZONTALALIGNMENT':
        setDxfPair(ent.dxf, 72, Math.trunc(numVal(val)));
        return NIL;
      case 'TEXTJUSTIFY':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textJustify = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textJustify = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTALIGNMENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textAlignmentType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textAlignmentType = Math.trunc(numVal(val));
        setDxfPair(ent.dxf, 171, Math.trunc(numVal(val)));
        return NIL;
      case 'TEXTANGLETYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textAngleType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textAngleType = Math.trunc(numVal(val));
        setDxfPair(ent.dxf, 175, Math.trunc(numVal(val)));
        return NIL;
      case 'TEXTATTACHMENTDIRECTION':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textAttachmentDirection = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textAttachmentDirection = Math.trunc(numVal(val));
        setDxfPair(ent.dxf, 271, Math.trunc(numVal(val)));
        return NIL;
      case 'TEXTTOPATTACHMENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textTopAttachmentType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textTopAttachmentType = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTBOTTOMATTACHMENTTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textBottomAttachmentType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).textBottomAttachmentType = Math.trunc(numVal(val));
        return NIL;
      case 'COLORINDEX':
      case 'ANGLE':
        throw new LispError(`ActiveX Server returned the error: unknown name: ${prop}`);
      case 'BLOCK':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).block = strVal(val); return NIL; }
        (ent.mlProps ||= {}).block = strVal(val);
        return NIL;
      case 'BLOCKCONNECTIONTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).blockConnectionType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).blockConnectionType = Math.trunc(numVal(val));
        return NIL;
      case 'FIRSTSEGMENTANGLECONSTRAINT':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).firstSegmentAngleConstraint = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).firstSegmentAngleConstraint = Math.trunc(numVal(val));
        return NIL;
      case 'SECONDSEGMENTANGLECONSTRAINT':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).secondSegmentAngleConstraint = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).secondSegmentAngleConstraint = Math.trunc(numVal(val));
        return NIL;
      case 'BREAKSIZE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).breakSize = numVal(val); return NIL; }
        (ent.mlProps ||= {}).breakSize = numVal(val);
        return NIL;
      case 'TEXTBACKGROUNDFILL': {
        const on = isVlaTrue(val);
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textBackgroundFill = on; return NIL; }
        (ent.mlProps ||= {}).textBackgroundFill = on;
        setDxfPair(ent.dxf, 292, on ? 1 : 0);
        return NIL;
      }
      case 'TEXTFRAMEDISPLAY': {
        const on = isVlaTrue(val);
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).textFrameDisplay = on; return NIL; }
        if (type === 'MULTILEADER') {
          (ent.mlProps ||= {}).textFrameDisplay = on;
          setDxfPair(ent.dxf, 293, on ? 1 : 0);
          return NIL;
        }
        throw new UnsupportedError('VLA-PUT-TEXTFRAMEDISPLAY', `${getEntityObjectName(ent)}.TextFrameDisplay`);
      }
      case 'LEADERTYPE': {
        const lt = Math.trunc(numVal(val));
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).leaderType = lt; return NIL; }
        if (type === 'MULTILEADER') {
          (ent.mlProps ||= {}).leaderType = lt;
          setDxfPair(ent.dxf, 170, lt);
          return NIL;
        }
        throw new UnsupportedError('VLA-PUT-LEADERTYPE', `${getEntityObjectName(ent)}.LeaderType`);
      }
      case 'ANNOTATION': {
        if (type !== 'LEADER') throw new UnsupportedError('VLA-PUT-ANNOTATION', `${getEntityObjectName(ent)}.Annotation`);
        if (isNil(val) || val === VLAX_NULL) {
          ent.dxf = ent.dxf.filter(p => p[0] !== 340);
          return NIL;
        }
        const targetId = val?.tag === 'VLA-OBJECT' && val.kind === 'ENTITY' ? val.ref : (val?.tag === 'ENAME' ? val.id : null);
        if (!targetId) throw new LispError('AcDbLeader.Annotation expects an entity VLA-OBJECT or :vlax-null');
        setDxfPair(ent.dxf, 340, targetId);
        return NIL;
      }
      case 'LEADERLINECOLOR': {
        const colObj = val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR' ? { ...val.ref } : { colorMethod: 192, colorIndex: isNum(val) ? Math.trunc(val.value) : 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).leaderLineColor = colObj; return NIL; }
        (ent.mlProps ||= {}).leaderLineColor = colObj;
        return NIL;
      }
      case 'LEADERLINEWEIGHT':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).leaderLineWeight = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).leaderLineWeight = Math.trunc(numVal(val));
        return NIL;
      case 'BLOCKCOLOR': {
        const colObj = val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR' ? { ...val.ref } : { colorMethod: 192, colorIndex: isNum(val) ? Math.trunc(val.value) : 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).blockColor = colObj; return NIL; }
        (ent.mlProps ||= {}).blockColor = colObj;
        return NIL;
      }
      case 'BLOCKSCALE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).blockScale = numVal(val); return NIL; }
        (ent.mlProps ||= {}).blockScale = numVal(val);
        return NIL;
      case 'BLOCKROTATION':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).blockRotation = numVal(val); return NIL; }
        (ent.mlProps ||= {}).blockRotation = numVal(val);
        return NIL;
      case 'ENABLEBLOCKSCALE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).enableBlockScale = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).enableBlockScale = isVlaTrue(val);
        return NIL;
      case 'ENABLEBLOCKROTATION':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).enableBlockRotation = isVlaTrue(val); return NIL; }
        (ent.mlProps ||= {}).enableBlockRotation = isVlaTrue(val);
        return NIL;
      case 'ALIGNSPACE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).alignSpace = numVal(val); return NIL; }
        (ent.mlProps ||= {}).alignSpace = numVal(val);
        return NIL;
      case 'DRAWLEADERORDERTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).drawLeaderOrderType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).drawLeaderOrderType = Math.trunc(numVal(val));
        return NIL;
      case 'DRAWMLEADERORDERTYPE':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).drawMLeaderOrderType = Math.trunc(numVal(val)); return NIL; }
        (ent.mlProps ||= {}).drawMLeaderOrderType = Math.trunc(numVal(val));
        return NIL;
      case 'LEADERLINETYPEID':
        if (type === 'MLEADERSTYLE') { (ent.mleaderStyle ||= {}).leaderLineTypeId = strVal(val); return NIL; }
        (ent.mlProps ||= {}).leaderLineTypeId = strVal(val);
        return NIL;
      case 'COORDINATES': {
        if (type === 'POINT') {
          setDxfPair(ent.dxf, 10, extractPtArg(val));
          return NIL;
        }
        const flat = extractFlatNums(val);
        if (type === '3DFACE' || type === 'SOLID' || type === 'TRACE') {
          const codes = [10, 11, 12, 13];
          for (let i = 0; i < 4 && i * 3 + 2 < flat.length; i++) {
            setDxfPair(ent.dxf, codes[i], [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]]);
          }
          if (flat.length === 9) setDxfPair(ent.dxf, 13, [flat[6], flat[7], flat[8]]);
          return NIL;
        }
        if (type === 'LWPOLYLINE') {
          const header = ent.dxf.filter(([c]) => ![10, 40, 41, 42, 90].includes(c));
          const nVerts = Math.floor(flat.length / 2);
          header.push([90, nVerts]);
          for (let i = 0; i + 1 < flat.length; i += 2) header.push([10, [flat[i], flat[i + 1]]]);
          ent.dxf = header;
          return NIL;
        }
        if (type === 'LEADER') {
          const header = ent.dxf.filter(([c]) => c !== 10);
          for (let i = 0; i + 2 < flat.length; i += 3) header.push([10, [flat[i], flat[i + 1], flat[i + 2]]]);
          ent.dxf = header;
          return NIL;
        }
        if (type === 'POLYLINE') {
          const lay = getDxfValue(ent.dxf, 8) || '0';
          if (ent.subentities) for (const sid of ent.subentities) db.entdel(sid, false);
          ent.subentities = [];
          for (let i = 0; i + 2 < flat.length; i += 3) {
            const v = db.addEntity([[0, 'VERTEX'], [8, lay], [10, [flat[i], flat[i + 1], flat[i + 2]]], [70, 32]], { parentId: ent.id, space: ent.space });
            ent.subentities.push(v.id);
          }
          const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: ent.id, space: ent.space });
          ent.subentities.push(sq.id);
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'VISIBILITYEDGE1':
      case 'VISIBILITYEDGE2':
      case 'VISIBILITYEDGE3':
      case 'VISIBILITYEDGE4': {
        if (type !== '3DFACE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const bit = 1 << (Number(prop.slice(-1)) - 1);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl & ~bit) : (fl | bit));
        return NIL;
      }
      case 'COORDINATE': {
        const idx = extraArgs.length > 0 ? Math.trunc(numVal(extraArgs[0])) : 0;
        const pt = extractPtArg(val);
        if (type === 'LEADER') {
          let seen = 0;
          for (const p of ent.dxf) {
            if (p[0] === 10) {
              if (seen === idx) { p[1] = [pt[0], pt[1], pt[2] || 0]; return NIL; }
              seen++;
            }
          }
          return NIL;
        }
        if (type === 'LWPOLYLINE') {
          let seen = 0;
          for (const p of ent.dxf) {
            if (p[0] === 10) {
              if (seen === idx) { p[1] = [pt[0], pt[1]]; return NIL; }
              seen++;
            }
          }
          return NIL;
        }
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          if (vs[idx]) setDxfPair(vs[idx].dxf, 10, [pt[0], pt[1], pt[2] || 0]);
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'MAJORAXIS':
        setDxfPair(ent.dxf, 11, extractPtArg(val));
        return NIL;
      case 'MAJORRADIUS': {
        const r = Math.max(1e-9, numVal(val));
        const cur = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        const len = Math.hypot(cur[0], cur[1], cur[2] || 0) || 1;
        setDxfPair(ent.dxf, 11, [cur[0] / len * r, cur[1] / len * r, (cur[2] || 0) / len * r]);
        return NIL;
      }
      case 'MINORRADIUS': {
        const rMin = numVal(val);
        const cur = getDxfValue(ent.dxf, 11) || [1, 0, 0];
        const rMaj = Math.hypot(cur[0], cur[1], cur[2] || 0) || 1;
        if (rMin <= 0 || rMin > rMaj + 1e-9) throw new LispError('MinorRadius must be in (0, MajorRadius]');
        setDxfPair(ent.dxf, 40, Math.min(1.0, rMin / rMaj));
        return NIL;
      }
      case 'RADIUSRATIO': {
        const rr = numVal(val);
        if (rr <= 0 || rr > 1.0 + 1e-9) throw new LispError('RadiusRatio must be in (0, 1]');
        setDxfPair(ent.dxf, 40, Math.min(1.0, rr));
        return NIL;
      }
      case 'STARTPARAMETER':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'ENDPARAMETER':
        setDxfPair(ent.dxf, 42, numVal(val));
        return NIL;
      case 'CONTENTBLOCKNAME':
        (ent.mlProps ||= {}).block = strVal(val);
        return NIL;
      case 'BACKGROUNDCOLOR':
        if (val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') {
          ent.hatchBgColor = { ...val.ref };
        }
        return NIL;
      case 'TEXTPREFIX':
        (ent.dimProps ||= {}).textPrefix = strVal(val);
        return NIL;
      case 'TEXTSUFFIX':
        (ent.dimProps ||= {}).textSuffix = strVal(val);
        return NIL;
      case 'ARROWHEAD1TYPE':
        (ent.dimProps ||= {}).arrowhead1Type = Math.trunc(numVal(val));
        return NIL;
      case 'ARROWHEAD2TYPE':
        (ent.dimProps ||= {}).arrowhead2Type = Math.trunc(numVal(val));
        return NIL;
      case 'ARROWHEADTYPE':
        (ent.dimProps ||= {}).arrowheadType = Math.trunc(numVal(val));
        return NIL;
      case 'ARROWHEADBLOCK':
        (ent.dimProps ||= {}).arrowheadBlock = strVal(val);
        return NIL;
      case 'ARROWHEAD1BLOCK':
        (ent.dimProps ||= {}).arrowhead1Block = strVal(val);
        return NIL;
      case 'ARROWHEAD2BLOCK':
        (ent.dimProps ||= {}).arrowhead2Block = strVal(val);
        return NIL;
      case 'DECIMALSEPARATOR':
        (ent.dimProps ||= {}).decimalSeparator = strVal(val);
        return NIL;
      case 'SUPPRESSLEADINGZEROS':
        (ent.dimProps ||= {}).suppressLeadingZeros = isVlaTrue(val);
        return NIL;
      case 'SUPPRESSTRAILINGZEROS':
        (ent.dimProps ||= {}).suppressTrailingZeros = isVlaTrue(val);
        return NIL;
      case 'ALTUNITS':
        (ent.dimProps ||= {}).altUnits = isVlaTrue(val);
        return NIL;
      case 'ALTUNITSPRECISION':
        (ent.dimProps ||= {}).altUnitsPrecision = Math.trunc(numVal(val));
        return NIL;
      case 'ALTUNITSSCALE':
        (ent.dimProps ||= {}).altUnitsScale = numVal(val);
        return NIL;
      case 'TOLERANCEDISPLAY':
        (ent.dimProps ||= {}).toleranceDisplay = Math.trunc(numVal(val));
        return NIL;
      case 'TOLERANCELOWERLIMIT':
        (ent.dimProps ||= {}).toleranceLowerLimit = numVal(val);
        return NIL;
      case 'TOLERANCEUPPERLIMIT':
        (ent.dimProps ||= {}).toleranceUpperLimit = numVal(val);
        return NIL;
      case 'TOLERANCEPRECISION':
        (ent.dimProps ||= {}).tolerancePrecision = Math.trunc(numVal(val));
        return NIL;
      case 'TOLERANCEHEIGHTSCALE':
        (ent.dimProps ||= {}).toleranceHeightScale = numVal(val);
        return NIL;
      case 'TOLERANCEJUSTIFICATION':
        (ent.dimProps ||= {}).toleranceJustification = Math.trunc(numVal(val));
        return NIL;
      case 'TOLERANCESUPPRESSLEADINGZEROS':
        (ent.dimProps ||= {}).toleranceSuppressLeadingZeros = isVlaTrue(val);
        return NIL;
      case 'TOLERANCESUPPRESSTRAILINGZEROS':
        (ent.dimProps ||= {}).toleranceSuppressTrailingZeros = isVlaTrue(val);
        return NIL;
      case 'GRADIENTNAME':
        (ent.hatchGradient ||= {}).name = strVal(val);
        return NIL;
      case 'GRADIENTANGLE':
        (ent.hatchGradient ||= {}).angle = numVal(val);
        return NIL;
      case 'GRADIENTCENTERED':
        (ent.hatchGradient ||= {}).centered = isVlaTrue(val);
        return NIL;
      case 'GRADIENTCOLOR1':
        if (val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') (ent.hatchGradient ||= {}).color1 = { ...val.ref };
        return NIL;
      case 'GRADIENTCOLOR2':
        if (val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') (ent.hatchGradient ||= {}).color2 = { ...val.ref };
        return NIL;
      case 'TEXTMOVEMENT':
        (ent.dimProps ||= {}).textMovement = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTINSIDE':
        (ent.dimProps ||= {}).textInside = isVlaTrue(val);
        return NIL;
      case 'TEXTINSIDEALIGN':
        (ent.dimProps ||= {}).textInsideAlign = isVlaTrue(val);
        return NIL;
      case 'TEXTOUTSIDEALIGN':
        (ent.dimProps ||= {}).textOutsideAlign = isVlaTrue(val);
        return NIL;
      case 'EXTLINE1SUPPRESS':
        (ent.dimProps ||= {}).extLine1Suppress = isVlaTrue(val);
        return NIL;
      case 'EXTLINE2SUPPRESS':
        (ent.dimProps ||= {}).extLine2Suppress = isVlaTrue(val);
        return NIL;
      case 'DIMLINE1SUPPRESS':
        (ent.dimProps ||= {}).dimLine1Suppress = isVlaTrue(val);
        return NIL;
      case 'DIMLINE2SUPPRESS':
        (ent.dimProps ||= {}).dimLine2Suppress = isVlaTrue(val);
        return NIL;
      case 'COLUMNWIDTH': {
        if (type === 'ACAD_TABLE') {
          const td = ent.tableData;
          const w = numVal(val);
          if (extraArgs.length > 0) {
            td.colWidths[Math.trunc(numVal(extraArgs[0]))] = w;
          } else {
            td.defaultColWidth = w;
            td.colWidths = td.colWidths.map(() => w);
          }
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'ROWHEIGHT': {
        if (type === 'ACAD_TABLE') {
          const td = ent.tableData;
          const h = numVal(val);
          if (extraArgs.length > 0) {
            td.rowHeights[Math.trunc(numVal(extraArgs[0]))] = h;
          } else {
            td.defaultRowHeight = h;
            td.rowHeights = td.rowHeights.map(() => h);
          }
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      }
      case 'BACKWARD': {
        const fl = getDxfValue(ent.dxf, 71) || 0;
        setDxfPair(ent.dxf, 71, isVlaTrue(val) ? (fl | 2) : (fl & ~2));
        return NIL;
      }
      case 'UPSIDEDOWN': {
        const fl = getDxfValue(ent.dxf, 71) || 0;
        setDxfPair(ent.dxf, 71, isVlaTrue(val) ? (fl | 4) : (fl & ~4));
        return NIL;
      }
      case 'ALIGNMENT': {
        const ac = Math.trunc(numVal(val));
        const vCode = (type === 'ATTRIB' || type === 'ATTDEF') ? 74 : 73;
        const oldH = getDxfValue(ent.dxf, 72) || 0;
        const oldV = getDxfValue(ent.dxf, vCode) ?? getDxfValue(ent.dxf, 73) ?? 0;
        let h = 0, v = 0;
        if (ac >= 6 && ac <= 8) { h = ac - 6; v = 3; }
        else if (ac >= 9 && ac <= 11) { h = ac - 9; v = 2; }
        else if (ac >= 12 && ac <= 14) { h = ac - 12; v = 1; }
        else { h = Math.max(0, Math.min(5, ac)); v = 0; }
        setDxfPair(ent.dxf, 72, h);
        setDxfPair(ent.dxf, vCode, v);
        if (ac !== 0) {
          const cur11 = getDxfValue(ent.dxf, 11);
          const isZero11 = !cur11 || (Math.abs(cur11[0] || 0) < 1e-12 && Math.abs(cur11[1] || 0) < 1e-12 && Math.abs(cur11[2] || 0) < 1e-12);
          if (!cur11 || (oldH === 0 && oldV === 0 && isZero11)) {
            const p10 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
            setDxfPair(ent.dxf, 11, [...p10]);
          }
        }
        return NIL;
      }
      case 'LOCKPOSITION': {
        const lk = isVlaTrue(val);
        setDxfPair(ent.dxf, 280, lk ? 1 : 0);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, lk ? (fl | 16) : (fl & ~16));
        return NIL;
      }
      case 'MTEXTATTRIBUTE':
        ent.mtextAttribute = isVlaTrue(val);
        return NIL;
      case 'MTEXTATTRIBUTECONTENT':
        ent.mtextAttribute = true;
        setDxfPair(ent.dxf, 1, strVal(val));
        return NIL;
      case 'ATTACHMENTPOINT':
        setDxfPair(ent.dxf, 71, Math.trunc(numVal(val)));
        return NIL;
      case 'TAGSTRING':
        setDxfPair(ent.dxf, 2, strVal(val));
        return NIL;
      case 'FIELDLENGTH':
        if (type !== 'ATTDEF' && type !== 'ATTRIB') throw new UnsupportedError('VLA-PUT-FIELDLENGTH', `${type}.FieldLength`);
        setDxfPair(ent.dxf, 73, Math.max(0, Math.trunc(numVal(val))));
        return NIL;
      case 'CONSTANT': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 2) : (fl & ~2));
        return NIL;
      }
      case 'VERTICALTEXTPOSITION':
        (ent.dimProps ||= {}).verticalTextPosition = Math.trunc(numVal(val));
        return NIL;
      case 'HORIZONTALTEXTPOSITION':
        (ent.dimProps ||= {}).horizontalTextPosition = Math.trunc(numVal(val));
        return NIL;
      case 'TEXTGAP':
        (ent.dimProps ||= {}).textGap = numVal(val);
        return NIL;
      case 'EXTENSIONLINEEXTEND':
        (ent.dimProps ||= {}).extensionLineExtend = numVal(val);
        return NIL;
      case 'EXTENSIONLINEOFFSET':
        (ent.dimProps ||= {}).extensionLineOffset = numVal(val);
        return NIL;
      case 'EXTLINEFIXEDLENSUPPRESS':
        (ent.dimProps ||= {}).extLineFixedLenSuppress = isVlaTrue(val);
        return NIL;
      case 'EXTLINEFIXEDLEN':
        (ent.dimProps ||= {}).extLineFixedLen = numVal(val);
        return NIL;
      case 'EXTLINE1POINT':
        setDxfPair(ent.dxf, 13, extractPtArg(val));
        return NIL;
      case 'EXTLINE2POINT':
        setDxfPair(ent.dxf, 14, extractPtArg(val));
        return NIL;
      case 'TEXTLINESPACINGFACTOR':
        if (type === 'MTEXT') setDxfPair(ent.dxf, 44, numVal(val));
        else (ent.dimProps ||= {}).textLineSpacingFactor = numVal(val);
        return NIL;
      case 'LINESPACINGSTYLE':
        setDxfPair(ent.dxf, 73, Math.trunc(numVal(val)));
        return NIL;
      case 'LINESPACINGFACTOR':
        setDxfPair(ent.dxf, 44, numVal(val));
        return NIL;
      case 'LINESPACINGDISTANCE': {
        const h = getDxfValue(ent.dxf, 40) || 2.5;
        setDxfPair(ent.dxf, 44, numVal(val) / (h * (5 / 3)));
        return NIL;
      }
      case 'DRAWINGDIRECTION':
        setDxfPair(ent.dxf, 72, Math.trunc(numVal(val)));
        return NIL;
      case 'BACKGROUNDFILL': {
        const fl = getDxfValue(ent.dxf, 90) || 0;
        setDxfPair(ent.dxf, 90, isVlaTrue(val) ? (fl | 1) : (fl & ~1));
        return NIL;
      }
      case 'MLINESCALE':
        setDxfPair(ent.dxf, 40, numVal(val));
        return NIL;
      case 'TEXTALIGNMENTPOINT':
        setDxfPair(ent.dxf, 11, extractPtArg(val));
        return NIL;
      case 'HORZCELLMARGIN':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).horzCellMargin = numVal(val); return NIL; }
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).horzCellMargin = numVal(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'VERTCELLMARGIN':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).vertCellMargin = numVal(val); return NIL; }
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).vertCellMargin = numVal(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'FLOWDIRECTION':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).flowDirection = Math.trunc(numVal(val)); return NIL; }
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).flowDirection = Math.trunc(numVal(val)); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TITLESUPPRESSED':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).titleSuppressed = isVlaTrue(val); return NIL; }
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).titleSuppressed = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'HEADERSUPPRESSED':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).headerSuppressed = isVlaTrue(val); return NIL; }
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).headerSuppressed = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REGENERATETABLESUPPRESSED':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).regenSuppressed = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ENABLEBREAK':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).enableBreak = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ALLOWMANUALHEIGHTS':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).allowManualHeights = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ALLOWMANUALPOSITIONS':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).allowManualPositions = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REPEATTOPLABELS':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).repeatTopLabels = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'REPEATBOTTOMLABELS':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).repeatBottomLabels = isVlaTrue(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'BREAKFLOWDIRECTION':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).breakFlowDirection = Math.trunc(numVal(val)); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'BREAKSPACING':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).breakSpacing = numVal(val); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TABLEBREAKHEIGHT':
      case 'TABLEBREAKFLOWDIRECTION':
      case 'TABLEBREAKSPACING':
        throw new LispError(`ActiveX Server returned the error: unknown name: ${prop}`);
      case 'NAME':
        if (type === 'TABLESTYLE') { const nm = strVal(val); (ent.tableStyle ||= {}).name = nm; setDxfPair(ent.dxf, 3, nm); setDxfPair(ent.dxf, 1, nm); return NIL; }
        if (type === 'MLEADERSTYLE') { const nm = strVal(val); (ent.mleaderStyle ||= {}).name = nm; setDxfPair(ent.dxf, 3, nm); setDxfPair(ent.dxf, 1, nm); return NIL; }
        if (type === 'MLINESTYLE') { setDxfPair(ent.dxf, 2, strVal(val)); return NIL; }
        if (type === 'INSERT') {
          const newBname = strVal(val);
          const blk = db.tables.BLOCK.get(newBname.toUpperCase());
          if (!blk) throw new LispError(`Block "${newBname}" not found`);
          setDxfPair(ent.dxf, 2, blk.name);
          ent.effectiveName = blk.name;
          ent.dynamicProps = blk.isDynamic ? buildDynamicPropsForBlock(blk) : null;
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'PATTERNSCALE':
      case 'PATTERNSPACE':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'PATTERNANGLE':
        setDxfPair(ent.dxf, 52, numVal(val));
        return NIL;
      case 'HATCHSTYLE':
        setDxfPair(ent.dxf, 75, Math.trunc(numVal(val)));
        return NIL;
      case 'ASSOCIATIVEHATCH':
        setDxfPair(ent.dxf, 71, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'PATTERNDOUBLE':
        setDxfPair(ent.dxf, 77, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'DESCRIPTION':
        if (type === 'TABLESTYLE') { (ent.tableStyle ||= {}).description = strVal(val); return NIL; }
        ent.description = strVal(val);
        return NIL;
      case 'STYLENAME':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).styleName = strVal(val); setDxfPair(ent.dxf, 7, strVal(val)); return NIL; }
        setDxfPair(ent.dxf, 7, strVal(val));
        return NIL;
      case 'DIRECTION':
        if (type === 'ACAD_TABLE') { (ent.tableData ||= {}).direction = extractPtArg(val); return NIL; }
        setDxfPair(ent.dxf, type === 'VIEWPORT' ? 16 : 11, extractPtArg(val));
        return NIL;
      case 'LINETYPESCALE':
        setDxfPair(ent.dxf, 48, numVal(val));
        return NIL;
      case 'LINETYPEGENERATION': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 128) : (fl & ~128));
        return NIL;
      }
      case 'MATERIAL':
        ent.material = strVal(val);
        return NIL;
      case 'IMAGEWIDTH':
        ent.imageWidth = numVal(val);
        return NIL;
      case 'IMAGEHEIGHT':
        ent.imageHeight = numVal(val);
        return NIL;
      case 'IMAGEFILE':
        ent.imagePath = strVal(val);
        setDxfPair(ent.dxf, 1, ent.imagePath);
        return NIL;
      case 'ORIGIN':
        if (type === 'IMAGE' || type === 'WIPEOUT' || type === 'HATCH' || type === 'RAY' || type === 'XLINE') {
          setDxfPair(ent.dxf, 10, extractPtArg(val));
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'FADE':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        setDxfPair(ent.dxf, 283, Math.max(0, Math.min(100, Math.trunc(numVal(val)))));
        return NIL;
      case 'BRIGHTNESS':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        setDxfPair(ent.dxf, 281, Math.max(0, Math.min(100, Math.trunc(numVal(val)))));
        return NIL;
      case 'CONTRAST':
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        setDxfPair(ent.dxf, 282, Math.max(0, Math.min(100, Math.trunc(numVal(val)))));
        return NIL;
      case 'TRANSPARENCY': {
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 8) : (fl & ~8));
        return NIL;
      }
      case 'CLIPPINGENABLED': {
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 4) : (fl & ~4));
        return NIL;
      }
      case 'SHOWROTATION': {
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(val) ? (fl | 2) : (fl & ~2));
        return NIL;
      }
      case 'ELEVATION':
        setDxfPair(ent.dxf, 38, numVal(val));
        return NIL;
      case 'THICKNESS':
        setDxfPair(ent.dxf, 39, numVal(val));
        return NIL;
      case 'NORMAL':
        setDxfPair(ent.dxf, 210, extractPtArg(val));
        return NIL;
      case 'CENTER':
        setDxfPair(ent.dxf, 10, extractPtArg(val));
        return NIL;
      case 'RADIUS': {
        const r = numVal(val);
        if (r <= 0) throw new LispError('Invalid radius (must be > 0)');
        setDxfPair(ent.dxf, 40, r);
        return NIL;
      }
      case 'DIAMETER': {
        const d = numVal(val);
        if (d <= 0) throw new LispError('Invalid diameter (must be > 0)');
        setDxfPair(ent.dxf, 40, d / 2.0);
        return NIL;
      }
      case 'CIRCUMFERENCE': {
        if (type !== 'CIRCLE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const c = numVal(val);
        if (c <= 0) throw new LispError('Invalid circumference (must be > 0)');
        setDxfPair(ent.dxf, 40, c / (2 * Math.PI));
        return NIL;
      }
      case 'AREA': {
        if (type !== 'CIRCLE') throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
        const a = numVal(val);
        if (a <= 0) throw new LispError('Invalid area (must be > 0)');
        setDxfPair(ent.dxf, 40, Math.sqrt(a / Math.PI));
        return NIL;
      }
      case 'STARTPOINT':
        setDxfPair(ent.dxf, 10, extractPtArg(val));
        return NIL;
      case 'ENDPOINT':
        setDxfPair(ent.dxf, 11, extractPtArg(val));
        return NIL;
      case 'STARTANGLE':
        if (type === 'ELLIPSE') {
          const a = numVal(val);
          const r = getDxfValue(ent.dxf, 40) || 1.0;
          setDxfPair(ent.dxf, 41, normAngle(Math.atan2(Math.sin(a) / r, Math.cos(a))));
        } else {
          setDxfPair(ent.dxf, 50, numVal(val));
        }
        return NIL;
      case 'ENDANGLE':
        if (type === 'ELLIPSE') {
          const a = numVal(val);
          const r = getDxfValue(ent.dxf, 40) || 1.0;
          setDxfPair(ent.dxf, 42, Math.abs(a - Math.PI * 2) < 1e-9 ? Math.PI * 2 : normAngle(Math.atan2(Math.sin(a) / r, Math.cos(a))));
        } else {
          setDxfPair(ent.dxf, 51, numVal(val));
        }
        return NIL;
      case 'DIRECTIONVECTOR':
        setDxfPair(ent.dxf, 11, vNorm(extractPtArg(val)));
        return NIL;
      case 'SECONDPOINT': {
        const bp = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const sp = extractPtArg(val);
        setDxfPair(ent.dxf, 11, vNorm(vSub(sp, bp)));
        return NIL;
      }
      case 'TYPE':
        if (type === 'LEADER') {
          const tv = Math.trunc(numVal(val));
          setDxfPair(ent.dxf, 71, (tv & 2) ? 1 : 0);
          setDxfPair(ent.dxf, 72, (tv & 1) ? 1 : 0);
          return NIL;
        }
        if (type === 'POLYLINE') {
          const tv = Math.trunc(numVal(val));
          const fl = getDxfValue(ent.dxf, 70) ?? 0;
          if (fl & 8) {
            setDxfPair(ent.dxf, 75, tv === 1 ? 5 : (tv === 2 ? 6 : 0));
            setDxfPair(ent.dxf, 70, tv > 0 ? (fl | 4) : (fl & ~4));
          } else {
            setDxfPair(ent.dxf, 75, tv === 2 ? 5 : (tv === 3 ? 6 : 0));
            let nfl = fl & ~(2 | 4);
            if (tv === 1) nfl |= 2;
            else if (tv >= 2) nfl |= 4;
            setDxfPair(ent.dxf, 70, nfl);
          }
          return NIL;
        }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TRUECOLOR':
        if (val?.tag === 'VLA-OBJECT' && val.kind === 'ACCMCOLOR') {
          const c = val.ref;
          if (c.colorMethod === 194) {
            setDxfPair(ent.dxf, 420, ((c.red & 255) << 16) | ((c.green & 255) << 8) | (c.blue & 255));
            if (c.bookName || c.colorName) setDxfPair(ent.dxf, 430, `${c.bookName || ''}$${c.colorName || ''}`);
            else ent.dxf = ent.dxf.filter(([k]) => k !== 430);
          } else {
            ent.dxf = ent.dxf.filter(([k]) => k !== 420 && k !== 430);
            const ci = c.colorMethod === 192 ? 256 : (c.colorMethod === 193 ? 0 : c.colorIndex);
            setDxfPair(ent.dxf, 62, ci);
          }
        }
        return NIL;
      case 'LEADERLENGTH':
        setDxfPair(ent.dxf, 40, numVal(val));
        return NIL;
      case 'TEXTSTRING':
        if (type === 'MULTILEADER') setDxfPair(ent.dxf, 304, strVal(val));
        else if (type === 'MTEXT') writeMTextString(ent.dxf, strVal(val));
        else setDxfPair(ent.dxf, 1, strVal(val));
        return NIL;
      case 'ROWS':
        if (type === 'INSERT') { setDxfPair(ent.dxf, 71, Math.max(1, Math.trunc(numVal(val)))); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'COLUMNS':
        if (type === 'INSERT') { setDxfPair(ent.dxf, 70, Math.max(1, Math.trunc(numVal(val)))); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'ROWSPACING':
        if (type === 'INSERT') { setDxfPair(ent.dxf, 45, numVal(val)); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'COLUMNSPACING':
        if (type === 'INSERT') { setDxfPair(ent.dxf, 44, numVal(val)); return NIL; }
        throw new UnsupportedError(`VLA-PUT-${prop}`, `${getEntityObjectName(ent)}.${prop}`);
      case 'TEXTOVERRIDE':
        setDxfPair(ent.dxf, 1, strVal(val));
        return NIL;
      case 'HEIGHT':
        setDxfPair(ent.dxf, type === 'VIEWPORT' ? 41 : 40, numVal(val));
        return NIL;
      case 'BASEPOINT':
        setDxfPair(ent.dxf, 10, extractPtArg(val));
        return NIL;
      case 'MTEXTBOUNDARYWIDTH':
        setDxfPair(ent.dxf, 41, numVal(val));
        return NIL;
      case 'JUSTIFICATION':
        setDxfPair(ent.dxf, type === 'MLINE' ? 70 : 71, Math.trunc(numVal(val)));
        return NIL;
      case 'WIDTH':
        setDxfPair(ent.dxf, type === 'VIEWPORT' ? 40 : 41, numVal(val));
        return NIL;
      case 'CUSTOMSCALE': {
        const sc = numVal(val);
        if (sc <= 0) throw new LispError('CustomScale must be positive');
        const ph = getDxfValue(ent.dxf, 41) || 12.0;
        setDxfPair(ent.dxf, 45, ph / sc);
        ent.vpStandardScale = 0;
        return NIL;
      }
      case 'STANDARDSCALE': {
        const scEnum = Math.trunc(numVal(val));
        ent.vpStandardScale = scEnum;
        const stdScaleRatios = {
          2: 1.0, 3: 0.5, 4: 0.25, 5: 0.125, 6: 0.1, 7: 1 / 16, 8: 0.05, 9: 1 / 30,
          10: 0.025, 11: 0.02, 12: 0.01, 13: 2.0, 14: 4.0, 15: 8.0, 16: 10.0, 17: 100.0,
          18: 1 / 1536, 19: 1 / 768, 20: 1 / 384, 21: 1 / 192, 22: 3 / 384, 23: 1 / 96,
          24: 3 / 192, 25: 1 / 48, 26: 3 / 96, 27: 1 / 24, 28: 3 / 48, 29: 1 / 12,
          30: 1 / 8, 31: 1 / 4, 32: 0.5, 33: 1.0
        };
        if (stdScaleRatios[scEnum]) {
          const ph = getDxfValue(ent.dxf, 41) || 12.0;
          setDxfPair(ent.dxf, 45, ph / stdScaleRatios[scEnum]);
        }
        return NIL;
      }
      case 'TWISTANGLE':
        setDxfPair(ent.dxf, 51, numVal(val));
        return NIL;
      case 'TARGET':
        setDxfPair(ent.dxf, 17, extractPtArg(val));
        return NIL;
      case 'VIEWPORTON':
        setDxfPair(ent.dxf, 68, isVlaTrue(val) ? Math.max(1, getDxfValue(ent.dxf, 68) || 1) : 0);
        return NIL;
      case 'ROTATION':
        setDxfPair(ent.dxf, 50, numVal(val));
        return NIL;
      case 'TEXTROTATION':
        if (type === 'MULTILEADER') setDxfPair(ent.dxf, 42, numVal(val));
        else setDxfPair(ent.dxf, 50, numVal(val));
        return NIL;
      case 'TEXTBACKGROUNDSCALEFACTOR':
        setDxfPair(ent.dxf, 45, numVal(val));
        return NIL;
      case 'DISPLAYLOCKED': {
        const cur = getDxfValue(ent.dxf, 90) || 0;
        setDxfPair(ent.dxf, 90, isVlaTrue(val) ? (cur | 16384) : (cur & ~16384));
        return NIL;
      }
      case 'SNAPON':
        if (type !== 'VIEWPORT') throw new LispError(`SnapOn not available on ${type}`);
        setDxfPair(ent.dxf, 75, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'GRIDON':
        if (type !== 'VIEWPORT') throw new LispError(`GridOn not available on ${type}`);
        setDxfPair(ent.dxf, 76, isVlaTrue(val) ? 1 : 0);
        return NIL;
      case 'UCSICONON': {
        if (type !== 'VIEWPORT') throw new LispError(`UCSIconOn not available on ${type}`);
        const cur = getDxfValue(ent.dxf, 90) || 0;
        setDxfPair(ent.dxf, 90, isVlaTrue(val) ? (cur | 32) : (cur & ~32));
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
  if (v && v.tag === 'SAFEARRAY') {
    const n = (x) => (x && isNum(x)) ? x.value : (typeof x === 'number' ? x : 0);
    return [n(v.data[0]), n(v.data[1]), n(v.data[2])];
  }
  return pointToJs(v);
}

const READONLY_VLA_PROPS = new Set([
  'LENGTH', 'AREA', 'ARCLENGTH', 'CIRCUMFERENCE', 'HANDLE', 'OBJECTID', 'OBJECTID32',
  'OBJECTNAME', 'OWNERID', 'OWNERID32', 'DOCUMENT', 'APPLICATION', 'COUNT',
  'HASATTRIBUTES', 'HASEXTENSIONDICTIONARY', 'ISDYNAMICBLOCK', 'EFFECTIVENAME',
  'NUMBEROFVERTICES', 'NUMBEROFLOOPS', 'MEASUREMENT', 'DELTA', 'CENTROID', 'PERIMETER',
  'PATH', 'FULLNAME', 'READONLY', 'SAVED', 'BLOCKS', 'LAYERS', 'LAYOUTS', 'MODELSPACE',
  'PAPERSPACE', 'DICTIONARIES', 'SELECTIONSETS', 'TEXTSTYLES', 'LINETYPES', 'DIMSTYLES',
  'GROUPS', 'VIEWS', 'VIEWPORTS', 'PLOTCONFIGURATIONS', 'DATABASE', 'UTILITY', 'PREFERENCES',
  'ISXREF', 'ISLAYOUT', 'MODELTYPE', 'TOTALANGLE', 'CHORDLENGTH', 'DOCUMENTS', 'MENUGROUPS',
  'MENUBAR', 'HYPERLINKS', 'VERSION', 'HWND', 'PICKFIRSTSELECTIONSET', 'ACTIVESELECTIONSET'
]);

export function vlaPropertyAvailable(session, obj, propName, checkWritable = false) {
  if (!obj || obj.tag !== 'VLA-OBJECT' || obj.released) return false;
  try {
    vlaGetProperty(session, obj, propName, true);
    if (!checkWritable) return true;
    const p = String(propName).toUpperCase();
    if (p === 'PATH') {
      if (obj.kind === 'BLOCK') {
        const db = resolveDoc(session, obj);
        const blk = db.tables.BLOCK.get(String(obj.ref).toUpperCase());
        return !!(blk && (blk.isXref || ((getDxfValue(blk.dxf, 70) || 0) & 4) !== 0));
      }
      if (obj.kind === 'ENTITY') {
        const db = resolveDoc(session, obj);
        const ent = db.getEntityById(obj.ref);
        if (ent && getDxfValue(ent.dxf, 0) === 'INSERT') {
          const bname = String(getDxfValue(ent.dxf, 2) || '').toUpperCase();
          const blk = db.tables.BLOCK.get(bname);
          if (blk && blk.isXref) return true;
        }
      }
      return false;
    }
    if (READONLY_VLA_PROPS.has(p)) return false;
    if (p === 'ANGLE' && obj.kind === 'ENTITY') {
      const db = resolveDoc(session, obj);
      const ent = db.getEntityById(obj.ref);
      const t = ent && getDxfValue(ent.dxf, 0);
      if (t === 'LINE' || t === 'ARC') return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveNonEntityAcadRecord(db, obj) {
  const k = obj.kind;
  const key = String(obj.ref ?? '').toUpperCase();
  if (k === 'BLOCK') return db.tables.BLOCK.get(key) || null;
  if (k === 'LAYER') return db.tables.LAYER.get(key) || null;
  if (k === 'TEXTSTYLE') return db.tables.STYLE.get(key) || null;
  if (k === 'LINETYPE') return db.tables.LTYPE.get(key) || null;
  if (k === 'DIMSTYLE') return db.tables.DIMSTYLE.get(key) || null;
  if (k === 'VIEW') return db.tables.VIEW.get(key) || null;
  if (k === 'UCS') return db.tables.UCS.get(key) || null;
  if (k === 'LAYOUT') return [...db.layouts.values()].find(l => l.name.toUpperCase() === key) || null;
  if (k === 'GROUP') return db.getEntityById(obj.ref) || null;
  if (k === 'DICTIONARY') return db.dictionaries.get(obj.ref) || null;
  return null;
}

function execRecordSetXData(db, rec, args) {
  rec.xdata ||= new Map();
  let types = args[0], vals = args[1];
  if (types?.tag === 'VARIANT') types = types.value;
  if (vals?.tag === 'VARIANT') vals = vals.value;
  const tArr = types?.tag === 'SAFEARRAY' ? types.data.map(x => (x && isNum(x)) ? x.value : Number(x))
    : (types?.tag === 'CONS' ? listToArray(types).map(numVal) : []);
  const vArr = vals?.tag === 'SAFEARRAY' ? vals.data
    : (vals?.tag === 'CONS' ? listToArray(vals) : []);
  let curApp = null;
  for (let i = 0; i < Math.min(tArr.length, vArr.length); i++) {
    const code = Math.trunc(tArr[i]);
    let v = vArr[i];
    if (v && v.tag === 'VARIANT') v = v.value;
    const jsV = (v && v.tag === 'STR') ? v.value
      : (v && isNum(v)) ? v.value
      : (v && v.tag === 'SAFEARRAY') ? v.data.map(x => (x && isNum(x)) ? x.value : Number(x))
      : (v && v.tag === 'CONS') ? pointToJs(v)
      : v;
    if (code === 1001) {
      curApp = String(jsV);
      if (!db.tables.APPID.has(curApp.toUpperCase())) db.registerAppId(curApp);
      for (const existingKey of [...rec.xdata.keys()]) {
        if (existingKey.toUpperCase() === curApp.toUpperCase()) rec.xdata.delete(existingKey);
      }
      rec.xdata.set(curApp, []);
    } else if (curApp) {
      rec.xdata.get(curApp).push([code, jsV]);
    }
  }
  db.modified = true;
  return NIL;
}

function execRecordGetXData(session, rec, args) {
  rec.xdata ||= new Map();
  const appFilter = args[0] && args[0].tag === 'STR' ? args[0].value : '';
  const tOut = [], vOut = [];
  for (const [appName, pairs] of rec.xdata.entries()) {
    if (appFilter && appName.toUpperCase() !== appFilter.toUpperCase()) continue;
    tOut.push(1001);
    vOut.push(makeVariant(8, makeStr(appName)));
    for (const [code, val] of pairs) {
      tOut.push(code);
      if (typeof val === 'string') vOut.push(makeVariant(8, makeStr(val)));
      else if (typeof val === 'number') vOut.push(Number.isInteger(val) ? makeVariant(3, makeInt(val)) : makeVariant(5, makeReal(val)));
      else if (Array.isArray(val)) vOut.push(makeVariant(8197, makeSafearray(5, [val.length], val)));
      else vOut.push(makeVariant(8, makeStr(String(val ?? ''))));
    }
  }
  if (tOut.length === 0) {
    if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, NIL);
    if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, NIL);
    return NIL;
  }
  const tSa = makeSafearray(2, [tOut.length], tOut);
  const vSa = makeSafearray(12, [vOut.length], vOut);
  if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, tSa);
  if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, vSa);
  return NIL;
}

const IMPLEMENTED_VLA_METHODS = new Set([
  'DELETE', 'ERASE', 'COPY', 'MOVE', 'ROTATE', 'ROTATE3D', 'SCALEENTITY', 'MIRROR', 'MIRROR3D', 'TRANSFORMBY',
  'ARRAYPOLAR', 'ARRAYRECTANGULAR', 'GETBOUNDINGBOX', 'INTERSECTWITH', 'OFFSET', 'EXPLODE', 'UPDATE',
  'HIGHLIGHT', 'GETXDATA', 'SETXDATA', 'GETEXTENSIONDICTIONARY', 'GETATTRIBUTES', 'GETCONSTANTATTRIBUTES',
  'GETDYNAMICBLOCKPROPERTIES', 'RESETBLOCK', 'CONVERTTOSTATICBLOCK', 'CONVERTTOANONYMOUSBLOCK', 'CONVERTTOMTEXT',
  'GETFITPOINT', 'SETFITPOINT', 'ADDFITPOINT', 'DELETEFITPOINT', 'GETCONTROLPOINT', 'SETCONTROLPOINT',
  'GETWEIGHT', 'SETWEIGHT', 'REVERSE', 'ELEVATEORDER', 'PURGEFITDATA', 'GETBULGE', 'SETBULGE', 'ADDVERTEX',
  'APPENDVERTEX', 'GETWIDTH', 'SETWIDTH', 'SETTEXT', 'GETTEXT', 'INSERTROWS', 'DELETEROWS', 'INSERTCOLUMNS',
  'DELETECOLUMNS', 'MERGECELLS', 'UNMERGECELLS', 'ISMERGEDCELL', 'SETCOLUMNWIDTH', 'GETCOLUMNWIDTH',
  'SETROWHEIGHT', 'GETROWHEIGHT', 'SETTEXTROTATION', 'GETTEXTROTATION', 'SETROTATION', 'GETROTATION',
  'SETCELLALIGNMENT', 'GETCELLALIGNMENT', 'SETCELLTEXTHEIGHT', 'GETCELLTEXTHEIGHT', 'SETCELLTEXTSTYLE',
  'GETCELLTEXTSTYLE', 'SETCELLVALUE', 'GETCELLVALUE', 'GETCELLTYPE', 'GETCELLSTATE', 'SETCELLSTATE',
  'ISCONTENTEDITABLE', 'ISFORMATEDITABLE', 'GETCELLSTYLE', 'SETCELLSTYLE', 'CLEARTABLESTYLEOVERRIDES',
  'REMOVEALLOVERRIDES', 'GETCONTENTTYPE', 'GETHASFORMULA', 'ISEMPTY', 'DELETECELLCONTENT', 'ENABLEMERGEALL',
  'SETMARGIN', 'GETMARGIN', 'GETTEXTSTYLE2', 'SETTEXTSTYLE2', 'GETTEXTHEIGHT2', 'SETTEXTHEIGHT2',
  'GETTEXTSTRING', 'SETTEXTSTRING', 'RECOMPUTETABLEBLOCK', 'HITTEST', 'SETCELLCONTENTCOLOR', 'GETCELLCONTENTCOLOR',
  'SETCELLGRIDCOLOR', 'GETCELLGRIDCOLOR', 'SETGRIDCOLOR', 'GETGRIDCOLOR', 'SETGRIDCOLOR2', 'GETGRIDCOLOR2',
  'SETCELLGRIDLINEWEIGHT', 'GETCELLGRIDLINEWEIGHT', 'SETGRIDLINEWEIGHT', 'GETGRIDLINEWEIGHT', 'SETGRIDLINEWEIGHT2',
  'GETGRIDLINEWEIGHT2', 'SETCELLBACKGROUNDCOLOR', 'GETCELLBACKGROUNDCOLOR', 'SETBACKGROUNDCOLOR',
  'GETBACKGROUNDCOLOR', 'SETCELLBACKGROUNDCOLORNONE', 'GETCELLBACKGROUNDCOLORNONE', 'SETBACKGROUNDCOLORNONE',
  'GETBACKGROUNDCOLORNONE', 'SETGRIDVISIBILITY', 'GETGRIDVISIBILITY', 'SETGRIDVISIBILITY2', 'GETGRIDVISIBILITY2',
  'SETCELLGRIDVISIBILITY', 'GETCELLGRIDVISIBILITY', 'SETBLOCKSCALE', 'GETBLOCKSCALE', 'SETCUSTOMDATA',
  'GETCUSTOMDATA', 'GETFIELDID', 'GETFIELDID2', 'SETFIELDID', 'SETFIELDID2', 'SETBLOCKTABLERECORDID',
  'SETBLOCKTABLERECORDID2', 'SETBLOCKTABLERECORDID32', 'GETBLOCKTABLERECORDID', 'GETBLOCKTABLERECORDID2',
  'GETBLOCKTABLERECORDID32', 'SETCELLDATATYPE', 'GETCELLDATATYPE', 'SETDATATYPE', 'GETDATATYPE', 'GETDATATYPE2',
  'SETDATAFORMAT', 'GETDATAFORMAT', 'SETCELLFORMAT', 'GETCELLFORMAT', 'UPDATEMTEXTATTRIBUTE',
  'MOVETOTOP', 'MOVETOBOTTOM', 'MOVEABOVE', 'MOVEBELOW', 'SWAPORDER', 'GETFULLDRAWORDER',
  'APPENDOUTERLOOP', 'APPENDINNERLOOP', 'INSERTLOOPAT', 'GETLOOPAT', 'EVALUATE', 'BOOLEAN',
  'DISPLAY', 'SYNCMODELVIEW', 'FIELDCODE', 'GETINVISIBLEEDGE', 'SETINVISIBLEEDGE',
  'GETLEADERLINEVERTICES', 'SETLEADERLINEVERTICES', 'ADDLEADERLINE', 'ADDLEADERLINEEX', 'REMOVELEADERLINE',
  'GETLEADERLINEINDEXES', 'GETLEADERINDEXES', 'GETLEADERINDEX', 'GETDOGLEGDIRECTION', 'SETDOGLEGDIRECTION',
  'GETBLOCKATTRIBUTEVALUE', 'SETBLOCKATTRIBUTEVALUE', 'ITEM', 'ADD', 'LOAD', 'GETFONT', 'SETFONT',
  'GETUCSMATRIX', 'COPYFROM', 'GETCANONICALMEDIANAMES', 'GETLOCALEMEDIANAME', 'GETPAPERSIZE',
  'GETPLOTDEVICENAMES', 'GETPLOTSTYLENAMES', 'GETWINDOWTOPLOT', 'SETWINDOWTOPLOT', 'REFRESHPLOTDEVICEINFO',
  'APPENDITEMS', 'REMOVEITEMS', 'ADDXRECORD', 'ADDOBJECT', 'REMOVE', 'RENAME', 'REPLACE', 'GETNAME', 'GETOBJECT',
  'SELECT', 'SELECTATPOINT', 'SELECTBYPOLYGON', 'SELECTONSCREEN', 'ADDITEMS', 'CLEAR',
  'STARTUNDOMARK', 'ENDUNDOMARK', 'REGEN', 'PURGEALL', 'AUDITINFO', 'SAVE', 'SAVEAS', 'CLOSE', 'ACTIVATE',
  'COPYOBJECTS', 'WBLOCK', 'GETVARIABLE', 'SETVARIABLE', 'HANDLETOOBJECT', 'OBJECTIDTOOBJECT', 'OBJECTIDTOOBJECT32',
  'GETOBJECTIDSTRING', 'OPEN', 'IMPORT', 'EXPORT', 'QUIT', 'GETINTERFACEOBJECT', 'ZOOMALL', 'ZOOMCENTER',
  'ZOOMEXTENTS', 'ZOOMPREVIOUS', 'ZOOMSCALED', 'ZOOMWINDOW', 'ATTACHEXTERNALREFERENCE', 'BIND', 'DETACH',
  'RELOAD', 'UNLOAD', 'CLIPBOUNDARY', 'SETPATTERN', 'GETVALUE', 'SETVALUE', 'GETALIGNMENT', 'SETALIGNMENT',
  'GETTEXTHEIGHT', 'SETTEXTHEIGHT', 'GETTEXTSTYLE', 'SETTEXTSTYLE', 'GETROWTYPE', 'SETROWTYPE', 'GETAUTOSCALE',
  'SETAUTOSCALE', 'GETBREAKHEIGHT', 'SETBREAKHEIGHT', 'GETCELLTEXTROTATION', 'SETCELLTEXTROTATION', 'SETCELLTYPE',
  'GETBLOCKATTRIBUTEVALUE32', 'SETBLOCKATTRIBUTEVALUE32', 'GETFIELDID32', 'SETFIELDID32', 'RECOMPUTETABLE',
  'GETALLOWEDVALUES', 'GETXRECORDDATA', 'SETXRECORDDATA', 'SETCOLOR', 'SETCOLORBOOKCOLOR', 'SETRGB',
  'GETCUSTOMSCALE', 'SETCUSTOMSCALE', 'GETPAPERMARGINS', 'GETPLOTSTYLETABLENAMES', 'REFRESHPLOTDEVICE',
  'PLOTTODEVICE', 'PLOTTOFILE', 'SETLAYOUTSTOPLOT', 'STARTBATCHMODE', 'ADDCUSTOMINFO', 'GETCUSTOMBYINDEX',
  'GETCUSTOMBYKEY', 'SETCUSTOMBYINDEX', 'SETCUSTOMBYKEY', 'REMOVECUSTOMBYINDEX', 'REMOVECUSTOMBYKEY',
  'NUMCUSTOMINFO', 'ANGLEFROMXAXIS', 'ANGLETOREAL', 'ANGLETOSTRING', 'DISTANCETOREAL', 'REALTOSTRING',
  'POLARPOINT', 'TRANSLATECOORDINATES', 'CREATETYPEDARRAY', 'GETANGLE', 'GETCORNER', 'GETDISTANCE', 'GETENTITY',
  'GETINTEGER', 'GETKEYWORD', 'GETORIENTATION', 'GETPOINT', 'GETREAL', 'GETSTRING', 'INITIALIZEUSERINPUT',
  'PROMPT', 'ISURL', 'GETALLPROFILENAMES', 'COPYPROFILE', 'DELETEPROFILE', 'EXPORTPROFILE', 'IMPORTPROFILE',
  'RENAMEPROFILE', 'RESETPROFILE', 'GETLAYERSTATENAMES', 'HASLAYERSTATE', 'LAYERSTATEDESCRIPTION', 'RESTORE',
  'SETDATABASE', 'MASK', 'ADDMENUITEM', 'ADDSEPARATOR', 'ADDSUBMENU', 'INSERTINMENUBAR', 'INSERTMENUINMENUBAR',
  'REMOVEFROMMENUBAR', 'REMOVEMENUFROMMENUBAR', 'ADDFLYOUT', 'ADDTOOLBARBUTTON', 'DOCK', 'FLOAT', 'GETBITMAPS',
  'SETBITMAPS', 'SETNAMES', 'SETVIEW', 'CLEARDATA', 'GETDATA', 'SETDATA', 'EXISTS', 'ITEMS', 'KEYS', 'REMOVEALL',
  'EXECUTE', 'TEST', 'SPLIT', 'BUILDPATH', 'COPYFILE', 'COPYFOLDER', 'CREATEFOLDER', 'CREATETEXTFILE',
  'DELETEFILE', 'DELETEFOLDER', 'DRIVEEXISTS', 'FILEEXISTS', 'FOLDEREXISTS', 'GETABSOLUTEPATHNAME', 'GETBASENAME',
  'GETDRIVE', 'GETDRIVENAME', 'GETEXTENSIONNAME', 'GETFILE', 'GETFILENAME', 'GETFOLDER', 'GETPARENTFOLDERNAME',
  'GETSPECIALFOLDER', 'GETTEMPNAME', 'MOVEFILE', 'MOVEFOLDER', 'OPENASTEXTSTREAM', 'OPENTEXTFILE', 'READ',
  'READALL', 'READLINE', 'SKIPLINE', 'WRITE', 'WRITEBLANKLINES', 'WRITELINE',
  'ADDLINE', 'ADDCIRCLE', 'ADDARC', 'ADDLIGHTWEIGHTPOLYLINE', 'ADDPOLYLINE', 'ADD3DPOLY', 'ADDMLINE', 'ADD3DMESH',
  'ADDPOINT', 'ADDELLIPSE', 'ADDSPLINE', 'ADDTEXT', 'ADDMTEXT', 'ADDMLEADER', 'ADDLEADER', 'ADDHATCH', 'ADDTABLE',
  'ADDPVIEWPORT', 'INSERTBLOCK', 'ADDMINSERTBLOCK', 'ADDATTRIBUTE', 'ADDSOLID', 'ADD3DFACE', 'ADDTRACE',
  'ADDRAY', 'ADDXLINE', 'ADDREGION', 'ADDRASTER', 'ADDDIMALIGNED', 'ADDDIMROTATED', 'ADDDIMRADIAL',
  'ADDDIMRADIALLARGE', 'ADDDIMDIAMETRIC', 'ADDDIMANGULAR', 'ADDDIM3POINTANGULAR', 'ADDDIMORDINATE', 'ADDDIMARC'
]);

export function vlaInvokeMethod(session, obj, methodName, args, rawMode = false) {
  try {
    return vlaInvokeMethodImpl(session, obj, methodName, args, rawMode);
  } catch (err) {
    if (isVlaClassMismatch(err) && IMPLEMENTED_VLA_METHODS.has(String(methodName).toUpperCase())) {
      throw new LispError(`ActiveX Server returned the error: unknown name: ${methodName}`);
    }
    throw err;
  }
}

function vlaInvokeMethodImpl(session, obj, methodName, args, rawMode = false) {
  if (!obj || obj.tag !== 'VLA-OBJECT') {
    throw new LispError(`bad argument type: VLA-OBJECT: ${obj?.tag || obj}`);
  }
  if (obj.released) throw new LispError('ActiveX object has been released');
  const m = String(methodName).toUpperCase();
  const db = resolveDoc(session, obj);

  // AcadObject base methods (SetXData / GetXData) inherited by all non-entity table/layout/dict/group objects
  if ((m === 'SETXDATA' || m === 'GETXDATA') && obj.kind !== 'ENTITY') {
    const rec = resolveNonEntityAcadRecord(db, obj);
    if (rec) {
      return m === 'SETXDATA' ? execRecordSetXData(db, rec, args) : execRecordGetXData(session, rec, args);
    }
  }

  if (obj.kind === 'SCRIPT_DICT') {
    const d = obj.ref;
    const normK = (k) => d.compareMode ? k.toUpperCase() : k;
    if (m === 'ADD') {
      const k = strVal(args[0]);
      const mk = normK(k);
      if (d.map.has(mk)) throw new LispError(`Scripting.Dictionary: key "${k}" already exists`);
      d.map.set(mk, { key: k, val: args[1] ?? NIL });
      return NIL;
    }
    if (m === 'EXISTS') {
      const has = d.map.has(normK(strVal(args[0])));
      return rawMode ? makeInt(has ? -1 : 0) : (has ? VLAX_TRUE : VLAX_FALSE);
    }
    if (m === 'ITEM') {
      const k = strVal(args[0]);
      const mk = normK(k);
      if (args.length >= 2) { d.map.set(mk, { key: k, val: args[1] }); return NIL; }
      return d.map.has(mk) ? d.map.get(mk).val : NIL;
    }
    if (m === 'REMOVE') { d.map.delete(normK(strVal(args[0]))); return NIL; }
    if (m === 'REMOVEALL') { d.map.clear(); return NIL; }
    if (m === 'KEYS') {
      const ks = [...d.map.values()].map(e => makeStr(e.key));
      return rawMode ? arrayToList(ks) : makeVariant(8204, makeSafearray(12, [ks.length], ks.map(x => makeVariant(8, x))));
    }
    if (m === 'ITEMS') {
      const vs = [...d.map.values()].map(e => e.val);
      return rawMode ? arrayToList(vs) : makeVariant(8204, makeSafearray(12, [vs.length], vs));
    }
    throw new UnsupportedError(`Scripting.Dictionary.${m}`, `Scripting.Dictionary.${m}`);
  }

  // VFS-backed Scripting.FileSystemObject (strictly sandboxed inside session.vfs)
  if (obj.kind === 'FSO') {
    if (m === 'GETFILE') {
      const fpath = strVal(args[0]);
      if (!session.vfs.exists(fpath)) throw new LispError(`File not found: ${fpath}`);
      return makeVlaObject('FSO_FILE', session.vfs.normalize(fpath));
    }
    if (m === 'GETFOLDER') {
      const fpath = strVal(args[0]);
      if (!session.vfs.isDirectory(fpath)) throw new LispError(`Path not found: ${fpath}`);
      const norm = session.vfs.normalize(fpath);
      return makeVlaObject('FSO_FOLDER', /^[a-zA-Z]:\\?$/.test(norm) ? `${norm.slice(0, 2)}\\` : norm.replace(/\\+$/, ''));
    }
    if (m === 'FILEEXISTS') {
      return isTruthy(session.vfs.exists(strVal(args[0])) ? T_SYM : NIL) ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    if (m === 'FOLDEREXISTS') {
      return session.vfs.isDirectory(strVal(args[0])) ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    if (m === 'DRIVEEXISTS') {
      const drv = strVal(args[0]).trim().slice(0, 1).toUpperCase();
      return drv === 'C' ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    if (m === 'GETDRIVE') {
      const drv = strVal(args[0]).trim().slice(0, 1).toUpperCase();
      if (drv !== 'C') throw new LispError(`Drive not found: ${strVal(args[0])}`);
      return makeVlaObject('FSO_DRIVE', 'C');
    }
    if (m === 'GETDRIVENAME') {
      const norm = session.vfs.normalize(strVal(args[0]));
      return makeStr(norm.slice(0, 2));
    }
    if (m === 'GETABSOLUTEPATHNAME') {
      return makeStr(session.vfs.normalize(strVal(args[0])));
    }
    if (m === 'GETTEMPNAME') {
      session._fsoTmpSeq = (session._fsoTmpSeq || 0) + 1;
      return makeStr(`rad${String(session._fsoTmpSeq).padStart(5, '0')}.tmp`);
    }
    if (m === 'GETSPECIALFOLDER') {
      const spec = Math.trunc(numVal(args[0] ?? makeInt(2)));
      const dir = spec === 2 ? 'C:\\SDS_VFS\\TEMP' : 'C:\\SDS_VFS\\SUPPORT';
      session.vfs.mkdir(dir);
      return makeVlaObject('FSO_FOLDER', dir);
    }
    if (m === 'CREATEFOLDER') {
      const p = session.vfs.normalize(strVal(args[0])).replace(/\\+$/, '');
      session.vfs.mkdir(p);
      return makeVlaObject('FSO_FOLDER', p);
    }
    if (m === 'DELETEFOLDER') {
      if (!session.vfs.deleteDir(strVal(args[0]))) throw new LispError(`Path not found: ${strVal(args[0])}`);
      return NIL;
    }
    if (m === 'COPYFOLDER') {
      const overwrite = args.length >= 3 ? isVlaTrue(args[2]) : true;
      if (!session.vfs.copyDir(strVal(args[0]), strVal(args[1]), overwrite)) {
        throw new LispError(`FileSystemObject.CopyFolder failed: ${strVal(args[0])} -> ${strVal(args[1])}`);
      }
      return NIL;
    }
    if (m === 'MOVEFOLDER') {
      if (!session.vfs.moveDir(strVal(args[0]), strVal(args[1]))) {
        throw new LispError(`FileSystemObject.MoveFolder failed: ${strVal(args[0])} -> ${strVal(args[1])}`);
      }
      return NIL;
    }
    if (m === 'DELETEFILE') {
      session.vfs.deleteFile(strVal(args[0]));
      return NIL;
    }
    if (m === 'COPYFILE') {
      const overwrite = args.length >= 3 ? isVlaTrue(args[2]) : true;
      const n = session.vfs.copyFile(strVal(args[0]), strVal(args[1]), false, overwrite);
      if (n === null) throw new Error(`FileSystemObject.CopyFile failed: ${strVal(args[0])} -> ${strVal(args[1])}`);
      return NIL;
    }
    if (m === 'MOVEFILE') {
      session.vfs.renameFile(strVal(args[0]), strVal(args[1]));
      return NIL;
    }
    if (m === 'GETPARENTFOLDERNAME') {
      const s = strVal(args[0]).replace(/[\\/]+$/, '');
      const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
      return makeStr(i > 0 ? s.slice(0, i) : '');
    }
    if (m === 'GETFILENAME') {
      const s = strVal(args[0]).replace(/[\\/]+$/, '');
      const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
      return makeStr(i >= 0 ? s.slice(i + 1) : s);
    }
    if (m === 'GETBASENAME') {
      const fn = strVal(args[0]).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
      const dot = fn.lastIndexOf('.');
      return makeStr(dot > 0 ? fn.slice(0, dot) : fn);
    }
    if (m === 'GETEXTENSIONNAME') {
      const fn = strVal(args[0]).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
      const dot = fn.lastIndexOf('.');
      return makeStr(dot > 0 ? fn.slice(dot + 1) : '');
    }
    if (m === 'BUILDPATH') {
      const a = strVal(args[0]).replace(/[\\/]+$/, '');
      const b = strVal(args[1]).replace(/^[\\/]+/, '');
      return makeStr(a ? `${a}\\${b}` : b);
    }
    if (m === 'CREATETEXTFILE') {
      const fpath = session.vfs.normalize(strVal(args[0]));
      const overwrite = args.length > 1 ? isVlaTrue(args[1]) : true;
      if (!overwrite && session.vfs.exists(fpath)) throw new LispError(`File already exists: ${fpath}`);
      session.vfs.writeFile(fpath, '');
      return makeVlaObject('FSO_TEXTSTREAM', { path: fpath, mode: 2, buf: '', lines: [], pos: 0, closed: false });
    }
    if (m === 'OPENTEXTFILE') {
      const fpath = session.vfs.normalize(strVal(args[0]));
      const mode = args.length > 1 ? Math.trunc(numVal(args[1])) : 1; // 1=ForReading, 2=ForWriting, 8=ForAppending
      const create = args.length > 2 ? isVlaTrue(args[2]) : false;
      if (!session.vfs.exists(fpath)) {
        if (mode === 1 && !create) throw new LispError(`File not found: ${fpath}`);
        session.vfs.writeFile(fpath, '');
      }
      const existing = mode === 2 ? '' : (session.vfs.readFile(fpath) || '');
      const lines = existing ? existing.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
      return makeVlaObject('FSO_TEXTSTREAM', { path: fpath, mode, buf: mode === 8 ? existing : '', lines, pos: 0, closed: false });
    }
    throw new UnsupportedError(`FSO.${m}`, `Scripting.FileSystemObject.${m}`);
  }
  if (obj.kind === 'FSO_FILE') {
    const fpath = session.vfs.normalize(obj.ref);
    if (!session.vfs.exists(fpath)) throw new LispError(`File not found: ${fpath}`);
    if (m === 'OPENASTEXTSTREAM') {
      const mode = args.length > 0 ? Math.trunc(numVal(args[0])) : 1; // 1=ForReading, 2=ForWriting, 8=ForAppending
      const existing = mode === 2 ? '' : (session.vfs.readFile(fpath) || '');
      const lines = existing ? existing.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
      if (mode === 2) session.vfs.writeFile(fpath, '');
      return makeVlaObject('FSO_TEXTSTREAM', { path: fpath, mode, buf: mode === 8 ? existing : '', lines, pos: 0, closed: false });
    }
    if (m === 'DELETE') {
      session.vfs.deleteFile(fpath);
      return NIL;
    }
    if (m === 'COPY') {
      const overwrite = args.length >= 2 ? isVlaTrue(args[1]) : true;
      const n = session.vfs.copyFile(fpath, strVal(args[0]), false, overwrite);
      if (n === null) throw new LispError(`FSO File.Copy failed: ${fpath} -> ${strVal(args[0])}`);
      return NIL;
    }
    if (m === 'MOVE') {
      const dst = session.vfs.normalize(strVal(args[0]));
      if (!session.vfs.renameFile(fpath, dst)) throw new LispError(`FSO File.Move failed: ${fpath} -> ${dst}`);
      obj.ref = dst;
      return NIL;
    }
    throw new UnsupportedError(`FSO_FILE.${m}`, `FSO File.${m}`);
  }
  if (obj.kind === 'FSO_FOLDER') {
    const fpath = String(obj.ref || 'C:\\');
    if (!session.vfs.isDirectory(fpath)) throw new LispError(`Path not found: ${fpath}`);
    if (m === 'DELETE') {
      session.vfs.deleteDir(fpath);
      return NIL;
    }
    if (m === 'COPY') {
      const overwrite = args.length >= 2 ? isVlaTrue(args[1]) : true;
      if (!session.vfs.copyDir(fpath, strVal(args[0]), overwrite)) throw new LispError(`FSO Folder.Copy failed: ${fpath}`);
      return NIL;
    }
    if (m === 'MOVE') {
      const dst = session.vfs.normalize(strVal(args[0])).replace(/\\+$/, '');
      if (!session.vfs.moveDir(fpath, dst)) throw new LispError(`FSO Folder.Move failed: ${fpath}`);
      obj.ref = dst;
      return NIL;
    }
    if (m === 'CREATETEXTFILE') {
      const base = fpath.replace(/\\+$/, '');
      const full = session.vfs.normalize(`${base}\\${strVal(args[0]).replace(/^[\\/]+/, '')}`);
      const overwrite = args.length > 1 ? isVlaTrue(args[1]) : true;
      if (!overwrite && session.vfs.exists(full)) throw new LispError(`File already exists: ${full}`);
      session.vfs.writeFile(full, '');
      return makeVlaObject('FSO_TEXTSTREAM', { path: full, mode: 2, buf: '', lines: [], pos: 0, closed: false });
    }
    throw new UnsupportedError(`FSO_FOLDER.${m}`, `FSO Folder.${m}`);
  }
  if (obj.kind === 'FSO_FILES') {
    if (m === 'ITEM') {
      const base = String(obj.ref || 'C:\\').replace(/\\+$/, '');
      const full = session.vfs.normalize(`${base}\\${strVal(args[0]).replace(/^[\\/]+/, '')}`);
      if (!session.vfs.exists(full)) throw new LispError(`File not found: ${full}`);
      return makeVlaObject('FSO_FILE', full);
    }
    throw new UnsupportedError(`FSO_FILES.${m}`, `FSO Files.${m}`);
  }
  if (obj.kind === 'FSO_FOLDERS') {
    if (m === 'ITEM') {
      const base = String(obj.ref || 'C:\\').replace(/\\+$/, '');
      const full = session.vfs.normalize(`${base}\\${strVal(args[0]).replace(/^[\\/]+/, '')}`).replace(/\\+$/, '');
      if (!session.vfs.isDirectory(full)) throw new LispError(`Path not found: ${full}`);
      return makeVlaObject('FSO_FOLDER', full);
    }
    throw new UnsupportedError(`FSO_FOLDERS.${m}`, `FSO Folders.${m}`);
  }
  if (obj.kind === 'FSO_TEXTSTREAM') {
    const ts = obj.ref;
    if (m === 'WRITE') {
      ts.buf += strVal(args[0] ?? makeStr(''));
      session.vfs.writeFile(ts.path, ts.buf);
      return NIL;
    }
    if (m === 'WRITELINE') {
      ts.buf += (args.length > 0 ? strVal(args[0]) : '') + '\n';
      session.vfs.writeFile(ts.path, ts.buf);
      return NIL;
    }
    if (m === 'WRITEBLANKLINES') {
      const cnt = Math.max(0, Math.trunc(numVal(args[0] ?? makeInt(1))));
      ts.buf += '\n'.repeat(cnt);
      session.vfs.writeFile(ts.path, ts.buf);
      return NIL;
    }
    if (m === 'READLINE') {
      if (ts.pos >= ts.lines.length) throw new LispError('Input past end of file');
      return makeStr(ts.lines[ts.pos++]);
    }
    if (m === 'READALL') {
      const rem = ts.lines.slice(ts.pos).join('\n');
      ts.pos = ts.lines.length;
      return makeStr(rem);
    }
    if (m === 'READ') {
      const cnt = Math.max(0, Math.trunc(numVal(args[0] ?? makeInt(1))));
      const rem = ts.lines.slice(ts.pos).join('\n');
      ts.pos = ts.lines.length;
      return makeStr(rem.slice(0, cnt));
    }
    if (m === 'SKIPLINE') {
      if (ts.pos < ts.lines.length) ts.pos++;
      return NIL;
    }
    if (m === 'CLOSE') {
      if ((ts.mode === 2 || ts.mode === 8) && !ts.closed) {
        session.vfs.writeFile(ts.path, ts.buf);
      }
      ts.closed = true;
      return NIL;
    }
    throw new UnsupportedError(`FSO_TEXTSTREAM.${m}`, `TextStream.${m}`);
  }

  // ADODB.Stream
  if (obj.kind === 'ADODB_STREAM') {
    return adodbInvokeMethod(session, obj, m, args, rawMode);
  }

  // AutoCAD.AcCmColor methods
  if (obj.kind === 'ACCMCOLOR') {
    const c = obj.ref;
    if (m === 'SETRGB') {
      c.red = Math.max(0, Math.min(255, Math.trunc(numVal(args[0]))));
      c.green = Math.max(0, Math.min(255, Math.trunc(numVal(args[1]))));
      c.blue = Math.max(0, Math.min(255, Math.trunc(numVal(args[2]))));
      c.colorMethod = 194;
      return NIL;
    }
    if (m === 'SETNAMES') {
      c.colorName = args[0] ? strVal(args[0]) : '';
      c.bookName = args[1] ? strVal(args[1]) : '';
      return NIL;
    }
    if (m === 'SETCOLORBOOKCOLOR') {
      c.bookName = args[0] ? strVal(args[0]) : '';
      c.colorName = args[1] ? strVal(args[1]) : '';
      c.colorMethod = 194;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `AcCmColor.${m}`);
  }

  // Pure-JS VBScript.RegExp methods
  if (obj.kind === 'VBS_REGEXP') {
    const rx = obj.ref;
    const buildJsRegex = () => {
      const flags = (rx.global ? 'g' : '') + (rx.ignoreCase ? 'i' : '') + (rx.multiline ? 'm' : '');
      try { return new RegExp(rx.pattern || '', flags); }
      catch (e) { throw new LispError(`RegExp invalid pattern: ${e.message}`); }
    };
    if (m === 'TEST') {
      const ok = buildJsRegex().test(strVal(args[0]));
      return ok ? (rawMode ? makeInt(-1) : VLAX_TRUE) : (rawMode ? makeInt(0) : VLAX_FALSE);
    }
    if (m === 'REPLACE') {
      return makeStr(strVal(args[0]).replace(buildJsRegex(), strVal(args[1])));
    }
    if (m === 'EXECUTE') {
      const input = strVal(args[0]);
      const re = buildJsRegex();
      const matches = [];
      if (re.global) {
        let hit;
        while ((hit = re.exec(input)) !== null) {
          matches.push({ value: hit[0], index: hit.index, groups: hit.slice(1).map(g => g ?? '') });
          if (hit[0] === '') re.lastIndex++;
          if (matches.length > 5000) break;
        }
      } else {
        const hit = re.exec(input);
        if (hit) matches.push({ value: hit[0], index: hit.index, groups: hit.slice(1).map(g => g ?? '') });
      }
      return makeVlaObject('VBS_MATCHES', matches);
    }
    throw new UnsupportedError(`VLA-${m}`, `RegExp.${m}`);
  }
  if (obj.kind === 'VBS_MATCHES' && m === 'ITEM') {
    const i = Math.trunc(numVal(args[0]));
    if (i < 0 || i >= obj.ref.length) throw new LispError(`Match index out of range: ${i}`);
    return makeVlaObject('VBS_MATCH', obj.ref[i]);
  }
  if (obj.kind === 'VBS_SUBMATCHES' && m === 'ITEM') {
    const i = Math.trunc(numVal(args[0]));
    if (i < 0 || i >= obj.ref.length) throw new LispError(`SubMatch index out of range: ${i}`);
    return makeStr(obj.ref[i]);
  }

  // Sandboxed WScript.Shell (records Run/Exec without executing host shell; safe virtual Popup/Reg/Env/SpecialFolders)
  if (obj.kind === 'WSCRIPT_SHELL') {
    if (m === 'RUN' || m === 'EXEC') {
      const cmdStr = args[0] ? strVal(args[0]) : '';
      session.recordedExternalCalls.push({ kind: `WScript.Shell.${m}`, command: cmdStr });
      return makeInt(0);
    }
    if (m === 'POPUP') {
      const msg = args[0] ? strVal(args[0]) : '';
      const title = args[2] ? strVal(args[2]) : 'Alert';
      const nType = args[3] && isNum(args[3]) ? Math.trunc(args[3].value) : 0;
      const btnMask = nType & 7;
      session.print(`\n[Popup: ${title}] ${msg}\n`);
      if (Array.isArray(session.alerts)) session.alerts.push(msg);
      // WSH Popup return codes: 1=OK (OK / OKCancel), 6=Yes (YesNo / YesNoCancel)
      return makeInt(btnMask === 3 || btnMask === 4 ? 6 : 1);
    }
    if (m === 'EXPANDENVIRONMENTSTRINGS') {
      const s = args[0] ? strVal(args[0]) : '';
      const expanded = s.replace(/%([^%]+)%/g, (whole, k) => {
        const val = session.envVars?.get(k.toUpperCase());
        return val !== undefined ? String(val) : whole;
      });
      return makeStr(expanded);
    }
    if (m === 'REGREAD') {
      const fullKey = strVal(args[0] || makeStr('')).replace(/\//g, '\\');
      const idx = fullKey.lastIndexOf('\\');
      const keyPath = idx > 0 ? fullKey.slice(0, idx) : fullKey;
      const valName = idx > 0 ? fullKey.slice(idx + 1) : '';
      const hit = session.virtualRegistry?.get(keyPath.toUpperCase())?.get(valName.toUpperCase());
      if (!hit) throw new LispError(`WScript.Shell.RegRead: registry key not found: ${fullKey}`);
      return typeof hit.val === 'number' ? makeInt(hit.val) : makeStr(String(hit.val ?? ''));
    }
    if (m === 'REGWRITE') {
      const fullKey = strVal(args[0] || makeStr('')).replace(/\//g, '\\');
      const idx = fullKey.lastIndexOf('\\');
      const keyPath = idx > 0 ? fullKey.slice(0, idx) : fullKey;
      const valName = idx > 0 ? fullKey.slice(idx + 1) : '';
      const jsVal = args[1] && isNum(args[1]) ? args[1].value : (args[1] ? strVal(args[1]) : '');
      if (!session.virtualRegistry.has(keyPath.toUpperCase())) session.virtualRegistry.set(keyPath.toUpperCase(), new Map());
      session.virtualRegistry.get(keyPath.toUpperCase()).set(valName.toUpperCase(), { name: valName, val: jsVal });
      return NIL;
    }
    if (m === 'REGDELETE') {
      const fullKey = strVal(args[0] || makeStr('')).replace(/\//g, '\\');
      const idx = fullKey.lastIndexOf('\\');
      const keyPath = idx > 0 ? fullKey.slice(0, idx) : fullKey;
      const valName = idx > 0 ? fullKey.slice(idx + 1) : '';
      session.virtualRegistry?.get(keyPath.toUpperCase())?.delete(valName.toUpperCase());
      return NIL;
    }
    if (m === 'SPECIALFOLDERS') {
      const folder = args[0] ? strVal(args[0]) : 'MyDocuments';
      const safe = folder.replace(/[^A-Za-z0-9_-]/g, '') || 'MyDocuments';
      const vpath = `C:\\SDS_VFS\\WORK\\${safe}`;
      session.vfs.mkdir(vpath);
      return makeStr(vpath);
    }
    throw new UnsupportedError(`WSCRIPT.SHELL.${m}`, `WScript.Shell.${m}`);
  }

  // Preferences.Profiles methods (GetAllProfileNames, CopyProfile, DeleteProfile, RenameProfile, ResetProfile)
  if (obj.kind === 'PREF_PROFILES') {
    const prof = session.preferences.profiles;
    if (!Array.isArray(prof.allProfiles)) prof.allProfiles = [prof.activeProfile || '<<Unnamed Profile>>'];
    if (m === 'GETALLPROFILENAMES') {
      const sa = makeSafearray(8, [prof.allProfiles.length], prof.allProfiles.map(makeStr));
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, sa);
      return NIL;
    }
    if (m === 'COPYPROFILE') {
      const dst = strVal(args[1]);
      if (dst && !prof.allProfiles.includes(dst)) prof.allProfiles.push(dst);
      return NIL;
    }
    if (m === 'DELETEPROFILE') {
      const nm = strVal(args[0]);
      prof.allProfiles = prof.allProfiles.filter(p => p.toUpperCase() !== nm.toUpperCase());
      return NIL;
    }
    if (m === 'RENAMEPROFILE') {
      const oldN = strVal(args[0]), newN = strVal(args[1]);
      prof.allProfiles = prof.allProfiles.map(p => p.toUpperCase() === oldN.toUpperCase() ? newN : p);
      if ((prof.activeProfile || '').toUpperCase() === oldN.toUpperCase()) prof.activeProfile = newN;
      return NIL;
    }
    if (m === 'RESETPROFILE' || m === 'EXPORTPROFILE' || m === 'IMPORTPROFILE') {
      if (m === 'EXPORTPROFILE' && args[1]) session.vfs.writeFile(strVal(args[1]), `[Profile:${strVal(args[0])}]\n`);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `PreferencesProfiles.${m}`);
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
      if (/^AUTOCAD\.ACCMCOLOR/i.test(progId)) {
        return makeVlaObject('ACCMCOLOR', { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' });
      }
      if (/^AUTOCAD\.ACADLAYERSTATEMANAGER/i.test(progId)) {
        const dRef = session.activeDocIndex || 0;
        return makeVlaObject('LAYERSTATEMANAGER', { docRef: dRef }, { docRef: dRef });
      }
      if (/^VBSCRIPT\.REGEXP$/i.test(progId)) {
        return makeVlaObject('VBS_REGEXP', { pattern: '', global: false, ignoreCase: false, multiline: false });
      }
      if (/^SCRIPTING\.FILESYSTEMOBJECT$/i.test(progId)) {
        return makeVlaObject('FSO', 'VFS');
      }
      if (/^SCRIPTING\.DICTIONARY$/i.test(progId)) {
        return makeVlaObject('SCRIPT_DICT', { map: new Map(), compareMode: 0 });
      }
      if (/^ADODB\.STREAM$/i.test(progId)) {
        const sid = session.nextStreamId++;
        session.adodbStreams.set(sid, new AdodbStream());
        return makeVlaObject('ADODB_STREAM', sid);
      }
      if (/^HTMLFILE$/i.test(progId)) {
        return makeVlaObject('HTMLFILE', 0);
      }
      if (/^AUTOCAD\.APPLICATION(\.\d+)?$/i.test(progId)) {
        return makeVlaObject('APPLICATION', 0);
      }
      throw new UnsupportedError(`COM:${progId}`, `vla-GetInterfaceObject "${progId}" is not implemented in emulator`);
    }
    if (m === 'ZOOMEXTENTS' || m === 'ZOOMALL') {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const e of db.getTopLevelEntities()) {
        const bb = entityBoundingBox(e, db);
        if (!bb) continue;
        minX = Math.min(minX, bb.min[0]); minY = Math.min(minY, bb.min[1]);
        maxX = Math.max(maxX, bb.max[0]); maxY = Math.max(maxY, bb.max[1]);
      }
      if (Number.isFinite(minX)) {
        db.setSysvar('VIEWCTR', [(minX + maxX) / 2, (minY + maxY) / 2, 0]);
        db.setSysvar('VIEWSIZE', Math.max(1e-3, (maxY - minY) * 1.1 || (maxX - minX) * 1.1 || 10));
      }
      return NIL;
    }
    if (m === 'ZOOMWINDOW') {
      if (args[0] && args[1]) {
        const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
        db.setSysvar('VIEWCTR', [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, 0]);
        db.setSysvar('VIEWSIZE', Math.max(1e-3, Math.max(Math.abs(p2[1] - p1[1]), Math.abs(p2[0] - p1[0]))));
      }
      return NIL;
    }
    if (m === 'ZOOMSCALED') {
      const f = args[0] ? numVal(args[0]) : 1.0;
      if (f > 0) db.setSysvar('VIEWSIZE', Math.max(1e-3, (db.getSysvar('VIEWSIZE') || 200) / f));
      return NIL;
    }
    if (m === 'ZOOMPREVIOUS') {
      return NIL;
    }
    if (m === 'ZOOMCENTER') {
      const ctr = extractPtArg(args[0]);
      const mag = args[1] ? numVal(args[1]) : null;
      db.setSysvar('VIEWCTR', ctr);
      if (mag && mag > 0) db.setSysvar('VIEWSIZE', mag);
      return NIL;
    }
    if (m === 'UPDATE') {
      return NIL;
    }
    if (m === 'QUIT') {
      session.appQuitRequested = true;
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
    if (m === 'ADD') {
      const newDb = new DrawingDatabase({
        name: `Drawing${session.documents.length + 1}.dwg`,
        prefix: db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\',
        titled: false,
        clockMs: session.clockMs
      });
      const newIdx = session.addDocument(newDb);
      session.activeDocIndex = newIdx;
      session.db = newDb;
      return makeVlaObject('DOCUMENT', newIdx);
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
      const norm = session.vfs.normalize(fpath);
      if (/\.dxf$/i.test(norm)) {
        session.vfs.writeFile(norm, exportDxf(db));
      } else {
        const dwgBytes = exportDwg(db, { version: 'AC1015' });
        session.vfs.writeBytes(norm, dwgBytes);
      }
      const base = norm.split('\\').pop();
      const pref = norm.slice(0, norm.length - base.length);
      if (base) db.setSysvar('DWGNAME', base);
      if (pref) db.setSysvar('DWGPREFIX', pref);
      db.setSysvar('DWGTITLED', 1);
      db.modified = false;
      db.saved = true;
      return NIL;
    }
    if (m === 'STARTUNDOMARK') { db.beginUndoGroup(); return NIL; }
    if (m === 'ENDUNDOMARK') { db.endUndoGroup(); return NIL; }
    if (m === 'AUDITINFO') {
      const fixErrs = args.length > 0 ? isVlaTrue(args[0]) : false;
      const total = db.entities.filter(e => !e.deleted).length;
      session.print(`\nAuditing Header\nAuditing Tables\nAuditing Entities Pass 1\nPass 1 ${total} objects audited\nTotal errors found 0 fixed ${fixErrs ? 0 : 0}\n`);
      return NIL;
    }
    if (m === 'HANDLETOOBJECT') {
      const h = strVal(args[0]).toUpperCase();
      const docOpt = { docRef: obj.ref };
      const rec = db.handleMap?.get(h);
      if (rec) return wrapDbRecordAsVla(rec, docOpt);
      for (const l of db.tables.LAYER.values()) if ((l.handle || '').toUpperCase() === h) return makeVlaObject('LAYER', l.name, docOpt);
      for (const b of db.tables.BLOCK.values()) if ((b.handle || '').toUpperCase() === h) return makeVlaObject('BLOCK', b.name, docOpt);
      for (const s of db.tables.STYLE.values()) if ((s.handle || '').toUpperCase() === h) return makeVlaObject('TEXTSTYLE', s.name, docOpt);
      for (const lt of db.tables.LTYPE.values()) if ((lt.handle || '').toUpperCase() === h) return makeVlaObject('LINETYPE', lt.name, docOpt);
      throw new LispError(`Automation Error. Invalid handle: ${h}`);
    }
    if (m === 'OBJECTIDTOOBJECT' || m === 'OBJECTIDTOOBJECT32') {
      const oid = parseObjId(args[0]);
      const docOpt = { docRef: obj.ref };
      const rec = db.entityMap?.get(oid) || db.getEntityById(oid);
      if (rec) return wrapDbRecordAsVla(rec, docOpt);
      for (const b of db.tables.BLOCK.values()) if (b.id === oid) return makeVlaObject('BLOCK', b.name, docOpt);
      for (const l of db.tables.LAYER.values()) if (l.id === oid) return makeVlaObject('LAYER', l.name, docOpt);
      for (const s of db.tables.STYLE.values()) if (s.id === oid) return makeVlaObject('TEXTSTYLE', s.name, docOpt);
      for (const lt of db.tables.LTYPE.values()) if (lt.id === oid) return makeVlaObject('LINETYPE', lt.name, docOpt);
      if (db.dictionaries?.has(oid)) return makeVlaObject('DICTIONARY', oid, docOpt);
      throw new LispError(`Automation Error. Invalid ObjectID: ${oid}`);
    }
    if (m === 'GETVARIABLE') {
      const varName = strVal(args[0]);
      const v = db.getSysvar(varName);
      if (v === undefined) throw new LispError(`Unknown system variable: ${varName}`);
      if (typeof v === 'string') return rawMode ? makeStr(v) : makeVariant(8, makeStr(v));
      if (Array.isArray(v)) {
        return rawMode
          ? arrayToList(v.map(makeReal))
          : makeVariant(8197, makeSafearray(5, [v.length], v));
      }
      const isInt = Number.isInteger(v) && !['TEXTSIZE','DIMSCALE','LTSCALE','ANGBASE','VIEWSIZE','CDATE','DATE','ELEVATION','THICKNESS','AREA','PERIMETER','FILLETRAD','OFFSETDIST','CHAMFERA','CHAMFERB','DISTANCE','LASTANGLE'].includes(varName.toUpperCase());
      if (rawMode) return isInt ? makeInt(v) : makeReal(v);
      return isInt ? makeVariant(3, makeInt(v)) : makeVariant(5, makeReal(v));
    }
    if (m === 'SETVARIABLE') {
      const varName = strVal(args[0]);
      let raw = args[1];
      if (raw && raw.tag === 'VARIANT') raw = raw.value;
      let jsVal;
      if (raw?.tag === 'STR') jsVal = raw.value;
      else if (isNum(raw)) jsVal = raw.value;
      else if (raw?.tag === 'SAFEARRAY') jsVal = raw.data.map(x => (x && isNum(x)) ? x.value : Number(x));
      else if (raw?.tag === 'CONS') jsVal = pointToJs(raw);
      else throw new LispError(`Document.SetVariable: invalid value for ${varName}`);
      db.setSysvar(varName, jsVal);
      return NIL;
    }
    if (m === 'REGEN') return NIL;
    if (m === 'SAVE') {
      session.saveDrawingToVfs(db);
      return NIL;
    }
    if (m === 'ACTIVATE') {
      if (obj.kind === 'DOCUMENT' && typeof obj.ref === 'number' && session.documents[obj.ref]) {
        session.activeDocIndex = obj.ref;
        session.db = session.documents[obj.ref];
      }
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
        const srcItemDb = resolveDoc(session, it);
        if (it.kind === 'BLOCK') {
          const srcBlk = srcItemDb.tables.BLOCK.get(String(it.ref).toUpperCase());
          if (!srcBlk) continue;
          const dstBlk = deepCopyBlockAcrossDbs(srcItemDb, srcBlk, dstDb, true);
          copied.push(makeVlaObject('BLOCK', dstBlk.name, { docRef: dstDocRef }));
        } else if (it.kind === 'LAYER') {
          const sl = srcItemDb.tables.LAYER.get(String(it.ref).toUpperCase());
          if (!sl) continue;
          const dstLyr = dstDb.ensureLayer(sl.name, {
            flags: getDxfValue(sl.dxf, 70) || 0,
            color: getDxfValue(sl.dxf, 62) ?? 7,
            linetype: getDxfValue(sl.dxf, 6) || 'Continuous',
            plottable: getDxfValue(sl.dxf, 290) ?? 1,
            lineweight: getDxfValue(sl.dxf, 370) ?? -3
          });
          copied.push(makeVlaObject('LAYER', dstLyr.name, { docRef: dstDocRef }));
        } else if (it.kind === 'TEXTSTYLE') {
          const sst = srcItemDb.tables.STYLE.get(String(it.ref).toUpperCase());
          if (!sst) continue;
          const dstSt = dstDb.ensureStyle(sst.name, {
            font: getDxfValue(sst.dxf, 3) || 'txt.shx',
            height: getDxfValue(sst.dxf, 40) ?? 0.0,
            widthFactor: getDxfValue(sst.dxf, 41) ?? 1.0,
            oblique: getDxfValue(sst.dxf, 50) ?? 0.0
          });
          copied.push(makeVlaObject('TEXTSTYLE', dstSt.name, { docRef: dstDocRef }));
        } else if (it.kind === 'ENTITY') {
          const src = srcItemDb.getEntityById(it.ref);
          if (!src || src.deleted) continue;
          const ownerRefUp = owner?.kind === 'BLOCK' ? String(owner.ref).toUpperCase() : '';
          let matchedLayout = null;
          if (ownerRefUp) {
            for (const [, lay] of dstDb.layouts) {
              if (String(lay.blockName || '').toUpperCase() === ownerRefUp) { matchedLayout = lay; break; }
            }
          }
          const targetBlk = (owner?.kind === 'BLOCK' && !matchedLayout) ? dstDb.tables.BLOCK.get(ownerRefUp) : null;
          const space = matchedLayout
            ? matchedLayout.name
            : (owner?.kind === 'PAPERSPACE' ? (dstDb.getSysvar('CTAB') || 'Layout1') : 'Model');
          const rec = deepCopyEntityAcrossDbs(srcItemDb, src, dstDb, { space, targetBlk });
          copied.push(makeVlaObject('ENTITY', rec.id, { docRef: dstDocRef }));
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
        deepCopyEntityAcrossDbs(db, src, wbDb, { space: 'Model', forceModelSpace: true });
      }

      if (/\.dxf$/i.test(outPath)) {
        session.vfs.writeFile(outPath, exportDxf(wbDb));
      } else {
        const dwgBytes = exportDwg(wbDb, { version: 'AC1015' });
        session.vfs.writeBytes(outPath, dwgBytes);
      }
      return NIL;
    }
    if (m === 'PURGEALL') {
      // Iterative multi-pass purge: trace nested blocks, ATTRIB subentities, layers, styles, linetypes, dimstyles
      let changed = true;
      for (let pass = 0; pass < 8 && changed; pass++) {
        changed = false;
        const usedBlocks = new Set(['*MODEL_SPACE', '*PAPER_SPACE']);
        const usedLayers = new Set(['0', 'DEFPOINTS', (db.getSysvar('CLAYER') || '0').toUpperCase()]);
        const usedStyles = new Set(['STANDARD', (db.getSysvar('TEXTSTYLE') || 'STANDARD').toUpperCase()]);
        const usedLtypes = new Set(['CONTINUOUS', 'BYLAYER', 'BYBLOCK', (db.getSysvar('CELTYPE') || 'BYLAYER').toUpperCase()]);
        const usedDimStyles = new Set(['STANDARD', (db.getSysvar('DIMSTYLE') || 'STANDARD').toUpperCase()]);
        for (const [k, b] of db.tables.BLOCK.entries()) {
          if (b.isLayout || k.startsWith('*MODEL_SPACE') || k.startsWith('*PAPER_SPACE')) usedBlocks.add(k);
        }
        const scanEnt = (e) => {
          if (!e || e.deleted) return;
          const et = getDxfValue(e.dxf, 0);
          usedLayers.add(String(getDxfValue(e.dxf, 8) || '0').toUpperCase());
          const lt = getDxfValue(e.dxf, 6);
          if (lt) usedLtypes.add(String(lt).toUpperCase());
          const st = getDxfValue(e.dxf, 7);
          if (st) usedStyles.add(String(st).toUpperCase());
          if (et === 'DIMENSION' || et === 'ARC_DIMENSION') {
            const ds = getDxfValue(e.dxf, 3);
            if (ds) usedDimStyles.add(String(ds).toUpperCase());
          }
          if (et === 'INSERT') {
            const bn = String(getDxfValue(e.dxf, 2) || '').toUpperCase();
            if (bn && !usedBlocks.has(bn)) {
              usedBlocks.add(bn);
              const blk = db.tables.BLOCK.get(bn);
              if (blk && Array.isArray(blk.entities)) {
                for (const be of blk.entities) scanEnt(be);
              }
            }
          }
          for (const sid of (e.subentities || [])) scanEnt(db.getEntityById(sid));
        };
        for (const e of db.getTopLevelEntities()) scanEnt(e);
        // Protect linetypes assigned to surviving layers
        for (const [lk, lyr] of db.tables.LAYER.entries()) {
          if (usedLayers.has(lk)) {
            const llt = getDxfValue(lyr.dxf, 6);
            if (llt) usedLtypes.add(String(llt).toUpperCase());
          }
        }
        for (const [k, b] of [...db.tables.BLOCK.entries()]) {
          if (!b.isLayout && !usedBlocks.has(k)) { db.tables.BLOCK.delete(k); changed = true; }
        }
        for (const k of [...db.tables.LAYER.keys()]) {
          if (!usedLayers.has(k)) { db.tables.LAYER.delete(k); changed = true; }
        }
        for (const k of [...db.tables.STYLE.keys()]) {
          if (!usedStyles.has(k)) { db.tables.STYLE.delete(k); changed = true; }
        }
        for (const k of [...db.tables.LTYPE.keys()]) {
          if (!usedLtypes.has(k)) { db.tables.LTYPE.delete(k); changed = true; }
        }
        for (const k of [...db.tables.DIMSTYLE.keys()]) {
          if (!usedDimStyles.has(k)) { db.tables.DIMSTYLE.delete(k); changed = true; }
        }
      }
      db.modified = true;
      return NIL;
    }
    if (m === 'GETEXTENSIONDICTIONARY') {
      const extKey = `${obj.kind}:${String(obj.ref).toUpperCase()}`;
      if (!db.tableExtDicts) db.tableExtDicts = new Map();
      let did = db.tableExtDicts.get(extKey);
      if (did === undefined || !db.dictionaries.has(did)) {
        did = db._createDictionary(`EXTDICT_${extKey}`);
        db.tableExtDicts.set(extKey, did);
      }
      return makeVlaObject('DICTIONARY', did, { docRef: obj.ref ?? 0 });
    }
    if (m === 'SENDCOMMAND') {
      throw new UnsupportedError('VLA-SENDCOMMAND', 'Asynchronous AutoCAD command-queue dispatch via vla-SendCommand requires native AutoCAD');
    }
    throw new UnsupportedError(`VLA-${m}`, `Document.${m}`);
  }

  if (obj.kind === 'ACTIVEVPORT') {
    if (m === 'SPLIT') {
      const mode = Math.trunc(numVal(args[0]));
      const paneBoxes = {
        0: [[[0, 0.5], [1, 1]], [[0, 0], [1, 0.5]]],
        1: [[[0, 0], [0.5, 1]], [[0.5, 0], [1, 1]]],
        2: [[[0, 0], [0.5, 1]], [[0.5, 0.5], [1, 1]], [[0.5, 0], [1, 0.5]]],
        3: [[[0, 0.5], [0.5, 1]], [[0, 0], [0.5, 0.5]], [[0.5, 0], [1, 1]]],
        4: [[[0, 0.67], [1, 1]], [[0, 0.33], [1, 0.67]], [[0, 0], [1, 0.33]]],
        5: [[[0, 0], [0.33, 1]], [[0.33, 0], [0.67, 1]], [[0.67, 0], [1, 1]]],
        6: [[[0, 0.5], [1, 1]], [[0, 0], [0.5, 0.5]], [[0.5, 0], [1, 0.5]]],
        7: [[[0, 0.5], [0.5, 1]], [[0.5, 0.5], [1, 1]], [[0, 0], [1, 0.5]]],
        8: [[[0, 0.5], [0.5, 1]], [[0.5, 0.5], [1, 1]], [[0, 0], [0.5, 0.5]], [[0.5, 0], [1, 0.5]]]
      };
      const boxes = paneBoxes[mode] || paneBoxes[8];
      const baseC = db.getSysvar('VIEWCTR') || [0, 0, 0];
      const baseH = db.getSysvar('VIEWSIZE') || 200.0;
      const baseD = db.getSysvar('VIEWDIR') || [0, 0, 1];
      db.vports = boxes.map(([ll, ur]) => ({
        name: '*Active', center: [...baseC], height: baseH, width: baseH * 1.5, direction: [...baseD], target: [0, 0, 0],
        lowerLeft: ll, upperRight: ur
      }));
      db.activeVportIdx = 0;
      db.activeViewportSplit = { mode, panes: boxes.length };
      db.modified = true;
      return NIL;
    }
    if (m === 'SETVIEW') {
      const vwArg = args[0];
      const vwName = vwArg?.tag === 'VLA-OBJECT' && vwArg.kind === 'VIEW' ? String(vwArg.ref) : strVal(vwArg);
      const vw = db.tables.VIEW.get(vwName.toUpperCase());
      if (vw) {
        if (!db.vports || db.vports.length === 0) db.vports = [{ name: '*Active', center: [0, 0, 0], height: 200, width: 300, direction: [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
        const vpRec = db.vports[obj.ref] || db.vports[0];
        if (vw.center) { vpRec.center = [...vw.center]; db.setSysvar('VIEWCTR', vpRec.center); }
        if (vw.height) { vpRec.height = vw.height; db.setSysvar('VIEWSIZE', vpRec.height); }
        if (vw.width) vpRec.width = vw.width;
        if (vw.target) vpRec.target = [...vw.target];
        if (vw.direction) { vpRec.direction = [...vw.direction]; db.setSysvar('VIEWDIR', vpRec.direction); }
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `ActiveViewport.${m}`);
  }

  if (obj.kind === 'VIEWPORTS') {
    if (!db.vports || db.vports.length === 0) {
      db.vports = [{ name: '*Active', center: db.getSysvar('VIEWCTR') || [0, 0, 0], height: db.getSysvar('VIEWSIZE') || 200.0, width: (db.getSysvar('VIEWSIZE') || 200.0) * 1.5, direction: db.getSysvar('VIEWDIR') || [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
    }
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const i = Math.trunc(key.value);
        if (i < 0 || i >= db.vports.length) throw new LispError(`Viewport index out of range: ${i}`);
        return makeVlaObject('ACTIVEVPORT', i, { docRef: obj.ref });
      }
      const nm = strVal(key).toUpperCase();
      const idx = db.vports.findIndex(v => v.name.toUpperCase() === nm);
      if (idx < 0) throw new LispError(`Viewport not found: ${nm}`);
      return makeVlaObject('ACTIVEVPORT', idx, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]) || '*Active';
      db.vports.push({ name: nm, center: [0, 0, 0], height: 200, width: 300, direction: [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] });
      return makeVlaObject('ACTIVEVPORT', db.vports.length - 1, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Viewports.${m}`);
  }

  // AcadObject.GetExtensionDictionary on any symbol table collection or table record
  const EXT_DICT_KINDS_M = new Set(['DOCUMENT', 'DBX_DOC', 'LAYERS', 'BLOCKS', 'LAYOUTS', 'LINETYPES', 'TEXTSTYLES', 'DIMSTYLES', 'VIEWS', 'UCSS', 'GROUPS', 'DICTIONARIES', 'MODELSPACE', 'PAPERSPACE', 'LAYER', 'BLOCK', 'LAYOUT', 'LINETYPE', 'TEXTSTYLE', 'DIMSTYLE', 'GROUP', 'DICTIONARY']);
  if (m === 'GETEXTENSIONDICTIONARY' && EXT_DICT_KINDS_M.has(obj.kind)) {
    const extKey = `${obj.kind}:${String(obj.ref).toUpperCase()}`;
    if (!db.tableExtDicts) db.tableExtDicts = new Map();
    let did = db.tableExtDicts.get(extKey);
    if (did === undefined || !db.dictionaries.has(did)) {
      did = db._createDictionary(`EXTDICT_${extKey}`);
      db.tableExtDicts.set(extKey, did);
    }
    return makeVlaObject('DICTIONARY', did, { docRef: obj.meta?.docRef ?? obj.ref ?? 0 });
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
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      const rec = db.ensureViewRecord(nm, [0, 0, 0], 100, 150);
      return makeVlaObject('VIEW', rec.name, { docRef: obj.ref });
    }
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
    if (m === 'ADD') {
      const org = extractPtArg(args[0]);
      const xPt = extractPtArg(args[1]);
      const yPt = extractPtArg(args[2]);
      const name = strVal(args[3]);
      const xdir = vNorm(vSub(xPt, org));
      const yRaw = vSub(yPt, org);
      const dot = yRaw[0] * xdir[0] + yRaw[1] * xdir[1] + (yRaw[2] || 0) * (xdir[2] || 0);
      const ydir = vNorm([yRaw[0] - dot * xdir[0], yRaw[1] - dot * xdir[1], (yRaw[2] || 0) - dot * (xdir[2] || 0)]);
      const rec = db.ensureUcsRecord(name, org, xdir, ydir);
      db.modified = true;
      return makeVlaObject('UCS', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `UCSs.${m}`);
  }

  if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (m === 'GETUCSMATRIX') {
      const org = u.org || [0, 0, 0];
      const x = vNorm(u.xdir || [1, 0, 0]);
      const y = vNorm(u.ydir || [0, 1, 0]);
      const z = vNorm([
        x[1] * (y[2] || 0) - (x[2] || 0) * y[1],
        (x[2] || 0) * y[0] - x[0] * (y[2] || 0),
        x[0] * y[1] - x[1] * y[0]
      ]);
      const flat = [
        x[0], y[0], z[0], org[0],
        x[1], y[1], z[1], org[1],
        x[2] || 0, y[2] || 0, z[2] || 0, org[2] || 0,
        0, 0, 0, 1
      ];
      if (rawMode) {
        return arrayToList([
          arrayToList(flat.slice(0, 4).map(makeReal)),
          arrayToList(flat.slice(4, 8).map(makeReal)),
          arrayToList(flat.slice(8, 12).map(makeReal)),
          arrayToList(flat.slice(12, 16).map(makeReal))
        ]);
      }
      return makeVariant(8197, makeSafearray(5, [4, 4], flat));
    }
    if (m === 'DELETE') {
      db.tables.UCS.delete(String(obj.ref).toUpperCase());
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `UCS.${m}`);
  }

  if (obj.kind === 'SELECTIONSETS') {
    if (m === 'ADD') {
      const name = strVal(args[0]).toUpperCase();
      if (session.namedSelectionSets.has(name)) {
        throw new LispError(`Automation Error. SelectionSet already exists: ${name}`);
      }
      session.namedSelectionSets.set(name, []);
      return makeVlaObject('SELECTIONSET', name, { docRef: obj.ref });
    }
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const keys = [...session.namedSelectionSets.keys()];
        const k = keys[Math.trunc(key.value)];
        if (!k) throw new LispError('SelectionSet index out of range');
        return makeVlaObject('SELECTIONSET', k, { docRef: obj.ref });
      }
      const name = strVal(key).toUpperCase();
      if (!session.namedSelectionSets.has(name)) throw new LispError(`SelectionSet not found: ${name}`);
      return makeVlaObject('SELECTIONSET', name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `SelectionSets.${m}`);
  }

  if (obj.kind === 'SELECTIONSET') {
    const getIds = () => {
      if (obj.ref === '__PICKFIRST__') return db.impliedSelection;
      if (obj.ref === '__ACTIVE__') return db.impliedSelection.length ? db.impliedSelection : db.previousSelection;
      if (!session.namedSelectionSets.has(obj.ref)) session.namedSelectionSets.set(obj.ref, []);
      return session.namedSelectionSets.get(obj.ref);
    };
    const setIds = (newIds) => {
      if (obj.ref === '__PICKFIRST__') db.impliedSelection = newIds;
      else if (obj.ref === '__ACTIVE__') { db.impliedSelection = newIds; db.previousSelection = newIds; }
      else session.namedSelectionSets.set(obj.ref, newIds);
    };
    if (m === 'DELETE') {
      if (obj.ref === '__PICKFIRST__' || obj.ref === '__ACTIVE__') setIds([]);
      else session.namedSelectionSets.delete(obj.ref);
      return NIL;
    }
    if (m === 'CLEAR') { setIds([]); return NIL; }
    if (m === 'ITEM') {
      const ids = getIds();
      const i = Math.trunc(numVal(args[0]));
      if (i < 0 || i >= ids.length) throw new LispError(`SelectionSet index out of range: ${i}`);
      return makeVlaObject('ENTITY', ids[i], { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'ERASE') {
      const ids = [...getIds()];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) db.entdel(id, false);
      }
      setIds([]);
      return NIL;
    }
    if (m === 'HIGHLIGHT') {
      const flag = args.length ? isVlaTrue(args[0]) : true;
      for (const id of getIds()) {
        const e = db.getEntityById(id);
        if (e && !e.deleted) e.highlighted = flag;
      }
      return NIL;
    }
    if (m === 'ADDITEMS') {
      let arr = args[0];
      if (arr && arr.tag === 'VARIANT') arr = arr.value;
      const items = arr?.tag === 'SAFEARRAY' ? arr.data : (arr?.tag === 'CONS' ? listToArray(arr) : []);
      const cur = [...getIds()];
      for (const it of items) {
        if (it && it.tag === 'VLA-OBJECT' && it.kind === 'ENTITY' && !cur.includes(it.ref)) cur.push(it.ref);
      }
      setIds(cur);
      return NIL;
    }
    if (m === 'REMOVEITEMS') {
      let arr = args[0];
      if (arr && arr.tag === 'VARIANT') arr = arr.value;
      const items = arr?.tag === 'SAFEARRAY' ? arr.data : (arr?.tag === 'CONS' ? listToArray(arr) : []);
      const drop = new Set(items.filter(it => it?.tag === 'VLA-OBJECT' && it.kind === 'ENTITY').map(it => it.ref));
      setIds(getIds().filter(id => !drop.has(id)));
      return NIL;
    }
    const buildSafeArrayFilter = (fTypeArg, fDataArg) => {
      if (!fTypeArg || isNil(fTypeArg) || !fDataArg || isNil(fDataArg)) return () => true;
      const unwrapArr = (a) => {
        let v = a?.tag === 'VARIANT' ? a.value : a;
        if (!v || isNil(v)) return [];
        if (v.tag === 'SAFEARRAY') return v.data || [];
        if (v.tag === 'CONS') return listToArray(v);
        return [v];
      };
      const rawTypes = unwrapArr(fTypeArg);
      const rawVals = unwrapArr(fDataArg);
      if (rawTypes.length === 0 || rawTypes.length !== rawVals.length) return () => true;
      const pairs = [];
      for (let i = 0; i < rawTypes.length; i++) {
        const tRaw = rawTypes[i]?.tag === 'VARIANT' ? rawTypes[i].value : rawTypes[i];
        const code = typeof tRaw === 'number' ? Math.trunc(tRaw) : Math.trunc(numVal(tRaw));
        const dRaw = rawVals[i]?.tag === 'VARIANT' ? rawVals[i].value : rawVals[i];
        let valLisp;
        if (dRaw && typeof dRaw === 'object' && dRaw.tag) {
          valLisp = dRaw;
        } else if (typeof dRaw === 'string') {
          valLisp = makeStr(dRaw);
        } else if (typeof dRaw === 'number') {
          valLisp = Number.isInteger(dRaw) ? makeInt(dRaw) : makeReal(dRaw);
        } else if (Array.isArray(dRaw)) {
          valLisp = jsToPoint(dRaw);
        } else {
          valLisp = makeStr(String(dRaw ?? ''));
        }
        pairs.push(cons(makeInt(code), valLisp));
      }
      return compileFilter(arrayToList(pairs));
    };
    const appendIds = (matched) => {
      const cur = [...getIds()];
      for (const e of matched) if (!cur.includes(e.id)) cur.push(e.id);
      setIds(cur);
      if (cur.length) db.previousSelection = [...cur];
    };
    if (m === 'SELECT') {
      // (vla-Select ss mode [pt1] [pt2] [filterType] [filterData])
      const mode = args[0] && !isNil(args[0]) ? Math.trunc(numVal(args[0])) : 5;
      const hasPts = args[1] && !isNil(args[1]) && args[2] && !isNil(args[2]);
      const filterFn = buildSafeArrayFilter(args[3], args[4]);
      const allTop = db.getTopLevelEntities();
      let matched = [];
      if (mode === 5) { // acSelectionSetAll
        matched = allTop.filter(filterFn);
      } else if (mode === 4) { // acSelectionSetLast
        const last = db.entlast();
        if (last && filterFn(last)) matched = [last];
      } else if (mode === 3) { // acSelectionSetPrevious
        matched = db.previousSelection.map(id => db.getEntityById(id)).filter(e => e && !e.deleted && filterFn(e));
      } else if ((mode === 0 || mode === 1) && hasPts) { // Window=0, Crossing=1
        const p1 = extractPtArg(args[1]), p2 = extractPtArg(args[2]);
        matched = allTop.filter(e => entityInBox(e, p1, p2, mode === 1, db) && filterFn(e));
      } else {
        matched = allTop.filter(filterFn);
      }
      appendIds(matched);
      return NIL;
    }
    if (m === 'SELECTBYPOLYGON') {
      // (vla-SelectByPolygon ss mode pointsList [filterType] [filterData])
      const mode = Math.trunc(numVal(args[0]));
      const flat = extractFlatNums(args[1]);
      const pts = [];
      for (let i = 0; i + 2 < flat.length; i += 3) pts.push([flat[i], flat[i + 1], flat[i + 2]]);
      const filterFn = buildSafeArrayFilter(args[2], args[3]);
      const allTop = db.getTopLevelEntities();
      let matched = [];
      if (mode === 2) { // acSelectionSetFence
        matched = allTop.filter(e => entityHitByFence(e, pts, db) && filterFn(e));
      } else { // WindowPolygon=6, CrossingPolygon=7
        matched = allTop.filter(e => entityInPolygon(e, pts, mode === 7, db) && filterFn(e));
      }
      appendIds(matched);
      return NIL;
    }
    if (m === 'SELECTATPOINT') {
      // (vla-SelectAtPoint ss point [filterType] [filterData])
      const pt = extractPtArg(args[0]);
      const filterFn = buildSafeArrayFilter(args[1], args[2]);
      const tol = (db.getSysvar('VIEWSIZE') || 200) * 0.025;
      const matched = db.getTopLevelEntities().filter(e => entityNearPoint(e, pt, tol, db) && filterFn(e));
      appendIds(matched);
      return NIL;
    }
    if (m === 'SELECTONSCREEN') {
      // (vla-SelectOnScreen ss [filterType] [filterData])
      const filterFn = buildSafeArrayFilter(args[0], args[1]);
      return session.host.prompt({ kind: 'SSGET', prompt: '\nSelect objects: ' }).then(r => {
        if (r?.cancelled) throw new CancelError();
        let cands = [];
        if (r === 'ALL' || r?.all) cands = db.getTopLevelEntities();
        else if (Array.isArray(r?.ids)) cands = r.ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
        appendIds(cands.filter(filterFn));
        return NIL;
      });
    }
    throw new UnsupportedError(`VLA-${m}`, `SelectionSet.${m}`);
  }

  if (obj.kind === 'TEXTSTYLES') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.STYLE.values()];
      const rec = isNum(key) ? vals[Math.trunc(key.value)] : db.tables.STYLE.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`TextStyle not found: ${key}`);
      return makeVlaObject('TEXTSTYLE', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const rec = db.ensureStyle(strVal(args[0]));
      return makeVlaObject('TEXTSTYLE', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `TextStyles.${m}`);
  }

  if (obj.kind === 'TEXTSTYLE') {
    const rec = db.tables.STYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`TextStyle not found: ${obj.ref}`);
    if (m === 'SETFONT') {
      if (args[0]) {
        const typeFace = strVal(args[0]);
        const bold = args[1] ? isVlaTrue(args[1]) : false;
        const italic = args[2] ? isVlaTrue(args[2]) : false;
        const charSet = args[3] ? Math.trunc(numVal(args[3])) : 0;
        const pitchAndFamily = args[4] ? Math.trunc(numVal(args[4])) : 34;
        const curFont = String(getDxfValue(rec.dxf, 3) || '');
        // Autodesk ActiveX Reference: SetFont binds a TrueType typeface descriptor (ACAD XData 1000/1071)
        // and does NOT overwrite DXF 3 with an extensionless typeface name; preserve existing .ttf/.ttc or clear .shx to "".
        if (!/\.(?:ttf|ttc|otf)$/i.test(curFont)) {
          setDxfPair(rec.dxf, 3, '');
        }
        rec.bold = bold;
        rec.italic = italic;
        rec.fontInfo = { typeFace, bold, italic, charSet, pitchAndFamily };
        const flags1071 = (bold ? 0x02000000 : 0) | (italic ? 0x01000000 : 0) | ((charSet & 0xff) << 8) | (pitchAndFamily & 0xff);
        if (!rec.xdata) rec.xdata = new Map();
        rec.xdata.set('ACAD', [[1000, typeFace], [1071, flags1071]]);
        db.modified = true;
      }
      return NIL;
    }
    if (m === 'GETFONT') {
      const fi = rec.fontInfo || { typeFace: getDxfValue(rec.dxf, 3) || 'Arial', bold: false, italic: false, charSet: 0, pitchAndFamily: 34 };
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeStr(fi.typeFace));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, fi.bold ? VLAX_TRUE : VLAX_FALSE);
      if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, fi.italic ? VLAX_TRUE : VLAX_FALSE);
      if (args[3]?.tag === 'SYM') session.evaluator.setSymbol(args[3].name, makeInt(fi.charSet));
      if (args[4]?.tag === 'SYM') session.evaluator.setSymbol(args[4].name, makeInt(fi.pitchAndFamily));
      return NIL;
    }
    if (m === 'DELETE') {
      const k = rec.name.toUpperCase();
      if (k === 'STANDARD' || k === String(db.getSysvar('TEXTSTYLE') || '').toUpperCase()) {
        throw new LispError(`Cannot delete text style "${rec.name}"`);
      }
      db.tables.STYLE.delete(k);
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `TextStyle.${m}`);
  }

  if (obj.kind === 'LINETYPES') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.LTYPE.values()];
      const rec = isNum(key) ? vals[Math.trunc(key.value)] : db.tables.LTYPE.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`Linetype not found: ${key}`);
      return makeVlaObject('LINETYPE', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD' || m === 'LOAD') {
      const rec = db.ensureLinetype(strVal(args[0]), { description: args[1] ? strVal(args[1]) : '' });
      return makeVlaObject('LINETYPE', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Linetypes.${m}`);
  }

  if (obj.kind === 'DIMSTYLES') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.DIMSTYLE.values()];
      const rec = isNum(key) ? vals[Math.trunc(key.value)] : db.tables.DIMSTYLE.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`DimStyle not found: ${key}`);
      return makeVlaObject('DIMSTYLE', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const rec = db.ensureDimStyle(strVal(args[0]));
      return makeVlaObject('DIMSTYLE', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `DimStyles.${m}`);
  }

  if (obj.kind === 'REGAPPS') {
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.tables.APPID.values()];
      const rec = isNum(key) ? vals[Math.trunc(key.value)] : db.tables.APPID.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`RegisteredApplication not found: ${key}`);
      return makeVlaObject('REGAPP', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      db.registerAppId(nm);
      return makeVlaObject('REGAPP', nm, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `RegisteredApplications.${m}`);
  }
  if (obj.kind === 'REGAPP') {
    if (m === 'DELETE') {
      db.tables.APPID.delete(String(obj.ref).toUpperCase());
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `RegisteredApplication.${m}`);
  }

  if (obj.kind === 'MATERIALS') {
    db.materials ||= new Map([['GLOBAL', { name: 'Global', description: '' }], ['BYLAYER', { name: 'ByLayer', description: '' }], ['BYBLOCK', { name: 'ByBlock', description: '' }]]);
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...db.materials.values()];
      const rec = isNum(key) ? vals[Math.trunc(key.value)] : db.materials.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`Material not found: ${key}`);
      return makeVlaObject('MATERIAL', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      if (!db.materials.has(nm.toUpperCase())) db.materials.set(nm.toUpperCase(), { name: nm, description: '' });
      return makeVlaObject('MATERIAL', nm, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Materials.${m}`);
  }
  if (obj.kind === 'MATERIAL') {
    if (m === 'DELETE') {
      db.materials?.delete(String(obj.ref).toUpperCase());
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Material.${m}`);
  }

  if (obj.kind === 'LAYERSTATEMANAGER') {
    const getTargetDb = () => resolveDocByRef(session, obj.ref?.docRef ?? obj.meta?.docRef ?? 0);
    if (m === 'SETDATABASE') {
      const target = args[0];
      if (target?.tag === 'VLA-OBJECT') {
        const dRef = (target.kind === 'DOCUMENT' || target.kind === 'DBX_DOC') ? target.ref : (target.meta?.docRef ?? 0);
        if (obj.ref && typeof obj.ref === 'object') obj.ref.docRef = dRef;
        if (obj.meta) obj.meta.docRef = dRef;
      }
      return NIL;
    }
    const targetDb = getTargetDb();
    targetDb.layerStates ||= new Map();
    if (m === 'SAVE') {
      const name = strVal(args[0]);
      const mask = args[1] && !isNil(args[1]) ? Math.trunc(numVal(args[1])) : 65535;
      const layers = {};
      for (const lyr of targetDb.tables.LAYER.values()) {
        const flags = getDxfValue(lyr.dxf, 70) || 0;
        const col = getDxfValue(lyr.dxf, 62) ?? 7;
        layers[lyr.name.toUpperCase()] = {
          name: lyr.name,
          on: col >= 0,
          color: Math.abs(col) || 7,
          frozen: (flags & 1) !== 0,
          locked: (flags & 4) !== 0,
          plottable: (getDxfValue(lyr.dxf, 290) ?? 1) !== 0,
          linetype: getDxfValue(lyr.dxf, 6) || 'Continuous',
          lineweight: getDxfValue(lyr.dxf, 370) ?? -3,
          plotStyleName: lyr.plotStyleName || 'Color_7'
        };
      }
      targetDb.layerStates.set(name.toUpperCase(), { name, mask, layers });
      targetDb.modified = true;
      return NIL;
    }
    if (m === 'RESTORE') {
      const name = strVal(args[0]);
      const st = targetDb.layerStates.get(name.toUpperCase());
      if (!st) throw new LispError(`Layer state not found: ${name}`);
      const mask = st.mask ?? 65535;
      const curLay = (targetDb.getSysvar('CLAYER') || '0').toUpperCase();
      for (const [k, snap] of Object.entries(st.layers || {})) {
        const lyr = targetDb.tables.LAYER.get(k);
        if (!lyr) continue;
        let flags = getDxfValue(lyr.dxf, 70) || 0;
        let col = getDxfValue(lyr.dxf, 62) ?? 7;
        if (mask & 32) col = col < 0 ? -Math.abs(snap.color) : Math.abs(snap.color);
        if (mask & 1) col = snap.on ? Math.abs(col) : -Math.abs(col || 7);
        setDxfPair(lyr.dxf, 62, col);
        if (mask & 2) {
          if (snap.frozen && k !== curLay) flags |= 1;
          else if (!snap.frozen) flags &= ~1;
        }
        if (mask & 4) flags = snap.locked ? (flags | 4) : (flags & ~4);
        setDxfPair(lyr.dxf, 70, flags);
        if (mask & 8) setDxfPair(lyr.dxf, 290, snap.plottable ? 1 : 0);
        if (mask & 64 && snap.linetype) setDxfPair(lyr.dxf, 6, snap.linetype);
        if (mask & 128 && snap.lineweight !== undefined) setDxfPair(lyr.dxf, 370, snap.lineweight);
        if (mask & 256 && snap.plotStyleName) lyr.plotStyleName = snap.plotStyleName;
      }
      targetDb.modified = true;
      return NIL;
    }
    if (m === 'DELETE') {
      const k = strVal(args[0]).toUpperCase();
      if (!targetDb.layerStates.has(k)) throw new LispError(`Layer state not found: ${args[0]}`);
      targetDb.layerStates.delete(k);
      targetDb.modified = true;
      return NIL;
    }
    if (m === 'RENAME') {
      const oldK = strVal(args[0]).toUpperCase();
      const newName = strVal(args[1]);
      const st = targetDb.layerStates.get(oldK);
      if (!st) throw new LispError(`Layer state not found: ${args[0]}`);
      targetDb.layerStates.delete(oldK);
      st.name = newName;
      targetDb.layerStates.set(newName.toUpperCase(), st);
      targetDb.modified = true;
      return NIL;
    }
    if (m === 'EXPORT') {
      const name = strVal(args[0]);
      const fpath = strVal(args[1]);
      const st = targetDb.layerStates.get(name.toUpperCase());
      if (!st) throw new LispError(`Layer state not found: ${name}`);
      session.vfs.writeFile(fpath, JSON.stringify({ format: 'SDS-LAS-1.0', ...st }, null, 2));
      return NIL;
    }
    if (m === 'IMPORT') {
      const fpath = strVal(args[0]);
      const txt = session.vfs.readFile(fpath);
      if (txt === null) throw new LispError(`Layer state file not found: ${fpath}`);
      const parsed = JSON.parse(txt);
      const nm = parsed.name || 'Imported';
      targetDb.layerStates.set(nm.toUpperCase(), { name: nm, mask: parsed.mask ?? 65535, layers: parsed.layers || {} });
      targetDb.modified = true;
      return NIL;
    }
    if (m === 'MASK') {
      const name = strVal(args[0]).toUpperCase();
      const st = targetDb.layerStates.get(name);
      if (!st) throw new LispError(`Layer state not found: ${args[0]}`);
      if (args.length >= 2 && !isNil(args[1])) { st.mask = Math.trunc(numVal(args[1])); return NIL; }
      return makeInt(st.mask ?? 65535);
    }
    if (m === 'GETLAYERSTATENAMES') {
      const names = [...targetDb.layerStates.values()].map(st => makeStr(st.name));
      return rawMode ? arrayToList(names) : makeVariant(8200, makeSafearray(8, [names.length], names));
    }
    if (m === 'HASLAYERSTATE') {
      const ok = targetDb.layerStates.has(strVal(args[0]).toUpperCase());
      return rawMode ? makeInt(ok ? -1 : 0) : (ok ? VLAX_TRUE : VLAX_FALSE);
    }
    if (m === 'LAYERSTATEDESCRIPTION') {
      const st = targetDb.layerStates.get(strVal(args[0]).toUpperCase());
      if (!st) throw new LispError(`Layer state not found: ${args[0]}`);
      if (args.length >= 2 && !isNil(args[1])) { st.description = strVal(args[1]); return NIL; }
      return makeStr(st.description || '');
    }
    throw new UnsupportedError(`VLA-${m}`, `LayerStateManager.${m}`);
  }

  if (obj.kind === 'DIMSTYLE') {
    const rec = db.tables.DIMSTYLE.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`DimStyle not found: ${obj.ref}`);
    if (m === 'COPYFROM') {
      const srcObj = args[0];
      const srcDb = srcObj?.tag === 'VLA-OBJECT' ? resolveDoc(session, srcObj) : db;
      if (srcObj?.tag === 'VLA-OBJECT' && (srcObj.kind === 'DOCUMENT' || srcObj.kind === 'DBX_DOC')) {
        rec.dimvars = rec.dimvars || {};
        const svIter = srcDb.sysvars instanceof Map ? srcDb.sysvars.entries() : Object.entries(srcDb.sysvars || {});
        for (const [k, v] of svIter) {
          if (k.startsWith('DIM') && k !== 'DIMSTYLE') rec.dimvars[k] = Array.isArray(v) ? [...v] : v;
        }
        db.modified = true;
      } else if (srcObj?.tag === 'VLA-OBJECT' && srcObj.kind === 'DIMSTYLE') {
        const srcRec = srcDb.tables.DIMSTYLE.get(String(srcObj.ref).toUpperCase());
        if (srcRec) {
          rec.dimvars = { ...(srcRec.dimvars || {}) };
          for (const [c, v] of (srcRec.dxf || [])) {
            if (c !== 0 && c !== 2 && c !== 5) setDxfPair(rec.dxf, c, Array.isArray(v) ? [...v] : v);
          }
          db.modified = true;
        }
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `DimStyle.${m}`);
  }

  if (obj.kind === 'SUMMARYINFO') {
    const custom = db.summaryInfo?.custom || (db.summaryInfo = { custom: new Map() }).custom;
    if (m === 'NUMCUSTOMINFO') return makeInt(custom.size);
    if (m === 'ADDCUSTOMINFO' || m === 'SETCUSTOMBYKEY') {
      custom.set(strVal(args[0]), strVal(args[1]));
      return NIL;
    }
    if (m === 'SETCUSTOMBYINDEX') {
      const i = Math.trunc(numVal(args[0]));
      const arr = [...custom.entries()];
      const nk = strVal(args[1]), nv = strVal(args[2]);
      if (i >= 0 && i < arr.length) {
        arr[i] = [nk, nv];
        custom.clear();
        for (const [k, v] of arr) custom.set(k, v);
      } else {
        custom.set(nk, nv);
      }
      return NIL;
    }
    if (m === 'GETCUSTOMBYKEY') {
      const k = strVal(args[0]);
      if (!custom.has(k)) throw new LispError(`Custom summary key not found: ${k}`);
      const v = custom.get(k);
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeStr(v));
      else if (args[1]?.tag === 'VARIANT') args[1].value = makeStr(v);
      return makeStr(v);
    }
    if (m === 'GETCUSTOMBYINDEX') {
      const i = Math.trunc(numVal(args[0]));
      const arr = [...custom.entries()];
      if (i < 0 || i >= arr.length) throw new LispError(`SummaryInfo index out of range: ${i}`);
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeStr(arr[i][0]));
      else if (args[1]?.tag === 'VARIANT') args[1].value = makeStr(arr[i][0]);
      if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, makeStr(arr[i][1]));
      else if (args[2]?.tag === 'VARIANT') args[2].value = makeStr(arr[i][1]);
      return NIL;
    }
    if (m === 'REMOVECUSTOMBYKEY') {
      custom.delete(strVal(args[0]));
      return NIL;
    }
    if (m === 'REMOVECUSTOMBYINDEX') {
      const i = Math.trunc(numVal(args[0]));
      const arr = [...custom.entries()];
      if (i >= 0 && i < arr.length) custom.delete(arr[i][0]);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `SummaryInfo.${m}`);
  }

  if (obj.kind === 'GROUPS') {
    const gDict = db.dictionaries.get(db.groupDictId);
    if (m === 'ITEM') {
      const key = args[0];
      const vals = [...(gDict?.entries.values() || [])];
      const entry = isNum(key) ? vals[Math.trunc(key.value)] : gDict?.entries.get(strVal(key).toUpperCase());
      if (!entry) throw new LispError(`Group not found: ${key}`);
      return makeVlaObject('GROUP', entry.enameId, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const name = strVal(args[0]);
      const rec = db.addEntity([[0, 'GROUP'], [300, name], [70, 0], [71, 1]], { inBlockDef: true });
      rec.groupName = name;
      rec.groupMembers = [];
      db._dictSet(db.groupDictId, name, rec.id);
      return makeVlaObject('GROUP', rec.id, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Groups.${m}`);
  }
  if (obj.kind === 'GROUP') {
    const grp = db.getEntityById(obj.ref);
    if (!grp || grp.deleted) throw new LispError(`Group not found: ${obj.ref}`);
    const liveIds = () => getGroupMemberIds(db, grp);
    if (m === 'ITEM') {
      const ids = liveIds();
      const idx = Math.trunc(numVal(args[0]));
      if (idx < 0 || idx >= ids.length) throw new LispError('Group index out of range');
      return makeVlaObject('ENTITY', ids[idx], { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'APPENDITEMS') {
      let a = args[0];
      if (a?.tag === 'VARIANT') a = a.value;
      const arr = a?.tag === 'SAFEARRAY' ? a.data : (a?.tag === 'CONS' ? listToArray(a) : (a ? [a] : []));
      grp.groupMembers ||= [];
      for (const it of arr) {
        const id = it?.tag === 'VLA-OBJECT' && it.kind === 'ENTITY' ? it.ref : (it?.tag === 'ENAME' ? it.id : null);
        if (id && !grp.groupMembers.includes(id)) grp.groupMembers.push(id);
      }
      db.modified = true;
      return NIL;
    }
    if (m === 'REMOVEITEMS') {
      let a = args[0];
      if (a?.tag === 'VARIANT') a = a.value;
      const arr = a?.tag === 'SAFEARRAY' ? a.data : (a?.tag === 'CONS' ? listToArray(a) : (a ? [a] : []));
      const rem = new Set(arr.map(it => it?.tag === 'VLA-OBJECT' ? it.ref : it?.id).filter(Boolean));
      grp.groupMembers = (grp.groupMembers || []).filter(id => !rem.has(id));
      db.modified = true;
      return NIL;
    }
    if (m === 'HIGHLIGHT') {
      const flag = isVlaTrue(args[0]);
      for (const id of liveIds()) {
        const me = db.getEntityById(id);
        if (me && !me.deleted) me.highlighted = flag;
      }
      return NIL;
    }
    if (m === 'UPDATE') return NIL;
    if (m === 'DELETE') {
      const gDict = db.dictionaries.get(db.groupDictId);
      if (gDict) {
        for (const [k, ent] of [...gDict.entries.entries()]) {
          if (ent.enameId === grp.id) gDict.entries.delete(k);
        }
      }
      db.entdel(grp.id, false);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Group.${m}`);
  }

  if (obj.kind === 'DICTIONARIES') {
    if (m === 'ITEM') {
      const key = args[0];
      if (isNum(key)) {
        const vals = [...db.dictionaries.values()];
        const rec = vals[Math.trunc(key.value)];
        if (!rec) throw new LispError('Dictionary index out of range');
        return makeVlaObject('DICTIONARY', rec.id, { docRef: obj.ref });
      }
      const name = strVal(key).toUpperCase();
      // Check root named object dictionary entry first, then dictionaries by name
      const rootDict = db.dictionaries.get(db.namedObjDictId);
      const entry = rootDict?.entries.get(name);
      if (entry && db.dictionaries.has(entry.enameId)) {
        return makeVlaObject('DICTIONARY', entry.enameId, { docRef: obj.ref });
      }
      for (const d of db.dictionaries.values()) {
        if (d.name.toUpperCase() === name) return makeVlaObject('DICTIONARY', d.id, { docRef: obj.ref });
      }
      throw new LispError(`Dictionary not found: ${strVal(key)}`);
    }
    if (m === 'ADD') {
      const name = strVal(args[0]);
      const id = db._createDictionary(name);
      db._dictSet(db.namedObjDictId, name, id);
      return makeVlaObject('DICTIONARY', id, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `Dictionaries.${m}`);
  }

  if (obj.kind === 'DICTIONARY') {
    const dict = db.dictionaries.get(obj.ref);
    if (!dict) throw new LispError(`Dictionary not found: ${obj.ref}`);
    if (m === 'ITEM' || m === 'GETOBJECT') {
      const key = args[0];
      const vals = [...dict.entries.values()];
      const entry = isNum(key) ? vals[Math.trunc(key.value)] : dict.entries.get(strVal(key).toUpperCase());
      if (!entry) throw new LispError(`Dictionary entry not found: ${formatLisp(key)}`);
      if (db.dictionaries.has(entry.enameId)) return makeVlaObject('DICTIONARY', entry.enameId, { docRef: obj.meta?.docRef ?? 0 });
      return makeVlaObject('ENTITY', entry.enameId, { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'ADDXRECORD') {
      const key = strVal(args[0]);
      const xr = db.addEntity([[0, 'XRECORD'], [280, 1]], { inBlockDef: true });
      db._dictSet(dict.id, key, xr.id);
      return makeVlaObject('ENTITY', xr.id, { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'ADDOBJECT') {
      const key = strVal(args[0]);
      const cls = args[1] ? strVal(args[1]) : 'AcDbXrecord';
      const dxfType = cls.replace(/^AcDb/i, '').toUpperCase();
      if (dxfType === 'SORTENTSTABLE') {
        const existingEntry = dict.entries.get(key.toUpperCase());
        const existingId = typeof existingEntry === 'object' && existingEntry !== null ? existingEntry.enameId : existingEntry;
        if (existingId !== undefined && db.getEntityById(existingId)) {
          return makeVlaObject('ENTITY', existingId, { docRef: obj.meta?.docRef ?? 0 });
        }
      }
      if (dxfType === 'DICTIONARY') {
        const subId = db._createDictionary(key);
        db._dictSet(dict.id, key, subId);
        return makeVlaObject('DICTIONARY', subId, { docRef: obj.meta?.docRef ?? 0 });
      }
      const rec = db.addEntity([[0, dxfType], [1, key]], { inBlockDef: true });
      db._dictSet(dict.id, key, rec.id);
      return makeVlaObject('ENTITY', rec.id, { docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'RENAME') {
      const oldK = strVal(args[0]).toUpperCase();
      const newKey = strVal(args[1]);
      const entry = dict.entries.get(oldK);
      if (entry) {
        dict.entries.delete(oldK);
        dict.entries.set(newKey.toUpperCase(), { key: newKey, enameId: entry.enameId });
        db.modified = true;
      }
      return NIL;
    }
    if (m === 'REPLACE') {
      const key = strVal(args[0]);
      const target = args[1];
      const tid = target?.tag === 'VLA-OBJECT' ? Number(target.ref) : (target?.tag === 'ENAME' ? target.id : null);
      if (tid != null) {
        db._dictSet(dict.id, key, tid);
        db.modified = true;
      }
      return NIL;
    }
    if (m === 'REMOVE') {
      const key = strVal(args[0]).toUpperCase();
      dict.entries.delete(key);
      return NIL;
    }
    if (m === 'DELETE') {
      // Remove dictionary from any parent dictionary referencing it
      for (const d of db.dictionaries.values()) {
        for (const [k, ent] of [...d.entries.entries()]) {
          if (ent.enameId === dict.id) d.entries.delete(k);
        }
      }
      db.dictionaries.delete(dict.id);
      db.modified = true;
      return NIL;
    }
    if (m === 'GETNAME') {
      const target = args[0];
      const tid = target?.tag === 'VLA-OBJECT' ? target.ref : null;
      for (const e of dict.entries.values()) {
        if (e.enameId === tid) return makeStr(e.key);
      }
      return makeStr('');
    }
    throw new UnsupportedError(`VLA-${m}`, `Dictionary.${m}`);
  }

  if (obj.kind === 'PLOT') {
    if (m === 'PLOTTOFILE') {
      const outPath = args[0] ? strVal(args[0]) : 'C:\\SDS_VFS\\WORK\\plot-output.pdf';
      const pdfStub = `%PDF-1.4\n% SDS AutoLISP Lab PlotToFile output for ${db.getSysvar('DWGNAME')}\n%%EOF\n`;
      session.vfs.writeFile(outPath, pdfStub);
      return rawMode ? makeInt(-1) : VLAX_TRUE;
    }
    if (m === 'PLOTTODEVICE') {
      return rawMode ? makeInt(-1) : VLAX_TRUE;
    }
    if (m === 'SETLAYOUTSTOPLOT') {
      let arr = args[0];
      if (arr && arr.tag === 'VARIANT') arr = arr.value;
      const list = arr?.tag === 'SAFEARRAY' ? arr.data : (arr?.tag === 'CONS' ? listToArray(arr) : []);
      if (!session.plotState) session.plotState = { numberOfCopies: 1, quietErrorMode: true, batchPlotProgress: false, layoutsToPlot: [] };
      session.plotState.layoutsToPlot = list.map(x => typeof x === 'string' ? x : (x?.value ?? String(x)));
      return NIL;
    }
    if (m === 'STARTBATCHMODE') {
      if (!session.plotState) session.plotState = { numberOfCopies: 1, quietErrorMode: true, batchPlotProgress: false, layoutsToPlot: [] };
      session.plotState.batchEntryCount = args.length > 0 ? Math.trunc(numVal(args[0])) : 1;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Plot.${m}`);
  }

  if (obj.kind === 'HTMLCLIPBOARD') {
    if (m === 'SETDATA') {
      session.clipboardText = args[1] ? strVal(args[1]) : (args[0] ? strVal(args[0]) : '');
      return rawMode ? makeInt(-1) : VLAX_TRUE;
    }
    if (m === 'GETDATA') {
      return makeStr(session.clipboardText || '');
    }
    if (m === 'CLEARDATA') {
      session.clipboardText = '';
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `HTMLClipboard.${m}`);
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
      return insertBlockHelper(session, db, blk.isLayout ? (blk.layoutName || 'Model') : null, blk, args, obj.meta?.docRef ?? 0);
    }
    if (m === 'ATTACHEXTERNALREFERENCE') {
      const pathName = strVal(args[0]);
      const name = strVal(args[1]);
      const insPt = extractPtArg(args[2]);
      const xs = args[3] ? numVal(args[3]) : 1;
      const ys = args[4] ? numVal(args[4]) : 1;
      const rot = args[6] ? numVal(args[6]) : 0;
      const isOverlay = args[7] ? isVlaTrue(args[7]) : false;
      const spaceName = blk.isLayout ? (blk.layoutName || 'Model') : 'Model';
      const res = attachOrLoadXrefBlock(session, db, pathName, { name, isOverlay, insPt, sx: xs, sy: ys, rot, placeInsert: true });
      if (!res.ok) throw new LispError(`AttachExternalReference failed: file not found (${pathName})`);
      if (res.insert && spaceName !== 'Model') {
        res.insert.space = spaceName;
        setDxfPair(res.insert.dxf, 410, spaceName);
        setDxfPair(res.insert.dxf, 67, 1);
      }
      return res.insert ? makeVlaObject('ENTITY', res.insert.id, { docRef: obj.meta?.docRef ?? 0 }) : NIL;
    }
    const addedBlk = tryAddEntityOnContainer(session, db, blk.isLayout ? (blk.layoutName || 'Model') : null, blk, m, args, obj.meta?.docRef ?? 0);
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
      return insertBlockHelper(session, db, space, null, args, obj.ref);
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
      if (!res.ok) throw new LispError(`AttachExternalReference failed: file not found (${pathName})`);
      if (res.insert && space !== 'Model') {
        res.insert.space = space;
        setDxfPair(res.insert.dxf, 410, space);
        setDxfPair(res.insert.dxf, 67, 1);
      }
      return res.insert ? makeVlaObject('ENTITY', res.insert.id, { docRef: obj.ref }) : NIL;
    }
    const addedSp = tryAddEntityOnContainer(session, db, space, null, m, args, obj.ref);
    if (addedSp) return addedSp;
    throw new UnsupportedError(`VLA-${m}`, `${obj.kind}.${m}`);
  }

  if (obj.kind === 'UTILITY') {
    const ptWrap = (pt) => rawMode
      ? jsToPoint(pt)
      : makeVariant(8197, makeSafearray(5, [3], [pt[0], pt[1], pt[2] || 0]));
    switch (m) {
      case 'GETOBJECTIDSTRING': {
        const targetObj = args[0];
        const bHex = args[1] ? isVlaTrue(args[1]) : false;
        let oid = 0;
        if (targetObj && targetObj.tag === 'VLA-OBJECT') {
          if (targetObj.kind === 'ENTITY') oid = Number(targetObj.ref) || 0;
          else if (targetObj.kind === 'LAYER') oid = db.tables.LAYER.get(String(targetObj.ref).toUpperCase())?.id || 0;
          else if (targetObj.kind === 'BLOCK') oid = db.tables.BLOCK.get(String(targetObj.ref).toUpperCase())?.id || 0;
          else if (targetObj.kind === 'LAYOUT') {
            const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(targetObj.ref).toUpperCase());
            oid = lay?.id || 0;
          } else if (targetObj.kind === 'DICTIONARY') oid = Number(targetObj.ref) || 0;
        } else if (targetObj && targetObj.tag === 'ENAME') {
          oid = targetObj.id;
        }
        return makeStr(bHex ? oid.toString(16).toUpperCase() : String(oid));
      }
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
        const ocsNorm = args[4] && !isNil(args[4]) ? extractPtArg(args[4]) : [0, 0, 1];
        const ucs = db.getUcs();
        const twist = Number(db.getSysvar('VIEWTWIST')) || 0;
        let w = pt;
        if (fromCs === 1) w = ucsToWcs(pt, ucs, disp);
        else if (fromCs === 2 || fromCs === 3) {
          const ct = Math.cos(-twist), st = Math.sin(-twist);
          w = [pt[0] * ct - pt[1] * st, pt[0] * st + pt[1] * ct, pt[2] || 0];
        } else if (fromCs === 4) w = ocsToWcs(pt, ocsNorm);
        let res = w;
        if (toCs === 1) res = wcsToUcs(w, ucs, disp);
        else if (toCs === 2 || toCs === 3) {
          const ct = Math.cos(twist), st = Math.sin(twist);
          res = [w[0] * ct - w[1] * st, w[0] * st + w[1] * ct, w[2] || 0];
        } else if (toCs === 4) res = wcsToOcs(w, ocsNorm);
        return ptWrap(res);
      }
      case 'REALTOSTRING': {
        const unit = args[1] && !isNil(args[1]) ? Math.trunc(numVal(args[1])) : (db.getSysvar('LUNITS') ?? 2);
        const prec = args[2] && !isNil(args[2]) ? Math.trunc(numVal(args[2])) : (db.getSysvar('LUPREC') ?? 4);
        const fn = session.evaluator.env.get('RTOS')?.fn;
        return fn ? fn([makeReal(numVal(args[0])), makeInt(unit), makeInt(prec)]) : makeStr(numVal(args[0]).toFixed(prec));
      }
      case 'ANGLETOREAL': {
        const unit = args[1] && !isNil(args[1]) ? Math.trunc(numVal(args[1])) : (db.getSysvar('AUNITS') ?? 0);
        const fn = session.evaluator.env.get('ANGTOF')?.fn;
        const v = fn ? fn([makeStr(strVal(args[0])), makeInt(unit)]) : NIL;
        if (isNil(v)) throw new LispError(`AngleToReal: invalid angle string "${strVal(args[0])}"`);
        return v;
      }
      case 'ANGLETOSTRING': {
        const unit = args[1] && !isNil(args[1]) ? Math.trunc(numVal(args[1])) : (db.getSysvar('AUNITS') ?? 0);
        const prec = args[2] && !isNil(args[2]) ? Math.trunc(numVal(args[2])) : (db.getSysvar('AUPREC') ?? 4);
        const fn = session.evaluator.env.get('ANGTOS')?.fn;
        return fn ? fn([makeReal(numVal(args[0])), makeInt(unit), makeInt(prec)]) : makeStr(((numVal(args[0]) * 180) / Math.PI).toFixed(prec));
      }
      case 'DISTANCETOREAL': {
        const fn = session.evaluator.env.get('DISTOF')?.fn;
        const v = fn ? fn([makeStr(strVal(args[0]))]) : NIL;
        if (isNil(v)) throw new LispError(`DistanceToReal: invalid distance string "${strVal(args[0])}"`);
        return v;
      }
      case 'CREATETYPEDARRAY': {
        const outSym = args[0];
        const vt = Math.trunc(numVal(args[1]));
        const vals = args.slice(2).map(a => vt === 8 ? makeStr(strVal(a)) : (vt === 2 || vt === 3 ? makeInt(Math.trunc(numVal(a))) : makeReal(numVal(a))));
        const v = makeVariant(8192 | vt, makeSafearray(vt, [vals.length], vals));
        if (outSym?.tag === 'SYM') session.evaluator.setSymbol(outSym.name, v);
        return NIL;
      }
      case 'GETCORNER': {
        const base = extractPtArg(args[0]);
        const prompt = args[1]?.tag === 'STR' ? args[1].value : '\nSpecify other corner: ';
        session.print(prompt);
        return session.host.prompt({ kind: 'GETCORNER', basePoint: base, prompt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          if (!r || r.empty) return NIL;
          return ptWrap(r.point || [0, 0, 0]);
        });
      }
      case 'GETORIENTATION': {
        const hasBase = args.length > 0 && args[0] && args[0].tag !== 'STR' && !isNil(args[0]);
        const basePt = hasBase ? extractPtArg(args[0]) : null;
        const prompt = args[args.length - 1]?.tag === 'STR' ? args[args.length - 1].value : '\nSpecify angle: ';
        session.print(prompt);
        return session.host.prompt({ kind: 'GETORIENT', prompt, basePt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          if (r?.point && basePt) return makeReal(normAngle(Math.atan2(r.point[1] - basePt[1], r.point[0] - basePt[0])));
          return makeReal(Number(r?.value ?? 0));
        });
      }
      case 'GETPOINT': {
        const hasBase = args.length > 0 && args[0] && args[0].tag !== 'STR' && !isNil(args[0]);
        const basePt = hasBase ? extractPtArg(args[0]) : null;
        const prompt = args[1]?.tag === 'STR' ? args[1].value : (args[0]?.tag === 'STR' ? args[0].value : '\nSpecify point: ');
        session.print(prompt);
        return session.host.prompt({ kind: 'GETPOINT', prompt, basePt }).then(r => {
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
        const hasBase = (m === 'GETDISTANCE' || m === 'GETANGLE') && args.length > 0 && args[0] && args[0].tag !== 'STR' && !isNil(args[0]);
        const basePt = hasBase ? extractPtArg(args[0]) : null;
        const prompt = args[args.length - 1]?.tag === 'STR' ? args[args.length - 1].value : '\nEnter value: ';
        session.print(prompt);
        return session.host.prompt({ kind: m === 'GETANGLE' ? 'GETANGLE' : (m === 'GETDISTANCE' ? 'GETDIST' : 'GETREAL'), prompt, basePt }).then(r => {
          if (r?.cancelled) throw new CancelError();
          if (r?.point && basePt) {
            if (m === 'GETDISTANCE') return makeReal(dist3(basePt, r.point));
            if (m === 'GETANGLE') {
              const rawAng = Math.atan2(r.point[1] - basePt[1], r.point[0] - basePt[0]);
              const angbase = Number(db.getSysvar('ANGBASE') || 0);
              const angdir = Number(db.getSysvar('ANGDIR') || 0);
              return makeReal(normAngle(angdir ? (angbase - rawAng) : (rawAng - angbase)));
            }
          }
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

  if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (prop === 'ORIGIN') { u.org = extractPtArg(val); setDxfPair(u.dxf, 10, u.org); db.modified = true; return NIL; }
    if (prop === 'XVECTOR') { u.xdir = extractPtArg(val); setDxfPair(u.dxf, 11, u.xdir); db.modified = true; return NIL; }
    if (prop === 'YVECTOR') { u.ydir = extractPtArg(val); setDxfPair(u.dxf, 12, u.ydir); db.modified = true; return NIL; }
    if (prop === 'NAME') {
      const nn = strVal(val);
      db.tables.UCS.delete(u.name.toUpperCase());
      u.name = nn;
      setDxfPair(u.dxf, 2, nn);
      db.tables.UCS.set(nn.toUpperCase(), u);
      obj.ref = nn;
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `UCS.${prop}`);
  }

  if (obj.kind === 'LAYOUT') {
    const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
    if (!lay) throw new LispError(`Layout not found: ${obj.ref}`);
    if (m === 'DELETE') {
      if (lay.name.toUpperCase() === 'MODEL') throw new LispError('Cannot delete Model layout');
      db.layouts.delete(lay.name);
      for (const e of db.getTopLevelEntities()) {
        if (e.space.toUpperCase() === lay.name.toUpperCase()) db.entdel(e.id, false);
      }
      if ((db.getSysvar('CTAB') || '').toUpperCase() === lay.name.toUpperCase()) {
        db.setSysvar('CTAB', 'Model');
        db.setSysvar('TILEMODE', 1);
      }
      db.modified = true;
      return NIL;
    }
    if (m === 'COPYFROM') {
      const srcObj = args[0];
      const srcDb = srcObj?.tag === 'VLA-OBJECT' ? resolveDoc(session, srcObj) : db;
      const srcName = srcObj?.tag === 'VLA-OBJECT' ? String(srcObj.ref) : strVal(srcObj);
      const srcRec = srcObj?.kind === 'PLOTCONFIGURATION'
        ? srcDb.plotConfigurations?.get(srcName.toUpperCase())
        : ([...srcDb.layouts.values()].find(l => l.name.toUpperCase() === srcName.toUpperCase()) || srcDb.plotConfigurations?.get(srcName.toUpperCase()));
      if (srcRec) {
        for (const k of ['configName', 'canonicalMediaName', 'styleSheet', 'paperUnits', 'plotRotation', 'plotType', 'centerPlot', 'standardScale', 'useStandardScale', 'plotWithPlotStyles', 'plotWithLineweights', 'plotHidden', 'showPlotStyles', 'scaleLineweights', 'plotViewportBorders', 'plotViewportsFirst', 'plotPaperSpaceLast', 'plotWithTransparency', 'viewToPlot', 'customScaleNum', 'customScaleDen']) {
          if (srcRec[k] !== undefined) lay[k] = srcRec[k];
        }
        if (srcRec.plotOrigin) lay.plotOrigin = [...srcRec.plotOrigin];
        if (srcRec.plotWindowMin) lay.plotWindowMin = [...srcRec.plotWindowMin];
        if (srcRec.plotWindowMax) lay.plotWindowMax = [...srcRec.plotWindowMax];
        if (srcRec.paperWidth !== undefined) lay.paperWidth = srcRec.paperWidth;
        if (srcRec.paperHeight !== undefined) lay.paperHeight = srcRec.paperHeight;
        db.modified = true;
      }
      return NIL;
    }
    if (m === 'GETPAPERSIZE') {
      let w = 34.0, h = 22.0, srcMm = false;
      const media = String(lay.canonicalMediaName || '');
      const mmMatch = media.match(/(\d+(?:\.\d+)?)[\s_]*x[\s_]*(\d+(?:\.\d+)?)[\s_]*(mm|inches|in)\b/i);
      if (mmMatch) {
        w = parseFloat(mmMatch[1]);
        h = parseFloat(mmMatch[2]);
        srcMm = mmMatch[3].toLowerCase() === 'mm';
      }
      const wantMm = (lay.paperUnits ?? 0) === 1;
      if (wantMm && !srcMm) { w *= 25.4; h *= 25.4; }
      else if (!wantMm && srcMm) { w /= 25.4; h /= 25.4; }
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeReal(w));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeReal(h));
      return NIL;
    }
    if (m === 'REFRESHPLOTDEVICEINFO') return NIL;
    if (m === 'REFRESHPLOTDEVICE') throw new LispError('ActiveX Server returned the error: unknown name: RefreshPlotDevice');
    if (m === 'SETCUSTOMSCALE') {
      lay.customScaleNum = numVal(args[0]);
      lay.customScaleDen = numVal(args[1]);
      lay.useStandardScale = false;
      db.modified = true;
      return NIL;
    }
    if (m === 'GETCUSTOMSCALE') {
      const n = lay.customScaleNum ?? 1.0;
      const d = lay.customScaleDen ?? 1.0;
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeReal(n));
      else if (args[0]?.tag === 'VARIANT') args[0].value = makeReal(n);
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeReal(d));
      else if (args[1]?.tag === 'VARIANT') args[1].value = makeReal(d);
      return NIL;
    }
    if (m === 'GETPAPERMARGINS') {
      const ll = [0.25, 0.25], ur = [0.25, 0.25];
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeSafearray(5, [2], ll));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeSafearray(5, [2], ur));
      return NIL;
    }
    if (m === 'SETWINDOWTOPLOT') {
      lay.plotWindowMin = extractPtArg(args[0]).slice(0, 2);
      lay.plotWindowMax = extractPtArg(args[1]).slice(0, 2);
      db.modified = true;
      return NIL;
    }
    if (m === 'GETWINDOWTOPLOT') {
      const p1 = lay.plotWindowMin || [0, 0];
      const p2 = lay.plotWindowMax || [0, 0];
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeSafearray(5, [2], p1));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeSafearray(5, [2], p2));
      return NIL;
    }
    if (m === 'GETCANONICALMEDIANAMES') {
      const names = [
        'ANSI_A_(8.50_x_11.00_Inches)', 'ANSI_B_(11.00_x_17.00_Inches)',
        'ANSI_D_(22.00_x_34.00_Inches)', 'ARCH_D_(24.00_x_36.00_Inches)',
        'ISO_A4_(210.00_x_297.00_MM)', 'ISO_A3_(420.00_x_297.00_MM)',
        'ISO_A2_(594.00_x_420.00_MM)', 'ISO_A1_(841.00_x_594.00_MM)',
        'ISO_A0_(1189.00_x_841.00_MM)',
        'ISO_full_bleed_A4_(210.00_x_297.00_MM)', 'ISO_full_bleed_A3_(420.00_x_297.00_MM)',
        'ISO_full_bleed_A2_(594.00_x_420.00_MM)', 'ISO_full_bleed_A1_(841.00_x_594.00_MM)',
        'ISO_full_bleed_A0_(1189.00_x_841.00_MM)'
      ];
      return rawMode ? arrayToList(names.map(makeStr)) : makeVariant(8200, makeSafearray(8, [names.length], names.map(makeStr)));
    }
    if (m === 'GETLOCALEMEDIANAME') {
      return makeStr(strVal(args[0]).replace(/_/g, ' '));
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
      session.menuGroups.set(base, { name: base, fileName: fname, toolbars: new Map(), menus: new Map() });
      return makeVlaObject('MENUGROUP', base);
    }
    throw new UnsupportedError(`VLA-${m}`, `MenuGroups.${m}`);
  }

  if (obj.kind === 'MENUGROUP') {
    const rec = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!rec) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    if (m === 'SAVE' || m === 'SAVEAS') {
      const outPath = (m === 'SAVEAS' && args[0]) ? strVal(args[0]) : (rec.fileName || `C:\\SDS_VFS\\SUPPORT\\${rec.name.toLowerCase()}.cuix`);
      const fullPath = /[\\/]/.test(outPath) ? outPath : `C:\\SDS_VFS\\SUPPORT\\${outPath}`;
      session.vfs.writeFile(fullPath, `<?xml version="1.0" encoding="utf-8"?><CustomizationSection Name="${rec.name}"/>\n`);
      if (m === 'SAVEAS') rec.fileName = fullPath;
      return NIL;
    }
    if (m === 'UNLOAD') {
      session.menuGroups.delete(rec.name.toUpperCase());
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `MenuGroup.${m}`);
  }

  if (obj.kind === 'MENUBAR') {
    session.menuBar ||= [];
    if (m === 'ITEM') {
      const key = args[0];
      const rec = isNum(key)
        ? session.menuBar[Math.trunc(numVal(key))]
        : session.menuBar.find(pm => pm.name.toUpperCase() === strVal(key).toUpperCase() || pm.name.replace(/&/g, '').toUpperCase() === strVal(key).toUpperCase());
      if (!rec) throw new LispError(`MenuBar item not found: ${key}`);
      return makeVlaObject('POPUPMENU', rec);
    }
    throw new UnsupportedError(`VLA-${m}`, `MenuBar.${m}`);
  }

  if (obj.kind === 'POPUPMENUS') {
    const mg = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!mg) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    mg.menus ||= new Map();
    if (m === 'ITEM') {
      const key = args[0];
      const list = [...mg.menus.values()];
      const rec = isNum(key) ? list[Math.trunc(numVal(key))] : mg.menus.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`PopupMenu not found: ${key}`);
      return makeVlaObject('POPUPMENU', rec);
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      const rec = { name: nm, items: [], menuGroup: mg.name, shortcutMenu: false, tagString: nm };
      mg.menus.set(nm.toUpperCase(), rec);
      return makeVlaObject('POPUPMENU', rec);
    }
    if (m === 'INSERTMENUINMENUBAR') {
      const nm = strVal(args[0]);
      const pm = mg.menus.get(nm.toUpperCase());
      if (!pm) throw new LispError(`PopupMenu not found: ${nm}`);
      session.menuBar ||= [];
      const idxPos = args[1] !== undefined && isNum(args[1]) ? Math.trunc(numVal(args[1])) : session.menuBar.length;
      if (!session.menuBar.includes(pm)) session.menuBar.splice(Math.max(0, Math.min(idxPos, session.menuBar.length)), 0, pm);
      return NIL;
    }
    if (m === 'REMOVEMENUFROMMENUBAR') {
      const nm = strVal(args[0]).toUpperCase();
      session.menuBar = (session.menuBar || []).filter(pm => pm.name.toUpperCase() !== nm && pm.name.replace(/&/g, '').toUpperCase() !== nm);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `PopupMenus.${m}`);
  }

  if (obj.kind === 'POPUPMENU') {
    const pm = obj.ref;
    pm.items ||= [];
    if (m === 'ITEM') {
      const key = args[0];
      const rec = isNum(key)
        ? pm.items[Math.trunc(numVal(key))]
        : pm.items.find(it => (it.label || '').toUpperCase() === strVal(key).toUpperCase());
      if (!rec) throw new LispError(`PopupMenuItem not found: ${key}`);
      return makeVlaObject('POPUPMENUITEM', rec);
    }
    if (m === 'ADDMENUITEM') {
      const idxPos = isNum(args[0]) ? Math.trunc(numVal(args[0])) : pm.items.length;
      const label = args[1] ? strVal(args[1]) : '';
      const macro = args[2] ? strVal(args[2]) : '';
      const item = { label, macro, helpString: '', check: false, enable: true, type: 0, parent: pm, index: idxPos };
      pm.items.splice(Math.max(0, Math.min(idxPos, pm.items.length)), 0, item);
      pm.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('POPUPMENUITEM', item);
    }
    if (m === 'ADDSEPARATOR') {
      const idxPos = isNum(args[0]) ? Math.trunc(numVal(args[0])) : pm.items.length;
      const item = { label: '--', macro: '', helpString: '', check: false, enable: true, type: 1, parent: pm, index: idxPos };
      pm.items.splice(Math.max(0, Math.min(idxPos, pm.items.length)), 0, item);
      pm.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('POPUPMENUITEM', item);
    }
    if (m === 'ADDSUBMENU') {
      const idxPos = isNum(args[0]) ? Math.trunc(numVal(args[0])) : pm.items.length;
      const label = args[1] ? strVal(args[1]) : '';
      const sub = { name: label, items: [], menuGroup: pm.menuGroup, shortcutMenu: false, tagString: label };
      const item = { label, macro: '', helpString: '', check: false, enable: true, type: 2, subMenu: sub, parent: pm, index: idxPos };
      pm.items.splice(Math.max(0, Math.min(idxPos, pm.items.length)), 0, item);
      pm.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('POPUPMENU', sub);
    }
    if (m === 'INSERTINMENUBAR') {
      session.menuBar ||= [];
      const idxPos = args[0] !== undefined && isNum(args[0]) ? Math.trunc(numVal(args[0])) : session.menuBar.length;
      const curIdx = session.menuBar.indexOf(pm);
      if (curIdx >= 0) session.menuBar.splice(curIdx, 1);
      session.menuBar.splice(Math.max(0, Math.min(idxPos, session.menuBar.length)), 0, pm);
      return NIL;
    }
    if (m === 'REMOVEFROMMENUBAR') {
      session.menuBar = (session.menuBar || []).filter(x => x !== pm);
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `PopupMenu.${m}`);
  }

  if (obj.kind === 'POPUPMENUITEM') {
    const it = obj.ref;
    if (m === 'DELETE') {
      if (it.parent?.items) {
        it.parent.items = it.parent.items.filter(x => x !== it);
        it.parent.items.forEach((x, i) => { x.index = i; });
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `PopupMenuItem.${m}`);
  }

  if (obj.kind === 'TOOLBARS') {
    const mg = session.menuGroups.get(String(obj.ref).toUpperCase());
    if (!mg) throw new LispError(`MenuGroup not found: ${obj.ref}`);
    mg.toolbars ||= new Map();
    if (m === 'ITEM') {
      const key = args[0];
      const list = [...mg.toolbars.values()];
      const rec = isNum(key) ? list[Math.trunc(numVal(key))] : mg.toolbars.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`Toolbar not found: ${key}`);
      return makeVlaObject('TOOLBAR', rec);
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      const rec = { name: nm, visible: true, helpString: '', items: [], menuGroup: mg.name };
      mg.toolbars.set(nm.toUpperCase(), rec);
      return makeVlaObject('TOOLBAR', rec);
    }
    throw new UnsupportedError(`VLA-${m}`, `Toolbars.${m}`);
  }

  if (obj.kind === 'TOOLBAR') {
    const tb = obj.ref;
    tb.items ||= [];
    if (m === 'DELETE') {
      const mg = session.menuGroups.get(String(tb.menuGroup || 'ACAD').toUpperCase());
      mg?.toolbars?.delete(tb.name.toUpperCase());
      return NIL;
    }
    if (m === 'ITEM') {
      const key = args[0];
      const rec = isNum(key) ? tb.items[Math.trunc(numVal(key))] : tb.items.find(it => (it.name || '').toUpperCase() === strVal(key).toUpperCase());
      if (!rec) throw new LispError(`Toolbar item not found: ${key}`);
      return makeVlaObject('TOOLBARITEM', rec);
    }
    if (m === 'ADDTOOLBARBUTTON') {
      const idxPos = isNum(args[0]) ? Math.max(0, Math.min(tb.items.length, Math.trunc(args[0].value))) : tb.items.length;
      const nm = strVal(args[1] || makeStr(''));
      const btn = { type: 0, name: nm, label: nm, helpString: strVal(args[2] || makeStr('')), macro: strVal(args[3] || makeStr('')), smallIcon: '', largeIcon: '', parentToolbar: tb };
      tb.items.splice(idxPos, 0, btn);
      tb.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('TOOLBARITEM', btn);
    }
    if (m === 'ADDSEPARATOR') {
      const idxPos = isNum(args[0]) ? Math.max(0, Math.min(tb.items.length, Math.trunc(args[0].value))) : tb.items.length;
      const sep = { type: 1, separator: true, name: '', label: '', helpString: '', macro: '', parentToolbar: tb };
      tb.items.splice(idxPos, 0, sep);
      tb.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('TOOLBARITEM', sep);
    }
    if (m === 'ADDFLYOUT') {
      const idxPos = isNum(args[0]) ? Math.max(0, Math.min(tb.items.length, Math.trunc(args[0].value))) : tb.items.length;
      const nm = strVal(args[1] || makeStr(''));
      const fly = { type: 3, name: nm, label: nm, helpString: strVal(args[2] || makeStr('')), macro: strVal(args[3] || makeStr('')), parentToolbar: tb };
      tb.items.splice(idxPos, 0, fly);
      tb.items.forEach((it, i) => { it.index = i; });
      return makeVlaObject('TOOLBARITEM', fly);
    }
    if (m === 'DOCK') { tb.dockStatus = isNum(args[0]) ? Math.trunc(args[0].value) : 0; return NIL; }
    if (m === 'FLOAT') {
      tb.top = isNum(args[0]) ? Math.trunc(args[0].value) : 0;
      tb.left = isNum(args[1]) ? Math.trunc(args[1].value) : 0;
      tb.floatingRows = isNum(args[2]) ? Math.trunc(args[2].value) : 1;
      tb.dockStatus = 4;
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Toolbar.${m}`);
  }
  if (obj.kind === 'TOOLBARITEM') {
    const it = obj.ref;
    if (m === 'SETBITMAPS') {
      it.smallIcon = strVal(args[0] || makeStr(''));
      it.largeIcon = strVal(args[1] || makeStr(''));
      return NIL;
    }
    if (m === 'GETBITMAPS') {
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeStr(it.smallIcon || ''));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeStr(it.largeIcon || ''));
      return NIL;
    }
    if (m === 'DELETE') {
      const tb = it.parentToolbar;
      if (tb?.items) {
        const pos = tb.items.indexOf(it);
        if (pos >= 0) tb.items.splice(pos, 1);
        tb.items.forEach((x, i) => { x.index = i; });
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `ToolbarItem.${m}`);
  }

  if (obj.kind === 'PLOTCONFIGURATIONS') {
    db.plotConfigurations ||= new Map();
    if (m === 'ITEM') {
      const key = args[0];
      const list = [...db.plotConfigurations.values()];
      const rec = isNum(key) ? list[Math.trunc(numVal(key))] : db.plotConfigurations.get(strVal(key).toUpperCase());
      if (!rec) throw new LispError(`PlotConfiguration not found: ${key}`);
      return makeVlaObject('PLOTCONFIGURATION', rec.name, { docRef: obj.ref });
    }
    if (m === 'ADD') {
      const nm = strVal(args[0]);
      const modelType = args[1] ? isVlaTrue(args[1]) : false;
      const rec = { name: nm, modelType, configName: 'DWG To PDF.pc3', canonicalMediaName: 'ANSI_D_(22.00_x_34.00_Inches)', styleSheet: 'acad.ctb', plotType: 5, paperUnits: 0, plotRotation: 0, centerPlot: true };
      db.plotConfigurations.set(nm.toUpperCase(), rec);
      return makeVlaObject('PLOTCONFIGURATION', rec.name, { docRef: obj.ref });
    }
    throw new UnsupportedError(`VLA-${m}`, `PlotConfigurations.${m}`);
  }

  if (obj.kind === 'PLOTCONFIGURATION') {
    const pc = db.plotConfigurations?.get(String(obj.ref).toUpperCase());
    if (!pc) throw new LispError(`PlotConfiguration not found: ${obj.ref}`);
    if (m === 'DELETE') { db.plotConfigurations.delete(pc.name.toUpperCase()); return NIL; }
    if (m === 'COPYFROM') {
      const srcObj = args[0];
      const srcDb = srcObj?.tag === 'VLA-OBJECT' ? resolveDoc(session, srcObj) : db;
      const srcName = srcObj?.tag === 'VLA-OBJECT' ? String(srcObj.ref) : strVal(srcObj);
      const srcRec = srcObj?.kind === 'LAYOUT'
        ? [...srcDb.layouts.values()].find(l => l.name.toUpperCase() === srcName.toUpperCase())
        : (srcDb.plotConfigurations?.get(srcName.toUpperCase()) || [...srcDb.layouts.values()].find(l => l.name.toUpperCase() === srcName.toUpperCase()));
      if (srcRec) {
        for (const k of ['configName', 'canonicalMediaName', 'styleSheet', 'paperUnits', 'plotRotation', 'plotType', 'centerPlot', 'standardScale', 'useStandardScale', 'plotWithPlotStyles', 'plotWithLineweights', 'plotHidden', 'showPlotStyles', 'scaleLineweights', 'plotViewportBorders', 'plotViewportsFirst', 'plotPaperSpaceLast', 'plotWithTransparency', 'viewToPlot', 'customScaleNum', 'customScaleDen']) {
          if (srcRec[k] !== undefined) pc[k] = srcRec[k];
        }
        if (srcRec.plotOrigin) pc.plotOrigin = [...srcRec.plotOrigin];
        if (srcRec.plotWindowMin) pc.plotWindowMin = [...srcRec.plotWindowMin];
        if (srcRec.plotWindowMax) pc.plotWindowMax = [...srcRec.plotWindowMax];
        if (srcRec.paperWidth !== undefined) pc.paperWidth = srcRec.paperWidth;
        if (srcRec.paperHeight !== undefined) pc.paperHeight = srcRec.paperHeight;
        db.modified = true;
      }
      return NIL;
    }
    if (m === 'SETCUSTOMSCALE') { pc.customScaleNum = numVal(args[0]); pc.customScaleDen = numVal(args[1]); pc.useStandardScale = false; return NIL; }
    if (m === 'GETCUSTOMSCALE') {
      const n = pc.customScaleNum ?? 1.0, d = pc.customScaleDen ?? 1.0;
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeReal(n));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeReal(d));
      return NIL;
    }
    if (m === 'SETWINDOWTOPLOT') {
      pc.plotWindowMin = extractPtArg(args[0]).slice(0, 2);
      pc.plotWindowMax = extractPtArg(args[1]).slice(0, 2);
      return NIL;
    }
    if (m === 'GETWINDOWTOPLOT') {
      const p1 = pc.plotWindowMin || [0, 0], p2 = pc.plotWindowMax || [0, 0];
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeSafearray(5, [2], p1));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeSafearray(5, [2], p2));
      return NIL;
    }
    if (m === 'GETPAPERSIZE') {
      const w = pc.paperWidth ?? 11.0, h = pc.paperHeight ?? 8.5;
      if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, makeReal(w));
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeReal(h));
      return NIL;
    }
    if (m === 'GETCANONICALMEDIANAMES') {
      const names = [
        'ANSI_A_(8.50_x_11.00_Inches)', 'ANSI_B_(11.00_x_17.00_Inches)',
        'ANSI_D_(22.00_x_34.00_Inches)', 'ARCH_D_(24.00_x_36.00_Inches)',
        'ISO_A4_(210.00_x_297.00_MM)', 'ISO_A3_(420.00_x_297.00_MM)',
        'ISO_A2_(594.00_x_420.00_MM)', 'ISO_A1_(841.00_x_594.00_MM)',
        'ISO_A0_(1189.00_x_841.00_MM)',
        'ISO_full_bleed_A4_(210.00_x_297.00_MM)', 'ISO_full_bleed_A3_(420.00_x_297.00_MM)',
        'ISO_full_bleed_A2_(594.00_x_420.00_MM)', 'ISO_full_bleed_A1_(841.00_x_594.00_MM)',
        'ISO_full_bleed_A0_(1189.00_x_841.00_MM)'
      ];
      return rawMode ? arrayToList(names.map(makeStr)) : makeVariant(8200, makeSafearray(8, [names.length], names.map(makeStr)));
    }
    if (m === 'GETLOCALEMEDIANAME') {
      return makeStr(strVal(args[0]).replace(/_/g, ' '));
    }
    if (m === 'GETPLOTDEVICENAMES') {
      const devs = ['None', 'DWG To PDF.pc3', 'AutoCAD PDF (General Documentation).pc3'];
      return rawMode ? arrayToList(devs.map(makeStr)) : makeVariant(8200, makeSafearray(8, [devs.length], devs.map(makeStr)));
    }
    if (m === 'GETPLOTSTYLETABLENAMES' || m === 'GETPLOTSTYLENAMES') {
      const tbls = ['acad.ctb', 'monochrome.ctb', 'grayscale.ctb', 'acad.stb'];
      return rawMode ? arrayToList(tbls.map(makeStr)) : makeVariant(8200, makeSafearray(8, [tbls.length], tbls.map(makeStr)));
    }
    if (m === 'REFRESHPLOTDEVICEINFO') return NIL;
    throw new UnsupportedError(`VLA-${m}`, `PlotConfiguration.${m}`);
  }

  if (obj.kind === 'DYNPROP') {
    const dp = obj.ref;
    if (m === 'GETALLOWEDVALUES') {
      const vals = (dp.allowedValues || []).map(x => typeof x === 'number' ? makeReal(x) : makeStr(String(x)));
      if (rawMode) return arrayToList(vals);
      return makeVariant(8204, makeSafearray(12, [vals.length], vals.map(x => makeVariant(x.tag === 'STR' ? 8 : 5, x))));
    }
    throw new UnsupportedError(`VLA-${m}`, `DYNPROP.${m}`);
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

  if (obj.kind === 'HYPERLINKS') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    ent.hyperlinks ||= [];
    if (m === 'ITEM') {
      const i = Math.trunc(numVal(args[0]));
      if (i < 0 || i >= ent.hyperlinks.length) throw new LispError(`Hyperlink index out of range: ${i}`);
      return makeVlaObject('HYPERLINK', ent.hyperlinks[i], { entId: ent.id, docRef: obj.meta?.docRef ?? 0 });
    }
    if (m === 'ADD') {
      assertUnlocked(db, ent, 'Hyperlinks.Add');
      const hl = {
        url: args[0] ? strVal(args[0]) : '',
        description: args[1] ? strVal(args[1]) : (args[0] ? strVal(args[0]) : ''),
        urlNamedLocation: args[2] ? strVal(args[2]) : ''
      };
      ent.hyperlinks.push(hl);
      db.modified = true;
      return makeVlaObject('HYPERLINK', hl, { entId: ent.id, docRef: obj.meta?.docRef ?? 0 });
    }
    throw new UnsupportedError(`VLA-${m}`, `Hyperlinks.${m}`);
  }
  if (obj.kind === 'HYPERLINK') {
    if (m === 'DELETE') {
      const ent = obj.meta?.ownerEnt || (obj.meta?.entId ? db.getEntityById(obj.meta.entId) : null);
      if (ent && Array.isArray(ent.hyperlinks)) {
        ent.hyperlinks = ent.hyperlinks.filter(x => x !== obj.ref);
        db.modified = true;
      }
      return NIL;
    }
    throw new UnsupportedError(`VLA-${m}`, `Hyperlink.${m}`);
  }

  // Entity Methods
  if (obj.kind === 'ENTITY') {
    const ent = db.getEntityById(obj.ref);
    if (!ent || ent.deleted) throw new LispError('Object was erased');
    const wrappedInv = wrapDbRecordAsVla(ent, { docRef: obj.meta?.docRef ?? session.activeDocIndex ?? 0 });
    if (wrappedInv && wrappedInv.kind !== 'ENTITY') {
      return vlaInvokeMethod(session, wrappedInv, methodName, args, rawMode);
    }
    const type = getDxfValue(ent.dxf, 0);

    switch (m) {
      case 'DELETE':
      case 'ERASE':
        assertUnlocked(db, ent, m === 'ERASE' ? 'Erase' : 'Delete');
        db.entdel(ent.id, false);
        return NIL;
      case 'DISPLAY': {
        if (type !== 'VIEWPORT') throw new LispError(`Display not available on ${type}`);
        const on = args[0] ? isVlaTrue(args[0]) : true;
        setDxfPair(ent.dxf, 68, on ? Math.max(1, getDxfValue(ent.dxf, 68) || 1) : 0);
        db.modified = true;
        return NIL;
      }
      case 'SYNCMODELVIEW': {
        if (type !== 'VIEWPORT') throw new LispError(`SyncModelView not available on ${type}`);
        db.modified = true;
        return NIL;
      }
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
        // Per Autodesk ActiveX/Visual LISP Reference: vla-GetBoundingBox assigns SAFEARRAYs (3 doubles)
        const minSA = makeSafearray(5, [3], bb.min);
        const maxSA = makeSafearray(5, [3], bb.max);
        if (args[0] && args[0].tag === 'SYM') session.evaluator.setSymbol(args[0].name, minSA);
        if (args[1] && args[1].tag === 'SYM') session.evaluator.setSymbol(args[1].name, maxSA);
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
      case 'FIELDCODE': {
        if (type === 'MTEXT') {
          const chunks = ent.dxf.filter(p => p[0] === 3).map(p => String(p[1] ?? '')).join('');
          return makeStr(ent.fieldCode ?? (chunks + String(getDxfValue(ent.dxf, 1) ?? '')));
        }
        if (type === 'MULTILEADER') {
          return makeStr(ent.fieldCode ?? String(getDxfValue(ent.dxf, 304) ?? ''));
        }
        if (type === 'TEXT' || type === 'ATTRIB' || type === 'ATTDEF' || type === 'DIMENSION') {
          return makeStr(ent.fieldCode ?? String(getDxfValue(ent.dxf, 1) ?? ''));
        }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'GETATTRIBUTES': {
        if (type !== 'INSERT') throw new LispError('ActiveX Server returned the error: unknown name: GetAttributes');
        const attrs = [];
        const dRef = obj.meta?.docRef ?? session.activeDocIndex ?? 0;
        if (ent.subentities) {
          for (const sid of ent.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'ATTRIB') {
              attrs.push(makeVlaObject('ENTITY', sub.id, { docRef: dRef }));
            }
          }
        }
        if (rawMode) return arrayToList(attrs);
        return makeVariant(8201, makeSafearray(9, [attrs.length], attrs));
      }
      case 'GETCONSTANTATTRIBUTES': {
        if (type !== 'INSERT') throw new LispError('ActiveX Server returned the error: unknown name: GetConstantAttributes');
        const consts = [];
        const blk = getBlockRecordForInsert(db, ent);
        if (blk && blk.entities) {
          for (const be of blk.entities) {
            if (!be.deleted && getDxfValue(be.dxf, 0) === 'ATTDEF' && ((getDxfValue(be.dxf, 70) || 0) & 2) !== 0) {
              consts.push(makeVlaObject('ENTITY', be.id, { docRef: obj.meta?.docRef ?? 0 }));
            }
          }
        }
        if (rawMode) return arrayToList(consts);
        return makeVariant(8201, makeSafearray(9, [consts.length], consts));
      }
      case 'RESETBLOCK': {
        assertUnlocked(db, ent, 'ResetBlock');
        const blk = getBlockRecordForInsert(db, ent);
        if (blk && blk.isDynamic) {
          const fresh = buildDynamicPropsForBlock(blk);
          if (Array.isArray(ent.dynamicProps) && ent.dynamicProps.length === fresh.length) {
            for (let i = 0; i < fresh.length; i++) Object.assign(ent.dynamicProps[i], fresh[i]);
          } else {
            ent.dynamicProps = fresh;
          }
          db.modified = true;
        }
        return NIL;
      }
      case 'CONVERTTOSTATICBLOCK':
      case 'CONVERTTOANONYMOUSBLOCK': {
        assertUnlocked(db, ent, m === 'CONVERTTOSTATICBLOCK' ? 'ConvertToStaticBlock' : 'ConvertToAnonymousBlock');
        const blk = getBlockRecordForInsert(db, ent);
        if (blk) {
          let targetName = m === 'CONVERTTOSTATICBLOCK' ? strVal(args[0]) : '';
          if (!targetName) {
            let n = 1;
            while (db.tables.BLOCK.has(`*U${n}`)) n++;
            targetName = `*U${n}`;
          }
          const evalRes = evaluateDynamicBlockLocal(blk, ent.dynamicProps);
          const staticEnts = (evalRes.entities || []).map(item =>
            db.addEntity(cloneDxfPairs(item.dxf), { inBlockDef: true })
          );
          db.ensureBlock(targetName, {
            basePoint: blk.basePoint ? [...blk.basePoint] : [0, 0, 0],
            isDynamic: false,
            entities: staticEnts
          });
          setDxfPair(ent.dxf, 2, targetName);
          ent.dynamicProps = null;
          ent.effectiveName = null;
          db.modified = true;
        }
        return NIL;
      }
      case 'GETLEADERLINEVERTICES': {
        const lines = getMLeaderLines(ent);
        const lineIdx = args[0] !== undefined ? Math.trunc(numVal(args[0])) : 0;
        const line = lines.find(l => l.index === lineIdx) || lines[0];
        const flat = [];
        for (const p of (line?.vertices || [])) flat.push(p[0], p[1], p[2] || 0);
        if (rawMode) return arrayToList(flat.map(makeReal));
        return makeVariant(8197, makeSafearray(5, [flat.length], flat));
      }
      case 'SETLEADERLINEVERTICES': {
        assertUnlocked(db, ent, 'SetLeaderLineVertices');
        const lines = getMLeaderLines(ent);
        const lineIdx = Math.trunc(numVal(args[0]));
        const flat = extractFlatNums(args[1]);
        const verts = [];
        for (let i = 0; i + 2 < flat.length; i += 3) verts.push([flat[i], flat[i + 1], flat[i + 2]]);
        if (verts.length < 2) throw new LispError('SetLeaderLineVertices requires at least 2 3D points');
        let line = lines.find(l => l.index === lineIdx);
        if (!line) { line = { index: lineIdx, leaderIndex: 0, vertices: verts }; lines.push(line); }
        else line.vertices = verts;
        if (lineIdx === 0 || lines[0] === line) {
          setDxfPair(ent.dxf, 10, [...verts[0]]);
          setDxfPair(ent.dxf, 12, [...verts[verts.length - 1]]);
        }
        db.modified = true;
        return NIL;
      }
      case 'ADDLEADERLINE':
      case 'ADDLEADERLINEEX': {
        assertUnlocked(db, ent, m);
        const lines = getMLeaderLines(ent);
        const leaderIdx = m === 'ADDLEADERLINE' ? Math.trunc(numVal(args[0])) : 0;
        const ptsArg = m === 'ADDLEADERLINE' ? args[1] : args[0];
        const flat = extractFlatNums(ptsArg);
        const verts = [];
        for (let i = 0; i + 2 < flat.length; i += 3) verts.push([flat[i], flat[i + 1], flat[i + 2]]);
        if (verts.length < 2) throw new LispError(`${m} requires at least 2 3D points`);
        const nextIdx = lines.reduce((mx, l) => Math.max(mx, l.index), -1) + 1;
        lines.push({ index: nextIdx, leaderIndex: leaderIdx, vertices: verts });
        db.modified = true;
        return makeInt(nextIdx);
      }
      case 'REMOVELEADERLINE': {
        assertUnlocked(db, ent, 'RemoveLeaderLine');
        const lines = getMLeaderLines(ent);
        const lineIdx = Math.trunc(numVal(args[0]));
        const pos = lines.findIndex(l => l.index === lineIdx);
        if (pos >= 0) lines.splice(pos, 1);
        db.modified = true;
        return NIL;
      }
      case 'GETLEADERLINEINDEXES': {
        const lines = getMLeaderLines(ent);
        const leaderIdx = args[0] !== undefined ? Math.trunc(numVal(args[0])) : 0;
        const idxs = lines.filter(l => (l.leaderIndex ?? 0) === leaderIdx).map(l => l.index);
        if (rawMode) return arrayToList(idxs.map(makeInt));
        return makeVariant(8195, makeSafearray(3, [idxs.length], idxs));
      }
      case 'GETLEADERINDEXES': {
        const lines = getMLeaderLines(ent);
        const idxs = [...new Set(lines.map(l => l.leaderIndex ?? 0))];
        if (rawMode) return arrayToList(idxs.map(makeInt));
        return makeVariant(8195, makeSafearray(3, [idxs.length], idxs));
      }
      case 'GETLEADERINDEX': {
        const lines = getMLeaderLines(ent);
        const lineIdx = Math.trunc(numVal(args[0]));
        const found = lines.find(l => l.index === lineIdx);
        return makeInt(found ? (found.leaderIndex ?? 0) : 0);
      }
      case 'SETBLOCKATTRIBUTEVALUE':
      case 'SETBLOCKATTRIBUTEVALUE32': {
        assertUnlocked(db, ent, 'SetBlockAttributeValue');
        if (type === 'ACAD_TABLE') {
          const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), aid = String(parseObjId(args[2])), val = comStrVal(args[3]);
          const td = (ent.tableData ||= { cells: {} });
          if (!td.cells[r]) td.cells[r] = {};
          td.cells[r][c] = { ...(td.cells[r][c] || {}), blockAttrs: { ...(td.cells[r][c]?.blockAttrs || {}), [aid]: val } };
          db.modified = true;
          return NIL;
        }
        if (type !== 'MULTILEADER') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const attId = String(parseObjId(args[0]));
        const val = comStrVal(args[1]);
        ((ent.mlProps ||= {}).blockAtts ||= {})[attId] = val;
        db.modified = true;
        return NIL;
      }
      case 'GETBLOCKATTRIBUTEVALUE':
      case 'GETBLOCKATTRIBUTEVALUE32': {
        if (type === 'ACAD_TABLE') {
          const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), aid = String(parseObjId(args[2]));
          return makeStr(ent.tableData?.cells?.[r]?.[c]?.blockAttrs?.[aid] || '');
        }
        if (type !== 'MULTILEADER') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const attId = String(parseObjId(args[0]));
        return makeStr(ent.mlProps?.blockAtts?.[attId] ?? '');
      }
      case 'SETDOGLEGDRECTION':
      case 'SETDOGLEGDIRECTION': {
        assertUnlocked(db, ent, 'SetDoglegDirection');
        const vec = extractPtArg(args[1] || args[0]);
        (ent.mlProps ||= {}).doglegDirection = vec;
        db.modified = true;
        return NIL;
      }
      case 'GETDOGLEGDIRECTION': {
        const vec = ent.mlProps?.doglegDirection || [1, 0, 0];
        return rawMode ? jsToPoint(vec) : makeVariant(8197, makeSafearray(5, [3], vec));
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
      case 'APPENDOUTERLOOP':
      case 'APPENDINNERLOOP':
      case 'INSERTLOOPAT': {
        assertUnlocked(db, ent, m);
        let loopArg = m === 'INSERTLOOPAT' ? args[2] : args[0];
        if (loopArg && loopArg.tag === 'VARIANT') loopArg = loopArg.value;
        const objs = loopArg?.tag === 'SAFEARRAY' ? loopArg.data : (loopArg?.tag === 'CONS' ? listToArray(loopArg) : []);
        const loopIds = objs.filter(o => o?.tag === 'VLA-OBJECT' && o.kind === 'ENTITY').map(o => o.ref);
        const loopRec = { isOuter: m !== 'APPENDINNERLOOP', ids: loopIds };
        ent.hatchLoops ||= [];
        if (m === 'INSERTLOOPAT') ent.hatchLoops.splice(Math.trunc(numVal(args[0])), 0, loopRec);
        else ent.hatchLoops.push(loopRec);
        db.modified = true;
        return NIL;
      }
      case 'GETLOOPAT': {
        const idx = Math.trunc(numVal(args[0]));
        const loop = (ent.hatchLoops || [])[idx];
        const wrapped = (loop?.ids || []).map(id => makeVlaObject('ENTITY', id, { docRef: obj.meta?.docRef ?? 0 }));
        const sa = makeSafearray(9, [wrapped.length], wrapped);
        if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, sa);
        return NIL;
      }
      case 'OFFSET': {
        const dist = numVal(args[0]);
        const res = offsetEntity(db, ent, dist);
        const wrapped = res.map(e => makeVlaObject('ENTITY', e.id));
        if (rawMode) return arrayToList(wrapped);
        return makeVariant(8201, makeSafearray(9, [wrapped.length], wrapped));
      }
      case 'GETFITPOINT': {
        const i = Math.trunc(numVal(args[0]));
        const pts = ent.dxf.filter(p => p[0] === 11).map(p => p[1]);
        if (i < 0 || i >= pts.length) throw new LispError(`FitPoint index out of range: ${i}`);
        return rawMode ? arrayToList(pts[i].map(makeReal)) : makeVariant(8197, makeSafearray(5, [3], [pts[i][0], pts[i][1], pts[i][2] || 0]));
      }
      case 'SETFITPOINT': {
        assertUnlocked(db, ent, 'SetFitPoint');
        const i = Math.trunc(numVal(args[0]));
        const pt = extractPtArg(args[1]);
        const fpPairs = ent.dxf.filter(p => p[0] === 11);
        if (i < 0 || i >= fpPairs.length) throw new LispError(`FitPoint index out of range: ${i}`);
        fpPairs[i][1] = pt;
        const cpPairs = ent.dxf.filter(p => p[0] === 10);
        if (cpPairs.length === fpPairs.length) cpPairs[i][1] = [...pt];
        db.modified = true;
        return NIL;
      }
      case 'ADDFITPOINT': {
        assertUnlocked(db, ent, 'AddFitPoint');
        const i = Math.trunc(numVal(args[0]));
        const pt = extractPtArg(args[1]);
        const pts = ent.dxf.filter(p => p[0] === 11).map(p => p[1]);
        const cps = ent.dxf.filter(p => p[0] === 10).map(p => p[1]);
        const syncCps = cps.length === pts.length;
        const at = Math.max(0, Math.min(pts.length, i));
        pts.splice(at, 0, pt);
        ent.dxf = ent.dxf.filter(p => p[0] !== 11);
        for (const p of pts) ent.dxf.push([11, p]);
        setDxfPair(ent.dxf, 74, pts.length);
        if (syncCps) {
          cps.splice(at, 0, [...pt]);
          const origDeg = getDxfValue(ent.dxf, 71) || 3;
          const kDeg = Math.min(origDeg, Math.max(1, cps.length - 1));
          ent.dxf = ent.dxf.filter(p => p[0] !== 10 && p[0] !== 40);
          const nK = cps.length + kDeg + 1;
          setDxfPair(ent.dxf, 72, nK);
          setDxfPair(ent.dxf, 73, cps.length);
          const intK = nK - 2 * (kDeg + 1);
          for (let k = 0; k <= kDeg; k++) ent.dxf.push([40, 0.0]);
          for (let k = 1; k <= intK; k++) ent.dxf.push([40, k / (intK + 1)]);
          for (let k = 0; k <= kDeg; k++) ent.dxf.push([40, 1.0]);
          for (const p of cps) ent.dxf.push([10, p]);
        }
        db.modified = true;
        return NIL;
      }
      case 'DELETEFITPOINT': {
        assertUnlocked(db, ent, 'DeleteFitPoint');
        const i = Math.trunc(numVal(args[0]));
        const pts = ent.dxf.filter(p => p[0] === 11).map(p => p[1]);
        const cps = ent.dxf.filter(p => p[0] === 10).map(p => p[1]);
        if (i < 0 || i >= pts.length) throw new LispError(`FitPoint index out of range: ${i}`);
        const syncCps = cps.length === pts.length;
        pts.splice(i, 1);
        ent.dxf = ent.dxf.filter(p => p[0] !== 11);
        for (const p of pts) ent.dxf.push([11, p]);
        setDxfPair(ent.dxf, 74, pts.length);
        if (syncCps && cps.length >= 2) {
          cps.splice(i, 1);
          const origDeg = getDxfValue(ent.dxf, 71) || 3;
          const kDeg = Math.min(origDeg, Math.max(1, cps.length - 1));
          ent.dxf = ent.dxf.filter(p => p[0] !== 10 && p[0] !== 40);
          const nK = cps.length + kDeg + 1;
          setDxfPair(ent.dxf, 72, nK);
          setDxfPair(ent.dxf, 73, cps.length);
          const intK = nK - 2 * (kDeg + 1);
          for (let k = 0; k <= kDeg; k++) ent.dxf.push([40, 0.0]);
          for (let k = 1; k <= intK; k++) ent.dxf.push([40, k / (intK + 1)]);
          for (let k = 0; k <= kDeg; k++) ent.dxf.push([40, 1.0]);
          for (const p of cps) ent.dxf.push([10, p]);
        }
        db.modified = true;
        return NIL;
      }
      case 'PURGEFITDATA': {
        assertUnlocked(db, ent, 'PurgeFitData');
        if (type !== 'SPLINE') throw new UnsupportedError('VLA-PURGEFITDATA', `${getEntityObjectName(ent)}.PurgeFitData`);
        const cps = ent.dxf.filter(p => p[0] === 10);
        if (cps.length === 0) {
          const fps = ent.dxf.filter(p => p[0] === 11).map(p => p[1]);
          for (const p of fps) ent.dxf.push([10, [...p]]);
          setDxfPair(ent.dxf, 73, fps.length);
        }
        ent.dxf = ent.dxf.filter(p => p[0] !== 11);
        setDxfPair(ent.dxf, 74, 0);
        db.modified = true;
        return NIL;
      }
      case 'GETCONTROLPOINT': {
        const i = Math.trunc(numVal(args[0]));
        const pts = ent.dxf.filter(p => p[0] === 10).map(p => p[1]);
        if (i < 0 || i >= pts.length) throw new LispError(`ControlPoint index out of range: ${i}`);
        return rawMode ? arrayToList(pts[i].map(makeReal)) : makeVariant(8197, makeSafearray(5, [3], [pts[i][0], pts[i][1], pts[i][2] || 0]));
      }
      case 'SETCONTROLPOINT': {
        assertUnlocked(db, ent, 'SetControlPoint');
        const i = Math.trunc(numVal(args[0]));
        const pt = extractPtArg(args[1]);
        const cpPairs = ent.dxf.filter(p => p[0] === 10);
        if (i < 0 || i >= cpPairs.length) throw new LispError(`ControlPoint index out of range: ${i}`);
        cpPairs[i][1] = pt;
        db.modified = true;
        return NIL;
      }
      case 'GETWEIGHT': {
        const i = Math.trunc(numVal(args[0]));
        const cnt = ent.dxf.filter(p => p[0] === 10).length;
        if (i < 0 || i >= cnt) throw new LispError(`Weight index out of range: ${i}`);
        const ws = ent.dxf.filter(p => p[0] === 41).map(p => Number(p[1]) || 1.0);
        return makeReal(ws[i] ?? 1.0);
      }
      case 'SETWEIGHT': {
        assertUnlocked(db, ent, 'SetWeight');
        const i = Math.trunc(numVal(args[0]));
        const w = numVal(args[1]);
        const cnt = ent.dxf.filter(p => p[0] === 10).length;
        if (i < 0 || i >= cnt) throw new LispError(`Weight index out of range: ${i}`);
        const rawW = ent.dxf.filter(p => p[0] === 41).map(p => Number(p[1]) || 1.0);
        const ws = Array.from({ length: cnt }, (_, k) => rawW[k] ?? 1.0);
        ws[i] = w;
        ent.dxf = ent.dxf.filter(p => p[0] !== 41);
        for (const wk of ws) ent.dxf.push([41, wk]);
        const f70 = getDxfValue(ent.dxf, 70) || 8;
        setDxfPair(ent.dxf, 70, ws.some(x => Math.abs(x - 1.0) > 1e-9) ? (f70 | 4) : (f70 & ~4));
        db.modified = true;
        return NIL;
      }
      case 'REVERSE': {
        assertUnlocked(db, ent, 'Reverse');
        if (type === 'SPLINE') {
          const cps = ent.dxf.filter(p => p[0] === 10).map(p => p[1]).reverse();
          const fps = ent.dxf.filter(p => p[0] === 11).map(p => p[1]).reverse();
          const ws = ent.dxf.filter(p => p[0] === 41).map(p => p[1]).reverse();
          const ks = ent.dxf.filter(p => p[0] === 40).map(p => Number(p[1]));
          const tStart = getDxfValue(ent.dxf, 12);
          const tEnd = getDxfValue(ent.dxf, 13);
          const header = ent.dxf.filter(p => ![10, 11, 12, 13, 40, 41].includes(p[0]));
          if (ks.length > 0) {
            const kMin = Math.min(...ks), kMax = Math.max(...ks);
            for (const k of ks.reverse()) header.push([40, kMin + kMax - k]);
          }
          for (const w of ws) header.push([41, w]);
          if (Array.isArray(tEnd)) header.push([12, [-tEnd[0], -tEnd[1], -(tEnd[2] || 0)]]);
          if (Array.isArray(tStart)) header.push([13, [-tStart[0], -tStart[1], -(tStart[2] || 0)]]);
          for (const cp of cps) header.push([10, cp]);
          for (const fp of fps) header.push([11, fp]);
          ent.dxf = header;
          db.modified = true;
          return NIL;
        }
        if (type === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(ent.dxf);
          if (verts.length >= 2) {
            const rev = [...verts].reverse();
            const n = rev.length;
            const header = ent.dxf.filter(([c]) => c !== 10 && c !== 40 && c !== 41 && c !== 42);
            for (let k = 0; k < n; k++) {
              header.push([10, [rev[k].x, rev[k].y]]);
              const srcIdx = k < n - 1 ? (n - 2 - k) : (closed ? n - 1 : -1);
              const b = srcIdx >= 0 ? -(verts[srcIdx].bulge || 0) : 0;
              if (Math.abs(b) > 1e-12) header.push([42, b]);
            }
            ent.dxf = header;
            db.modified = true;
          }
          return NIL;
        }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'ELEVATEORDER': {
        if (type !== 'SPLINE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'ElevateOrder');
        const newOrder = Math.trunc(numVal(args[0]));
        const curDeg = getDxfValue(ent.dxf, 71) || 3;
        if (newOrder < curDeg + 1 || newOrder > 26) {
          throw new LispError(`ElevateOrder: new order ${newOrder} must be between ${curDeg + 1} and 26`);
        }
        const newDeg = newOrder - 1;
        // Elevate control polygon via Bézier degree elevation so nCtrl >= newDeg + 1 and curve shape is preserved
        let ctrl = ent.dxf.filter(p => p[0] === 10).map(p => [p[1][0], p[1][1], p[1][2] || 0]);
        if (ctrl.length === 0) ctrl = ent.dxf.filter(p => p[0] === 11).map(p => [p[1][0], p[1][1], p[1][2] || 0]);
        while (ctrl.length > 1 && ctrl.length <= newDeg) {
          const deg = ctrl.length - 1;
          const next = [ctrl[0].slice()];
          for (let i = 1; i <= deg; i++) {
            const a = i / (deg + 1);
            next.push([
              a * ctrl[i - 1][0] + (1 - a) * ctrl[i][0],
              a * ctrl[i - 1][1] + (1 - a) * ctrl[i][1],
              a * ctrl[i - 1][2] + (1 - a) * ctrl[i][2]
            ]);
          }
          next.push(ctrl[deg].slice());
          ctrl = next;
        }
        setDxfPair(ent.dxf, 71, newDeg);
        ent.dxf = ent.dxf.filter(p => p[0] !== 10 && p[0] !== 40);
        const nCtrl = ctrl.length;
        const nKnots = nCtrl + newDeg + 1;
        setDxfPair(ent.dxf, 72, nKnots);
        setDxfPair(ent.dxf, 73, nCtrl);
        for (let k = 0; k < nKnots; k++) {
          const kv = k <= newDeg ? 0 : (k >= nCtrl ? Math.max(1, nCtrl - newDeg) : (k - newDeg));
          ent.dxf.push([40, kv]);
        }
        for (const p of ctrl) ent.dxf.push([10, p]);
        db.modified = true;
        return NIL;
      }
      case 'GETINVISIBLEEDGE': {
        if (type !== '3DFACE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const ei = Math.trunc(numVal(args[0]));
        if (ei < 0 || ei > 3) throw new LispError(`GetInvisibleEdge: index out of range (${ei})`);
        const inv = ((getDxfValue(ent.dxf, 70) || 0) & (1 << ei)) !== 0;
        return rawMode ? makeInt(inv ? -1 : 0) : (inv ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETINVISIBLEEDGE': {
        if (type !== '3DFACE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetInvisibleEdge');
        const ei = Math.trunc(numVal(args[0]));
        if (ei < 0 || ei > 3) throw new LispError(`SetInvisibleEdge: index out of range (${ei})`);
        const bit = 1 << ei;
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, isVlaTrue(args[1]) ? (fl | bit) : (fl & ~bit));
        db.modified = true;
        return NIL;
      }
      case 'EXPLODE': {
        if (type === 'INSERT') {
          const bname = String(getDxfValue(ent.dxf, 2) || '').toUpperCase();
          const blk = db.tables.BLOCK.get(bname);
          if (blk && blk.explodable === false) {
            throw new LispError(`Automation Error. Not applicable: block "${blk.name}" is not explodable`);
          }
        }
        const res = explodeEntityToDb(db, ent);
        const wrapped = res.map(e => makeVlaObject('ENTITY', e.id, { docRef: obj.meta?.docRef ?? 0 }));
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
      case 'ROTATE3D': {
        assertUnlocked(db, ent, 'Rotate3D');
        const p1 = extractPtArg(args[0]);
        const p2 = extractPtArg(args[1]);
        const ang = numVal(args[2]);
        const ax = [p2[0] - p1[0], p2[1] - p1[1], (p2[2] || 0) - (p1[2] || 0)];
        const len = Math.hypot(ax[0], ax[1], ax[2]);
        if (len > 1e-12) {
          const ux = ax[0] / len, uy = ax[1] / len, uz = ax[2] / len;
          const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
          const r00 = t * ux * ux + c, r01 = t * ux * uy - s * uz, r02 = t * ux * uz + s * uy;
          const r10 = t * ux * uy + s * uz, r11 = t * uy * uy + c, r12 = t * uy * uz - s * ux;
          const r20 = t * ux * uz - s * uy, r21 = t * uy * uz + s * ux, r22 = t * uz * uz + c;
          const px = p1[0], py = p1[1], pz = p1[2] || 0;
          const mat = [
            [r00, r01, r02, px - (r00 * px + r01 * py + r02 * pz)],
            [r10, r11, r12, py - (r10 * px + r11 * py + r12 * pz)],
            [r20, r21, r22, pz - (r20 * px + r21 * py + r22 * pz)],
            [0,   0,   0,   1]
          ];
          db.transformEntityByMatrix(ent, mat);
        }
        return NIL;
      }
      case 'MIRROR3D': {
        const p1 = extractPtArg(args[0]);
        const p2 = extractPtArg(args[1]);
        const p3 = extractPtArg(args[2]);
        const v1 = [p2[0] - p1[0], p2[1] - p1[1], (p2[2] || 0) - (p1[2] || 0)];
        const v2 = [p3[0] - p1[0], p3[1] - p1[1], (p3[2] || 0) - (p1[2] || 0)];
        const nx0 = v1[1] * v2[2] - v1[2] * v2[1];
        const ny0 = v1[2] * v2[0] - v1[0] * v2[2];
        const nz0 = v1[0] * v2[1] - v1[1] * v2[0];
        const nlen = Math.hypot(nx0, ny0, nz0);
        const cp = db.cloneEntity(ent.id);
        if (cp && nlen > 1e-12) {
          const nx = nx0 / nlen, ny = ny0 / nlen, nz = nz0 / nlen;
          const d = 2 * (nx * p1[0] + ny * p1[1] + nz * (p1[2] || 0));
          const mat = [
            [1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * nz, d * nx],
            [-2 * ny * nx, 1 - 2 * ny * ny, -2 * ny * nz, d * ny],
            [-2 * nz * nx, -2 * nz * ny, 1 - 2 * nz * nz, d * nz],
            [0, 0, 0, 1]
          ];
          db.transformEntityByMatrix(cp, mat);
        }
        return cp ? makeVlaObject('ENTITY', cp.id, { docRef: obj.meta?.docRef ?? 0 }) : NIL;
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
        const rows = Math.max(1, Math.trunc(numVal(args[0])));
        const cols = Math.max(1, Math.trunc(numVal(args[1])));
        const lvls = Math.max(1, Math.trunc(numVal(args[2] || makeInt(1))));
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
        const count = Math.max(1, Math.trunc(numVal(args[0])));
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
        if (type !== 'LWPOLYLINE' && type !== 'POLYLINE') throw new LispError('ActiveX Server returned the error: unknown name: GetBulge');
        const idx = Math.trunc(numVal(args[0]));
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          return makeReal(vs[idx] ? (getDxfValue(vs[idx].dxf, 42) ?? 0.0) : 0.0);
        }
        const { verts } = extractLwPolyVerts(ent.dxf);
        return makeReal(verts[idx]?.bulge ?? 0.0);
      }
      case 'SETBULGE': {
        if (type !== 'LWPOLYLINE' && type !== 'POLYLINE') throw new LispError('ActiveX Server returned the error: unknown name: SetBulge');
        assertUnlocked(db, ent, 'SetBulge');
        const idx = Math.trunc(numVal(args[0]));
        const bulge = numVal(args[1]);
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          if (vs[idx]) { setDxfPair(vs[idx].dxf, 42, bulge); db.modified = true; }
          return NIL;
        }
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
        const idx = Math.trunc(numVal(args[0]));
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          const cw = getDxfValue(ent.dxf, 40) ?? 0.0;
          const sw = makeReal(vs[idx] ? (getDxfValue(vs[idx].dxf, 40) ?? cw) : 0.0);
          const ew = makeReal(vs[idx] ? (getDxfValue(vs[idx].dxf, 41) ?? cw) : 0.0);
          if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, sw);
          if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, ew);
          return NIL;
        }
        const { verts, constWidth } = extractLwPolyVerts(ent.dxf);
        const sw = makeReal(verts[idx]?.startWidth ?? constWidth ?? 0.0);
        const ew = makeReal(verts[idx]?.endWidth ?? constWidth ?? 0.0);
        if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, sw);
        if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, ew);
        return NIL;
      }
      case 'SETWIDTH': {
        assertUnlocked(db, ent, 'SetWidth');
        const idx = Math.trunc(numVal(args[0]));
        const sw = numVal(args[1]);
        const ew = numVal(args[2]);
        if (type === 'POLYLINE') {
          const vs = (ent.subentities || []).map(sid => db.getEntityById(sid)).filter(s => s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX');
          if (vs[idx]) { setDxfPair(vs[idx].dxf, 40, sw); setDxfPair(vs[idx].dxf, 41, ew); db.modified = true; }
          return NIL;
        }
        // Preserve any prior constant width (43) on untouched vertices before clearing 43
        const cwIdx = ent.dxf.findIndex(([c]) => c === 43);
        const priorConst = cwIdx >= 0 ? ent.dxf[cwIdx][1] : 0;
        if (cwIdx >= 0) ent.dxf.splice(cwIdx, 1);
        let vIdx = -1;
        for (let i = 0; i < ent.dxf.length; i++) {
          if (ent.dxf[i][0] === 10) {
            vIdx++;
            let end = i + 1;
            let p40 = -1, p41 = -1;
            while (end < ent.dxf.length && ent.dxf[end][0] !== 10) {
              if (ent.dxf[end][0] === 40) p40 = end;
              if (ent.dxf[end][0] === 41) p41 = end;
              end++;
            }
            if (vIdx === idx) {
              if (p40 >= 0) ent.dxf[p40][1] = sw; else { ent.dxf.splice(i + 1, 0, [40, sw]); if (p41 >= 0) p41++; }
              if (p41 >= 0) ent.dxf[p41][1] = ew; else ent.dxf.splice(i + 2, 0, [41, ew]);
            } else if (priorConst !== 0) {
              if (p40 < 0) ent.dxf.splice(i + 1, 0, [40, priorConst]);
              if (p41 < 0) ent.dxf.splice(i + 2, 0, [41, priorConst]);
            }
          }
        }
        db.modified = true;
        return NIL;
      }
      case 'APPENDVERTEX': {
        assertUnlocked(db, ent, 'AppendVertex');
        const pt = extractPtArg(args[0]);
        if (type === 'POLYLINE') {
          const lay = getDxfValue(ent.dxf, 8) || '0';
          const v = db.addEntity([[0, 'VERTEX'], [8, lay], [10, [pt[0], pt[1], pt[2] || 0]], [70, 0]], { parentId: ent.id, space: ent.space });
          ent.subentities ||= [];
          const seqIdx = ent.subentities.findIndex(sid => getDxfValue(db.getEntityById(sid)?.dxf || [], 0) === 'SEQEND');
          if (seqIdx >= 0) ent.subentities.splice(seqIdx, 0, v.id);
          else ent.subentities.push(v.id);
          db.modified = true;
          return NIL;
        }
        ent.dxf.push([10, [pt[0], pt[1]]]);
        const vCnt = ent.dxf.filter(([c]) => c === 10).length;
        setDxfPair(ent.dxf, 90, vCnt);
        db.modified = true;
        return NIL;
      }
      case 'ADDVERTEX': {
        assertUnlocked(db, ent, 'AddVertex');
        const idx = Math.trunc(numVal(args[0]));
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
      case 'SETXRECORDDATA': {
        let types = args[0], vals = args[1];
        if (types?.tag === 'VARIANT') types = types.value;
        if (vals?.tag === 'VARIANT') vals = vals.value;
        const tArr = (types?.tag === 'SAFEARRAY' ? types.data : (types?.tag === 'CONS' ? listToArray(types) : []))
          .map(x => (x && isNum(x)) ? Math.trunc(x.value) : Math.trunc(Number(x)));
        const vArr = vals?.tag === 'SAFEARRAY' ? vals.data : (vals?.tag === 'CONS' ? listToArray(vals) : []);
        ent.xrecordData = { types: tArr, values: vArr };
        // Sync XRecord DXF body pairs so (entget ...) / (dictsearch ...) see the exact same data!
        const header = ent.dxf.filter(([c]) => c === 0 || c === 5 || c === 100 || c === 280 || c === 330);
        for (let i = 0; i < Math.min(tArr.length, vArr.length); i++) {
          let v = vArr[i];
          if (v?.tag === 'VARIANT') v = v.value;
          const jsV = (v?.tag === 'STR') ? v.value
            : (v && isNum(v)) ? v.value
            : (v?.tag === 'SAFEARRAY') ? v.data.map(x => (x && isNum(x)) ? x.value : Number(x))
            : (v?.tag === 'CONS') ? pointToJs(v)
            : v;
          header.push([tArr[i], jsV]);
        }
        ent.dxf = header;
        db.modified = true;
        return NIL;
      }
      case 'GETXRECORDDATA': {
        let types, values;
        if (ent.xrecordData && ent.xrecordData.types.length > 0) {
          types = ent.xrecordData.types;
          values = ent.xrecordData.values;
        } else {
          types = [];
          values = [];
          for (const [c, v] of ent.dxf) {
            if (c === -1 || c === 0 || c === 5 || c === 100 || c === 280 || c === 330) continue;
            types.push(c);
            values.push(typeof v === 'string' ? makeStr(v)
              : typeof v === 'number' ? (Number.isInteger(v) && (c >= 60 && c <= 99 || c >= 270 && c <= 299) ? makeInt(v) : makeReal(v))
              : Array.isArray(v) ? makeSafearray(5, [v.length], v)
              : NIL);
          }
        }
        const tSa = makeSafearray(2, [types.length], types);
        const vSa = makeSafearray(12, [values.length], values);
        if (args[0]?.tag === 'SYM') session.evaluator.setSymbol(args[0].name, tSa);
        if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, vSa);
        return NIL;
      }
      case 'SETXDATA': {
        assertUnlocked(db, ent, 'SetXData');
        let types = args[0], vals = args[1];
        if (types?.tag === 'VARIANT') types = types.value;
        if (vals?.tag === 'VARIANT') vals = vals.value;
        const tArr = types?.tag === 'SAFEARRAY' ? types.data.map(x => (x && isNum(x)) ? x.value : Number(x))
          : (types?.tag === 'CONS' ? listToArray(types).map(numVal) : []);
        const vArr = vals?.tag === 'SAFEARRAY' ? vals.data
          : (vals?.tag === 'CONS' ? listToArray(vals) : []);
        let curApp = null;
        for (let i = 0; i < Math.min(tArr.length, vArr.length); i++) {
          const code = Math.trunc(tArr[i]);
          let v = vArr[i];
          if (v && v.tag === 'VARIANT') v = v.value;
          const jsV = (v && v.tag === 'STR') ? v.value
            : (v && isNum(v)) ? v.value
            : (v && v.tag === 'SAFEARRAY') ? v.data.map(x => (x && isNum(x)) ? x.value : Number(x))
            : (v && v.tag === 'CONS') ? pointToJs(v)
            : v;
          if (code === 1001) {
            curApp = String(jsV);
            if (!db.tables.APPID.has(curApp.toUpperCase())) db.registerAppId(curApp);
            // Delete any prior case-insensitive key for this AppID
            for (const existingKey of [...ent.xdata.keys()]) {
              if (existingKey.toUpperCase() === curApp.toUpperCase()) ent.xdata.delete(existingKey);
            }
            ent.xdata.set(curApp, []);
          } else if (curApp) {
            ent.xdata.get(curApp).push([code, jsV]);
          }
        }
        db.syncViewportFrozenFromXdata(ent);
        db.modified = true;
        return NIL;
      }
      case 'GETXDATA': {
        const appFilter = args[0] && args[0].tag === 'STR' ? args[0].value : '';
        const tOut = [], vOut = [];
        let hasAcad = false;
        for (const [appName, pairs] of ent.xdata.entries()) {
          if (appName.toUpperCase() === 'ACAD') hasAcad = true;
          if (appFilter && appName.toUpperCase() !== appFilter.toUpperCase()) continue;
          tOut.push(1001);
          vOut.push(makeVariant(8, makeStr(appName)));
          for (const [code, val] of pairs) {
            tOut.push(code);
            if (typeof val === 'string') vOut.push(makeVariant(8, makeStr(val)));
            else if (typeof val === 'number') vOut.push(Number.isInteger(val) ? makeVariant(3, makeInt(val)) : makeVariant(5, makeReal(val)));
            else if (Array.isArray(val)) vOut.push(makeVariant(8197, makeSafearray(5, [val.length], val)));
            else vOut.push(makeVariant(8, makeStr(String(val ?? ''))));
          }
        }
        if (!hasAcad && type === 'VIEWPORT' && (!appFilter || appFilter.toUpperCase() === 'ACAD')) {
          const vpPairs = db.getViewportAcadXdata(ent);
          tOut.push(1001);
          vOut.push(makeVariant(8, makeStr('ACAD')));
          for (const [code, val] of vpPairs) {
            tOut.push(code);
            if (typeof val === 'string') vOut.push(makeVariant(8, makeStr(val)));
            else if (typeof val === 'number') vOut.push(makeVariant(3, makeInt(val)));
            else vOut.push(makeVariant(8, makeStr(String(val ?? ''))));
          }
        }
        if (tOut.length === 0) {
          if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, NIL);
          if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, NIL);
        } else {
          if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeSafearray(2, [tOut.length], tOut));
          if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, makeSafearray(12, [vOut.length], vOut));
        }
        return NIL;
      }
      // AcadTable & AcDbTableStyle methods
      case 'SETTEXT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetText');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), txt = comStrVal(args[2]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), text: txt };
        db.modified = true;
        return NIL;
      }
      case 'GETTEXT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeStr(ent.tableData?.cells?.[r]?.[c]?.text || '');
      }
      case 'SETCELLVALUE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetCellValue');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const raw = args[2]?.tag === 'VARIANT' ? args[2].value : args[2];
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), value: raw, text: raw?.tag === 'STR' ? raw.value : String(raw?.value ?? '') };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLVALUE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        return cell?.value ?? makeStr(cell?.text || '');
      }
      case 'SETTEXTHEIGHT': {
        const rowTypes = Math.trunc(numVal(args[0])), h = numVal(args[1]);
        if (type === 'TABLESTYLE') { ((ent.tableStyle ||= {}).textHeights ||= {})[rowTypes] = h; return NIL; }
        if (type === 'ACAD_TABLE') { ((ent.tableData ||= {}).textHeights ||= {})[rowTypes] = h; return NIL; }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'GETTEXTHEIGHT': {
        const rowTypes = Math.trunc(numVal(args[0]));
        const map = type === 'TABLESTYLE' ? ent.tableStyle?.textHeights : ent.tableData?.textHeights;
        return makeReal(map?.[rowTypes] ?? 0.18);
      }
      case 'SETALIGNMENT': {
        const rowTypes = Math.trunc(numVal(args[0])), al = Math.trunc(numVal(args[1]));
        if (type === 'TABLESTYLE') { ((ent.tableStyle ||= {}).alignments ||= {})[rowTypes] = al; return NIL; }
        if (type === 'ACAD_TABLE') { ((ent.tableData ||= {}).alignments ||= {})[rowTypes] = al; return NIL; }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'GETALIGNMENT': {
        const rowTypes = Math.trunc(numVal(args[0]));
        const map = type === 'TABLESTYLE' ? ent.tableStyle?.alignments : ent.tableData?.alignments;
        return makeInt(map?.[rowTypes] ?? 5);
      }
      case 'SETTEXTSTYLE': {
        const rowTypes = Math.trunc(numVal(args[0])), st = strVal(args[1]);
        if (type === 'TABLESTYLE') { ((ent.tableStyle ||= {}).textStyles ||= {})[rowTypes] = st; return NIL; }
        if (type === 'ACAD_TABLE') { ((ent.tableData ||= {}).textStyles ||= {})[rowTypes] = st; return NIL; }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'GETTEXTSTYLE': {
        const rowTypes = Math.trunc(numVal(args[0]));
        const map = type === 'TABLESTYLE' ? ent.tableStyle?.textStyles : ent.tableData?.textStyles;
        return makeStr(map?.[rowTypes] || 'Standard');
      }
      case 'SETBREAKHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const idxB = Math.trunc(numVal(args[0])), hB = numVal(args[1]);
        ((ent.tableData ||= {}).breakHeights ||= {})[idxB] = hB;
        db.modified = true;
        return NIL;
      }
      case 'GETBREAKHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        return makeReal(ent.tableData?.breakHeights?.[Math.trunc(numVal(args[0]))] ?? 0.0);
      }
      case 'SETCELLTEXTHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), h = numVal(args[2]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), textHeight: h };
        db.modified = true;
        return NIL;
      }
      case 'SETROTATION':
      case 'SETTEXTROTATION':
      case 'SETCELLTEXTROTATION': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, m);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), rot = Math.trunc(numVal(args[2]));
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), textRotation: rot };
        db.modified = true;
        return NIL;
      }
      case 'GETROTATION':
      case 'GETTEXTROTATION':
      case 'GETCELLTEXTROTATION': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeInt(ent.tableData?.cells?.[r]?.[c]?.textRotation ?? 0);
      }
      case 'GETCELLTEXTHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeReal(ent.tableData?.cells?.[r]?.[c]?.textHeight ?? 0.18);
      }
      case 'SETCELLALIGNMENT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), al = Math.trunc(numVal(args[2]));
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), alignment: al };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLALIGNMENT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeInt(ent.tableData?.cells?.[r]?.[c]?.alignment ?? 5);
      }
      case 'GETCELLTEXTSTYLE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeStr(ent.tableData?.cells?.[r]?.[c]?.textStyle || 'Standard');
      }
      case 'SETROWTYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), rt = Math.trunc(numVal(args[1]));
        ((ent.tableData ||= {}).rowTypes ||= {})[r] = rt;
        db.modified = true;
        return NIL;
      }
      case 'GETROWTYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0]));
        return makeInt(ent.tableData?.rowTypes?.[r] ?? (r === 0 ? 2 : 1));
      }
      case 'SETDATAFORMAT':
      case 'SETCELLFORMAT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const fmt = strVal(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), format: fmt, dataFormat: fmt };
        db.modified = true;
        return NIL;
      }
      case 'GETDATAFORMAT':
      case 'GETCELLFORMAT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        return makeStr(cell?.dataFormat ?? cell?.format ?? '');
      }
      case 'SETCELLTYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), ct = Math.trunc(numVal(args[2]));
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), cellType: ct };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLTYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeInt(ent.tableData?.cells?.[r]?.[c]?.cellType ?? 1);
      }
      case 'ISMERGEDCELL': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const hit = (ent.tableData?.merges || []).find(mg => r >= mg.r1 && r <= mg.r2 && c >= mg.c1 && c <= mg.c2);
        if (hit) {
          if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, makeInt(hit.r1));
          if (args[3]?.tag === 'SYM') session.evaluator.setSymbol(args[3].name, makeInt(hit.r2));
          if (args[4]?.tag === 'SYM') session.evaluator.setSymbol(args[4].name, makeInt(hit.c1));
          if (args[5]?.tag === 'SYM') session.evaluator.setSymbol(args[5].name, makeInt(hit.c2));
        }
        return rawMode ? makeInt(hit ? -1 : 0) : (hit ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETAUTOSCALE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), fl = isVlaTrue(args[2]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), autoScale: fl };
        return NIL;
      }
      case 'GETAUTOSCALE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const fl = ent.tableData?.cells?.[r]?.[c]?.autoScale !== false;
        return rawMode ? makeInt(fl ? -1 : 0) : (fl ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETCELLTEXTSTYLE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), st = strVal(args[2]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), textStyle: st };
        db.modified = true;
        return NIL;
      }
      case 'RECOMPUTETABLE':
        throw new LispError('ActiveX Server returned the error: unknown name: RecomputeTable');
      case 'HITTEST': {
        if (type !== 'ACAD_TABLE') throw new LispError('ActiveX Server returned the error: unknown name: HitTest');
        const pt = extractPtArg(args[0]);
        const orig = getDxfValue(ent.dxf, 10) || [0, 0, 0];
        const td = ent.tableData || { rows: 1, cols: 1, rowHeights: [], colWidths: [], defaultRowHeight: 1.0, defaultColWidth: 10.0 };
        let col = -1, accX = orig[0];
        for (let c = 0; c < td.cols; c++) {
          const w = td.colWidths[c] ?? td.defaultColWidth ?? 10.0;
          if (pt[0] >= accX - 1e-6 && pt[0] <= accX + w + 1e-6) { col = c; break; }
          accX += w;
        }
        let row = -1, accY = orig[1];
        for (let r = 0; r < td.rows; r++) {
          const h = td.rowHeights[r] ?? td.defaultRowHeight ?? 1.0;
          if (pt[1] <= accY + 1e-6 && pt[1] >= accY - h - 1e-6) { row = r; break; }
          accY -= h;
        }
        const hit = row >= 0 && col >= 0;
        if (hit) {
          if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, makeInt(row));
          if (args[3]?.tag === 'SYM') session.evaluator.setSymbol(args[3].name, makeInt(col));
        }
        return rawMode ? makeInt(hit ? -1 : 0) : (hit ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETCELLCONTENTCOLOR': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const colArg = args.length >= 4 ? args[3] : args[2];
        const colObj = colArg?.tag === 'VLA-OBJECT' && colArg.kind === 'ACCMCOLOR' ? { ...colArg.ref } : { colorMethod: 195, colorIndex: 7, red: 255, green: 255, blue: 255, colorName: '', bookName: '' };
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), contentColor: colObj };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLCONTENTCOLOR': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cc = ent.tableData?.cells?.[r]?.[c]?.contentColor || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...cc });
      }
      case 'SETCELLGRIDCOLOR':
      case 'SETGRIDCOLOR':
      case 'SETGRIDCOLOR2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2]));
        const colObj = args[3]?.tag === 'VLA-OBJECT' && args[3].kind === 'ACCMCOLOR' ? { ...args[3].ref } : { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), gridColors: { ...(td.cells[r][c]?.gridColors || {}), [mask]: colObj } };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLGRIDCOLOR':
      case 'GETGRIDCOLOR':
      case 'GETGRIDCOLOR2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2]));
        const gc = ent.tableData?.cells?.[r]?.[c]?.gridColors?.[mask] || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...gc });
      }
      case 'SETCELLGRIDLINEWEIGHT':
      case 'SETGRIDLINEWEIGHT':
      case 'SETGRIDLINEWEIGHT2': {
        if (type !== 'ACAD_TABLE' && type !== 'TABLESTYLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        if (type === 'TABLESTYLE') { db.modified = true; return NIL; }
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2])), lw = Math.trunc(numVal(args[3]));
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), gridLineWeights: { ...(td.cells[r][c]?.gridLineWeights || {}), [mask]: lw } };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLGRIDLINEWEIGHT':
      case 'GETGRIDLINEWEIGHT':
      case 'GETGRIDLINEWEIGHT2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2]));
        const lw = ent.tableData?.cells?.[r]?.[c]?.gridLineWeights?.[mask];
        return makeInt(lw !== undefined ? lw : -1);
      }
      case 'SETCELLBACKGROUNDCOLOR':
      case 'SETBACKGROUNDCOLOR': {
        if (type !== 'ACAD_TABLE' && type !== 'TABLESTYLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        if (type === 'TABLESTYLE') { db.modified = true; return NIL; }
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const colObj = args[2]?.tag === 'VLA-OBJECT' && args[2].kind === 'ACCMCOLOR' ? { ...args[2].ref } : { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), bgColor: colObj, bgColorNone: false };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLBACKGROUNDCOLOR':
      case 'GETBACKGROUNDCOLOR': {
        if (type !== 'ACAD_TABLE' && type !== 'TABLESTYLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        if (type === 'TABLESTYLE') {
          const rowTypes = Math.trunc(numVal(args[0]));
          const bg = ent.tableStyle?.bgColors?.[rowTypes] || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
          return makeVlaObject('ACCMCOLOR', { ...bg });
        }
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const bg = ent.tableData?.cells?.[r]?.[c]?.bgColor || { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' };
        return makeVlaObject('ACCMCOLOR', { ...bg });
      }
      case 'SETCELLBACKGROUNDCOLORNONE':
      case 'SETBACKGROUNDCOLORNONE': {
        if (type !== 'ACAD_TABLE' && type !== 'TABLESTYLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        if (type === 'TABLESTYLE') {
          const rowTypes = Math.trunc(numVal(args[0])), isNone = isVlaTrue(args[1]);
          const ts = (ent.tableStyle ||= {});
          (ts.bgColorNone ||= {})[rowTypes] = isNone;
          db.modified = true;
          return NIL;
        }
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), isNone = isVlaTrue(args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), bgColorNone: isNone };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLBACKGROUNDCOLORNONE':
      case 'GETBACKGROUNDCOLORNONE': {
        if (type !== 'ACAD_TABLE' && type !== 'TABLESTYLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        if (type === 'TABLESTYLE') {
          const rowTypes = Math.trunc(numVal(args[0]));
          const isNone = ent.tableStyle?.bgColorNone?.[rowTypes] ?? true;
          return rawMode ? makeInt(isNone ? -1 : 0) : (isNone ? VLAX_TRUE : VLAX_FALSE);
        }
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const isNone = ent.tableData?.cells?.[r]?.[c]?.bgColorNone ?? true;
        return rawMode ? makeInt(isNone ? -1 : 0) : (isNone ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETBLOCKSCALE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const sc = numVal(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), blockScale: sc };
        db.modified = true;
        return NIL;
      }
      case 'GETBLOCKSCALE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeReal(ent.tableData?.cells?.[r]?.[c]?.blockScale ?? 1.0);
      }
      case 'SETCUSTOMDATA': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), key = strVal(args[2]);
        const raw = args[3];
        const unwrapped = raw?.tag === 'VARIANT' ? raw.value : raw;
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), customData: { ...(td.cells[r][c]?.customData || {}), [key]: unwrapped ?? NIL } };
        db.modified = true;
        return NIL;
      }
      case 'GETCUSTOMDATA': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), key = strVal(args[2]);
        const val = ent.tableData?.cells?.[r]?.[c]?.customData?.[key] ?? NIL;
        if (args[3]?.tag === 'SYM') {
          session.evaluator.setSymbol(args[3].name, val);
          return NIL;
        }
        return val;
      }
      case 'GETFIELDID':
      case 'GETFIELDID2':
      case 'GETFIELDID32': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        if (cell?.fieldId !== undefined) return makeInt(cell.fieldId);
        const txt = String(cell?.text || '');
        const fm = txt.match(/_ObjId\s+(\d+)/i);
        return makeInt(fm ? Number(fm[1]) : 0);
      }
      case 'SETFIELDID':
      case 'SETFIELDID2':
      case 'SETFIELDID32': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const fid = parseObjId(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), fieldId: fid };
        db.modified = true;
        return NIL;
      }
      case 'GETTEXTSTRING': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeStr(ent.tableData?.cells?.[r]?.[c]?.text || '');
      }
      case 'SETTEXTSTRING': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetTextString');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const txt = comStrVal(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), text: txt };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLSTYLE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        if (cell?.cellStyle) return makeStr(cell.cellStyle);
        return makeStr(r === 0 ? 'Title' : (r === 1 ? 'Header' : 'Data'));
      }
      case 'SETCELLSTYLE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetCellStyle');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), st = comStrVal(args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), cellStyle: st };
        db.modified = true;
        return NIL;
      }
      case 'CLEARTABLESTYLEOVERRIDES': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'ClearTableStyleOverrides');
        const overrideKeys = ['textHeight', 'textStyle', 'alignment', 'bgColor', 'bgNone', 'contentColor', 'gridColor', 'gridLineweight', 'gridVisibility', 'cellStyle', 'dataType', 'dataFormat', 'rotation', 'textRotation', 'margin'];
        const cells = ent.tableData?.cells || {};
        for (const rKey of Object.keys(cells)) {
          const rowObj = cells[rKey] || {};
          for (const cKey of Object.keys(rowObj)) {
            const cell = rowObj[cKey];
            if (!cell) continue;
            for (const k of overrideKeys) delete cell[k];
          }
        }
        db.modified = true;
        return NIL;
      }
      case 'REMOVEALLOVERRIDES': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'RemoveAllOverrides');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        if (cell) {
          for (const k of ['textHeight', 'textStyle', 'alignment', 'bgColor', 'bgNone', 'contentColor', 'gridColor', 'gridLineweight', 'gridVisibility', 'cellStyle', 'dataType', 'dataFormat', 'rotation', 'textRotation', 'margin']) {
            delete cell[k];
          }
        }
        db.modified = true;
        return NIL;
      }
      case 'GETTEXTHEIGHT2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeReal(ent.tableData?.cells?.[r]?.[c]?.textHeight ?? 0.18);
      }
      case 'SETTEXTHEIGHT2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const h = numVal(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), textHeight: h };
        db.modified = true;
        return NIL;
      }
      case 'GETTEXTSTYLE2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeStr(ent.tableData?.cells?.[r]?.[c]?.textStyle || 'Standard');
      }
      case 'SETTEXTSTYLE2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const st = strVal(args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), textStyle: st };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLSTATE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeInt(ent.tableData?.cells?.[r]?.[c]?.cellState ?? 0);
      }
      case 'SETCELLSTATE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), st = Math.trunc(numVal(args[2]));
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), cellState: st };
        db.modified = true;
        return NIL;
      }
      case 'ISCONTENTEDITABLE': {
        if (type !== 'ACAD_TABLE') throw new LispError(`IsContentEditable not available on ${type}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const st = ent.tableData?.cells?.[r]?.[c]?.cellState ?? 0;
        const ok = (st & 1) === 0;
        return rawMode ? makeInt(ok ? -1 : 0) : (ok ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'ISFORMATEDITABLE': {
        if (type !== 'ACAD_TABLE') throw new LispError(`IsFormatEditable not available on ${type}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const st = ent.tableData?.cells?.[r]?.[c]?.cellState ?? 0;
        const ok = (st & 4) === 0;
        return rawMode ? makeInt(ok ? -1 : 0) : (ok ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'GETVALUE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        return cell?.value ?? makeStr(cell?.text || '');
      }
      case 'SETVALUE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const raw = (args.length >= 4 ? args[3] : args[2]);
        const unwrapped = raw?.tag === 'VARIANT' ? raw.value : raw;
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), value: unwrapped, text: unwrapped?.tag === 'STR' ? unwrapped.value : String(unwrapped?.value ?? '') };
        db.modified = true;
        return NIL;
      }
      case 'SETBLOCKTABLERECORDID':
      case 'SETBLOCKTABLERECORDID2':
      case 'SETBLOCKTABLERECORDID32': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const bid = parseObjId(m === 'SETBLOCKTABLERECORDID2' && args.length >= 4 ? args[3] : args[2]);
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), blockId: bid, cellType: 2 };
        db.modified = true;
        return NIL;
      }
      case 'GETBLOCKTABLERECORDID':
      case 'GETBLOCKTABLERECORDID2':
      case 'GETBLOCKTABLERECORDID32': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        return makeInt(ent.tableData?.cells?.[r]?.[c]?.blockId ?? 0);
      }
      case 'SETCELLDATATYPE':
      case 'SETDATATYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const dt = Math.trunc(numVal(args[2])), ut = args[3] ? Math.trunc(numVal(args[3])) : 0;
        const td = (ent.tableData ||= { cells: {} });
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), dataType: dt, unitType: ut };
        db.modified = true;
        return NIL;
      }
      case 'GETCELLDATATYPE':
      case 'GETDATATYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c] || {};
        if (args[2]?.tag === 'SYM') session.evaluator.setSymbol(args[2].name, makeInt(cell.dataType ?? 4));
        if (args[3]?.tag === 'SYM') session.evaluator.setSymbol(args[3].name, makeInt(cell.unitType ?? 0));
        return NIL;
      }
      case 'MOVETOTOP':
      case 'MOVETOBOTTOM':
      case 'MOVEABOVE':
      case 'MOVEBELOW':
      case 'SWAPORDER': {
        if (type !== 'SORTENTSTABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const extractEntIds = (arg) => {
          let a = arg;
          if (a?.tag === 'VARIANT') a = a.value;
          const items = a?.tag === 'SAFEARRAY' ? a.data : (a?.tag === 'CONS' ? listToArray(a) : (a ? [a] : []));
          const ids = [];
          for (const it of items) {
            if (it?.tag === 'VLA-OBJECT' && it.kind === 'ENTITY') ids.push(it.ref);
            else if (it?.tag === 'ENAME') ids.push(it.id);
          }
          return ids;
        };
        if (m === 'SWAPORDER') {
          const id1 = extractEntIds(args[0])[0];
          const id2 = extractEntIds(args[1])[0];
          const i1 = db.entities.findIndex(e => e.id === id1);
          const i2 = db.entities.findIndex(e => e.id === id2);
          if (i1 >= 0 && i2 >= 0) {
            const tmp = db.entities[i1]; db.entities[i1] = db.entities[i2]; db.entities[i2] = tmp;
            db.modified = true;
          }
          return NIL;
        }
        const moveIds = new Set(extractEntIds(args[0]));
        if (moveIds.size === 0) return NIL;
        const moving = db.entities.filter(e => moveIds.has(e.id));
        const rest = db.entities.filter(e => !moveIds.has(e.id));
        if (m === 'MOVETOTOP') {
          db.entities = [...rest, ...moving];
        } else if (m === 'MOVETOBOTTOM') {
          db.entities = [...moving, ...rest];
        } else {
          const tgtId = extractEntIds(args[1])[0];
          const tgtIdx = rest.findIndex(e => e.id === tgtId);
          if (tgtIdx < 0) db.entities = m === 'MOVEABOVE' ? [...rest, ...moving] : [...moving, ...rest];
          else {
            const insAt = m === 'MOVEABOVE' ? tgtIdx + 1 : tgtIdx;
            db.entities = [...rest.slice(0, insAt), ...moving, ...rest.slice(insAt)];
          }
        }
        db.entities.forEach((e, i) => { e.drawOrder = i + 1; });
        db.nextDrawOrder = db.entities.length + 1;
        db.modified = true;
        return NIL;
      }
      case 'GETFULLDRAWORDER': {
        if (type !== 'SORTENTSTABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const hasOutSym = args[0]?.tag === 'SYM' && !args[0].name.startsWith(':') && args[0].name !== 'T' && args[0].name !== 'NIL';
        const honorArg = hasOutSym ? args[1] : args[0];
        const honorSortents = honorArg !== undefined ? isVlaTrue(honorArg) : true;
        let ordered = db.entities.filter(e => !e.deleted && !e.inBlockDef);
        if (!honorSortents) ordered = [...ordered].sort((a, b) => a.id - b.id);
        const docRef = obj.meta?.docRef ?? 0;
        const objs = ordered.map(e => makeVlaObject('ENTITY', e.id, { docRef }));
        const outVal = rawMode ? arrayToList(objs) : makeVariant(8201, makeSafearray(9, [objs.length], objs));
        if (hasOutSym) {
          session.evaluator.setSymbol(args[0].name, outVal);
          return NIL;
        }
        return outVal;
      }
      case 'SETCOLOR':
      case 'SETGRIDVISIBILITY':
      case 'SETGRIDVISIBILITY2':
      case 'SETCELLGRIDVISIBILITY':
      case 'RECOMPUTETABLEBLOCK': {
        if (type === 'TABLESTYLE' || type === 'ACAD_TABLE') {
          if (type === 'ACAD_TABLE' && m.includes('GRIDVISIBILITY') && args.length >= 4) {
            const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2])), vis = isVlaTrue(args[3]);
            const td = (ent.tableData ||= { cells: {} });
            if (!td.cells[r]) td.cells[r] = {};
            td.cells[r][c] = { ...(td.cells[r][c] || {}), gridVisibility: { ...(td.cells[r][c]?.gridVisibility || {}), [mask]: vis } };
          }
          db.modified = true;
          return NIL;
        }
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
      }
      case 'GETGRIDVISIBILITY':
      case 'GETGRIDVISIBILITY2':
      case 'GETCELLGRIDVISIBILITY': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), mask = Math.trunc(numVal(args[2]));
        const vis = ent.tableData?.cells?.[r]?.[c]?.gridVisibility?.[mask] ?? true;
        return rawMode ? makeInt(vis ? -1 : 0) : (vis ? VLAX_TRUE : VLAX_FALSE);
      }
      case 'SETCOLUMNWIDTH': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const c = Math.trunc(numVal(args[0]));
        const w = (args[1]?.tag === 'STR' && args[1].value.trim() !== '' && Number.isFinite(Number(args[1].value))) ? Number(args[1].value) : numVal(args[1]);
        ent.tableData.colWidths[c] = w;
        db.modified = true;
        return NIL;
      }
      case 'GETCOLUMNWIDTH': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const c = Math.trunc(numVal(args[0]));
        return makeReal(ent.tableData.colWidths[c] ?? ent.tableData.defaultColWidth ?? 10.0);
      }
      case 'SETROWHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0]));
        const h = (args[1]?.tag === 'STR' && args[1].value.trim() !== '' && Number.isFinite(Number(args[1].value))) ? Number(args[1].value) : numVal(args[1]);
        ent.tableData.rowHeights[r] = h;
        db.modified = true;
        return NIL;
      }
      case 'GETROWHEIGHT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0]));
        return makeReal(ent.tableData.rowHeights[r] ?? ent.tableData.defaultRowHeight ?? 2.0);
      }
      case 'CLIPBOUNDARY': {
        if (type !== 'IMAGE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'ClipBoundary');
        const nums = extractFlatNums(args[0]);
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
        if (pts.length < 2) throw new LispError('ClipBoundary requires at least 2 2D points');
        ent.clipBoundary = pts;
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setDxfPair(ent.dxf, 70, fl | 4);
        setDxfPair(ent.dxf, 280, 1);
        setDxfPair(ent.dxf, 71, pts.length === 2 ? 1 : 2);
        setDxfPair(ent.dxf, 91, pts.length);
        ent.dxf = ent.dxf.filter(([c]) => c !== 14);
        for (const p of pts) ent.dxf.push([14, [p[0], p[1]]]);
        db.modified = true;
        return NIL;
      }
      case 'INSERTROWS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const at = Math.trunc(numVal(args[0])), ht = numVal(args[1]), cnt = Math.max(1, Math.trunc(numVal(args[2])));
        const td = ent.tableData;
        for (let i = 0; i < cnt; i++) td.rowHeights.splice(at, 0, ht);
        // Shift cell rows >= at down by cnt
        const shifted = {};
        for (const [rk, rv] of Object.entries(td.cells)) {
          const ri = Number(rk);
          shifted[ri >= at ? ri + cnt : ri] = rv;
        }
        td.cells = shifted;
        for (const mg of (td.merges || [])) {
          if (mg.r1 >= at) mg.r1 += cnt;
          if (mg.r2 >= at) mg.r2 += cnt;
        }
        td.rows += cnt;
        setDxfPair(ent.dxf, 91, td.rows);
        db.modified = true;
        return NIL;
      }
      case 'DELETEROWS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const at = Math.trunc(numVal(args[0])), cnt = Math.max(1, Math.trunc(numVal(args[1])));
        const td = ent.tableData;
        td.rowHeights.splice(at, cnt);
        const shifted = {};
        for (const [rk, rv] of Object.entries(td.cells)) {
          const ri = Number(rk);
          if (ri < at) shifted[ri] = rv;
          else if (ri >= at + cnt) shifted[ri - cnt] = rv;
        }
        td.cells = shifted;
        td.merges = (td.merges || []).filter(mg => !(mg.r1 >= at && mg.r2 < at + cnt)).map(mg => ({
          ...mg,
          r1: mg.r1 >= at + cnt ? mg.r1 - cnt : (mg.r1 > at ? at : mg.r1),
          r2: mg.r2 >= at + cnt ? mg.r2 - cnt : (mg.r2 >= at ? at - 1 : mg.r2)
        }));
        td.rows = Math.max(0, td.rows - cnt);
        setDxfPair(ent.dxf, 91, td.rows);
        db.modified = true;
        return NIL;
      }
      case 'INSERTCOLUMNS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const at = Math.trunc(numVal(args[0])), wd = numVal(args[1]), cnt = Math.max(1, Math.trunc(numVal(args[2])));
        const td = ent.tableData;
        for (let i = 0; i < cnt; i++) td.colWidths.splice(at, 0, wd);
        for (const rk of Object.keys(td.cells || {})) {
          const rowObj = td.cells[rk];
          if (!rowObj || typeof rowObj !== 'object') continue;
          const shiftedRow = {};
          for (const [ck, cv] of Object.entries(rowObj)) {
            const ci = Number(ck);
            shiftedRow[ci >= at ? ci + cnt : ci] = cv;
          }
          td.cells[rk] = shiftedRow;
        }
        for (const mg of (td.merges || [])) {
          if (mg.c1 >= at) mg.c1 += cnt;
          if (mg.c2 >= at) mg.c2 += cnt;
        }
        td.cols += cnt;
        setDxfPair(ent.dxf, 92, td.cols);
        db.modified = true;
        return NIL;
      }
      case 'DELETECOLUMNS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const at = Math.trunc(numVal(args[0])), cnt = Math.max(1, Math.trunc(numVal(args[1])));
        const td = ent.tableData;
        td.colWidths.splice(at, cnt);
        for (const rk of Object.keys(td.cells || {})) {
          const rowObj = td.cells[rk];
          if (!rowObj || typeof rowObj !== 'object') continue;
          const shiftedRow = {};
          for (const [ck, cv] of Object.entries(rowObj)) {
            const ci = Number(ck);
            if (ci < at) shiftedRow[ci] = cv;
            else if (ci >= at + cnt) shiftedRow[ci - cnt] = cv;
          }
          td.cells[rk] = shiftedRow;
        }
        td.merges = (td.merges || []).filter(mg => !(mg.c1 >= at && mg.c2 < at + cnt)).map(mg => ({
          ...mg,
          c1: mg.c1 >= at + cnt ? mg.c1 - cnt : (mg.c1 > at ? at : mg.c1),
          c2: mg.c2 >= at + cnt ? mg.c2 - cnt : (mg.c2 >= at ? at - 1 : mg.c2)
        }));
        td.cols = Math.max(0, td.cols - cnt);
        setDxfPair(ent.dxf, 92, td.cols);
        db.modified = true;
        return NIL;
      }
      case 'MERGECELLS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r1 = Math.trunc(numVal(args[0])), r2 = Math.trunc(numVal(args[1])), c1 = Math.trunc(numVal(args[2])), c2 = Math.trunc(numVal(args[3]));
        ent.tableData.merges.push({ r1, r2, c1, c2 });
        db.modified = true;
        return NIL;
      }
      case 'UNMERGECELLS': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r1 = Math.trunc(numVal(args[0])), r2 = Math.trunc(numVal(args[1])), c1 = Math.trunc(numVal(args[2])), c2 = Math.trunc(numVal(args[3]));
        ent.tableData.merges = ent.tableData.merges.filter(mg => !(mg.r1 === r1 && mg.r2 === r2 && mg.c1 === c1 && mg.c2 === c2));
        db.modified = true;
        return NIL;
      }
      case 'DELETECELLCONTENT': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'DeleteCellContent');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        if (ent.tableData?.cells?.[r]?.[c]) {
          ent.tableData.cells[r][c].text = '';
          delete ent.tableData.cells[r][c].value;
          delete ent.tableData.cells[r][c].blockId;
        }
        db.modified = true;
        return NIL;
      }
      case 'ENABLEMERGEALL': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'EnableMergeAll');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), en = isVlaTrue(args[2]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        td.cells[r][c] = { ...(td.cells[r][c] || {}), mergeAll: en };
        db.modified = true;
        return NIL;
      }
      case 'SETMARGIN': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'SetMargin');
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), marginType = Math.trunc(numVal(args[2])), val = numVal(args[3]);
        const td = ent.tableData;
        if (!td.cells[r]) td.cells[r] = {};
        const cell = td.cells[r][c] || (td.cells[r][c] = {});
        cell.margins ||= {};
        cell.margins[marginType] = val;
        db.modified = true;
        return NIL;
      }
      case 'GETMARGIN': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1])), marginType = Math.trunc(numVal(args[2]));
        const v = ent.tableData?.cells?.[r]?.[c]?.margins?.[marginType];
        const fallback = (marginType === 2 || marginType === 8 || marginType === 16) ? (ent.tableData?.horzCellMargin ?? 0.06) : (ent.tableData?.vertCellMargin ?? 0.06);
        return makeReal(v ?? fallback);
      }
      case 'GETCONTENTTYPE': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        if (!cell) return makeInt(0);
        if (cell.blockId) return makeInt(2); // acCellContentTypeBlock
        const txt = String(cell.text ?? '');
        if (cell.fieldId || /%<\\Ac/i.test(txt)) return makeInt(4); // acCellContentTypeField
        if (txt.length > 0 || cell.value !== undefined) return makeInt(1); // acCellContentTypeValue
        return makeInt(0);
      }
      case 'GETDATATYPE2': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        const raw = cell?.value;
        const dt = cell?.dataType ?? (raw?.tag === 'INT' ? 1 : raw?.tag === 'REAL' ? 2 : 4);
        const ut = cell?.unitType ?? 0;
        const dtSym = args.length >= 5 ? args[3] : args[2];
        const utSym = args.length >= 5 ? args[4] : args[3];
        if (dtSym?.tag === 'SYM') session.evaluator.setSymbol(dtSym.name, makeInt(dt));
        if (utSym?.tag === 'SYM') session.evaluator.setSymbol(utSym.name, makeInt(ut));
        return NIL;
      }
      case 'GETHASFORMULA': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const txt = String(ent.tableData?.cells?.[r]?.[c]?.text ?? '').trim();
        return txt.startsWith('=') ? VLAX_TRUE : VLAX_FALSE;
      }
      case 'ISEMPTY': {
        if (type !== 'ACAD_TABLE') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        const r = Math.trunc(numVal(args[0])), c = Math.trunc(numVal(args[1]));
        const cell = ent.tableData?.cells?.[r]?.[c];
        const empty = !cell || ((!cell.text || cell.text === '') && cell.value === undefined && !cell.blockId);
        return empty ? VLAX_TRUE : VLAX_FALSE;
      }
      case 'UPDATEMTEXTATTRIBUTE': {
        if (type !== 'ATTRIB' && type !== 'ATTDEF') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        db.modified = true;
        return NIL;
      }
      case 'BOOLEAN': {
        if (type !== 'REGION') throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
        assertUnlocked(db, ent, 'Boolean');
        const opNum = Math.trunc(numVal(args[0]));
        const opName = opNum === 0 ? 'UNION' : (opNum === 1 ? 'INTERSECT' : (opNum === 2 ? 'SUBTRACT' : null));
        if (!opName) throw new LispError(`Boolean: invalid operation ${opNum} (expected 0=acUnion, 1=acIntersect, 2=acSubtract)`);
        const otherObj = args[1];
        if (!otherObj || otherObj.tag !== 'VLA-OBJECT' || otherObj.kind !== 'ENTITY') {
          throw new LispError('Boolean: second argument must be an AcadRegion VLA-OBJECT');
        }
        const otherEnt = db.getEntityById(otherObj.ref);
        if (!otherEnt || otherEnt.deleted || getDxfValue(otherEnt.dxf, 0) !== 'REGION') {
          throw new UnsupportedError('VLA-BOOLEAN', 'Only 2D AcadRegion boolean operations are modeled in emulator');
        }
        const ringsA = ent.regionData?.rings || [];
        const ringsB = otherEnt.regionData?.rings || [];
        ent.regionData = computeRegionBoolean2D(ringsA, ringsB, opName);
        if (ent.regionData.centroid) setDxfPair(ent.dxf, 10, [ent.regionData.centroid[0], ent.regionData.centroid[1], 0]);
        db.entdel(otherEnt.id, false);
        db.modified = true;
        return NIL;
      }
      case 'UPDATE':
        return NIL;
      case 'EVALUATE': {
        if (type === 'HATCH' && Array.isArray(ent.hatchLoops) && ent.hatchLoops.length > 0) {
          // Recompute DXF loop boundary points and net area from attached loop entities
          // Supports closed LWPOLYLINE, CIRCLE, ELLIPSE, and multi-LINE closed polygon loops!
          let netArea = 0;
          const outPairs = [];
          for (const lp of ent.hatchLoops) {
            let lpArea = 0;
            const lineSegs = [];
            for (const eid of lp.ids) {
              const le = db.getEntityById(eid);
              if (!le || le.deleted) continue;
              const lt = getDxfValue(le.dxf, 0);
              if (lt === 'LINE') {
                const p0 = getDxfValue(le.dxf, 10), p1 = getDxfValue(le.dxf, 11);
                if (p0 && p1) lineSegs.push([[p0[0], p0[1]], [p1[0], p1[1]]]);
              } else if (lt === 'CIRCLE') {
                const c = getDxfValue(le.dxf, 10) || [0, 0, 0], r = getDxfValue(le.dxf, 40) || 0;
                lpArea += Math.PI * r * r;
                outPairs.push([10, [c[0] - r, c[1]]], [42, 1.0], [10, [c[0] + r, c[1]]], [42, 1.0]);
              } else {
                lpArea += Math.abs(curveArea(le, db));
                if (lt === 'LWPOLYLINE') {
                  for (const v of extractLwPolyVerts(le.dxf).verts) {
                    outPairs.push([10, [v.x, v.y]]);
                    if (Math.abs(v.bulge || 0) > 1e-9) outPairs.push([42, v.bulge]);
                  }
                }
              }
            }
            if (lineSegs.length >= 3) {
              // Chain unordered line segments into a closed polygon ring for exact Shoelace area
              const used = new Array(lineSegs.length).fill(false);
              const ring = [lineSegs[0][0], lineSegs[0][1]];
              used[0] = true;
              for (let step = 1; step < lineSegs.length; step++) {
                const tail = ring[ring.length - 1];
                let foundIdx = -1, flip = false;
                for (let j = 0; j < lineSegs.length; j++) {
                  if (used[j]) continue;
                  if (Math.hypot(lineSegs[j][0][0] - tail[0], lineSegs[j][0][1] - tail[1]) < 1e-4) { foundIdx = j; flip = false; break; }
                  if (Math.hypot(lineSegs[j][1][0] - tail[0], lineSegs[j][1][1] - tail[1]) < 1e-4) { foundIdx = j; flip = true; break; }
                }
                if (foundIdx < 0) break;
                used[foundIdx] = true;
                const nxt = flip ? lineSegs[foundIdx][0] : lineSegs[foundIdx][1];
                if (step < lineSegs.length - 1 || Math.hypot(nxt[0] - ring[0][0], nxt[1] - ring[0][1]) > 1e-4) ring.push(nxt);
              }
              let a2 = 0;
              for (let k = 0; k < ring.length; k++) {
                const a = ring[k], b = ring[(k + 1) % ring.length];
                a2 += a[0] * b[1] - b[0] * a[1];
                outPairs.push([10, a]);
              }
              lpArea += Math.abs(a2) / 2;
            }
            netArea += lp.isOuter ? lpArea : -lpArea;
          }
          ent.dxf = ent.dxf.filter(([c]) => c !== 10 && c !== 42);
          for (const pair of outPairs) ent.dxf.push(pair);
          ent.computedHatchArea = Math.max(0, netArea);
          db.modified = true;
        }
        return NIL;
      }
      default:
        throw new UnsupportedError(`VLA-${m}`, `${getEntityObjectName(ent)}.${m}`);
    }
  }

  throw new UnsupportedError(`VLA-${m}`, `${obj.kind}.${m}`);
}

function extractFlatNums(arg) {
  let a = arg;
  if (a && a.tag === 'VARIANT') a = a.value;
  if (a && a.tag === 'SAFEARRAY') return a.data.map(x => (x && isNum(x)) ? x.value : Number(x));
  if (a && a.tag === 'CONS') return listToArray(a).map(x => numVal(x));
  return [];
}

function extractMatrix4Arg(arg) {
  let a = arg;
  if (a && a.tag === 'VARIANT') a = a.value;
  if (a && a.tag === 'SAFEARRAY') {
    const d = a.data.map(x => (x && isNum(x)) ? x.value : Number(x));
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
  const effSpace = (targetBlkDef && targetBlkDef.isLayout && targetBlkDef.layoutName)
    ? targetBlkDef.layoutName
    : (space || 'Model');
  const rec = db.addEntity(pairs, { space: effSpace, inBlockDef: inBlk });
  if (inBlk) targetBlkDef.entities.push(rec);
  return makeVlaObject('ENTITY', rec.id, { docRef });
}

function tryAddEntityOnContainer(session, db, space, targetBlkDef, m, args, docRef) {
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
      const inBlk = !!targetBlkDef && !targetBlkDef.isLayout;
      const pl = db.addEntity([[0, 'POLYLINE'], [8, lay], [66, 1], [70, 0]], { space: space || 'Model', inBlockDef: inBlk });
      pl.subentities = [];
      for (let i = 0; i + 2 < flat.length; i += 3) {
        const v = db.addEntity([[0, 'VERTEX'], [8, lay], [10, [flat[i], flat[i + 1], flat[i + 2]]], [70, 0]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
        pl.subentities.push(v.id);
      }
      const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
      pl.subentities.push(sq.id);
      if (inBlk) targetBlkDef.entities.push(pl);
      return makeVlaObject('ENTITY', pl.id, { docRef });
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
      const stTan = args[1] && !isNil(args[1]) ? extractPtArg(args[1]) : [0, 0, 0];
      const enTan = args[2] && !isNil(args[2]) ? extractPtArg(args[2]) : [0, 0, 0];
      const ptCount = Math.floor(flat.length / 3);
      const pairs = [[0, 'SPLINE'], [8, lay], [70, 8], [71, 3], [73, ptCount], [74, ptCount], [12, stTan], [13, enTan]];
      for (let i = 0; i + 2 < flat.length; i += 3) pairs.push([10, [flat[i], flat[i + 1], flat[i + 2]]]);
      for (let i = 0; i + 2 < flat.length; i += 3) pairs.push([11, [flat[i], flat[i + 1], flat[i + 2]]]);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDTEXT': {
      const txt = comStrVal(args[0]), p = extractPtArg(args[1]), h = numVal(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'TEXT'], [8, lay], [10, p], [40, h], [1, txt], [50, 0.0]], docRef);
    }
    case 'ADDSOLID': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]), p3 = extractPtArg(args[2]);
      const p4 = args[3] ? extractPtArg(args[3]) : p3;
      return addEntToContainer(db, space, targetBlkDef, [[0, 'SOLID'], [8, lay], [10, p1], [11, p2], [12, p3], [13, p4]], docRef);
    }
    case 'ADDTRACE': {
      const flat = extractFlatNums(args[0]);
      const p1 = [flat[0] || 0, flat[1] || 0, flat[2] || 0];
      const p2 = [flat[3] || 0, flat[4] || 0, flat[5] || 0];
      const p3 = [flat[6] || 0, flat[7] || 0, flat[8] || 0];
      const p4 = flat.length >= 12 ? [flat[9], flat[10], flat[11]] : p3;
      return addEntToContainer(db, space, targetBlkDef, [[0, 'TRACE'], [8, lay], [10, p1], [11, p2], [12, p3], [13, p4]], docRef);
    }
    case 'ADDMTEXT': {
      const p = extractPtArg(args[0]), w = numVal(args[1]), txt = comStrVal(args[2]);
      const pairs = [[0, 'MTEXT'], [8, lay], [10, p], [40, db.getSysvar('TEXTSIZE') || 2.5], [41, w]];
      writeMTextString(pairs, txt);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDMINSERTBLOCK': {
      const insPt = extractPtArg(args[0]), bname = strVal(args[1]);
      const xs = args[2] ? numVal(args[2]) : 1.0, ys = args[3] ? numVal(args[3]) : 1.0, zs = args[4] ? numVal(args[4]) : 1.0;
      const rot = args[5] ? numVal(args[5]) : 0.0;
      const numRows = args[6] ? Math.max(1, Math.trunc(numVal(args[6]))) : 1;
      const numCols = args[7] ? Math.max(1, Math.trunc(numVal(args[7]))) : 1;
      const rowSp = args[8] ? numVal(args[8]) : 0.0;
      const colSp = args[9] ? numVal(args[9]) : 0.0;
      const blk = db.tables.BLOCK.get(bname.toUpperCase());
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'INSERT'], [8, lay], [2, blk ? blk.name : bname],
        [10, insPt], [41, xs], [42, ys], [43, zs], [50, rot],
        [70, numCols], [71, numRows], [44, colSp], [45, rowSp]
      ], docRef);
    }
    case 'ADDMLEADER': {
      const flat = extractFlatNums(args[0]);
      const verts = [];
      for (let i = 0; i + 2 < flat.length; i += 3) verts.push([flat[i], flat[i + 1], flat[i + 2]]);
      if (verts.length === 0) verts.push([0, 0, 0]);
      if (verts.length === 1) verts.push([verts[0][0] + 5, verts[0][1] + 5, verts[0][2]]);
      const p0 = verts[0];
      const p1 = verts[verts.length - 1];
      const obj = addEntToContainer(db, space, targetBlkDef, [[0, 'MULTILEADER'], [8, lay], [10, [...p0]], [12, [...p1]], [304, '']], docRef);
      const ent = db.getEntityById(obj.ref);
      ent.mlProps = { leaderLines: [{ index: 0, leaderIndex: 0, vertices: verts }], doglegDirection: [1, 0, 0] };
      if (args[1]?.tag === 'SYM') session.evaluator.setSymbol(args[1].name, makeInt(0));
      return obj;
    }
    case 'ADDDIMALIGNED': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]), loc = extractPtArg(args[2]);
      return addEntToContainer(db, space, targetBlkDef, [[0, 'DIMENSION'], [8, lay], [10, loc], [11, loc], [13, p1], [14, p2], [42, dist3(p1, p2)], [70, 33]], docRef);
    }
    case 'ADDDIMROTATED': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]), loc = extractPtArg(args[2]);
      const rot = args[3] !== undefined ? numVal(args[3]) : 0.0;
      const meas = Math.abs((p2[0] - p1[0]) * Math.cos(rot) + (p2[1] - p1[1]) * Math.sin(rot));
      return addEntToContainer(db, space, targetBlkDef, [[0, 'DIMENSION'], [8, lay], [10, loc], [11, loc], [13, p1], [14, p2], [50, rot], [42, meas], [70, 32]], docRef);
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
      const patType = Math.trunc(numVal(args[0])), patName = strVal(args[1]);
      const assoc = args[2] ? (isVlaTrue(args[2]) ? 1 : 0) : 1;
      const obj = addEntToContainer(db, space, targetBlkDef, [[0, 'HATCH'], [8, lay], [2, patName], [70, patName.toUpperCase() === 'SOLID' ? 1 : 0], [71, assoc], [76, patType]], docRef);
      db.getEntityById(obj.ref).hatchLoops = [];
      return obj;
    }
    case 'ADD3DPOLY': {
      const flat = extractFlatNums(args[0]);
      const inBlk = !!targetBlkDef && !targetBlkDef.isLayout;
      const pl = db.addEntity([[0, 'POLYLINE'], [8, lay], [66, 1], [70, 8]], { space: space || 'Model', inBlockDef: inBlk });
      pl.subentities = [];
      for (let i = 0; i + 2 < flat.length; i += 3) {
        const v = db.addEntity([[0, 'VERTEX'], [8, lay], [10, [flat[i], flat[i + 1], flat[i + 2]]], [70, 32]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
        pl.subentities.push(v.id);
      }
      const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
      pl.subentities.push(sq.id);
      if (inBlk) targetBlkDef.entities.push(pl);
      return makeVlaObject('ENTITY', pl.id, { docRef });
    }
    case 'ADDMLINE': {
      const flat = extractFlatNums(args[0]);
      const nVerts = Math.floor(flat.length / 3);
      const pairs = [[0, 'MLINE'], [8, lay], [2, 'Standard'], [40, 1.0], [70, 0], [71, 1], [72, nVerts], [73, 2]];
      for (let i = 0; i + 2 < flat.length; i += 3) {
        pairs.push([11, [flat[i], flat[i + 1], flat[i + 2]]]);
      }
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADD3DMESH': {
      const mCnt = Math.max(2, Math.trunc(numVal(args[0])));
      const nCnt = Math.max(2, Math.trunc(numVal(args[1])));
      const flat = extractFlatNums(args[2]);
      const inBlk = !!targetBlkDef && !targetBlkDef.isLayout;
      const effSpace = (targetBlkDef && targetBlkDef.isLayout && targetBlkDef.layoutName) ? targetBlkDef.layoutName : (space || 'Model');
      const pl = db.addEntity([[0, 'POLYLINE'], [8, lay], [66, 1], [70, 16], [71, mCnt], [72, nCnt]], { space: effSpace, inBlockDef: inBlk });
      pl.subentities = [];
      for (let i = 0; i + 2 < flat.length; i += 3) {
        const v = db.addEntity([[0, 'VERTEX'], [8, lay], [10, [flat[i], flat[i + 1], flat[i + 2]]], [70, 64]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
        pl.subentities.push(v.id);
      }
      const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: pl.id, space: pl.space, inBlockDef: inBlk });
      pl.subentities.push(sq.id);
      if (inBlk) targetBlkDef.entities.push(pl);
      return makeVlaObject('ENTITY', pl.id, { docRef });
    }
    case 'ADDATTRIBUTE': {
      // (vla-AddAttribute container height mode prompt insPt tag value)
      const h = numVal(args[0]), mode = Math.trunc(numVal(args[1])), prompt = strVal(args[2]);
      const pt = extractPtArg(args[3]), tag = strVal(args[4]), val = args[5] ? strVal(args[5]) : '';
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'ATTDEF'], [8, lay], [10, pt], [11, pt], [40, h], [1, val], [2, tag], [3, prompt], [70, mode]
      ], docRef);
    }
    case 'ADDLEADER': {
      const flat = extractFlatNums(args[0]);
      const pairs = [[0, 'LEADER'], [8, lay], [71, 1], [72, 0]];
      for (let i = 0; i + 2 < flat.length; i += 3) pairs.push([10, [flat[i], flat[i + 1], flat[i + 2]]]);
      return addEntToContainer(db, space, targetBlkDef, pairs, docRef);
    }
    case 'ADDDIMRADIAL':
    case 'ADDDIMDIAMETRIC': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]);
      const ldrLen = args[2] ? numVal(args[2]) : 0.0;
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'DIMENSION'], [8, lay], [10, p1], [15, p2], [40, ldrLen], [42, dist3(p1, p2)], [70, m === 'ADDDIMRADIAL' ? 36 : 35], [1, '']
      ], docRef);
    }
    case 'ADDDIMRADIALLARGE': {
      const center = extractPtArg(args[0]), chordPt = extractPtArg(args[1]);
      const overrideCtr = args[2] ? extractPtArg(args[2]) : center;
      const jogPt = args[3] ? extractPtArg(args[3]) : chordPt;
      const jogAng = args[4] ? numVal(args[4]) : Math.PI / 4;
      const vlaDim = addEntToContainer(db, space, targetBlkDef, [
        [0, 'DIMENSION'], [8, lay], [10, center], [15, chordPt], [13, overrideCtr], [14, jogPt],
        [40, jogAng], [42, dist3(center, chordPt)], [70, 36], [1, '']
      ], docRef);
      const entRef = db.getEntityById(vlaDim.ref);
      if (entRef) entRef.dimSubType = 'RADIAL_LARGE';
      return vlaDim;
    }
    case 'ADDDIMANGULAR':
    case 'ADDDIM3POINTANGULAR': {
      const vtx = extractPtArg(args[0]), p1 = extractPtArg(args[1]), p2 = extractPtArg(args[2]);
      const loc = args[3] ? extractPtArg(args[3]) : p1;
      const a1 = Math.atan2(p1[1] - vtx[1], p1[0] - vtx[0]);
      const a2 = Math.atan2(p2[1] - vtx[1], p2[0] - vtx[0]);
      let ang = normAngle(a2 - a1);
      if (ang > Math.PI) ang = TWO_PI - ang;
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'DIMENSION'], [8, lay], [10, loc], [13, p1], [14, p2], [15, vtx], [42, ang], [70, 37], [1, '']
      ], docRef);
    }
    case 'ADDDIMORDINATE': {
      const defPt = extractPtArg(args[0]), ldrEnd = extractPtArg(args[1]);
      const useX = args[2] ? isVlaTrue(args[2]) : true;
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'DIMENSION'], [8, lay], [13, defPt], [14, ldrEnd], [42, useX ? defPt[0] : defPt[1]], [70, useX ? 102 : 38], [1, '']
      ], docRef);
    }
    case 'ADDDIMARC': {
      const ctr = extractPtArg(args[0]), p1 = extractPtArg(args[1]), p2 = extractPtArg(args[2]), arcPt = extractPtArg(args[3]);
      const r = Math.hypot(p1[0] - ctr[0], p1[1] - ctr[1]);
      const a1 = normAngle(Math.atan2(p1[1] - ctr[1], p1[0] - ctr[0]));
      const a2 = normAngle(Math.atan2(p2[1] - ctr[1], p2[0] - ctr[0]));
      const ap = normAngle(Math.atan2(arcPt[1] - ctr[1], arcPt[0] - ctr[0]));
      const ccw12 = normAngle(a2 - a1);
      const ccw1p = normAngle(ap - a1);
      const sweep = ccw1p <= ccw12 ? ccw12 : ((Math.PI * 2) - ccw12);
      const arcLen = r * sweep;
      return addEntToContainer(db, space, targetBlkDef, [
        [0, 'ARC_DIMENSION'], [8, lay], [10, arcPt], [13, p1], [14, p2], [15, ctr], [42, arcLen], [70, 32], [1, '']
      ], docRef);
    }
    case 'ADD3DFACE': {
      const p1 = extractPtArg(args[0]), p2 = extractPtArg(args[1]), p3 = extractPtArg(args[2]);
      const p4 = args[3] ? extractPtArg(args[3]) : p3;
      return addEntToContainer(db, space, targetBlkDef, [[0, '3DFACE'], [8, lay], [10, p1], [11, p2], [12, p3], [13, p4]], docRef);
    }
    case 'ADDREGION': {
      let arrArg = args[0];
      if (arrArg && arrArg.tag === 'VARIANT') arrArg = arrArg.value;
      const objs = arrArg?.tag === 'SAFEARRAY' ? arrArg.data : (arrArg?.tag === 'CONS' ? listToArray(arrArg) : (arrArg ? [arrArg] : []));
      const created = [];
      let totalArea = 0, totalPerim = 0;
      let wxSum = 0, wySum = 0, wSum = 0;
      let totIx = 0, totIy = 0, totIxy = 0;
      const polyInertia = (pts) => {
        if (pts.length < 3) return null;
        let a2 = 0, ix = 0, iy = 0, ixy = 0;
        for (let i = 0; i < pts.length; i++) {
          const [x0, y0] = pts[i];
          const [x1, y1] = pts[(i + 1) % pts.length];
          const cr = x0 * y1 - x1 * y0;
          a2 += cr;
          ix += cr * (y0 * y0 + y0 * y1 + y1 * y1);
          iy += cr * (x0 * x0 + x0 * x1 + x1 * x1);
          ixy += cr * (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0);
        }
        const sgn = a2 >= 0 ? 1 : -1;
        return { ix: (sgn * ix) / 12, iy: (sgn * iy) / 12, ixy: (sgn * ixy) / 24 };
      };
      const openLineSegs = [];
      const regionRings = [];
      for (const o of objs) {
        if (!o || o.tag !== 'VLA-OBJECT' || o.kind !== 'ENTITY') continue;
        const srcEnt = db.getEntityById(o.ref);
        if (!srcEnt || srcEnt.deleted) continue;
        const st = getDxfValue(srcEnt.dxf, 0);
        if (st === 'LINE') {
          const p0 = getDxfValue(srcEnt.dxf, 10) || [0, 0, 0];
          const p1 = getDxfValue(srcEnt.dxf, 11) || [0, 0, 0];
          openLineSegs.push([[p0[0], p0[1]], [p1[0], p1[1]]]);
          totalPerim += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          continue;
        }
        const polyRing = entityToPolygonRing(srcEnt, db);
        if (polyRing && polyRing.length >= 3) regionRings.push({ pts: polyRing, sign: 1 });
        const a = Math.abs(curveArea(srcEnt, db) || 0);
        totalArea += a;
        const ep = curveEndParam(srcEnt, db);
        if (ep !== null) totalPerim += curveDistAtParam(srcEnt, ep, db) || 0;
        const c = curveAreaCentroid(srcEnt, db);
        const w = a > 1e-12 ? a : 1.0;
        wxSum += c[0] * w;
        wySum += c[1] * w;
        wSum += w;
        if (st === 'CIRCLE') {
          const r = Number(getDxfValue(srcEnt.dxf, 40) || 0);
          const i0 = (Math.PI * Math.pow(r, 4)) / 4;
          totIx += i0 + a * c[1] * c[1];
          totIy += i0 + a * c[0] * c[0];
          totIxy += a * c[0] * c[1];
        } else if (st === 'LWPOLYLINE') {
          const { verts } = extractLwPolyVerts(srcEnt.dxf);
          const hasBulge = verts.some(v => Math.abs(v.bulge || 0) > 1e-9);
          let pts;
          if (!hasBulge) {
            pts = verts.map(v => [v.x, v.y]);
          } else {
            pts = [];
            const N = 64;
            for (let k = 0; k < N; k++) {
              const p = curvePointAtParam(srcEnt, (k / N) * (ep || verts.length), db);
              if (p) pts.push([p[0], p[1]]);
            }
          }
          const pi = polyInertia(pts);
          if (pi) { totIx += pi.ix; totIy += pi.iy; totIxy += pi.ixy; }
        } else if (ep !== null && a > 1e-12) {
          const pts = [];
          const N = 64;
          for (let k = 0; k < N; k++) {
            const p = curvePointAtParam(srcEnt, (k / N) * ep, db);
            if (p) pts.push([p[0], p[1]]);
          }
          const pi = polyInertia(pts);
          if (pi) { totIx += pi.ix; totIy += pi.iy; totIxy += pi.ixy; }
        }
      }
      // Chain connected open LINE segments into closed polygon loops for exact Area, Centroid, and Inertia
      if (openLineSegs.length >= 3) {
        const used = new Array(openLineSegs.length).fill(false);
        for (let startIdx = 0; startIdx < openLineSegs.length; startIdx++) {
          if (used[startIdx]) continue;
          used[startIdx] = true;
          const ring = [openLineSegs[startIdx][0], openLineSegs[startIdx][1]];
          for (let step = 1; step < openLineSegs.length; step++) {
            const tail = ring[ring.length - 1];
            let found = -1, flip = false;
            for (let j = 0; j < openLineSegs.length; j++) {
              if (used[j]) continue;
              if (Math.hypot(openLineSegs[j][0][0] - tail[0], openLineSegs[j][0][1] - tail[1]) < 1e-4) { found = j; flip = false; break; }
              if (Math.hypot(openLineSegs[j][1][0] - tail[0], openLineSegs[j][1][1] - tail[1]) < 1e-4) { found = j; flip = true; break; }
            }
            if (found < 0) break;
            used[found] = true;
            const nxt = flip ? openLineSegs[found][0] : openLineSegs[found][1];
            if (Math.hypot(nxt[0] - ring[0][0], nxt[1] - ring[0][1]) > 1e-4) ring.push(nxt);
          }
          if (ring.length >= 3) {
            let a2 = 0, cx6 = 0, cy6 = 0;
            for (let k = 0; k < ring.length; k++) {
              const [x0, y0] = ring[k], [x1, y1] = ring[(k + 1) % ring.length];
              const cr = x0 * y1 - x1 * y0;
              a2 += cr;
              cx6 += (x0 + x1) * cr;
              cy6 += (y0 + y1) * cr;
            }
            const aLoop = Math.abs(a2) / 2;
            if (aLoop > 1e-12) {
              const cx = cx6 / (3 * a2), cy = cy6 / (3 * a2);
              totalArea += aLoop;
              wxSum += cx * aLoop;
              wySum += cy * aLoop;
              wSum += aLoop;
              const pi = polyInertia(ring);
              if (pi) { totIx += pi.ix; totIy += pi.iy; totIxy += pi.ixy; }
              regionRings.push({ pts: ring.map(p => [p[0], p[1]]), sign: 1 });
            }
          }
        }
      }
      const centroid = wSum > 0 ? [wxSum / wSum, wySum / wSum] : [0, 0];
      const ixc = Math.max(0, totIx - totalArea * centroid[1] * centroid[1]);
      const iyc = Math.max(0, totIy - totalArea * centroid[0] * centroid[0]);
      const ixyc = totIxy - totalArea * centroid[0] * centroid[1];
      const avg = (ixc + iyc) / 2;
      const diff = (ixc - iyc) / 2;
      const rad = Math.hypot(diff, ixyc);
      const I1 = Math.max(0, avg + rad);
      const I2 = Math.max(0, avg - rad);
      const theta = Math.abs(ixyc) < 1e-12 && Math.abs(diff) < 1e-12 ? 0 : 0.5 * Math.atan2(-2 * ixyc, ixc - iyc);
      const ux = Math.cos(theta), uy = Math.sin(theta);
      const radiiOfGyration = totalArea > 1e-12 ? [Math.sqrt(Math.max(0, totIx / totalArea)), Math.sqrt(Math.max(0, totIy / totalArea))] : [0, 0];
      const regObj = addEntToContainer(db, space, targetBlkDef, [[0, 'REGION'], [8, lay], [10, [centroid[0], centroid[1], 0]]], docRef);
      const regRec = db.getEntityById(regObj.ref);
      regRec.regionData = {
        area: totalArea,
        perimeter: totalPerim,
        centroid,
        momentOfInertia: [totIx, totIy],
        productOfInertia: totIxy,
        principalMoments: [I1, I2],
        principalDirections: [ux, uy, -uy, ux],
        radiiOfGyration,
        rings: regionRings
      };
      created.push(regObj);
      return makeVariant(8201, makeSafearray(9, [created.length], created));
    }
    case 'ADDRASTER': {
      // (vla-AddRaster container imageFileName insertionPoint scaleFactor rotationAngle)
      const fname = strVal(args[0]);
      const insPt = extractPtArg(args[1]);
      const sc = args[2] !== undefined ? numVal(args[2]) : 1.0;
      const rot = args[3] !== undefined ? numVal(args[3]) : 0.0;
      const uVec = [Math.cos(rot) * sc, Math.sin(rot) * sc, 0];
      const vVec = [-Math.sin(rot) * sc, Math.cos(rot) * sc, 0];
      const imgObj = addEntToContainer(db, space, targetBlkDef, [
        [0, 'IMAGE'], [8, lay], [1, fname], [10, insPt], [11, uVec], [12, vVec], [13, [100.0, 100.0]],
        [50, rot], [70, 3], [280, 0], [281, 50], [282, 50], [283, 0]
      ], docRef);
      const imgRec = db.getEntityById(imgObj.ref);
      imgRec.imagePath = fname;
      imgRec.imageScale = sc;
      imgRec.imageWidth = 100.0 * sc;
      imgRec.imageHeight = 100.0 * sc;
      imgRec.imageVisibility = true;
      return imgObj;
    }
    case 'ADDTABLE': {
      // (vla-AddTable container insPt numRows numCols rowHeight colWidth)
      const insPt = extractPtArg(args[0]);
      const rows = Math.max(1, Math.trunc(numVal(args[1])));
      const cols = Math.max(1, Math.trunc(numVal(args[2])));
      const rowH = numVal(args[3]);
      const colW = numVal(args[4]);
      const obj = addEntToContainer(db, space, targetBlkDef, [[0, 'ACAD_TABLE'], [8, lay], [10, insPt], [7, 'Standard'], [91, rows], [92, cols]], docRef);
      const rec = db.getEntityById(obj.ref);
      rec.tableData = {
        rows, cols,
        defaultRowHeight: rowH,
        defaultColWidth: colW,
        rowHeights: Array.from({ length: rows }, () => rowH),
        colWidths: Array.from({ length: cols }, () => colW),
        cells: {},
        merges: [],
        styleName: 'Standard',
        horzCellMargin: 0.06,
        vertCellMargin: 0.06,
        flowDirection: 0,
        titleSuppressed: false,
        headerSuppressed: false,
        regenSuppressed: false,
        direction: [1, 0, 0]
      };
      return obj;
    }
    case 'ADDPVIEWPORT': {
      // (vla-AddPViewport paperSpace centerPt width height)
      const ctr = extractPtArg(args[0]);
      const w = numVal(args[1]);
      const h = numVal(args[2]);
      const psSpace = (space && space.toUpperCase() !== 'MODEL') ? space : (db.getSysvar('CTAB') && db.getSysvar('CTAB').toUpperCase() !== 'MODEL' ? db.getSysvar('CTAB') : 'Layout1');
      const existingVps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && e.space.toUpperCase() === psSpace.toUpperCase());
      const nextNum = existingVps.reduce((mx, e) => Math.max(mx, getDxfValue(e.dxf, 69) || 1), 1) + 1;
      return addEntToContainer(db, psSpace, targetBlkDef, [
        [0, 'VIEWPORT'], [8, lay], [67, 1], [410, psSpace],
        [10, [ctr[0], ctr[1], ctr[2] || 0]], [40, w], [41, h],
        [12, [0, 0, 0]], [16, [0, 0, 1]], [17, [0, 0, 0]], [45, h], [51, 0.0],
        [68, 1], [69, nextNum], [90, 0]
      ], docRef);
    }
    default:
      return null;
  }
}

function insertBlockHelper(session, db, space, targetBlkDef, args, docRef = 0) {
  const insPt = extractPtArg(args[0]);
  const rawName = strVal(args[1]);
  const xs = args[2] ? numVal(args[2]) : 1.0;
  const ys = args[3] ? numVal(args[3]) : 1.0;
  const zs = args[4] ? numVal(args[4]) : 1.0;
  const rot = args[5] ? numVal(args[5]) : 0.0;
  let bname = rawName;
  let blk = db.tables.BLOCK.get(bname.toUpperCase());
  // Autodesk InsertBlock Reference: Name can be a block name OR an external .dwg/.dxf drawing path
  if (!blk && session?.vfs) {
    const cand = session.vfs.exists(rawName)
      ? session.vfs.normalize(rawName)
      : (session.vfs.findFile(rawName) || (!/\.(dwg|dxf)$/i.test(rawName) ? (session.vfs.findFile(`${rawName}.dwg`) || session.vfs.findFile(`${rawName}.dxf`)) : null));
    if (cand && /\.(dwg|dxf)$/i.test(cand)) {
      bname = cand.replace(/^.*[\\/]/, '').replace(/\.(dwg|dxf)$/i, '');
      blk = db.tables.BLOCK.get(bname.toUpperCase());
      if (!blk) {
        const rawBytes = session.vfs.readBytes(cand);
        const extDb = rawBytes instanceof Uint8Array
          ? importDrawing(rawBytes, { name: cand.split(/[\\/]/).pop() })
          : importDxf(session.vfs.readFile(cand) || '', { name: cand.split(/[\\/]/).pop() });
        const importedEnts = [];
        for (const e of extDb.getTopLevelEntities()) {
          if ((e.space || 'Model').toUpperCase() !== 'MODEL') continue;
          importedEnts.push(db.addEntity(cloneDxfPairs(e.dxf), { inBlockDef: true }));
        }
        blk = db.ensureBlock(bname, { basePoint: [0, 0, 0], entities: importedEnts });
      }
    }
  }
  const attdefs = (blk && !blk.isLayout && blk.entities)
    ? blk.entities.filter(e => e && !e.deleted && getDxfValue(e.dxf, 0) === 'ATTDEF' && ((getDxfValue(e.dxf, 70) || 0) & 2) === 0)
    : [];
  const inBlk = !!targetBlkDef && !targetBlkDef.isLayout;
  const pairs = [
    [0, 'INSERT'], [8, db.getSysvar('CLAYER') || '0'], [2, blk ? blk.name : bname],
    [10, insPt], [41, xs], [42, ys], [43, zs], [50, rot], [66, attdefs.length > 0 ? 1 : 0]
  ];
  const extra = {
    space: space || 'Model',
    inBlockDef: inBlk,
    forceModelSpace: space === 'Model' && !targetBlkDef
  };
  if (blk && blk.isDynamic) {
    extra.effectiveName = blk.name;
    extra.dynamicProps = buildDynamicPropsForBlock(blk);
  }
  const rec = db.addEntity(pairs, extra);
  if (attdefs.length > 0 && !inBlk) {
    rec.subentities = [];
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const bp = blk?.basePoint || [0, 0, 0];
    for (const ad of attdefs) {
      const adPt = getDxfValue(ad.dxf, 10) || [0, 0, 0];
      const lx = (adPt[0] - (bp[0] || 0)) * xs, ly = (adPt[1] - (bp[1] || 0)) * ys, lz = ((adPt[2] || 0) - (bp[2] || 0)) * zs;
      const wx = insPt[0] + lx * ca - ly * sa;
      const wy = insPt[1] + lx * sa + ly * ca;
      const wz = (insPt[2] || 0) + lz;
      const adLay = getDxfValue(ad.dxf, 8) || getDxfValue(rec.dxf, 8) || '0';
      const adTag = getDxfValue(ad.dxf, 2) || '';
      const adVal = getDxfValue(ad.dxf, 1) || '';
      const adH = (getDxfValue(ad.dxf, 40) || 2.5) * Math.abs(ys || 1);
      const adRot = (getDxfValue(ad.dxf, 50) || 0) + rot;
      const adSty = getDxfValue(ad.dxf, 7);
      const adFlags = getDxfValue(ad.dxf, 70) || 0;
      const attRec = db.addEntity([
        [0, 'ATTRIB'], [8, adLay], [2, adTag], [1, adVal], [40, adH], [50, adRot], [70, adFlags],
        ...(adSty ? [[7, adSty]] : []),
        [10, [wx, wy, wz]]
      ], { space: rec.space, parentId: rec.id });
      rec.subentities.push(attRec.id);
    }
    const seqRec = db.addEntity([[0, 'SEQEND'], [8, getDxfValue(rec.dxf, 8) || '0']], { space: rec.space, parentId: rec.id });
    rec.subentities.push(seqRec.id);
  }
  if (inBlk) targetBlkDef.entities.push(rec);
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
    // Offset each segment perpendicular to its direction (right/left normal based on sign of dist; radial for bulged arcs)
    const offSegs = [];
    for (let i = 0; i < segCount; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const bulge = a.bulge || 0;
      if (Math.abs(bulge) > 1e-9) {
        const info = bulgeArcInfo([a.x, a.y], [b.x, b.y], bulge);
        if (info.isArc && info.radius > 1e-12) {
          // Right-hand normal of CCW arc points outward (+radial); right-hand normal of CW arc points inward (-radial)
          const rNew = info.radius + (info.ccw ? dist : -dist);
          if (rNew <= 1e-9) throw new LispError('Offset radius <= 0');
          const ratio = rNew / info.radius;
          const p0 = [info.center[0] + (a.x - info.center[0]) * ratio, info.center[1] + (a.y - info.center[1]) * ratio];
          const p1 = [info.center[0] + (b.x - info.center[0]) * ratio, info.center[1] + (b.y - info.center[1]) * ratio];
          offSegs.push({ p0, p1, bulge, isArc: true });
          continue;
        }
      }
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) continue;
      // Right-hand side for positive dist in AutoCAD vla-Offset on CCW/line direction:
      const nx = (dy / len) * dist, ny = (-dx / len) * dist;
      offSegs.push({ p0: [a.x + nx, a.y + ny], p1: [b.x + nx, b.y + ny], bulge: 0, isArc: false });
    }
    if (offSegs.length === 0) return [];
    const newVerts = [];
    if (!closed) newVerts.push({ x: offSegs[0].p0[0], y: offSegs[0].p0[1], bulge: offSegs[0].bulge });
    for (let i = 0; i < offSegs.length - (closed ? 0 : 1); i++) {
      const s1 = offSegs[i], s2 = offSegs[(i + 1) % offSegs.length];
      let pt;
      if (s1.isArc || s2.isArc) {
        pt = s1.isArc ? s1.p1 : s2.p0;
      } else {
        const d1x = s1.p1[0] - s1.p0[0], d1y = s1.p1[1] - s1.p0[1];
        const d2x = s2.p1[0] - s2.p0[0], d2y = s2.p1[1] - s2.p0[1];
        const det = d1x * d2y - d1y * d2x;
        if (Math.abs(det) < 1e-10) {
          pt = s1.p1;
        } else {
          const t = ((s2.p0[0] - s1.p0[0]) * d2y - (s2.p0[1] - s1.p0[1]) * d2x) / det;
          pt = [s1.p0[0] + t * d1x, s1.p0[1] + t * d1y];
        }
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
  if (type === 'POLYLINE') {
    const verts = [];
    for (const sid of (ent.subentities || [])) {
      const s = db.getEntityById(sid);
      if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') {
        const p = getDxfValue(s.dxf, 10) || [0, 0, 0];
        verts.push({ x: p[0], y: p[1], z: p[2] || 0, bulge: getDxfValue(s.dxf, 42) || 0 });
      }
    }
    if (verts.length < 2) return [];
    const closed = ((getDxfValue(ent.dxf, 70) || 0) & 1) === 1;
    const lay = getDxfValue(ent.dxf, 8) || '0';
    const tmpPairs = [[0, 'LWPOLYLINE'], [8, lay], [70, closed ? 1 : 0], [90, verts.length]];
    for (const v of verts) {
      tmpPairs.push([10, [v.x, v.y]]);
      if (Math.abs(v.bulge) > 1e-9) tmpPairs.push([42, v.bulge]);
    }
    const tmp = { dxf: tmpPairs, space: ent.space };
    return offsetEntity(db, tmp, dist);
  }
  if (type === 'ELLIPSE') {
    const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    const ratio = getDxfValue(ent.dxf, 40) || 0.5;
    const a = Math.hypot(maj[0], maj[1], maj[2] || 0);
    const b = a * ratio;
    const newA = a + dist, newB = b + dist;
    if (newA <= 1e-9 || newB <= 1e-9) throw new LispError('Offset ellipse radius <= 0');
    const scale = a > 1e-12 ? newA / a : 1;
    const pairs = cloneDxfPairs(ent.dxf);
    setDxfPair(pairs, 11, [maj[0] * scale, maj[1] * scale, (maj[2] || 0) * scale]);
    setDxfPair(pairs, 40, newB / newA);
    return [db.addEntity(pairs, { space: ent.space })];
  }
  if (type === 'XLINE' || type === 'RAY') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const dir = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    const len = Math.hypot(dir[0], dir[1]);
    if (len < 1e-12) return [];
    const nx = (-dir[1] / len) * dist, ny = (dir[0] / len) * dist;
    const pairs = cloneDxfPairs(ent.dxf);
    setDxfPair(pairs, 10, [p0[0] + nx, p0[1] + ny, p0[2] || 0]);
    return [db.addEntity(pairs, { space: ent.space })];
  }
  if (type === 'SPLINE') {
    const pts = ent.dxf.filter(([c]) => c === 10).map(([, p]) => p);
    if (pts.length < 2) return [];
    const dx = pts[pts.length - 1][0] - pts[0][0], dy = pts[pts.length - 1][1] - pts[0][1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * dist, ny = (dx / len) * dist;
    const pairs = ent.dxf.map(([c, v]) => c === 10 ? [10, [v[0] + nx, v[1] + ny, v[2] || 0]] : [c, Array.isArray(v) ? [...v] : v]);
    return [db.addEntity(pairs, { space: ent.space })];
  }
  throw new LispError(`Automation Error. Offset not supported on ${type}`);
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
    let verts, closed, elevation;
    if (type === 'POLYLINE' && Array.isArray(ent.subentities) && ent.subentities.length > 0) {
      closed = ((getDxfValue(ent.dxf, 70) || 0) & 1) !== 0;
      elevation = (getDxfValue(ent.dxf, 10) || [0, 0, 0])[2] || 0;
      verts = [];
      for (const sid of ent.subentities) {
        const sub = db.getEntityById(sid);
        if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'VERTEX') continue;
        const vp = getDxfValue(sub.dxf, 10) || [0, 0, 0];
        verts.push({ x: vp[0], y: vp[1], z: vp[2] || elevation, bulge: getDxfValue(sub.dxf, 42) || 0 });
      }
    } else {
      ({ verts, closed, elevation } = extractLwPolyVerts(ent.dxf));
    }
    const n = verts.length;
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const info = bulgeArcInfo([a.x, a.y, a.z ?? elevation], [b.x, b.y, b.z ?? elevation], a.bulge || 0);
      const base = [[8, layer]];
      if (color !== undefined) base.push([62, color]);
      if (ltype !== undefined) base.push([6, ltype]);
      if (info.isArc) {
        let sa = info.startAngle, ea = info.endAngle;
        if (!info.ccw) { const tmp = sa; sa = ea; ea = tmp; }
        created.push(db.addEntity([[0, 'ARC'], ...base, [10, info.center], [40, info.radius], [50, sa], [51, ea]], { space: ent.space }));
      } else {
        created.push(db.addEntity([[0, 'LINE'], ...base, [10, [a.x, a.y, a.z ?? elevation]], [11, [b.x, b.y, b.z ?? elevation]]], { space: ent.space }));
      }
    }
    return created;
  }

  if (type === 'INSERT') {
    const bname = getDxfValue(ent.dxf, 2) || '';
    const blk = db.tables.BLOCK.get(bname.toUpperCase());
    if (!blk || blk.explodable === false) return [];
    const ins = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const sx = getDxfValue(ent.dxf, 41) ?? 1;
    const sy = getDxfValue(ent.dxf, 42) ?? 1;
    const rot = getDxfValue(ent.dxf, 50) ?? 0;
    const cols = Math.max(1, Math.trunc(getDxfValue(ent.dxf, 70) || 1));
    const rows = Math.max(1, Math.trunc(getDxfValue(ent.dxf, 71) || 1));
    const colSp = Number(getDxfValue(ent.dxf, 44) || 0);
    const rowSp = Number(getDxfValue(ent.dxf, 45) || 0);
    const reflected = (sx * sy) < 0;
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const srcEntities = (blk.isDynamic && ent.dynamicProps?.length)
      ? (evaluateDynamicBlockLocal(blk, ent.dynamicProps).entities || blk.entities)
      : blk.entities;
    const xfDirAngle = (a) => {
      const vx = Math.cos(a) * sx, vy = Math.sin(a) * sy;
      return normAngle(Math.atan2(vx * sa + vy * ca, vx * ca - vy * sa));
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lxOff = c * colSp, lyOff = r * rowSp;
        const cellIns = [ins[0] + lxOff * ca - lyOff * sa, ins[1] + lxOff * sa + lyOff * ca, ins[2] || 0];
        const xf = (p) => {
          const x = (p[0] - (blk.basePoint?.[0] || 0)) * sx;
          const y = (p[1] - (blk.basePoint?.[1] || 0)) * sy;
          return [cellIns[0] + x * ca - y * sa, cellIns[1] + x * sa + y * ca, (cellIns[2] || 0) + (p[2] || 0)];
        };
        for (const be of srcEntities) {
          if (be.deleted || be.isBlockParamEntity) continue;
          const bt = getDxfValue(be.dxf, 0);
          if (bt === 'ATTDEF') continue;
          // Non-uniformly scaled CIRCLE inside INSERT explodes to an ELLIPSE in AutoCAD!
          if (bt === 'CIRCLE' && Math.abs(Math.abs(sx) - Math.abs(sy)) > 1e-6) {
            const bc = getDxfValue(be.dxf, 10) || [0, 0, 0];
            const br = getDxfValue(be.dxf, 40) || 1;
            const wc = xf(bc);
            const ax = Math.abs(sx) * br, ay = Math.abs(sy) * br;
            let majVec, ratio;
            if (ax >= ay) {
              majVec = [ax * ca, ax * sa, 0];
              ratio = ay / ax;
            } else {
              majVec = [-ay * sa, ay * ca, 0];
              ratio = ax / ay;
            }
            const blyr = getDxfValue(be.dxf, 8);
            const ep = [[0, 'ELLIPSE'], [8, (!blyr || blyr === '0') ? layer : blyr], [10, wc], [11, majVec], [40, ratio], [41, 0], [42, Math.PI * 2]];
            created.push(db.addEntity(ep, { space: ent.space }));
            continue;
          }
          const pairs = cloneDxfPairs(be.dxf).filter(([c]) => c !== -1 && c !== 5);
          for (const pair of pairs) {
            if ((pair[0] === 10 || pair[0] === 11 || pair[0] === 12) && Array.isArray(pair[1])) {
              pair[1] = xf(pair[1]);
            } else if (pair[0] === 40 && (bt === 'CIRCLE' || bt === 'ARC' || bt === 'TEXT' || bt === 'MTEXT')) {
              pair[1] = pair[1] * Math.abs(sx);
            } else if (pair[0] === 41 && bt === 'INSERT') {
              pair[1] = (pair[1] ?? 1) * sx;
            } else if (pair[0] === 42 && bt === 'INSERT') {
              pair[1] = (pair[1] ?? 1) * sy;
            } else if (pair[0] === 42 && bt === 'LWPOLYLINE' && reflected) {
              pair[1] = -(pair[1] || 0);
            } else if (pair[0] === 50 && (bt === 'TEXT' || bt === 'MTEXT' || bt === 'INSERT')) {
              pair[1] = (pair[1] || 0) + rot;
            }
          }
          if (bt === 'ARC') {
            const p50 = pairs.find(p => p[0] === 50);
            const p51 = pairs.find(p => p[0] === 51);
            if (p50 && p51) {
              const a0 = xfDirAngle(p50[1] || 0);
              const a1 = xfDirAngle(p51[1] || 0);
              if (reflected) { p50[1] = a1; p51[1] = a0; }
              else { p50[1] = a0; p51[1] = a1; }
            }
          }
          // Layer 0 inside block inherits insert layer
          const blyr = getDxfValue(pairs, 8);
          if (!blyr || blyr === '0') setDxfPair(pairs, 8, layer);
          created.push(db.addEntity(pairs, { space: ent.space }));
        }
      }
    }
    return created;
  }

  if (type === 'MTEXT') {
    // Concatenate DXF 3 chunks + DXF 1, split on \P into standalone TEXT lines
    let raw = '';
    for (const [c, v] of ent.dxf) if (c === 3 && typeof v === 'string') raw += v;
    raw += String(getDxfValue(ent.dxf, 1) || '');
    const stripMtextFmt = (s) => s
      .replace(/\\~/g, ' ')
      .replace(/\\[LlOoKk]/g, '')
      .replace(/\\[fFCcHhWwQqTtAa][^;]*;/g, '')
      .replace(/[{}]/g, '')
      .replace(/\\\\/g, '\\');
    const lines = raw.split(/\\P|\r?\n/).map(stripMtextFmt);
    const ins = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const h = getDxfValue(ent.dxf, 40) || 2.5;
    const style = getDxfValue(ent.dxf, 7) || 'Standard';
    const dir = getDxfValue(ent.dxf, 11);
    const rot = (Array.isArray(dir) && Math.hypot(dir[0], dir[1]) > 1e-12)
      ? Math.atan2(dir[1], dir[0])
      : (getDxfValue(ent.dxf, 50) || 0);
    const lsf = getDxfValue(ent.dxf, 44) || 1.0;
    const step = h * (5 / 3) * lsf;
    // Perpendicular down-direction for rotated MTEXT lines: (sin(rot), -cos(rot))
    const dx = Math.sin(rot) * step, dy = -Math.cos(rot) * step;
    for (let i = 0; i < lines.length; i++) {
      const pt = [ins[0] + dx * i, ins[1] + dy * i, ins[2] || 0];
      const tp = [[0, 'TEXT'], [8, layer], [10, pt], [40, h], [1, lines[i]], [50, rot], [7, style]];
      if (color !== undefined) tp.push([62, color]);
      if (ltype !== undefined) tp.push([6, ltype]);
      created.push(db.addEntity(tp, { space: ent.space }));
    }
    return created;
  }

  if (type === 'DIMENSION') {
    const p10 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p11 = getDxfValue(ent.dxf, 11);
    const p13 = getDxfValue(ent.dxf, 13);
    const p14 = getDxfValue(ent.dxf, 14);
    const p15 = getDxfValue(ent.dxf, 15);
    const dtype = (getDxfValue(ent.dxf, 70) || 0) & 31;
    const base = [[8, layer]];
    if (color !== undefined) base.push([62, color]);
    if (ltype !== undefined) base.push([6, ltype]);
    const meas = getDxfValue(ent.dxf, 42) ?? (p13 && p14 ? Math.hypot(p14[0] - p13[0], p14[1] - p13[1]) : 0);
    const rawTxt = getDxfValue(ent.dxf, 1) || '';
    const dimTxt = rawTxt ? rawTxt.replace(/<>/g, meas.toFixed(4).replace(/\.?0+$/, '')) : meas.toFixed(4).replace(/\.?0+$/, '');
    let labelPt = p11 || p10;
    if ((dtype === 0 || dtype === 1) && Array.isArray(p13) && Array.isArray(p14)) {
      let ux, uy;
      if (dtype === 1) {
        const len = Math.hypot(p14[0] - p13[0], p14[1] - p13[1]) || 1;
        ux = (p14[0] - p13[0]) / len; uy = (p14[1] - p13[1]) / len;
      } else {
        const ang = (getDxfValue(ent.dxf, 50) || 0) * Math.PI / 180;
        ux = Math.cos(ang); uy = Math.sin(ang);
      }
      // Project p13 and p14 onto the dimension line passing through p10 with direction (ux, uy)
      const t1 = (p13[0] - p10[0]) * ux + (p13[1] - p10[1]) * uy;
      const t2 = (p14[0] - p10[0]) * ux + (p14[1] - p10[1]) * uy;
      const d1 = [p10[0] + ux * t1, p10[1] + uy * t1, p10[2] || 0];
      const d2 = [p10[0] + ux * t2, p10[1] + uy * t2, p10[2] || 0];
      created.push(db.addEntity([[0, 'LINE'], ...base, [10, d1], [11, d2]], { space: ent.space }));
      if (Math.hypot(d1[0] - p13[0], d1[1] - p13[1]) > 1e-6) {
        created.push(db.addEntity([[0, 'LINE'], ...base, [10, p13], [11, d1]], { space: ent.space }));
      }
      if (Math.hypot(d2[0] - p14[0], d2[1] - p14[1]) > 1e-6) {
        created.push(db.addEntity([[0, 'LINE'], ...base, [10, p14], [11, d2]], { space: ent.space }));
      }
      if (!p11) labelPt = [(d1[0] + d2[0]) / 2, (d1[1] + d2[1]) / 2, p10[2] || 0];
    } else if ((dtype === 3 || dtype === 4) && Array.isArray(p15)) {
      created.push(db.addEntity([[0, 'LINE'], ...base, [10, p10], [11, p15]], { space: ent.space }));
      if (!p11) labelPt = [(p10[0] + p15[0]) / 2, (p10[1] + p15[1]) / 2, p10[2] || 0];
    }
    const dimH = (Number(db.getSysvar('DIMTXT')) || 0.18) * (Number(db.getSysvar('DIMSCALE')) || 1.0);
    created.push(db.addEntity([[0, 'MTEXT'], ...base, [10, labelPt], [40, dimH], [1, dimTxt], [71, 5]], { space: ent.space }));
    return created;
  }

  if (type === 'REGION' && Array.isArray(ent.regionData?.rings) && ent.regionData.rings.length > 0) {
    const base = [[8, layer]];
    if (color !== undefined) base.push([62, color]);
    if (ltype !== undefined) base.push([6, ltype]);
    for (const r of ent.regionData.rings) {
      const pts = Array.isArray(r) ? r : r?.pts;
      if (!pts || pts.length < 3) continue;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-7) {
          created.push(db.addEntity([[0, 'LINE'], ...base, [10, [a[0], a[1], 0]], [11, [b[0], b[1], 0]]], { space: ent.space }));
        }
      }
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
    case 'VIEWPORTS': {
      if (!db.vports || db.vports.length === 0) {
        db.vports = [{ name: '*Active', center: db.getSysvar('VIEWCTR') || [0, 0, 0], height: db.getSysvar('VIEWSIZE') || 200.0, width: (db.getSysvar('VIEWSIZE') || 200.0) * 1.5, direction: db.getSysvar('VIEWDIR') || [0, 0, 1], target: [0, 0, 0], lowerLeft: [0, 0], upperRight: [1, 1] }];
      }
      return db.vports.map((_, idx) => makeVlaObject('ACTIVEVPORT', idx, { docRef: colObj.ref }));
    }
    case 'UCSS':
      return [...db.tables.UCS.values()].map(u => makeVlaObject('UCS', u.name, { docRef: colObj.ref }));
    case 'MENUGROUPS':
      return [...session.menuGroups.values()].map(g => makeVlaObject('MENUGROUP', g.name));
    case 'MENUBAR':
      return (session.menuBar || []).map(pm => makeVlaObject('POPUPMENU', pm));
    case 'POPUPMENUS': {
      const mg = session.menuGroups.get(String(colObj.ref).toUpperCase());
      return [...(mg?.menus?.values() || [])].map(pm => makeVlaObject('POPUPMENU', pm));
    }
    case 'POPUPMENU':
      return (colObj.ref?.items || []).map(it => makeVlaObject('POPUPMENUITEM', it));
    case 'TEXTSTYLES':
      return [...db.tables.STYLE.values()].map(st => makeVlaObject('TEXTSTYLE', st.name, { docRef: colObj.ref }));
    case 'DIMSTYLES':
      return [...db.tables.DIMSTYLE.values()].map(ds => makeVlaObject('DIMSTYLE', ds.name, { docRef: colObj.ref }));
    case 'REGAPPS':
      return [...db.tables.APPID.values()].map(ra => makeVlaObject('REGAPP', ra.name, { docRef: colObj.ref }));
    case 'MATERIALS': {
      db.materials ||= new Map([['GLOBAL', { name: 'Global', description: '' }], ['BYLAYER', { name: 'ByLayer', description: '' }], ['BYBLOCK', { name: 'ByBlock', description: '' }]]);
      return [...db.materials.values()].map(mt => makeVlaObject('MATERIAL', mt.name, { docRef: colObj.ref }));
    }
    case 'PLOTCONFIGURATIONS':
      return [...(db.plotConfigurations?.values() || [])].map(pc => makeVlaObject('PLOTCONFIGURATION', pc.name, { docRef: colObj.ref }));
    case 'TOOLBARS': {
      const mg = session.menuGroups.get(String(colObj.ref).toUpperCase());
      return [...(mg?.toolbars?.values() || [])].map(tb => makeVlaObject('TOOLBAR', tb));
    }
    case 'TOOLBAR':
      return (colObj.ref?.items || []).map(it => makeVlaObject('TOOLBARITEM', it));
    case 'DYNPROPS': {
      const ent = db.getEntityById(colObj.ref);
      if (!ent || ent.deleted) return [];
      const blk = getBlockRecordForInsert(db, ent);
      if (blk && blk.isDynamic && (!ent.dynamicProps || ent.dynamicProps.length === 0)) {
        ent.dynamicProps = buildDynamicPropsForBlock(blk);
      }
      return (ent.dynamicProps || []).map(dp => makeVlaObject('DYNPROP', dp));
    }
    case 'LINETYPES':
      return [...db.tables.LTYPE.values()].map(lt => makeVlaObject('LINETYPE', lt.name, { docRef: colObj.ref }));
    case 'DICTIONARIES':
      return [...db.dictionaries.values()].map(d => makeVlaObject('DICTIONARY', d.id, { docRef: colObj.ref }));
    case 'GROUPS': {
      const gDict = db.dictionaries.get(db.groupDictId);
      return [...(gDict?.entries.values() || [])].map(entry => makeVlaObject('GROUP', entry.enameId, { docRef: colObj.ref }));
    }
    case 'GROUP': {
      const grp = db.getEntityById(colObj.ref);
      return grp ? getGroupMemberIds(db, grp).map(id => makeVlaObject('ENTITY', id, { docRef: colObj.meta?.docRef ?? 0 })) : [];
    }
    case 'DICTIONARY': {
      const dict = db.dictionaries.get(colObj.ref);
      if (!dict) return [];
      return [...dict.entries.values()].map(entry => makeVlaObject('ENTITY', entry.enameId, { docRef: colObj.meta?.docRef ?? 0 }));
    }
    case 'HYPERLINKS': {
      const ent = db.getEntityById(colObj.ref);
      return (ent?.hyperlinks || []).map(hl => makeVlaObject('HYPERLINK', hl, { entId: ent.id, docRef: colObj.meta?.docRef ?? 0 }));
    }
    case 'ENTITY': {
      const ent = db.getEntityById(colObj.ref);
      if (ent && ent.isDict) {
        const dict = db.dictionaries.get(ent.id);
        return [...(dict?.entries.values() || [])].map(entry => makeVlaObject('ENTITY', entry.enameId, { docRef: colObj.meta?.docRef ?? 0 }));
      }
      throw new UnsupportedError('VLAX-FOR', `Iteration not implemented for ${colObj.kind}`);
    }
    case 'VBS_MATCHES':
      return colObj.ref.map(m => makeVlaObject('VBS_MATCH', m));
    case 'VBS_SUBMATCHES':
      return colObj.ref.map(s => makeStr(s ?? ''));
    case 'SCRIPT_DICT':
      return [...(colObj.ref?.map?.keys() || [])].map(k => makeStr(String(k)));
    case 'FSO_FILES': {
      const base = String(colObj.ref || 'C:\\').replace(/\\+$/, '');
      const names = session.vfs.listDirectory(base, '*', 1) || [];
      return names.map(n => makeVlaObject('FSO_FILE', session.vfs.normalize(`${base}\\${n}`)));
    }
    case 'FSO_FOLDERS': {
      const base = String(colObj.ref || 'C:\\').replace(/\\+$/, '');
      const names = session.vfs.listDirectory(base, '*', -1) || [];
      return names.map(n => makeVlaObject('FSO_FOLDER', session.vfs.normalize(`${base}\\${n}`).replace(/\\+$/, '')));
    }
    case 'SELECTIONSETS':
      return [...session.namedSelectionSets.keys()].map(name => makeVlaObject('SELECTIONSET', name, { docRef: colObj.ref }));
    case 'SELECTIONSET': {
      const ids = colObj.ref === '__PICKFIRST__'
        ? db.impliedSelection
        : colObj.ref === '__ACTIVE__'
          ? (db.impliedSelection.length ? db.impliedSelection : db.previousSelection)
          : (session.namedSelectionSets.get(colObj.ref) || []);
      return ids.filter(id => {
        const e = db.getEntityById(id);
        return e && !e.deleted;
      }).map(id => makeVlaObject('ENTITY', id, { docRef: colObj.meta?.docRef ?? 0 }));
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
  def('VLAX-PRODUCT-KEY', () => makeStr('Software\\Autodesk\\AutoCAD\\R24.3\\ACAD-7101:409'));

  def('VLAX-GET-ACAD-OBJECT', () => makeVlaObject('APPLICATION', 0));
  def('VLAX-ENAME->VLA-OBJECT', ([en]) => {
    if (!en || en.tag !== 'ENAME') throw new LispError('vlax-ename->vla-object: bad argument type');
    const rec = session.db.getEntityById(en.id);
    if (!rec) throw new LispError('vlax-ename->vla-object: invalid entity');
    const docMeta = { docRef: session.activeDocIndex || 0 };
    return wrapDbRecordAsVla(rec, docMeta);
  });
  def('VLAX-VLA-OBJECT->ENAME', ([obj]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT') throw new LispError('vlax-vla-object->ename: bad argument type');
    const docDb = resolveDoc(session, obj);
    if (obj.kind === 'ENTITY' || obj.kind === 'DICTIONARY') return makeEname(obj.ref);
    if (obj.kind === 'LAYER') {
      const l = docDb.tables.LAYER.get(String(obj.ref).toUpperCase());
      return l ? makeEname(l.id) : NIL;
    }
    if (obj.kind === 'BLOCK') {
      const b = docDb.tables.BLOCK.get(String(obj.ref).toUpperCase());
      return b ? makeEname(b.id) : NIL;
    }
    if (obj.kind === 'MODELSPACE') {
      const b = docDb.tables.BLOCK.get('*MODEL_SPACE');
      return b ? makeEname(b.id) : NIL;
    }
    if (obj.kind === 'PAPERSPACE') {
      const b = docDb.tables.BLOCK.get('*PAPER_SPACE');
      return b ? makeEname(b.id) : NIL;
    }
    if (obj.kind === 'UCS') {
    const u = db.tables.UCS.get(String(obj.ref).toUpperCase());
    if (!u) throw new LispError(`UCS not found: ${obj.ref}`);
    if (prop === 'ORIGIN') { u.org = extractPtArg(val); setDxfPair(u.dxf, 10, u.org); db.modified = true; return NIL; }
    if (prop === 'XVECTOR') { u.xdir = extractPtArg(val); setDxfPair(u.dxf, 11, u.xdir); db.modified = true; return NIL; }
    if (prop === 'YVECTOR') { u.ydir = extractPtArg(val); setDxfPair(u.dxf, 12, u.ydir); db.modified = true; return NIL; }
    if (prop === 'NAME') {
      const nn = strVal(val);
      db.tables.UCS.delete(u.name.toUpperCase());
      u.name = nn;
      setDxfPair(u.dxf, 2, nn);
      db.tables.UCS.set(nn.toUpperCase(), u);
      obj.ref = nn;
      db.modified = true;
      return NIL;
    }
    throw new UnsupportedError(`VLA-PUT-${prop}`, `UCS.${prop}`);
  }

  if (obj.kind === 'LAYOUT') {
      const lay = [...docDb.layouts.values()].find(l => l.name.toUpperCase() === String(obj.ref).toUpperCase());
      return lay ? makeEname(lay.id) : NIL;
    }
    if (obj.kind === 'TEXTSTYLE') {
      const st = docDb.tables.STYLE.get(String(obj.ref).toUpperCase());
      return st ? makeEname(st.id) : NIL;
    }
    if (obj.kind === 'LINETYPE') {
      const lt = docDb.tables.LTYPE.get(String(obj.ref).toUpperCase());
      return lt ? makeEname(lt.id) : NIL;
    }
    if (obj.kind === 'DIMSTYLE') {
      const ds = docDb.tables.DIMSTYLE.get(String(obj.ref).toUpperCase());
      return ds ? makeEname(ds.id) : NIL;
    }
    if (obj.kind === 'UCS') {
      const u = docDb.tables.UCS.get(String(obj.ref).toUpperCase());
      return u ? makeEname(u.id) : NIL;
    }
    if (obj.kind === 'VIEW') {
      const v = docDb.tables.VIEW.get(String(obj.ref).toUpperCase());
      return v ? makeEname(v.id) : NIL;
    }
    if (obj.kind === 'GROUP') {
      const g = docDb.groups?.get(String(obj.ref).toUpperCase());
      return g && g.id ? makeEname(g.id) : NIL;
    }
    if (obj.kind === 'DICTIONARIES') return makeEname(docDb.namedObjDictId);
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
    if (up === 'SCRIPTING.DICTIONARY') {
      return makeVlaObject('SCRIPT_DICT', { map: new Map(), compareMode: 0 });
    }
    if (up === 'SCRIPTLET.TYPELIB') {
      const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('').toUpperCase();
      const guid = `{${hex(8)}-${hex(4)}-4${hex(3)}-${['8','9','A','B'][Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}}\0`;
      return makeVlaObject('SCRIPTLET_TYPELIB', { guid });
    }
    if (up === 'ADODB.STREAM') {
      const sid = session.nextStreamId++;
      session.adodbStreams.set(sid, new AdodbStream());
      return makeVlaObject('ADODB_STREAM', sid);
    }
    if (up === 'WSCRIPT.SHELL') {
      return makeVlaObject('WSCRIPT_SHELL', 'SANDBOX');
    }
    if (up === 'VBSCRIPT.REGEXP') {
      return makeVlaObject('VBS_REGEXP', { pattern: '', global: false, ignoreCase: false, multiline: false });
    }
    if (up === 'HTMLFILE') {
      return makeVlaObject('HTMLFILE', 0);
    }
    if (/^OBJECTDBX\.AXDBDOCUMENT(?:\.\d+)?$/i.test(id)) {
      const dbxKey = `dbx:${session.nextDbxId++}`;
      const dbxDb = new DrawingDatabase({ name: 'ObjectDBX.dwg', prefix: session.db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\', clockMs: session.clockMs });
      session.dbxDocs.set(dbxKey, dbxDb);
      return makeVlaObject('DBX_DOC', dbxKey);
    }
    if (/^AUTOCAD\.ACADLAYERSTATEMANAGER(?:\.\d+)?$/i.test(id)) {
      const dRef = session.activeDocIndex || 0;
      return makeVlaObject('LAYERSTATEMANAGER', { docRef: dRef }, { docRef: dRef });
    }
    if (/^AUTOCAD\.ACCMCOLOR/i.test(id)) {
      return makeVlaObject('ACCMCOLOR', { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' });
    }
    if (/^AUTOCAD\.APPLICATION(\.\d+)?$/i.test(id)) {
      return makeVlaObject('APPLICATION', 0);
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
    if (up === 'SCRIPTING.DICTIONARY') return makeVlaObject('SCRIPT_DICT', { map: new Map(), compareMode: 0 });
    if (up === 'SCRIPTLET.TYPELIB') {
      const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('').toUpperCase();
      const guid = `{${hex(8)}-${hex(4)}-4${hex(3)}-${['8','9','A','B'][Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}}\0`;
      return makeVlaObject('SCRIPTLET_TYPELIB', { guid });
    }
    if (up === 'ADODB.STREAM') {
      const sid = session.nextStreamId++;
      session.adodbStreams.set(sid, new AdodbStream());
      return makeVlaObject('ADODB_STREAM', sid);
    }
    if (up === 'WSCRIPT.SHELL') return makeVlaObject('WSCRIPT_SHELL', 'SANDBOX');
    if (up === 'VBSCRIPT.REGEXP') return makeVlaObject('VBS_REGEXP', { pattern: '', global: false, ignoreCase: false, multiline: false });
    if (up === 'HTMLFILE') return makeVlaObject('HTMLFILE', 0);
    if (/^OBJECTDBX\.AXDBDOCUMENT(?:\.\d+)?$/i.test(id)) {
      const dbxKey = `dbx:${session.nextDbxId++}`;
      const dbxDb = new DrawingDatabase({ name: 'ObjectDBX.dwg', prefix: session.db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\', clockMs: session.clockMs });
      session.dbxDocs.set(dbxKey, dbxDb);
      return makeVlaObject('DBX_DOC', dbxKey);
    }
    if (/^AUTOCAD\.ACADLAYERSTATEMANAGER(?:\.\d+)?$/i.test(id)) {
      const dRef = session.activeDocIndex || 0;
      return makeVlaObject('LAYERSTATEMANAGER', { docRef: dRef }, { docRef: dRef });
    }
    if (/^AUTOCAD\.ACCMCOLOR/i.test(id)) return makeVlaObject('ACCMCOLOR', { colorMethod: 192, colorIndex: 256, red: 0, green: 0, blue: 0, colorName: '', bookName: '' });
    if (/^AUTOCAD\.APPLICATION(\.\d+)?$/i.test(id)) return makeVlaObject('APPLICATION', 0);
    throw new UnsupportedError(`COM:${id}`, `Windows COM object "${id}" is not available in the emulator`);
  });

  // Variants & Safearrays
  def('VLAX-3D-POINT', (args) => {
    let pt;
    if (args.length === 1 && args[0].tag === 'CONS') pt = pointToJs(args[0]);
    else pt = [numVal(args[0]), numVal(args[1]), args[2] ? numVal(args[2]) : 0.0];
    return makeVariant(8197, makeSafearray(5, [3], pt));
  });
  const coerceVariantVal = (val, targetType) => {
    const v = val ?? NIL;
    if (targetType === 0 || targetType === 1) return NIL;
    if (targetType === 2 || targetType === 3) {
      if (v.tag === 'INT' || v.tag === 'REAL') return makeInt(Math.trunc(v.value));
      if (v.tag === 'STR') return makeInt(parseInt(v.value, 10) || 0);
      if (v.tag === 'SYM' && (v.name === ':VLAX-TRUE' || v.name === 'T')) return makeInt(-1);
      return makeInt(0);
    }
    if (targetType === 4 || targetType === 5) {
      if (v.tag === 'INT' || v.tag === 'REAL') return makeReal(Number(v.value));
      if (v.tag === 'STR') return makeReal(parseFloat(v.value) || 0.0);
      if (v.tag === 'SYM' && (v.name === ':VLAX-TRUE' || v.name === 'T')) return makeReal(-1.0);
      return makeReal(0.0);
    }
    if (targetType === 8) {
      if (v.tag === 'STR') return v;
      if (v.tag === 'INT' || v.tag === 'REAL') return makeStr(String(v.value));
      if (isNil(v)) return makeStr('');
      if (v.tag === 'SYM') return makeStr(v.name === ':VLAX-TRUE' ? 'True' : v.name === ':VLAX-FALSE' ? 'False' : v.name);
      return makeStr(formatLisp(v));
    }
    if (targetType === 11) {
      if (v.tag === 'SYM' && v.name === ':VLAX-FALSE') return VLAX_FALSE;
      if (v.tag === 'SYM' && v.name === ':VLAX-TRUE') return VLAX_TRUE;
      if (v.tag === 'INT' || v.tag === 'REAL') return v.value !== 0 ? VLAX_TRUE : VLAX_FALSE;
      if (v.tag === 'STR') return (v.value && v.value.toLowerCase() !== 'false' && v.value !== '0') ? VLAX_TRUE : VLAX_FALSE;
      return isNil(v) ? VLAX_FALSE : VLAX_TRUE;
    }
    return v;
  };
  const inferVariantType = (v) => {
    if (!v || isNil(v)) return 0; // vlax-vbEmpty
    if (v.tag === 'SAFEARRAY') return 8192 | v.vtype;
    if (v.tag === 'INT') return 3; // vlax-vbLong
    if (v.tag === 'REAL') return 5; // vlax-vbDouble
    if (v.tag === 'STR') return 8; // vlax-vbString
    if (v.tag === 'VLA-OBJECT') return 9; // vlax-vbObject
    if (v.tag === 'SYM' && (v.name === ':VLAX-TRUE' || v.name === ':VLAX-FALSE' || v.name === 'T')) return 11; // vlax-vbBoolean
    return 5;
  };
  def('VLAX-MAKE-VARIANT', ([val, vtype]) => {
    const hasExplicit = vtype !== undefined && !isNil(vtype);
    const t = hasExplicit ? Math.trunc(numVal(vtype)) : inferVariantType(val);
    const coerced = hasExplicit ? coerceVariantVal(val, t) : (val ?? NIL);
    return makeVariant(t, coerced);
  });
  def('VLAX-VARIANT-TYPE', ([v]) => makeInt(v?.tag === 'VARIANT' ? v.vtype : 0));
  def('VLAX-VARIANT-VALUE', ([v]) => {
    if (!v) return NIL;
    if (v.tag === 'VARIANT') return v.value;
    return v;
  });
  def('VLAX-MAKE-SAFEARRAY', ([vtype, ...bounds]) => {
    const vt = numVal(vtype);
    const lbounds = [];
    const dims = bounds.map(b => {
      if (b.tag === 'CONS') {
        const lo = Math.trunc(numVal(b.car));
        const hi = Math.trunc(numVal(b.cdr));
        lbounds.push(lo);
        return Math.max(0, hi - lo + 1);
      }
      lbounds.push(0);
      return Math.max(0, Math.trunc(numVal(b)) + 1);
    });
    const total = dims.reduce((a, b) => a * b, 1);
    const sa = makeSafearray(vt, dims, new Array(total).fill(NIL));
    sa.lbounds = lbounds;
    return sa;
  });
  def('VLAX-SAFEARRAY-TYPE', ([sa]) => (sa && sa.tag === 'SAFEARRAY') ? makeInt(sa.vtype) : NIL);
  def('VLAX-SAFEARRAY-GET-DIM', ([sa]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    return makeInt(sa.dims.length);
  });
  def('VLAX-SAFEARRAY-GET-U-BOUND', ([sa, dim]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    const d = (dim ? Math.trunc(numVal(dim)) : 1) - 1;
    const lo = sa.lbounds?.[d] ?? 0;
    return makeInt(lo + (sa.dims[d] || 0) - 1);
  });
  def('VLAX-SAFEARRAY-GET-L-BOUND', ([sa, dim]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') return makeInt(0);
    const d = (dim ? Math.trunc(numVal(dim)) : 1) - 1;
    return makeInt(sa.lbounds?.[d] ?? 0);
  });
  const resolveSaIndex = (sa, idxs) => {
    const lo0 = sa.lbounds?.[0] ?? 0;
    const i0 = Math.trunc(numVal(idxs[0])) - lo0;
    if (idxs.length >= 2 && sa.dims.length >= 2) {
      const lo1 = sa.lbounds?.[1] ?? 0;
      const i1 = Math.trunc(numVal(idxs[1])) - lo1;
      return i0 * sa.dims[1] + i1;
    }
    return i0;
  };
  const wrapSaElem = (sa, x) => {
    if (x && typeof x === 'object' && x.tag) return x;
    if (typeof x === 'number') return sa.vtype === 5 ? makeReal(x) : makeInt(x);
    if (typeof x === 'string') return makeStr(x);
    return NIL;
  };
  const unwrapSaElem = (sa, val) => {
    if ((sa.vtype === 2 || sa.vtype === 3 || sa.vtype === 4 || sa.vtype === 5 || sa.vtype === 17) && isNum(val)) {
      return val.value;
    }
    if (sa.vtype === 8 && val && val.tag === 'STR') return val.value;
    return val;
  };
  def('VLAX-SAFEARRAY-GET-ELEMENT', ([sa, ...idxs]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    return wrapSaElem(sa, sa.data[resolveSaIndex(sa, idxs)]);
  });
  def('VLAX-SAFEARRAY-PUT-ELEMENT', ([sa, ...rest]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    if (rest.length < 2) throw new LispError('vlax-safearray-put-element: too few arguments');
    const val = rest[rest.length - 1];
    const idxs = rest.slice(0, -1);
    sa.data[resolveSaIndex(sa, idxs)] = unwrapSaElem(sa, val);
    return val;
  });
  def('VLAX-SAFEARRAY-FILL', ([sa, lst]) => {
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('Expected SAFEARRAY');
    const items = listToArray(lst);
    if (sa.dims.length === 2 && items.length > 0 && items[0]?.tag === 'CONS') {
      const rows = sa.dims[0], cols = sa.dims[1];
      for (let r = 0; r < Math.min(rows, items.length); r++) {
        const rowItems = listToArray(items[r]);
        for (let c = 0; c < Math.min(cols, rowItems.length); c++) {
          sa.data[r * cols + c] = unwrapSaElem(sa, rowItems[c]);
        }
      }
    } else {
      for (let i = 0; i < Math.min(items.length, sa.data.length); i++) {
        sa.data[i] = unwrapSaElem(sa, items[i]);
      }
    }
    return sa;
  });
  def('VLAX-SAFEARRAY->LIST', ([sa]) => {
    if (sa && sa.tag === 'VARIANT') sa = sa.value;
    if (!sa || sa.tag !== 'SAFEARRAY') throw new LispError('vlax-safearray->list: bad argument type');
    if (sa.data.length === 0) throw new LispError('ActiveX safearray is empty');
    if (sa.dims.length === 2) {
      const rows = sa.dims[0], cols = sa.dims[1];
      const outRows = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) row.push(wrapSaElem(sa, sa.data[r * cols + c]));
        outRows.push(arrayToList(row));
      }
      return arrayToList(outRows);
    }
    return arrayToList(sa.data.map(x => wrapSaElem(sa, x)));
  });
  // Visual LISP R14/2000 legacy compatibility aliases (documented AutoCAD / BricsCAD VLISP names)
  env.setGlobal('VARIANT-VALUE', env.get('VLAX-VARIANT-VALUE'));
  env.setGlobal('VARIANT-TYPE', env.get('VLAX-VARIANT-TYPE'));
  env.setGlobal('MAKE-VARIANT', env.get('VLAX-MAKE-VARIANT'));
  env.setGlobal('SAFEARRAY-VALUE', env.get('VLAX-SAFEARRAY->LIST'));
  env.setGlobal('SAFEARRAY-TYPE', env.get('VLAX-SAFEARRAY-TYPE'));
  env.setGlobal('MAKE-SAFEARRAY', env.get('VLAX-MAKE-SAFEARRAY'));

  // Dynamic ActiveX property / method dispatchers
  // Autodesk Visual LISP Reference: vlax-get and vlax-invoke always unwrap COM
  // VARIANT / SAFEARRAY results into plain AutoLISP lists/atoms, whereas
  // vlax-get-property / vlax-invoke-method / vla-* preserve COM Variants/Safearrays.
  const unwrapComRawValue = (v) => {
    if (!v || isNil(v)) return NIL;
    if (v.tag === 'VARIANT') {
      // Visual LISP preserves binary byte arrays (VT_ARRAY | VT_UI1 = 8209, e.g. ADODB.Stream.Read) as Variants
      if (v.vtype === 8209 || (v.value?.tag === 'SAFEARRAY' && (v.value.vtype === 17 || v.value.vt === 17))) return v;
      return unwrapComRawValue(v.value);
    }
    if (v.tag === 'SAFEARRAY') {
      if (v.vtype === 17 || v.vt === 17) return v;
      if (v.dims.length === 2) {
        const [rows, cols] = v.dims;
        const outRows = [];
        for (let r = 0; r < rows; r++) {
          const row = [];
          for (let c = 0; c < cols; c++) row.push(unwrapComRawValue(wrapSaElem(v, v.data[r * cols + c])));
          outRows.push(arrayToList(row));
        }
        return arrayToList(outRows);
      }
      if (v.data.length === 0) return NIL;
      return arrayToList(v.data.map(x => unwrapComRawValue(wrapSaElem(v, x))));
    }
    return v;
  };
  def('VLAX-GET', ([obj, prop, ...rest]) => unwrapComRawValue(vlaGetProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, true, rest)));
  def('VLAX-GET-PROPERTY', ([obj, prop, ...rest]) => vlaGetProperty(session, obj, prop.tag === 'STR' ? prop.value : prop.name, false, rest));
  def('VLAX-PUT', async ([obj, prop, ...rest]) => {
    const p = prop.tag === 'STR' ? prop.value : prop.name;
    const r = rest.length >= 2
      ? vlaPutProperty(session, obj, p, rest[rest.length - 1], rest.slice(0, -1))
      : vlaPutProperty(session, obj, p, rest[0], []);
    if (obj?.kind === 'ENTITY' && session.reactors?.length) await fireObjectReactors(session, obj.ref, ':VLR-MODIFIED');
    return r;
  });
  def('VLAX-PUT-PROPERTY', async ([obj, prop, ...rest]) => {
    const p = prop.tag === 'STR' ? prop.value : prop.name;
    const r = rest.length >= 2
      ? vlaPutProperty(session, obj, p, rest[rest.length - 1], rest.slice(0, -1))
      : vlaPutProperty(session, obj, p, rest[0], []);
    if (obj?.kind === 'ENTITY' && session.reactors?.length) await fireObjectReactors(session, obj.ref, ':VLR-MODIFIED');
    return r;
  });
  def('VLAX-INVOKE', async ([obj, method, ...rest]) => {
    const m = method.tag === 'STR' ? method.value : method.name;
    const r = await vlaInvokeMethod(session, obj, m, rest, true);
    if (obj?.kind === 'ENTITY' && /^(DELETE|ERASE)$/i.test(m) && session.reactors?.length) await fireObjectReactors(session, obj.ref, ':VLR-ERASED');
    return unwrapComRawValue(r);
  });
  def('VLAX-INVOKE-METHOD', async ([obj, method, ...rest]) => {
    const m = method.tag === 'STR' ? method.value : method.name;
    const r = await vlaInvokeMethod(session, obj, m, rest, false);
    if (obj?.kind === 'ENTITY' && /^(DELETE|ERASE)$/i.test(m) && session.reactors?.length) await fireObjectReactors(session, obj.ref, ':VLR-ERASED');
    return r;
  });
  def('VLAX-PROPERTY-AVAILABLE-P', ([obj, prop, checkWrite]) =>
    vlaPropertyAvailable(session, obj, prop.tag === 'STR' ? prop.value : prop.name, isTruthy(checkWrite)) ? T_SYM : NIL
  );
  def('VLAX-METHOD-APPLICABLE-P', ([obj, method]) => {
    if (!obj || obj.tag !== 'VLA-OBJECT' || obj.released) return NIL;
    const m = (method.tag === 'STR' ? method.value : method.name).toUpperCase();
    const entCommon = new Set([
      'DELETE', 'ERASE', 'COPY', 'MOVE', 'ROTATE', 'ROTATE3D', 'SCALEENTITY', 'MIRROR', 'MIRROR3D', 'TRANSFORMBY',
      'ARRAYPOLAR', 'ARRAYRECTANGULAR', 'GETBOUNDINGBOX', 'INTERSECTWITH', 'OFFSET',
      'EXPLODE', 'UPDATE', 'HIGHLIGHT', 'GETXDATA', 'SETXDATA', 'GETEXTENSIONDICTIONARY'
    ]);
    if (obj.kind === 'ENTITY') {
      if (entCommon.has(m)) return T_SYM;
      const ent = resolveDoc(session, obj).getEntityById(obj.ref);
      const t = ent && getDxfValue(ent.dxf, 0);
      if (t === 'INSERT' && new Set(['GETATTRIBUTES', 'GETCONSTANTATTRIBUTES', 'GETDYNAMICBLOCKPROPERTIES', 'RESETBLOCK', 'CONVERTTOSTATICBLOCK', 'CONVERTTOANONYMOUSBLOCK', 'CONVERTTOMTEXT']).has(m)) return T_SYM;
      if (t === 'SPLINE' && new Set(['GETFITPOINT', 'SETFITPOINT', 'ADDFITPOINT', 'DELETEFITPOINT', 'GETCONTROLPOINT', 'SETCONTROLPOINT', 'GETWEIGHT', 'SETWEIGHT', 'REVERSE', 'ELEVATEORDER', 'PURGEFITDATA']).has(m)) return T_SYM;
      if (t === 'LWPOLYLINE' && new Set(['GETBULGE', 'SETBULGE', 'ADDVERTEX', 'GETWIDTH', 'SETWIDTH']).has(m)) return T_SYM;
      if (t === 'POLYLINE' && new Set(['GETBULGE', 'SETBULGE', 'GETWIDTH', 'SETWIDTH', 'APPENDVERTEX']).has(m)) return T_SYM;
      if (t === 'ACAD_TABLE' && new Set(['SETTEXT', 'GETTEXT', 'INSERTROWS', 'DELETEROWS', 'INSERTCOLUMNS', 'DELETECOLUMNS', 'MERGECELLS', 'UNMERGECELLS', 'ISMERGEDCELL', 'SETCOLUMNWIDTH', 'GETCOLUMNWIDTH', 'SETROWHEIGHT', 'GETROWHEIGHT', 'SETTEXTROTATION', 'GETTEXTROTATION', 'SETROTATION', 'GETROTATION', 'SETCELLALIGNMENT', 'GETCELLALIGNMENT', 'SETCELLTEXTHEIGHT', 'GETCELLTEXTHEIGHT', 'SETCELLTEXTSTYLE', 'GETCELLTEXTSTYLE', 'SETCELLVALUE', 'GETCELLVALUE', 'GETCELLTYPE', 'GETCELLSTATE', 'SETCELLSTATE', 'ISCONTENTEDITABLE', 'ISFORMATEDITABLE', 'GETCELLSTYLE', 'SETCELLSTYLE', 'CLEARTABLESTYLEOVERRIDES', 'REMOVEALLOVERRIDES', 'GETCONTENTTYPE', 'GETHASFORMULA', 'ISEMPTY', 'DELETECELLCONTENT', 'ENABLEMERGEALL', 'SETMARGIN', 'GETMARGIN', 'GETTEXTSTYLE2', 'SETTEXTSTYLE2', 'GETTEXTHEIGHT2', 'SETTEXTHEIGHT2', 'GETTEXTSTRING', 'SETTEXTSTRING', 'RECOMPUTETABLEBLOCK', 'HITTEST', 'SETCELLCONTENTCOLOR', 'GETCELLCONTENTCOLOR', 'SETCELLGRIDCOLOR', 'GETCELLGRIDCOLOR', 'SETGRIDCOLOR', 'GETGRIDCOLOR', 'SETGRIDCOLOR2', 'GETGRIDCOLOR2', 'SETCELLGRIDLINEWEIGHT', 'GETCELLGRIDLINEWEIGHT', 'SETGRIDLINEWEIGHT', 'GETGRIDLINEWEIGHT', 'SETGRIDLINEWEIGHT2', 'GETGRIDLINEWEIGHT2', 'SETCELLBACKGROUNDCOLOR', 'GETCELLBACKGROUNDCOLOR', 'SETBACKGROUNDCOLOR', 'GETBACKGROUNDCOLOR', 'SETCELLBACKGROUNDCOLORNONE', 'GETCELLBACKGROUNDCOLORNONE', 'SETBACKGROUNDCOLORNONE', 'GETBACKGROUNDCOLORNONE', 'SETGRIDVISIBILITY', 'GETGRIDVISIBILITY', 'SETGRIDVISIBILITY2', 'GETGRIDVISIBILITY2', 'SETCELLGRIDVISIBILITY', 'GETCELLGRIDVISIBILITY', 'SETBLOCKSCALE', 'GETBLOCKSCALE', 'SETCUSTOMDATA', 'GETCUSTOMDATA', 'GETFIELDID', 'GETFIELDID2', 'SETFIELDID', 'SETFIELDID2', 'SETBLOCKTABLERECORDID', 'SETBLOCKTABLERECORDID2', 'SETBLOCKTABLERECORDID32', 'GETBLOCKTABLERECORDID', 'GETBLOCKTABLERECORDID2', 'GETBLOCKTABLERECORDID32', 'SETCELLDATATYPE', 'GETCELLDATATYPE', 'SETDATATYPE', 'GETDATATYPE', 'GETDATATYPE2', 'SETDATAFORMAT', 'GETDATAFORMAT', 'SETCELLFORMAT', 'GETCELLFORMAT']).has(m)) return T_SYM;
      if ((t === 'ATTRIB' || t === 'ATTDEF') && m === 'UPDATEMTEXTATTRIBUTE') return T_SYM;
      if (t === 'SORTENTSTABLE' && new Set(['MOVETOTOP', 'MOVETOBOTTOM', 'MOVEABOVE', 'MOVEBELOW', 'SWAPORDER', 'GETFULLDRAWORDER']).has(m)) return T_SYM;
      if (t === 'HATCH' && new Set(['APPENDOUTERLOOP', 'APPENDINNERLOOP', 'INSERTLOOPAT', 'GETLOOPAT', 'EVALUATE']).has(m)) return T_SYM;
      if (t === 'REGION' && m === 'BOOLEAN') return T_SYM;
      if (t === 'VIEWPORT' && new Set(['DISPLAY', 'SYNCMODELVIEW']).has(m)) return T_SYM;
      if (new Set(['TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF', 'MULTILEADER', 'DIMENSION']).has(t) && m === 'FIELDCODE') return T_SYM;
      if (t === '3DFACE' && (m === 'GETINVISIBLEEDGE' || m === 'SETINVISIBLEEDGE')) return T_SYM;
      if (t === 'MULTILEADER' && new Set(['GETLEADERLINEVERTICES', 'SETLEADERLINEVERTICES', 'ADDLEADERLINE', 'ADDLEADERLINEEX', 'REMOVELEADERLINE', 'GETLEADERLINEINDEXES', 'GETLEADERINDEXES', 'GETLEADERINDEX', 'GETDOGLEGDIRECTION', 'SETDOGLEGDIRECTION', 'GETBLOCKATTRIBUTEVALUE', 'SETBLOCKATTRIBUTEVALUE']).has(m)) return T_SYM;
      return NIL;
    }
    if ((m === 'GETXDATA' || m === 'SETXDATA') && new Set(['BLOCK', 'LAYER', 'TEXTSTYLE', 'LINETYPE', 'DIMSTYLE', 'VIEW', 'UCS', 'LAYOUT', 'GROUP', 'DICTIONARY']).has(obj.kind)) {
      return T_SYM;
    }
    const byKind = {
      APPLICATION: new Set(['ZOOMEXTENTS', 'ZOOMALL', 'ZOOMWINDOW', 'ZOOMCENTER', 'ZOOMSCALED', 'GETINTERFACEOBJECT', 'UPDATE', 'QUIT']),
      DOCUMENT: new Set(['STARTUNDOMARK', 'ENDUNDOMARK', 'REGEN', 'PURGEALL', 'AUDITINFO', 'SAVE', 'SAVEAS', 'CLOSE', 'ACTIVATE', 'COPYOBJECTS', 'WBLOCK', 'GETVARIABLE', 'SETVARIABLE', 'HANDLETOOBJECT', 'OBJECTIDTOOBJECT', 'GETEXTENSIONDICTIONARY']),
      MODELSPACE: new Set(['ITEM', 'GETEXTENSIONDICTIONARY', 'ATTACHEXTERNALREFERENCE', 'ADDLINE', 'ADDCIRCLE', 'ADDARC', 'ADDLIGHTWEIGHTPOLYLINE', 'ADDPOLYLINE', 'ADD3DPOLY', 'ADDMLINE', 'ADD3DMESH', 'ADDPOINT', 'ADDELLIPSE', 'ADDSPLINE', 'ADDTEXT', 'ADDMTEXT', 'ADDMLEADER', 'ADDLEADER', 'ADDHATCH', 'ADDTABLE', 'INSERTBLOCK', 'ADDMINSERTBLOCK', 'ADDSOLID', 'ADD3DFACE', 'ADDTRACE', 'ADDRAY', 'ADDXLINE', 'ADDREGION', 'ADDRASTER', 'ADDDIMALIGNED', 'ADDDIMROTATED', 'ADDDIMRADIAL', 'ADDDIMRADIALLARGE', 'ADDDIMDIAMETRIC', 'ADDDIMANGULAR', 'ADDDIM3POINTANGULAR', 'ADDDIMORDINATE', 'ADDDIMARC']),
      PAPERSPACE: new Set(['ITEM', 'GETEXTENSIONDICTIONARY', 'ATTACHEXTERNALREFERENCE', 'ADDLINE', 'ADDCIRCLE', 'ADDARC', 'ADDLIGHTWEIGHTPOLYLINE', 'ADDPOLYLINE', 'ADD3DPOLY', 'ADDMLINE', 'ADD3DMESH', 'ADDPOINT', 'ADDELLIPSE', 'ADDSPLINE', 'ADDTEXT', 'ADDMTEXT', 'ADDMLEADER', 'ADDLEADER', 'ADDHATCH', 'ADDPVIEWPORT', 'INSERTBLOCK', 'ADDMINSERTBLOCK', 'ADDTABLE', 'ADDSOLID', 'ADD3DFACE', 'ADDTRACE', 'ADDRAY', 'ADDXLINE', 'ADDREGION', 'ADDRASTER', 'ADDDIMALIGNED', 'ADDDIMROTATED', 'ADDDIMRADIAL', 'ADDDIMRADIALLARGE', 'ADDDIMDIAMETRIC', 'ADDDIMANGULAR', 'ADDDIM3POINTANGULAR', 'ADDDIMORDINATE', 'ADDDIMARC']),
      BLOCK: new Set(['ITEM', 'DELETE', 'RELOAD', 'UNLOAD', 'DETACH', 'BIND', 'ATTACHEXTERNALREFERENCE', 'GETEXTENSIONDICTIONARY', 'ADDLINE', 'ADDCIRCLE', 'ADDARC', 'ADDLIGHTWEIGHTPOLYLINE', 'ADDPOLYLINE', 'ADD3DPOLY', 'ADDMLINE', 'ADD3DMESH', 'ADDPOINT', 'ADDELLIPSE', 'ADDSPLINE', 'ADDTEXT', 'ADDMTEXT', 'ADDATTRIBUTE', 'ADDTABLE', 'INSERTBLOCK', 'ADDSOLID', 'ADD3DFACE', 'ADDTRACE', 'ADDRAY', 'ADDXLINE', 'ADDHATCH', 'ADDREGION', 'ADDDIMALIGNED', 'ADDDIMROTATED', 'ADDDIMRADIAL', 'ADDDIMRADIALLARGE', 'ADDDIMDIAMETRIC', 'ADDDIMANGULAR', 'ADDDIM3POINTANGULAR', 'ADDDIMORDINATE', 'ADDDIMARC']),
      REGAPPS: new Set(['ITEM', 'ADD']),
      MATERIALS: new Set(['ITEM', 'ADD']),
      LAYERS: new Set(['ITEM', 'ADD', 'GETEXTENSIONDICTIONARY']),
      BLOCKS: new Set(['ITEM', 'ADD']),
      LAYOUTS: new Set(['ITEM', 'ADD']),
      TEXTSTYLES: new Set(['ITEM', 'ADD']),
      TEXTSTYLE: new Set(['GETFONT', 'SETFONT', 'DELETE', 'GETXDATA', 'SETXDATA']),
      LINETYPES: new Set(['ITEM', 'ADD', 'LOAD']),
      DIMSTYLES: new Set(['ITEM', 'ADD']),
      UCSS: new Set(['ITEM', 'ADD']),
      UCS: new Set(['GETUCSMATRIX', 'DELETE', 'GETXDATA', 'SETXDATA']),
      PLOTCONFIGURATIONS: new Set(['ITEM', 'ADD']),
      PLOTCONFIGURATION: new Set(['COPYFROM', 'DELETE', 'GETCANONICALMEDIANAMES', 'GETLOCALEMEDIANAME', 'GETPAPERSIZE', 'GETPLOTDEVICENAMES', 'GETPLOTSTYLENAMES', 'GETWINDOWTOPLOT', 'SETWINDOWTOPLOT', 'REFRESHPLOTDEVICEINFO']),
      GROUPS: new Set(['ITEM', 'ADD']),
      GROUP: new Set(['ITEM', 'APPENDITEMS', 'REMOVEITEMS', 'DELETE']),
      DICTIONARIES: new Set(['ITEM', 'ADD']),
      DICTIONARY: new Set(['ITEM', 'ADDXRECORD', 'ADDOBJECT', 'REMOVE', 'RENAME', 'REPLACE', 'DELETE', 'GETNAME', 'GETOBJECT']),
      LAYERSTATEMANAGER: new Set(['SETDATABASE', 'SAVE', 'RESTORE', 'DELETE', 'RENAME', 'EXPORT', 'IMPORT', 'MASK', 'GETLAYERSTATENAMES', 'HASLAYERSTATE', 'LAYERSTATEDESCRIPTION']),
      SELECTIONSETS: new Set(['ITEM', 'ADD']),
      SELECTIONSET: new Set(['ITEM', 'SELECT', 'SELECTATPOINT', 'SELECTBYPOLYGON', 'SELECTONSCREEN', 'ADDITEMS', 'REMOVEITEMS', 'CLEAR', 'DELETE', 'ERASE', 'HIGHLIGHT']),
      VIEWPORTS: new Set(['ITEM', 'ADD']),
      VIEWPORT_REC: new Set(['SPLIT', 'SETVIEW']),
      VIEWS: new Set(['ITEM', 'ADD']),
      DOCUMENTS: new Set(['ITEM', 'ADD', 'OPEN', 'CLOSE']),
      FSO: new Set(['GETFILE', 'GETFOLDER', 'FILEEXISTS', 'FOLDEREXISTS', 'DRIVEEXISTS', 'GETDRIVE', 'GETDRIVENAME', 'GETABSOLUTEPATHNAME', 'GETTEMPNAME', 'GETSPECIALFOLDER', 'CREATEFOLDER', 'DELETEFOLDER', 'COPYFOLDER', 'MOVEFOLDER', 'DELETEFILE', 'COPYFILE', 'MOVEFILE', 'GETPARENTFOLDERNAME', 'GETFILENAME', 'GETBASENAME', 'GETEXTENSIONNAME', 'BUILDPATH', 'CREATETEXTFILE', 'OPENTEXTFILE']),
      FSO_FILE: new Set(['OPENASTEXTSTREAM', 'DELETE', 'COPY', 'MOVE']),
      FSO_FOLDER: new Set(['DELETE', 'COPY', 'MOVE', 'CREATETEXTFILE']),
      FSO_FILES: new Set(['ITEM']),
      FSO_FOLDERS: new Set(['ITEM']),
      FSO_TEXTSTREAM: new Set(['WRITE', 'WRITELINE', 'WRITEBLANKLINES', 'READLINE', 'READALL', 'READ', 'SKIPLINE', 'CLOSE'])
    };
    return byKind[obj.kind]?.has(m) ? T_SYM : NIL;
  });

  // vlax-curve-* family (per Autodesk Reference: return nil when entity is not a valid curve)
  def('VLAX-CURVE-GETSTARTPARAM', ([c]) => {
    const p = curveStartParam(resolveCurveEntity(session, c), session.db);
    return p !== null ? makeReal(p) : NIL;
  });
  def('VLAX-CURVE-GETENDPARAM', ([c]) => {
    const p = curveEndParam(resolveCurveEntity(session, c), session.db);
    return p !== null ? makeReal(p) : NIL;
  });
  def('VLAX-CURVE-GETSTARTPOINT', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const sp = curveStartParam(ent, session.db);
    if (sp === null) return NIL;
    const pt = curvePointAtParam(ent, sp, session.db);
    return pt ? jsToPoint(pt) : NIL;
  });
  def('VLAX-CURVE-GETENDPOINT', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const ep = curveEndParam(ent, session.db);
    if (ep === null) return NIL;
    const pt = curvePointAtParam(ent, ep, session.db);
    return pt ? jsToPoint(pt) : NIL;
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
    return p !== null ? makeReal(p) : NIL;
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
    return curveIsClosed(ent, session.db) ? T_SYM : NIL;
  });
  def('VLAX-CURVE-ISPLANAR', () => T_SYM);
  def('VLAX-CURVE-ISPERIODIC', ([c]) => {
    const ent = resolveCurveEntity(session, c);
    const t = getDxfValue(ent.dxf, 0);
    if (t === 'CIRCLE') return T_SYM;
    if (t === 'ELLIPSE') return curveIsClosed(ent, session.db) ? T_SYM : NIL;
    if (t === 'SPLINE') return (((getDxfValue(ent.dxf, 70) || 0) & 2) === 2) ? T_SYM : NIL;
    return NIL;
  });
  def('VLAX-CURVE-GETSECONDDERIV', ([c, p]) => {
    const ent = resolveCurveEntity(session, c);
    if (!ent) return NIL;
    const u = numVal(p);
    const sp = curveStartParam(ent, session.db);
    const ep = curveEndParam(ent, session.db);
    if (sp === null || ep === null || u < sp - 1e-6 || u > ep + 1e-6) return NIL;
    const t = getDxfValue(ent.dxf, 0);
    if (t === 'LINE' || t === 'RAY' || t === 'XLINE') return jsToPoint([0, 0, 0]);
    if (t === 'CIRCLE' || t === 'ARC') {
      const r = getDxfValue(ent.dxf, 40) || 0;
      const n = getDxfValue(ent.dxf, 210) || [0, 0, 1];
      const ocsAcc = [-r * Math.cos(u), -r * Math.sin(u), 0];
      // Transform vector from OCS to WCS (origin-free)
      const p0 = ocsToWcs([0, 0, 0], n);
      const p1 = ocsToWcs(ocsAcc, n);
      return jsToPoint([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    }
    if (t === 'ELLIPSE') {
      const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
      const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
      const n = vNorm(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      const minV = [
        (n[1] * maj[2] - n[2] * maj[1]) * ratio,
        (n[2] * maj[0] - n[0] * maj[2]) * ratio,
        (n[0] * maj[1] - n[1] * maj[0]) * ratio
      ];
      const ca = Math.cos(u), sa = Math.sin(u);
      return jsToPoint([
        -(maj[0] * ca + minV[0] * sa),
        -(maj[1] * ca + minV[1] * sa),
        -((maj[2] || 0) * ca + (minV[2] || 0) * sa)
      ]);
    }
    const h = Math.min(1e-4, Math.max(1e-7, (ep - sp) * 1e-4));
    let d1, d2, denom;
    if (u - h < sp) {
      d1 = curveFirstDeriv(ent, u, session.db);
      d2 = curveFirstDeriv(ent, Math.min(ep, u + h), session.db);
      denom = Math.min(ep, u + h) - u;
    } else if (u + h > ep) {
      d1 = curveFirstDeriv(ent, Math.max(sp, u - h), session.db);
      d2 = curveFirstDeriv(ent, u, session.db);
      denom = u - Math.max(sp, u - h);
    } else {
      d1 = curveFirstDeriv(ent, u - h, session.db);
      d2 = curveFirstDeriv(ent, u + h, session.db);
      denom = 2 * h;
    }
    if (!d1 || !d2 || denom < 1e-12) return jsToPoint([0, 0, 0]);
    return jsToPoint([(d2[0] - d1[0]) / denom, (d2[1] - d1[1]) / denom, ((d2[2] || 0) - (d1[2] || 0)) / denom]);
  });
  def('VLAX-CURVE-GETCLOSESTPOINTTOPROJECTION', ([c, pt, norm, ext]) => {
    const ent = resolveCurveEntity(session, c);
    const nVec = norm && !isNil(norm) ? pointToJs(norm) : [0, 0, 1];
    const res = curveClosestPointToProjection(ent, pointToJs(pt), nVec, isTruthy(ext), session.db);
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
    const vt = vtype && !isNil(vtype) ? intVal(vtype) : 5;
    const data = vt === 5 || vt === 3 || vt === 2 ? items.map(x => numVal(x)) : items;
    return makeSafearray(vt, [data.length], data);
  });
  def('VLAX-VARIANT-CHANGE-TYPE', ([v, targetType]) => {
    const tt = intVal(targetType);
    const inner = v?.tag === 'VARIANT' ? v.value : v;
    return makeVariant(tt, coerceVariantVal(inner, tt));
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

  // Additional official Autodesk Visual LISP ActiveX functions
  def('VLAX-MAP-COLLECTION', async ([colObj, fnArg]) => {
    const items = getCollectionItems(session, colObj);
    const f = session.evaluator.resolveCallable(fnArg);
    const out = [];
    for (const item of items) {
      out.push(await session.evaluator.applyFn(f, [item], 'VLAX-MAP-COLLECTION'));
    }
    return arrayToList(out);
  });
  def('VLAX-MACHINE-PRODUCT-KEY', () => makeStr('Software\\Autodesk\\AutoCAD\\R24.3\\ACAD-7101:409'));
  def('VLAX-USER-PRODUCT-KEY', () => makeStr('Software\\Autodesk\\AutoCAD\\R24.3\\ACAD-7101:409'));
  def('VLAX-REG-APP', ([appName]) => {
    const nm = strVal(appName, 'vlax-reg-app');
    session.db.registerAppId(nm);
    return makeStr(nm);
  });
  def('VLAX-TYPEINFO-AVAILABLE-P', ([obj]) => (obj && obj.tag === 'VLA-OBJECT' && !obj.released) ? T_SYM : NIL);
  def('VLAX-ADD-CMD', ([globalName, funcSym]) => {
    const gname = strVal(globalName, 'vlax-add-cmd').toUpperCase();
    const f = session.evaluator.resolveCallable(funcSym);
    session.evaluator.env.set(`C:${gname}`, f);
    (session.vlaxCmds ||= new Map()).set(gname, f);
    return makeStr(gname);
  });
  def('VLAX-REMOVE-CMD', ([globalName]) => {
    const gname = strVal(globalName, 'vlax-remove-cmd').toUpperCase();
    const existed = session.evaluator.env.bindings.delete(`C:${gname}`) | (session.vlaxCmds?.delete(gname) ? 1 : 0);
    return existed ? T_SYM : NIL;
  });
  def('VLAX-QUEUEEXPR', async ([exprStr]) => {
    const s = strVal(exprStr, 'vlax-queueexpr');
    await session.evaluator.evalSource(s, '<vlax-queueexpr>');
    return NIL;
  });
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
      fn: ([obj, ...rest]) => vlaGetProperty(session, obj, prop, false, rest)
    };
  }
  if (upperName.startsWith('VLA-PUT-')) {
    const prop = upperName.slice(8);
    return {
      tag: 'SUBR', name: upperName, special: false,
      fn: async ([obj, ...rest]) => {
        const r = rest.length >= 2
          ? vlaPutProperty(session, obj, prop, rest[rest.length - 1], rest.slice(0, -1))
          : vlaPutProperty(session, obj, prop, rest[0], []);
        if (obj?.kind === 'ENTITY' && session.reactors?.length) await fireObjectReactors(session, obj.ref, ':VLR-MODIFIED');
        return r;
      }
    };
  }
  if (upperName.startsWith('VLA-')) {
    const method = upperName.slice(4);
    return {
      tag: 'SUBR', name: upperName, special: false,
      fn: async ([obj, ...rest]) => {
        const r = await vlaInvokeMethod(session, obj, method, rest, false);
        if (obj?.kind === 'ENTITY' && (method === 'DELETE' || method === 'ERASE') && session.reactors?.length) {
          await fireObjectReactors(session, obj.ref, ':VLR-ERASED');
        }
        return r;
      }
    };
  }
  return null;
}
