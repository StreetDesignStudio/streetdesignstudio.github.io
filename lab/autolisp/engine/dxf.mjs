/**
 * ASCII DXF Importer & Exporter (AutoCAD R2000 / AC1015 compatible).
 * Preserves exact group-code fidelity for layers, blocks, entities, viewports,
 * bulged LWPOLYLINEs, TEXT, MTEXT, INSERT+ATTRIB, ARC, CIRCLE, LINE, ELLIPSE,
 * SPLINE, DIMENSION, MULTILEADER, HATCH, IMAGE, WIPEOUT, RAY, XLINE.
 * Plain ES module, zero DOM or Node dependencies.
 */
import { DrawingDatabase } from './database.mjs';
import { getDxfValue } from './geometry.mjs';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function isDxfAngleCode(entityType, code) {
  if (code === 50 && (entityType === 'ARC' || entityType === 'TEXT' || entityType === 'MTEXT' ||
      entityType === 'ATTDEF' || entityType === 'ATTRIB' || entityType === 'INSERT' ||
      entityType === 'DIMENSION' || entityType === 'POINT')) return true;
  if (code === 51 && (entityType === 'ARC' || entityType === 'TEXT' || entityType === 'ATTDEF' ||
      entityType === 'ATTRIB' || entityType === 'VIEWPORT')) return true;
  if (code === 52 && (entityType === 'HATCH' || entityType === 'DIMENSION')) return true;
  if (code === 53 && entityType === 'DIMENSION') return true;
  return false;
}

function parseDxfValue(code, raw) {
  const s = raw.trim();
  if ((code >= 10 && code <= 59) || (code >= 140 && code <= 149) || (code >= 210 && code <= 239) ||
      (code >= 460 && code <= 469) || (code >= 1010 && code <= 1059)) {
    const n = parseFloat(s);
    return Number.isNaN(n) ? 0.0 : n;
  }
  if ((code >= 60 && code <= 79) || (code >= 90 && code <= 99) || (code >= 170 && code <= 179) ||
      (code >= 270 && code <= 299) || (code >= 370 && code <= 389) || (code >= 400 && code <= 409) ||
      (code >= 420 && code <= 429) || (code >= 440 && code <= 449) || code === 1070 || code === 1071) {
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? 0 : n;
  }
  return s;
}

function splitEntityAndXdata(rawPairs, entityType) {
  const mainRaw = [];
  const xdataMap = new Map();
  let curApp = null;
  let curList = null;

  for (let i = 0; i < rawPairs.length; i++) {
    const [code, val] = rawPairs[i];
    if (code === 1001) {
      curApp = String(val);
      curList = [];
      xdataMap.set(curApp, curList);
    } else if (curApp && code >= 1000 && code <= 1071) {
      // Collapse 1010/1020/1030, 1011/1021/1031, 1012/1022/1032, 1013/1023/1033 point triples
      if (code >= 1010 && code <= 1013 && i + 2 < rawPairs.length &&
          rawPairs[i + 1][0] === code + 10 && rawPairs[i + 2][0] === code + 20) {
        curList.push([code, [val, rawPairs[i + 1][1], rawPairs[i + 2][1]]]);
        i += 2;
      } else {
        curList.push([code, val]);
      }
    } else {
      curApp = null;
      mainRaw.push([code, isDxfAngleCode(entityType, code) ? val * DEG_TO_RAD : val]);
    }
  }
  return { dxf: collapsePointTriples(mainRaw, entityType), xdata: xdataMap };
}

/**
 * Combine flat DXF pairs (10,20,30 -> 10:[x,y,z], 11,21,31 -> 11:[x,y,z], 210,220,230 -> 210:[x,y,z])
 * while preserving repeated vertices (code 10 + 20 on LWPOLYLINE) in exact sequence!
 */
