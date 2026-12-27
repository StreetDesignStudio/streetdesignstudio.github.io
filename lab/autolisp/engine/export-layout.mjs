/**
 * Real AutoCAD EXPORTLAYOUT Engine.
 * Flattens a Paper Space layout's own entities plus all visible Model Space entities
 * seen through active VIEWPORTs (applying viewport scale, twist angle, rectangular or
 * polygonal clipping, and viewport-frozen + globally frozen/off layers) into a standalone
 * real binary DWG (AC1015) written to VirtualFileSystem.
 * Plain ES module, zero DOM or Node dependencies.
 */
import { DrawingDatabase, cloneDxfPairs } from './database.mjs';
import { LispError } from './types.mjs';
import { getDxfValue, extractLwPolyVerts, entityBoundingBox, pointInPolygon2D } from './geometry.mjs';
import { exportDwg } from './dwg-codec.mjs';
import { cloneEvalGraph } from './dynamic-blocks.mjs';

function setDxfPair(pairs, code, val) {
  const p = pairs.find(x => x[0] === code);
  if (p) p[1] = val;
  else pairs.push([code, val]);
}

/**
 * Cohen-Sutherland 2D line segment clipping against axis-aligned rectangle [minX,maxX]x[minY,maxY].
 * Returns clipped [p0, p1] or null if completely outside.
 */
function clipLineRect(p0, p1, minX, minY, maxX, maxY) {
  let x0 = p0[0], y0 = p0[1], x1 = p1[0], y1 = p1[1];
  const code = (x, y) =>
    (x < minX - 1e-9 ? 1 : 0) |
    (x > maxX + 1e-9 ? 2 : 0) |
    (y < minY - 1e-9 ? 4 : 0) |
    (y > maxY + 1e-9 ? 8 : 0);

  let c0 = code(x0, y0), c1 = code(x1, y1);
  for (let iter = 0; iter < 16; iter++) {
    if ((c0 | c1) === 0) return [[x0, y0, 0], [x1, y1, 0]];
    if ((c0 & c1) !== 0) return null;
    const out = c0 !== 0 ? c0 : c1;
    let x = 0, y = 0;
    if (out & 8) { x = x0 + (x1 - x0) * (maxY - y0) / (y1 - y0); y = maxY; }
    else if (out & 4) { x = x0 + (x1 - x0) * (minY - y0) / (y1 - y0); y = minY; }
    else if (out & 2) { y = y0 + (y1 - y0) * (maxX - x0) / (x1 - x0); x = maxX; }
    else { y = y0 + (y1 - y0) * (minX - x0) / (x1 - x0); x = minX; }
    if (out === c0) { x0 = x; y0 = y; c0 = code(x0, y0); }
    else { x1 = x; y1 = y; c1 = code(x1, y1); }
  }
  return null;
}

function pointInsideClip(pt, rect, clipPoly) {
  if (clipPoly && clipPoly.length >= 3) return pointInPolygon2D(pt, clipPoly);
  return pt[0] >= rect.minX - 1e-6 && pt[0] <= rect.maxX + 1e-6 && pt[1] >= rect.minY - 1e-6 && pt[1] <= rect.maxY + 1e-6;
}

function boxIntersectsRect(bb, rect) {
  if (!bb) return false;
  return !(bb.max[0] < rect.minX - 1e-6 || bb.min[0] > rect.maxX + 1e-6 || bb.max[1] < rect.minY - 1e-6 || bb.min[1] > rect.maxY + 1e-6);
}

/**
 * Copy referenced layers, linetypes, styles, and blocks into outDb.
 */
function copyTablesToExportDb(srcDb, outDb) {
  for (const lt of srcDb.tables.LTYPE.values()) outDb.ensureLinetype(lt.name, { description: getDxfValue(lt.dxf, 3) || '', pattern: lt.pattern });
  for (const st of srcDb.tables.STYLE.values()) outDb.ensureStyle(st.name, { font: getDxfValue(st.dxf, 3) || 'txt.shx', height: getDxfValue(st.dxf, 40) || 0 });
  for (const lyr of srcDb.tables.LAYER.values()) {
    outDb.ensureLayer(lyr.name, {
      flags: getDxfValue(lyr.dxf, 70) || 0,
      color: getDxfValue(lyr.dxf, 62) ?? 7,
      linetype: getDxfValue(lyr.dxf, 6) || 'Continuous',
      plottable: getDxfValue(lyr.dxf, 290) ?? 1,
      lineweight: getDxfValue(lyr.dxf, 370) ?? -3
    });
  }
  for (const blk of srcDb.tables.BLOCK.values()) {
    if (blk.isLayout) continue;
    const clonedEnts = [];
    for (const be of blk.entities || []) {
      if (be.deleted) continue;
      clonedEnts.push(outDb.addEntity(cloneDxfPairs(be.dxf), { inBlockDef: true }));
    }
    const nb = outDb.ensureBlock(blk.name, {
      basePoint: blk.basePoint,
      flags: getDxfValue(blk.dxf, 70) || 0,
      isDynamic: blk.isDynamic,
      visibilityStates: blk.visibilityStates,
      comments: blk.comments,
      entities: clonedEnts
    });
    if (blk.evalGraph) nb.evalGraph = cloneEvalGraph(blk.evalGraph);
  }
}

