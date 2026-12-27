/**
 * Real AutoCAD External Reference (Xref) Engine over DrawingDatabase + VirtualFileSystem.
 * Supports: Attach, Overlay, Reload, Unload, Detach, Bind, Path update, Nested Xrefs
 * (attachments propagate, overlays do NOT propagate), Missing Path detection, Disk Change
 * reload, Dependent Layers (<XREF>|<LAYER>), and exact VISRETAIN=0 vs VISRETAIN=1 semantics.
 * Plain ES module, zero DOM or Node dependencies.
 */
import { cloneDxfPairs } from './database.mjs';
import { getDxfValue } from './geometry.mjs';
import { importDrawing } from './dwg-codec.mjs';
import { wcmatch } from './selection.mjs';

function setDxfPair(pairs, code, val) {
  const p = pairs.find(x => x[0] === code);
  if (p) p[1] = val;
  else pairs.push([code, val]);
}

function resolveXrefPathInVfs(session, db, rawPath) {
  if (!rawPath) return null;
  const vfs = session.vfs;
  if (vfs.exists(rawPath)) return vfs.normalize(rawPath);
  const prefix = db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\';
  const rel = (prefix.endsWith('\\') || prefix.endsWith('/') ? prefix : prefix + '\\') + rawPath;
  if (vfs.exists(rel)) return vfs.normalize(rel);
  // Try basename in DWGPREFIX or searchPaths
  const base = rawPath.split(/[\\/]/).pop();
  if (base) {
    const inPrefix = (prefix.endsWith('\\') || prefix.endsWith('/') ? prefix : prefix + '\\') + base;
    if (vfs.exists(inPrefix)) return vfs.normalize(inPrefix);
    const found = vfs.findFile(base);
    if (found) return found;
  }
  return null;
}

function baseNameNoExt(p) {
  const base = String(p || '').split(/[\\/]/).pop() || 'XREF';
  return base.replace(/\.(dwg|dxf)$/i, '') || 'XREF';
}

/**
 * Sync dependent layers (<XrefName>|<LayerName>) from source drawing into host db.
 * When visretain === 0: resets ALL properties of existing dependent layers back to source.
 * When visretain === 1: preserves host overrides on existing dependent layers; adds any new layers.
 */
function syncDependentLayers(hostDb, xrefName, srcDb, visretain) {
  const updated = [];
  const added = [];
  for (const srcLyr of srcDb.tables.LAYER.values()) {
    if (srcLyr.name.toUpperCase() === '0') continue; // Layer 0 is never prefixed in AutoCAD Xrefs
    const depName = `${xrefName}|${srcLyr.name}`;
    const srcFlags = (getDxfValue(srcLyr.dxf, 70) || 0) | 16 | 32; // bit 16+32 = xref-dependent resolved
    const srcColor = getDxfValue(srcLyr.dxf, 62) ?? 7;
    const srcLtype = getDxfValue(srcLyr.dxf, 6) || 'Continuous';
    const srcPlot = getDxfValue(srcLyr.dxf, 290) ?? 1;
    const srcLw = getDxfValue(srcLyr.dxf, 370) ?? -3;

    const existing = hostDb.tables.LAYER.get(depName.toUpperCase());
    const srcRgb = getDxfValue(srcLyr.dxf, 420);
    const srcCb = getDxfValue(srcLyr.dxf, 430);
    const applyColorExtras = (rec) => {
      rec.dxf = rec.dxf.filter(([c]) => c !== 420 && c !== 430);
      if (srcRgb !== undefined) rec.dxf.push([420, srcRgb]);
      if (srcCb !== undefined) rec.dxf.push([430, srcCb]);
    };
    if (!existing) {
      const created = hostDb.ensureLayer(depName, {
        flags: srcFlags,
        color: srcColor,
        linetype: srcLtype,
        plottable: srcPlot,
        lineweight: srcLw
      });
      applyColorExtras(created);
      added.push(depName);
    } else if (visretain === 0) {
      const upd = hostDb.ensureLayer(existing.name, {
        flags: srcFlags,
        color: srcColor,
        linetype: srcLtype,
        plottable: srcPlot,
        lineweight: srcLw
      });
      applyColorExtras(upd);
      updated.push(existing.name);
    }
  }
  return { added, updated };
}