function collapsePointTriples(rawPairs, entityType) {
  const out = [];
  let i = 0;
  while (i < rawPairs.length) {
    const [code, val] = rawPairs[i];
    const isPointStart = (code >= 10 && code <= 18) || code === 210;
    if (isPointStart) {
      const yCode = code + 10;
      const zCode = code + 20;
      let y = 0, z = 0, hasY = false, hasZ = false;
      if (i + 1 < rawPairs.length && rawPairs[i + 1][0] === yCode) {
        y = rawPairs[i + 1][1];
        hasY = true;
        i++;
      }
      if (i + 1 < rawPairs.length && rawPairs[i + 1][0] === zCode) {
        z = rawPairs[i + 1][1];
        hasZ = true;
        i++;
      }
      if (hasY) {
        if (entityType === 'LWPOLYLINE' && code === 10 && !hasZ) {
          out.push([code, [val, y]]);
        } else {
          out.push([code, [val, y, z]]);
        }
      } else {
        out.push([code, val]);
      }
    } else {
      out.push([code, val]);
    }
    i++;
  }
  return out;
}

export function importDxf(text, dbOpts = {}) {
  const effectiveOpts = (dbOpts.titled === undefined && dbOpts.name && !/^drawing\d*\.dwg$/i.test(String(dbOpts.name)))
    ? { ...dbOpts, titled: true }
    : dbOpts;
  const db = new DrawingDatabase(effectiveOpts);
  const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push([code, parseDxfValue(code, lines[i + 1])]);
  }

  let i = 0;
  const n = pairs.length;
  let section = null;

  while (i < n) {
    const [code, val] = pairs[i];
    if (code === 0 && val === 'SECTION') {
      i++;
      if (i < n && pairs[i][0] === 2) {
        section = String(pairs[i][1]).toUpperCase();
        i++;
      }
      continue;
    }
    if (code === 0 && val === 'ENDSEC') {
      section = null;
      i++;
      continue;
    }
    if (code === 0 && val === 'EOF') break;

    if (section === 'HEADER') {
      if (code === 9) {
        const varName = String(val).replace(/^\$/, '').toUpperCase();
        i++;
        const vPairs = [];
        while (i < n && pairs[i][0] !== 9 && pairs[i][0] !== 0) {
          vPairs.push(pairs[i++]);
        }
        const collapsed = collapsePointTriples(vPairs, 'HEADER');
        if (collapsed.length > 0) {
          const v = collapsed[0][1];
          if (['CLAYER', 'TEXTSTYLE', 'TEXTSIZE', 'TILEMODE', 'INSUNITS', 'UCSORG', 'UCSXDIR', 'UCSYDIR', 'LTSCALE', 'DIMSCALE', 'INSBASE', 'LIMMIN', 'LIMMAX', 'ELEVATION', 'LUNITS', 'LUPREC'].includes(varName)) {
            if (varName === 'CLAYER') db.ensureLayer(String(v));
            const stored = (varName === 'LIMMIN' || varName === 'LIMMAX') && Array.isArray(v)
              ? [Number(v[0]) || 0, Number(v[1]) || 0]
              : v;
            db.sysvars.set(varName, stored);
          }
        }
        continue;
      }
      i++;
      continue;
    }

    if (section === 'TABLES') {
      if (code === 0 && val === 'LAYER') {
        i++;
        const lp = [];
        while (i < n && pairs[i][0] !== 0) lp.push(pairs[i++]);
        const name = getDxfValue(lp, 2);
        if (name) {
          const lyr = db.ensureLayer(name, {
            flags: getDxfValue(lp, 70) ?? 0,
            color: getDxfValue(lp, 62) ?? 7,
            linetype: getDxfValue(lp, 6) || 'Continuous',
            plottable: getDxfValue(lp, 290) ?? 1,
            lineweight: getDxfValue(lp, 370) ?? -3
          });
          const rgb = getDxfValue(lp, 420);
          if (rgb !== undefined) lyr.dxf.push([420, rgb]);
          const cb = getDxfValue(lp, 430);
          if (cb !== undefined) lyr.dxf.push([430, cb]);
        }
        continue;
      }
      if (code === 0 && val === 'LTYPE') {
        i++;
        const lp = [];
        while (i < n && pairs[i][0] !== 0) lp.push(pairs[i++]);
        const name = getDxfValue(lp, 2);
        if (name) {
          const lt = db.ensureLinetype(name, { description: getDxfValue(lp, 3) || '' });
          const patLen = getDxfValue(lp, 40);
          if (patLen !== undefined) {
            const idx = lt.dxf.findIndex(([c]) => c === 40);
            if (idx >= 0) lt.dxf[idx] = [40, patLen]; else lt.dxf.push([40, patLen]);
          }
          const dashes = lp.filter(([c]) => c === 49);
          if (dashes.length > 0) {
            const idx73 = lt.dxf.findIndex(([c]) => c === 73);
            if (idx73 >= 0) lt.dxf[idx73] = [73, dashes.length]; else lt.dxf.push([73, dashes.length]);
            for (const d of dashes) lt.dxf.push([49, d[1]]);
          }
        }
        continue;
      }
      if (code === 0 && val === 'STYLE') {
        i++;
        const sp = [];
        while (i < n && pairs[i][0] !== 0) sp.push(pairs[i++]);
        const name = getDxfValue(sp, 2);
        if (name) {
          const st = db.ensureStyle(name, {
            font: getDxfValue(sp, 3) || 'txt.shx',
            height: getDxfValue(sp, 40) ?? 0
          });
          const wf = getDxfValue(sp, 41);
          if (wf !== undefined) {
            const idx = st.dxf.findIndex(([c]) => c === 41);
            if (idx >= 0) st.dxf[idx] = [41, wf]; else st.dxf.push([41, wf]);
          }
          const ob = getDxfValue(sp, 50);
          if (ob !== undefined) {
            const idx = st.dxf.findIndex(([c]) => c === 50);
            if (idx >= 0) st.dxf[idx] = [50, ob * DEG_TO_RAD]; else st.dxf.push([50, ob * DEG_TO_RAD]);
          }
          const bf = getDxfValue(sp, 4);
          if (bf) {
            const idx = st.dxf.findIndex(([c]) => c === 4);
            if (idx >= 0) st.dxf[idx] = [4, bf]; else st.dxf.push([4, bf]);
          }
        }
        continue;
      }
      if (code === 0 && val === 'DIMSTYLE') {
        i++;
        const dp = [];
        while (i < n && pairs[i][0] !== 0) dp.push(pairs[i++]);
        const name = getDxfValue(dp, 2);
        if (name) {
          const ds = db.ensureDimStyle(name);
          for (const [c, v] of dp) {
            if (c === 0 || c === 2 || c === 5 || c === 105) continue;
            const idx = ds.dxf.findIndex(([kc]) => kc === c);
            if (idx >= 0) ds.dxf[idx] = [c, v]; else ds.dxf.push([c, v]);
          }
        }
        continue;
      }
      if (code === 0 && val === 'UCS') {
        i++;
        const up = [];
        while (i < n && pairs[i][0] !== 0) up.push(pairs[i++]);
        const cup = collapsePointTriples(up, 'UCS');
        const name = getDxfValue(cup, 2);
        if (name) {
          const org = getDxfValue(cup, 10) || [0, 0, 0];
          const xdir = getDxfValue(cup, 11) || [1, 0, 0];
          const ydir = getDxfValue(cup, 12) || [0, 1, 0];
          db.tables.UCS.set(name.toUpperCase(), {
            name, org, xdir, ydir,
            dxf: [[0, 'UCS'], [2, name], [70, 0], [10, org], [11, xdir], [12, ydir]]
          });
        }
        continue;
      }
      if (code === 0 && val === 'VIEW') {
        i++;
        const vp = [];
        while (i < n && pairs[i][0] !== 0) vp.push(pairs[i++]);
        const cvp = collapsePointTriples(vp, 'VIEW');
        const name = getDxfValue(cvp, 2);
        if (name) {
          db.tables.VIEW.set(name.toUpperCase(), {
            name,
            dxf: [[0, 'VIEW'], ...cvp]
          });
        }
        continue;
      }
      if (code === 0 && val === 'APPID') {
        i++;
        const ap = [];
        while (i < n && pairs[i][0] !== 0) ap.push(pairs[i++]);
        const name = getDxfValue(ap, 2);
        if (name) db.registerAppId(name);
        continue;
      }
      i++;
      continue;
    }

    if (section === 'BLOCKS') {
      if (code === 0 && val === 'BLOCK') {
        i++;
        const bp = [];
        while (i < n && pairs[i][0] !== 0) bp.push(pairs[i++]);
        const cbp = collapsePointTriples(bp, 'BLOCK');
        const bname = getDxfValue(cbp, 2);
        const flags = getDxfValue(cbp, 70) ?? 0;
        const basePt = getDxfValue(cbp, 10) || [0, 0, 0];
        const xrefPath = getDxfValue(cbp, 1) || '';
        const blkEntities = [];
        while (i < n && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDBLK')) {
          if (pairs[i][0] === 0) {
            const etype = String(pairs[i][1]).toUpperCase();
            i++;
            const ep = [[0, etype]];
            while (i < n && pairs[i][0] !== 0) ep.push(pairs[i++]);
            const { dxf: cep, xdata } = splitEntityAndXdata(ep, etype);
            for (const app of xdata.keys()) db.registerAppId(app);
            const rec = db.addEntity(cep, { inBlockDef: true, xdata });
            blkEntities.push(rec);
          } else {
            i++;
          }
        }
        if (i < n && pairs[i][0] === 0 && pairs[i][1] === 'ENDBLK') {
          i++;
          while (i < n && pairs[i][0] !== 0) i++;
        }
        if (bname && !bname.toUpperCase().startsWith('*MODEL_SPACE') && !bname.toUpperCase().startsWith('*PAPER_SPACE')) {
          db.ensureBlock(bname, {
            flags,
            basePoint: basePt,
            xrefPath,
            isXref: (flags & 4) === 4 || (flags & 8) === 8 || !!xrefPath,
            entities: blkEntities
          });
        }
        continue;
      }
      i++;
      continue;
    }

    if (section === 'ENTITIES') {
      if (code === 0) {
        const etype = String(val).toUpperCase();
        i++;
        const ep = [[0, etype]];
        while (i < n && pairs[i][0] !== 0) ep.push(pairs[i++]);
        const { dxf: cep, xdata } = splitEntityAndXdata(ep, etype);
        for (const app of xdata.keys()) db.registerAppId(app);
        const space = getDxfValue(cep, 410) || (getDxfValue(cep, 67) === 1 ? 'Layout1' : 'Model');
        if (space.toUpperCase() !== 'MODEL') db.ensureLayout(space);

        if ((etype === 'ATTRIB' || etype === 'VERTEX') && db._importComplex) {
          const sub = db.addEntity(cep, { parentId: db._importComplex.id, space, xdata });
          db._importComplex.subentities.push(sub.id);
        } else if (etype === 'SEQEND' && db._importComplex) {
          const sub = db.addEntity(cep, { parentId: db._importComplex.id, space, xdata });
          db._importComplex.subentities.push(sub.id);
          db._importComplex = null;
        } else {
          const rec = db.addEntity(cep, { space, xdata });
          if (etype === 'VIEWPORT' && xdata.size > 0) db.syncViewportFrozenFromXdata(rec);
          if (etype === 'POLYLINE' || (etype === 'INSERT' && getDxfValue(cep, 66) === 1)) {
            rec.subentities = [];
            db._importComplex = rec;
          }
        }
        continue;
      }
      i++;
      continue;
    }

    i++;
  }
  delete db._importComplex;
  db.modified = false;
  return db;
}