/**
 * Execute EXPORTLAYOUT on the active Paper Space layout of `srcDb`, returning `{ outDb, dwgBytes, outPath, stats }`.
 */
export function executeExportLayout(session, srcDb, outPath) {
  const ctab = srcDb.getSysvar('CTAB') || 'Model';
  if (ctab.toUpperCase() === 'MODEL') {
    throw new Error('EXPORTLAYOUT cannot be run in Model space; switch to a Paper Space layout first.');
  }

  const outName = String(outPath || `${ctab}.dwg`).split(/[\\/]/).pop();
  const outPrefix = String(outPath || '').replace(/[^\\/]+$/, '') || (srcDb.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\');
  const outDb = new DrawingDatabase({ name: outName, prefix: outPrefix, titled: true, clockMs: session.clockMs });
  copyTablesToExportDb(srcDb, outDb);

  let paperEntCount = 0;
  let modelFlattenedCount = 0;
  let viewportCount = 0;

  const layoutEnts = srcDb.getTopLevelEntities().filter(e => e.space.toUpperCase() === ctab.toUpperCase());
  const viewports = [];

  // 1. Copy Paper Space entities (other than VIEWPORTs) directly into outDb Model Space
  for (const e of layoutEnts) {
    const t = getDxfValue(e.dxf, 0);
    if (t === 'VIEWPORT') {
      if ((getDxfValue(e.dxf, 69) || 0) > 1) viewports.push(e);
      continue;
    }
    const lyr = getDxfValue(e.dxf, 8) || '0';
    if (!srcDb.isLayerVisible(lyr)) continue;
    const pairs = cloneDxfPairs(e.dxf);
    setDxfPair(pairs, 67, 0);
    setDxfPair(pairs, 410, 'Model');
    const addedP = outDb.addEntity(pairs, { space: 'Model', xdata: e.xdata, dynamicProps: e.dynamicProps, effectiveName: e.effectiveName });
    if (Array.isArray(e.subentities) && e.subentities.length > 0) {
      addedP.subentities = [];
      for (const sid of e.subentities) {
        const sub = srcDb.getEntityById(sid);
        if (!sub || sub.deleted) continue;
        const sp = cloneDxfPairs(sub.dxf);
        setDxfPair(sp, 67, 0);
        setDxfPair(sp, 410, 'Model');
        const subAdded = outDb.addEntity(sp, { space: 'Model', parentId: addedP.id, xdata: sub.xdata });
        addedP.subentities.push(subAdded.id);
      }
    }
    paperEntCount++;
  }

  // 2. Flatten visible Model Space geometry through each active Viewport
  const modelEnts = srcDb.getTopLevelEntities().filter(e => e.space.toUpperCase() === 'MODEL');

  for (const vp of viewports) {
    if (vp.vpOn === false || getDxfValue(vp.dxf, 68) === 0) continue;
    viewportCount++;
    const pCtr = getDxfValue(vp.dxf, 10) || [5, 5, 0];
    const vpW = getDxfValue(vp.dxf, 40) || 10;
    const vpH = getDxfValue(vp.dxf, 41) || 8;
    const mCtr = getDxfValue(vp.dxf, 12) || [0, 0, 0];
    const mTarget = getDxfValue(vp.dxf, 17) || [0, 0, 0];
    const effMCtr = [mCtr[0] + mTarget[0], mCtr[1] + mTarget[1], (mCtr[2] || 0) + (mTarget[2] || 0)];
    const mH = Math.max(1e-9, getDxfValue(vp.dxf, 45) || vpH);
    const scale = vpH / mH;
    const twist = getDxfValue(vp.dxf, 51) || 0;
    const ca = Math.cos(twist) * scale;
    const sa = Math.sin(twist) * scale;

    // 4x4 affine matrix mapping Model WCS -> Paper Space coordinates: T(pCtr) * S(scale) * R(twist) * T(-effMCtr)
    const tx = pCtr[0] - (ca * effMCtr[0] - sa * effMCtr[1]);
    const ty = pCtr[1] - (sa * effMCtr[0] + ca * effMCtr[1]);
    const mat = [
      [ca, -sa, 0, tx],
      [sa,  ca, 0, ty],
      [0,   0,  scale, 0],
      [0,   0,  0, 1]
    ];

    const rect = {
      minX: pCtr[0] - vpW / 2,
      maxX: pCtr[0] + vpW / 2,
      minY: pCtr[1] - vpH / 2,
      maxY: pCtr[1] + vpH / 2
    };
    const clipPoly = Array.isArray(vp.clipPolygon) && vp.clipPolygon.length >= 3 ? vp.clipPolygon : null;
    const vpFrozenUpper = new Set([...(vp.vpFrozenLayers || [])].map(s => String(s).toUpperCase()));
    for (const [code, val] of vp.dxf) {
      if ((code === 331 || code === 341) && val) {
        vpFrozenUpper.add(String(val).toUpperCase());
      }
    }

    for (const me of modelEnts) {
      const lyr = getDxfValue(me.dxf, 8) || '0';
      if (!srcDb.isLayerVisible(lyr)) continue;
      if (vpFrozenUpper.has(lyr.toUpperCase())) continue;

      const type = getDxfValue(me.dxf, 0);
      // Transform a temporary copy to Paper Space coordinates
      const pairs = cloneDxfPairs(me.dxf);
      setDxfPair(pairs, 67, 0);
      setDxfPair(pairs, 410, 'Model');
      const tmp = { id: 0, handle: '0', deleted: false, dxf: pairs, subentities: null };
      outDb.transformEntityByMatrix(tmp, mat);

      if (type === 'LINE') {
        const a = getDxfValue(tmp.dxf, 10), b = getDxfValue(tmp.dxf, 11);
        const clipped = clipLineRect(a, b, rect.minX, rect.minY, rect.maxX, rect.maxY);
        if (!clipped) continue;
        if (clipPoly && !pointInsideClip([(clipped[0][0] + clipped[1][0]) / 2, (clipped[0][1] + clipped[1][1]) / 2], rect, clipPoly) &&
            !pointInsideClip(clipped[0], rect, clipPoly) && !pointInsideClip(clipped[1], rect, clipPoly)) {
          continue;
        }
        setDxfPair(tmp.dxf, 10, clipped[0]);
        setDxfPair(tmp.dxf, 11, clipped[1]);
        outDb.addEntity(tmp.dxf, { space: 'Model' });
        modelFlattenedCount++;
      } else if (type === 'LWPOLYLINE') {
        const { verts, closed } = extractLwPolyVerts(tmp.dxf);
        const bb = entityBoundingBox(tmp, outDb);
        if (!boxIntersectsRect(bb, rect)) continue;
        // If completely inside clip rect & no poly clip, preserve intact polyline with bulges!
        if (!clipPoly && bb.min[0] >= rect.minX - 1e-6 && bb.max[0] <= rect.maxX + 1e-6 && bb.min[1] >= rect.minY - 1e-6 && bb.max[1] <= rect.maxY + 1e-6) {
          outDb.addEntity(tmp.dxf, { space: 'Model' });
          modelFlattenedCount++;
        } else {
          // Clip segment-by-segment into visible clipped segments
          const segCount = closed ? verts.length : verts.length - 1;
          for (let i = 0; i < segCount; i++) {
            const va = verts[i], vb = verts[(i + 1) % verts.length];
            const cl = clipLineRect([va.x, va.y], [vb.x, vb.y], rect.minX, rect.minY, rect.maxX, rect.maxY);
            if (!cl) continue;
            if (clipPoly && !pointInsideClip([(cl[0][0] + cl[1][0]) / 2, (cl[0][1] + cl[1][1]) / 2], rect, clipPoly)) continue;
            outDb.addEntity([[0, 'LINE'], [8, lyr], [10, cl[0]], [11, cl[1]]], { space: 'Model' });
            modelFlattenedCount++;
          }
        }
      } else {
        const bb = entityBoundingBox(tmp, outDb);
        if (!boxIntersectsRect(bb, rect)) continue;
        const centerPt = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
        if (clipPoly && !pointInsideClip(centerPt, rect, clipPoly)) continue;
        const addedM = outDb.addEntity(tmp.dxf, { space: 'Model', dynamicProps: me.dynamicProps, effectiveName: me.effectiveName });
        if (Array.isArray(me.subentities) && me.subentities.length > 0) {
          addedM.subentities = [];
          for (const sid of me.subentities) {
            const sub = srcDb.getEntityById(sid);
            if (!sub || sub.deleted) continue;
            const sp = cloneDxfPairs(sub.dxf);
            setDxfPair(sp, 67, 0);
            setDxfPair(sp, 410, 'Model');
            const stmp = { id: 0, handle: '0', deleted: false, dxf: sp, subentities: null };
            outDb.transformEntityByMatrix(stmp, mat);
            const subAdded = outDb.addEntity(stmp.dxf, { space: 'Model', parentId: addedM.id, xdata: sub.xdata });
            addedM.subentities.push(subAdded.id);
          }
        }
        modelFlattenedCount++;
      }
    }
  }

  // Write real binary DWG (AC1015) into VFS (respecting read-only target files)!
  const existing = session.vfs.files.get(session.vfs.key(outPath));
  if (existing?.readOnly) {
    throw new LispError(`EXPORTLAYOUT: cannot overwrite read-only file: ${outPath}`);
  }
  const dwgBytes = exportDwg(outDb, { version: 'AC1015' });
  const savedPath = session.vfs.writeBytes(outPath, dwgBytes);
  outDb.modified = false;
  outDb.saved = true;

  return {
    outDb,
    dwgBytes,
    outPath: savedPath,
    stats: { layout: ctab, viewportCount, paperEntCount, modelFlattenedCount, totalEntities: paperEntCount + modelFlattenedCount }
  };
}