/**
 * Load source drawing geometry + nested non-overlay Xrefs into a host Xref BLOCK record.
 */
function populateXrefBlockFromSource(session, hostDb, blk, srcDb, visretain, visitedPaths = new Set()) {
  const xrefName = blk.name;
  // Sync dependent layers first
  const layerStats = syncDependentLayers(hostDb, xrefName, srcDb, visretain);

  // Clone non-layout helper blocks referenced inside source (prefixed <XREF>|<BLK>)
  for (const sBlk of srcDb.tables.BLOCK.values()) {
    if (sBlk.isLayout) continue;
    if (sBlk.isXref) {
      // AutoCAD rule: nested ATTACHED xrefs propagate; nested OVERLAY xrefs do NOT!
      if ((getDxfValue(sBlk.dxf, 70) & 8) === 8 || sBlk.isOverlay) continue;
      const nestedPath = resolveXrefPathInVfs(session, srcDb, sBlk.xrefPath);
      if (nestedPath && !visitedPaths.has(nestedPath.toLowerCase())) {
        const nextVisited = new Set(visitedPaths);
        nextVisited.add(nestedPath.toLowerCase());
        const nestedName = sBlk.name;
        attachOrLoadXrefBlock(session, hostDb, nestedPath, {
          name: nestedName,
          isOverlay: false,
          placeInsert: false,
          visitedPaths: nextVisited
        });
      }
      continue;
    }
    const depBlkName = `${xrefName}|${sBlk.name}`;
    const clonedEnts = [];
    for (const e of sBlk.entities || []) {
      if (e.deleted) continue;
      const pairs = cloneDxfPairs(e.dxf);
      const lyr = getDxfValue(pairs, 8) || '0';
      if (lyr !== '0') setDxfPair(pairs, 8, `${xrefName}|${lyr}`);
      clonedEnts.push(hostDb.addEntity(pairs, { inBlockDef: true }));
    }
    hostDb.ensureBlock(depBlkName, { basePoint: sBlk.basePoint, entities: clonedEnts });
  }

  // Clone source model space entities into the Xref block definition
  const newEnts = [];
  for (const e of srcDb.getTopLevelEntities()) {
    if (e.space.toUpperCase() !== 'MODEL') continue;
    const pairs = cloneDxfPairs(e.dxf);
    const lyr = getDxfValue(pairs, 8) || '0';
    if (lyr !== '0') setDxfPair(pairs, 8, `${xrefName}|${lyr}`);
    if (getDxfValue(pairs, 0) === 'INSERT') {
      const bn = getDxfValue(pairs, 2) || '';
      const sBlk = srcDb.tables.BLOCK.get(bn.toUpperCase());
      if (sBlk && sBlk.isXref) {
        if ((getDxfValue(sBlk.dxf, 70) & 8) === 8 || sBlk.isOverlay) continue; // skip nested overlay insert
      } else if (bn) {
        setDxfPair(pairs, 2, `${xrefName}|${bn}`);
      }
    }
    newEnts.push(hostDb.addEntity(pairs, { inBlockDef: true }));
  }

  blk.entities = newEnts;
  blk.isUnloaded = false;
  blk.xrefState = 'RESOLVED';
  const flags = (getDxfValue(blk.dxf, 70) || 4) | 4 | 32; // bit 4=xref, bit 32=resolved
  setDxfPair(blk.dxf, 70, flags);
  return { entityCount: newEnts.length, ...layerStats };
}