function pushPair(lines, code, val) {
  if (val === undefined || val === null) return;
  if (Array.isArray(val)) {
    lines.push(String(code), formatDxfNum(val[0]));
    if (val.length >= 2) lines.push(String(code + 10), formatDxfNum(val[1]));
    if (val.length >= 3) lines.push(String(code + 20), formatDxfNum(val[2]));
    return;
  }
  if (typeof val === 'number') {
    const isReal = (code >= 40 && code <= 59) || (code >= 140 && code <= 149) || (code >= 210 && code <= 239) || !Number.isInteger(val);
    lines.push(String(code), isReal ? formatDxfNum(val) : String(Math.trunc(val)));
    return;
  }
  lines.push(String(code), String(val));
}

function formatDxfNum(n) {
  if (!Number.isFinite(n)) return '0.0';
  const s = Number(n.toFixed(12)).toString();
  return s.includes('.') || s.includes('e') ? s : s + '.0';
}

export function exportDxf(db) {
  const lines = [];
  const p = (c, v) => pushPair(lines, c, v);

  // HEADER
  p(0, 'SECTION'); p(2, 'HEADER');
  p(9, '$ACADVER'); p(1, 'AC1015');
  p(9, '$INSUNITS'); p(70, db.getSysvar('INSUNITS') ?? 2);
  p(9, '$INSBASE'); p(10, db.getSysvar('INSBASE') || [0, 0, 0]);
  p(9, '$LIMMIN'); p(10, (db.getSysvar('LIMMIN') || [0, 0]).slice(0, 2));
  p(9, '$LIMMAX'); p(10, (db.getSysvar('LIMMAX') || [12, 9]).slice(0, 2));
  p(9, '$ELEVATION'); p(40, db.getSysvar('ELEVATION') ?? 0.0);
  p(9, '$LUNITS'); p(70, db.getSysvar('LUNITS') ?? 2);
  p(9, '$LUPREC'); p(70, db.getSysvar('LUPREC') ?? 4);
  p(9, '$CLAYER'); p(8, db.getSysvar('CLAYER') || '0');
  p(9, '$TEXTSIZE'); p(40, db.getSysvar('TEXTSIZE') ?? 2.5);
  p(9, '$TEXTSTYLE'); p(7, db.getSysvar('TEXTSTYLE') || 'Standard');
  p(9, '$UCSORG'); p(10, db.getSysvar('UCSORG') || [0, 0, 0]);
  p(9, '$UCSXDIR'); p(10, db.getSysvar('UCSXDIR') || [1, 0, 0]);
  p(9, '$UCSYDIR'); p(10, db.getSysvar('UCSYDIR') || [0, 1, 0]);
  p(9, '$TILEMODE'); p(70, db.getSysvar('TILEMODE') ?? 1);
  p(9, '$LTSCALE'); p(40, db.getSysvar('LTSCALE') ?? 1.0);
  p(9, '$DIMSCALE'); p(40, db.getSysvar('DIMSCALE') ?? 1.0);
  p(0, 'ENDSEC');

  // TABLES
  p(0, 'SECTION'); p(2, 'TABLES');
  // LTYPE table
  p(0, 'TABLE'); p(2, 'LTYPE'); p(70, db.tables.LTYPE.size);
  for (const lt of db.tables.LTYPE.values()) {
    for (const [c, v] of lt.dxf) p(c, v);
  }
  p(0, 'ENDTAB');
  // LAYER table
  p(0, 'TABLE'); p(2, 'LAYER'); p(70, db.tables.LAYER.size);
  for (const l of db.tables.LAYER.values()) {
    for (const [c, v] of l.dxf) p(c, v);
  }
  p(0, 'ENDTAB');
  // STYLE table
  p(0, 'TABLE'); p(2, 'STYLE'); p(70, db.tables.STYLE.size);
  for (const st of db.tables.STYLE.values()) {
    for (const [c, v] of st.dxf) p(c, c === 50 ? v * RAD_TO_DEG : v);
  }
  p(0, 'ENDTAB');
  // DIMSTYLE table
  if (db.tables.DIMSTYLE?.size > 0) {
    p(0, 'TABLE'); p(2, 'DIMSTYLE'); p(70, db.tables.DIMSTYLE.size);
    for (const ds of db.tables.DIMSTYLE.values()) {
      for (const [c, v] of ds.dxf) p(c, v);
    }
    p(0, 'ENDTAB');
  }
  // UCS table
  if (db.tables.UCS?.size > 0) {
    p(0, 'TABLE'); p(2, 'UCS'); p(70, db.tables.UCS.size);
    for (const u of db.tables.UCS.values()) {
      for (const [c, v] of u.dxf) p(c, v);
    }
    p(0, 'ENDTAB');
  }
  // VIEW table
  if (db.tables.VIEW?.size > 0) {
    p(0, 'TABLE'); p(2, 'VIEW'); p(70, db.tables.VIEW.size);
    for (const vw of db.tables.VIEW.values()) {
      for (const [c, v] of vw.dxf) p(c, v);
    }
    p(0, 'ENDTAB');
  }
  // APPID table
  p(0, 'TABLE'); p(2, 'APPID'); p(70, db.tables.APPID.size);
  for (const app of db.tables.APPID.values()) {
    for (const [c, v] of app.dxf) p(c, v);
  }
  p(0, 'ENDTAB');
  p(0, 'ENDSEC');

  const emitEntity = (ent) => {
    const etype = getDxfValue(ent.dxf, 0);
    for (const [c, v] of ent.dxf) {
      if (c === -1) continue;
      p(c, isDxfAngleCode(etype, c) ? v * RAD_TO_DEG : v);
    }
    if (ent.xdata && ent.xdata.size > 0) {
      for (const [appName, xpairs] of ent.xdata.entries()) {
        p(1001, appName);
        for (const [xc, xv] of xpairs) p(xc, xv);
      }
    }
    if (etype === 'VIEWPORT' && ent.vpFrozenLayers?.size > 0 && !(ent.xdata && [...ent.xdata.keys()].some(k => k.toUpperCase() === 'ACAD'))) {
      p(1001, 'ACAD');
      for (const [xc, xv] of db.getViewportAcadXdata(ent)) p(xc, xv);
    }
  };

  // BLOCKS
  p(0, 'SECTION'); p(2, 'BLOCKS');
  for (const blk of db.tables.BLOCK.values()) {
    if (blk.isLayout) continue;
    p(0, 'BLOCK'); p(5, blk.handle); p(8, '0'); p(2, blk.name);
    p(70, getDxfValue(blk.dxf, 70) ?? 0);
    p(10, blk.basePoint || [0, 0, 0]);
    p(3, blk.name);
    p(1, blk.xrefPath || '');
    for (const be of blk.entities) {
      if (be.deleted) continue;
      emitEntity(be);
    }
    p(0, 'ENDBLK'); p(8, '0');
  }
  p(0, 'ENDSEC');

  // ENTITIES — emit top-level entities with their complex subentities (ATTRIB/VERTEX + SEQEND) grouped contiguously!
  p(0, 'SECTION'); p(2, 'ENTITIES');
  for (const ent of db.entities) {
    if (ent.deleted || ent.parentId) continue;
    emitEntity(ent);
    if (Array.isArray(ent.subentities) && ent.subentities.length > 0) {
      const subs = ent.subentities.map(id => db.getEntityById(id)).filter(s => s && !s.deleted);
      const nonSeq = subs.filter(s => getDxfValue(s.dxf, 0) !== 'SEQEND');
      const seqEnds = subs.filter(s => getDxfValue(s.dxf, 0) === 'SEQEND');
      for (const s of nonSeq) emitEntity(s);
      for (const s of seqEnds) emitEntity(s);
    }
  }
  p(0, 'ENDSEC');
  p(0, 'EOF');

  return lines.join('\n') + '\n';
}