export function attachOrLoadXrefBlock(session, db, rawPath, {
  name = null,
  isOverlay = false,
  insPt = [0, 0, 0],
  sx = 1,
  sy = 1,
  rot = 0,
  placeInsert = true,
  visitedPaths = new Set()
} = {}) {
  const xrefName = name || baseNameNoExt(rawPath);
  const resolved = resolveXrefPathInVfs(session, db, rawPath);
  let flags = 4 | (isOverlay ? 8 : 0);
  const blk = db.ensureBlock(xrefName, {
    flags,
    isXref: true,
    isOverlay,
    xrefPath: rawPath,
    entities: []
  });
  blk.xrefPath = rawPath;
  blk.isOverlay = !!isOverlay;
  setDxfPair(blk.dxf, 1, rawPath);

  if (!resolved) {
    blk.xrefState = 'NOT_FOUND';
    setDxfPair(blk.dxf, 70, flags & ~32);
    session.print(`\nXref "${xrefName}" not found at "${rawPath}".\n`);
    return { ok: false, state: 'NOT_FOUND', block: blk };
  }

  const stat = session.vfs.stat(resolved);
  const bytes = session.vfs.readBytes(resolved);
  const srcDb = importDrawing(bytes, { name: resolved.split('\\').pop() });
  const nextVisited = new Set(visitedPaths);
  nextVisited.add(resolved.toLowerCase());
  const visretain = db.getSysvar('VISRETAIN') ?? 1;
  const stats = populateXrefBlockFromSource(session, db, blk, srcDb, visretain, nextVisited);
  blk.xrefResolvedPath = resolved;
  blk.xrefMtimeMs = stat?.mtimeMs ?? Date.now();
  blk.reloadCount = (blk.reloadCount || 0) + 1;

  let insertRec = null;
  if (placeInsert) {
    insertRec = db.addEntity([
      [0, 'INSERT'], [8, db.getSysvar('CLAYER') || '0'], [2, blk.name],
      [10, insPt], [41, sx], [42, sy], [43, 1.0], [50, rot], [66, 0]
    ]);
  }
  db.modified = true;
  return { ok: true, state: 'RESOLVED', block: blk, insert: insertRec, ...stats };
}

export function reloadXrefs(session, db, pattern = '*') {
  const visretain = Number(db.getSysvar('VISRETAIN') ?? 1);
  const matched = [];
  let reloaded = 0, missing = 0;

  for (const blk of db.tables.BLOCK.values()) {
    if (!blk.isXref) continue;
    if (!wcmatch(blk.name.toUpperCase(), String(pattern || '*').toUpperCase())) continue;
    matched.push(blk.name);
    const resolved = resolveXrefPathInVfs(session, db, blk.xrefPath);
    if (!resolved) {
      blk.xrefState = 'NOT_FOUND';
      setDxfPair(blk.dxf, 70, (getDxfValue(blk.dxf, 70) || 4) & ~32);
      session.print(`\n"${blk.name}" cannot be found (${blk.xrefPath || 'no path'}).\n`);
      missing++;
      continue;
    }
    const stat = session.vfs.stat(resolved);
    const bytes = session.vfs.readBytes(resolved);
    const srcDb = importDrawing(bytes, { name: resolved.split('\\').pop() });
    const stats = populateXrefBlockFromSource(session, db, blk, srcDb, visretain, new Set([resolved.toLowerCase()]));
    blk.xrefResolvedPath = resolved;
    blk.xrefMtimeMs = stat?.mtimeMs ?? Date.now();
    blk.reloadCount = (blk.reloadCount || 0) + 1;
    session.print(`\nReload Xref "${blk.name}": ${resolved}\n"${blk.name}" loaded.\n`);
    reloaded++;
    db.modified = true;
  }

  return { matched, reloaded, missing, visretain };
}

export function unloadXrefs(session, db, pattern = '*') {
  let count = 0;
  for (const blk of db.tables.BLOCK.values()) {
    if (!blk.isXref) continue;
    if (!wcmatch(blk.name.toUpperCase(), String(pattern || '*').toUpperCase())) continue;
    blk.isUnloaded = true;
    blk.xrefState = 'UNLOADED';
    blk.entities = [];
    setDxfPair(blk.dxf, 70, (getDxfValue(blk.dxf, 70) || 4) & ~32);
    session.print(`\n"${blk.name}" unloaded.\n`);
    count++;
    db.modified = true;
  }
  return count;
}

export function detachXrefs(session, db, pattern = '*') {
  const detached = new Set();
  for (const [k, blk] of [...db.tables.BLOCK.entries()]) {
    if (!blk.isXref) continue;
    if (!wcmatch(blk.name.toUpperCase(), String(pattern || '*').toUpperCase())) continue;
    db.tables.BLOCK.delete(k);
    detached.add(k);
    // Remove dependent layers
    const pref = k + '|';
    for (const lk of [...db.tables.LAYER.keys()]) {
      if (lk.startsWith(pref)) db.tables.LAYER.delete(lk);
    }
    session.print(`\n"${blk.name}" detached.\n`);
  }
  for (const e of db.getTopLevelEntities()) {
    if (getDxfValue(e.dxf, 0) === 'INSERT' && detached.has((getDxfValue(e.dxf, 2) || '').toUpperCase())) {
      db.entdel(e.id, false);
    }
  }
  if (detached.size > 0) db.modified = true;
  return detached.size;
}

export function bindXrefs(session, db, pattern = '*', insertStyle = false) {
  let count = 0;
  for (const blk of db.tables.BLOCK.values()) {
    if (!blk.isXref) continue;
    if (!wcmatch(blk.name.toUpperCase(), String(pattern || '*').toUpperCase())) continue;
    const pref = blk.name.toUpperCase() + '|';
    // Convert dependent layers
    for (const [lk, lrec] of [...db.tables.LAYER.entries()]) {
      if (!lk.startsWith(pref)) continue;
      const suffix = lrec.name.slice(blk.name.length + 1);
      const newName = insertStyle ? suffix : `${blk.name}$0$${suffix}`;
      const f = (getDxfValue(lrec.dxf, 70) || 0) & ~(16 | 32);
      setDxfPair(lrec.dxf, 70, f);
      if (!db.tables.LAYER.has(newName.toUpperCase())) {
        db.tables.LAYER.delete(lk);
        lrec.name = newName;
        setDxfPair(lrec.dxf, 2, newName);
        db.tables.LAYER.set(newName.toUpperCase(), lrec);
      } else {
        // Host already owns target layer (Insert-style merge) — remove obsolete dependent layer!
        db.tables.LAYER.delete(lk);
      }
      for (const be of blk.entities || []) {
        if ((getDxfValue(be.dxf, 8) || '').toUpperCase() === lk) setDxfPair(be.dxf, 8, newName);
      }
    }
    // Convert dependent helper blocks (<XREF>|<SUBBLK> -> <XREF>$0$<SUBBLK> or <SUBBLK>)
    for (const [bk, brec] of [...db.tables.BLOCK.entries()]) {
      if (!bk.startsWith(pref)) continue;
      const suffix = brec.name.slice(blk.name.length + 1);
      const newBlkName = insertStyle ? suffix : `${blk.name}$0$${suffix}`;
      if (!db.tables.BLOCK.has(newBlkName.toUpperCase())) {
        db.tables.BLOCK.delete(bk);
        brec.name = newBlkName;
        setDxfPair(brec.dxf, 2, newBlkName);
        db.tables.BLOCK.set(newBlkName.toUpperCase(), brec);
      } else {
        db.tables.BLOCK.delete(bk);
      }
      for (const be of blk.entities || []) {
        if (getDxfValue(be.dxf, 0) === 'INSERT' && (getDxfValue(be.dxf, 2) || '').toUpperCase() === bk) {
          setDxfPair(be.dxf, 2, newBlkName);
        }
      }
    }
    blk.isXref = false;
    blk.isOverlay = false;
    blk.xrefPath = '';
    blk.xrefState = 'BOUND';
    setDxfPair(blk.dxf, 70, 0);
    blk.dxf = blk.dxf.filter(([c]) => c !== 1);
    count++;
    db.modified = true;
  }
  return count;
}
