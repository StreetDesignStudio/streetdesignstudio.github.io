/**
 * High-DPI Interactive HTML5 CAD Canvas Renderer for the SDS AutoLISP Test Lab.
 * Supports:
 * - All DXF entity types (LINE, ARC, CIRCLE, LWPOLYLINE w/ true bulged arcs, POLYLINE,
 *   TEXT, MTEXT w/ background mask, MULTILEADER, DIMENSION, INSERT resolving block defs
 *   including MUTCD pavement arrows + ATTRIB, HATCH, VIEWPORT, ELLIPSE, SPLINE, RAY, XLINE, POINT, SOLID)
 * - Pan, wheel zoom toward cursor, zoom extents, synchronized dual viewports (Before/After)
 * - Real-time Object Snap (OSNAP: Endpoint, Midpoint, Center, Nearest) magnetic markers
 * - Rubber-band vector + HUD distance/angle for GETPOINT/GETCORNER & live GRREAD preview
 * - Transient grdraw/grvecs overlay graphics
 * - Changed-entity highlighting (Added = Emerald/Mint, Modified = Orange, Deleted = Crimson ghost, Selected = Sky Blue)
 * - Click & window/crossing box selection + entity picking (ENTSEL/NENTSEL/SSGET)
 */

const ACI_DARK = {
  1: '#FF4D4F', 2: '#FFD633', 3: '#52E07A', 4: '#38D9F5', 5: '#5C9DFF',
  6: '#E86DFF', 7: '#EEF4F6', 8: '#8D9AA6', 9: '#C1CCD6',
  10: '#FF5252', 20: '#FF8A4C', 30: '#FFA940', 40: '#FFD666',
  50: '#D3F261', 60: '#95DE64', 70: '#5CDBD3', 80: '#69C0FF',
  90: '#85A5FF', 100: '#B37FEB', 140: '#568CBB', 150: '#69B1FF',
  210: '#FF85C0', 250: '#667582', 251: '#8695A3', 252: '#A7B5C2',
  253: '#C4D0DA', 254: '#DFE7EE', 255: '#FFFFFF'
};
const ACI_PAPER = {
  1: '#C8232C', 2: '#A87700', 3: '#0E7A4B', 4: '#007C91', 5: '#1F5DA8',
  6: '#9A2BA8', 7: '#00242E', 8: '#5C6C73', 9: '#7D8D94',
  10: '#C8232C', 20: '#C44D16', 30: '#B86200', 40: '#9C7A00',
  50: '#5A7D12', 60: '#2E7D32', 70: '#00796B', 80: '#1565C0',
  90: '#283593', 100: '#6A1B9A', 140: '#356996', 150: '#1976D2',
  210: '#AD1457', 250: '#495860', 251: '#65757D', 252: '#82929A',
  253: '#9FADB5', 254: '#BCC8CF', 255: '#D6DFE4'
};

function dxfVal(pairs, code, fallback = null) {
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === code) return pairs[i][1];
  }
  return fallback;
}

function extractLwVerts(pairs) {
  const verts = [];
  let cur = null;
  for (const [c, v] of pairs) {
    if (c === 10) {
      if (cur) verts.push(cur);
      cur = { x: Array.isArray(v) ? v[0] : Number(v), y: Array.isArray(v) ? v[1] : 0, bulge: 0 };
    } else if (c === 20 && cur) {
      cur.y = Number(v);
    } else if (c === 42 && cur) {
      cur.bulge = Number(v);
    }
  }
  if (cur) verts.push(cur);
  return verts;
}

function bulgeToArc(p1, p2, bulge) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9 || Math.abs(bulge) < 1e-9) return null;
  const theta = 4 * Math.atan(bulge);
  const r = Math.abs(chord / (2 * Math.sin(theta / 2)));
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const h = (chord / 2) * (1 - bulge * bulge) / (2 * bulge);
  const ux = -dy / chord;
  const uy = dx / chord;
  const cx = mx + ux * h;
  const cy = my + uy * h;
  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  return { cx, cy, r, a1, a2, ccw: bulge > 0 };
}

function stripMtextCodes(raw) {
  return String(raw || '')
    .replace(/\\P/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '');
}

function transformPt(pt, insX, insY, sx, sy, rot) {
  const x = pt[0] * sx;
  const y = pt[1] * sy;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [insX + x * c - y * s, insY + x * s + y * c];
}

function pointSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return { dist: Math.hypot(px - x1, py - y1), nx: x1, ny: y1 };
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const nx = x1 + t * dx;
  const ny = y1 + t * dy;
  return { dist: Math.hypot(px - nx, py - ny), nx, ny };
}

export class CadCanvas {
  constructor(canvas, {
    paperMode = false,
    osnapEnabled = true,
    interactive = true,
    onCoord = null,
    onEntityClick = null,
    onDynamicGripClick = null,
    onSelectionChange = null,
    onViewChange = null
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.paperMode = paperMode;
    this.osnapEnabled = osnapEnabled;
    this.interactive = interactive;
    this.onCoord = onCoord;
    this.onEntityClick = onEntityClick;
    this.onDynamicGripClick = onDynamicGripClick;
    this.onSelectionChange = onSelectionChange;
    this.onViewChange = onViewChange;
    this.hoverGrip = null;

    this.scene = null;
    this.diff = null; // { addedIds: Set, modifiedIds: Set, deletedEntities: [] }
    this.transientGraphics = [];
    this.spaceOverride = null;

    // Camera: world center (cx, cy) & scale (pixels per world unit)
    this.cx = 80;
    this.cy = 35;
    this.scale = 4;
    this.w = 600;
    this.h = 360;

    // Interaction state
    this.mode = 'idle'; // 'idle' | 'pan' | 'pick_point' | 'pick_corner' | 'pick_entity' | 'select_set' | 'grread'
    this.basePoint = null;
    this.rubberShape = null;
    this.promptCallback = null;
    this.grreadCallback = null;
    this.selectedIds = new Set();
    this.hoverEntityId = null;
    this.cursorWorld = [0, 0];
    this.cursorScreen = [0, 0];
    this.activeSnap = null; // { kind: 'END'|'MID'|'CEN'|'NEA', x, y }
    this.isPanning = false;
    this.panStart = null;
    this.boxStartWorld = null;
    this.boxStartScreen = null;
    this.lastGrreadMs = 0;
    this.syncPeers = [];
    this._suppressSync = false;
    this._userNavigated = false;

    this._bindEvents();
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(canvas);
    this.resize();
  }

  destroy() {
    this._resizeObserver.disconnect();
  }

  linkSyncPeer(other) {
    if (!this.syncPeers.includes(other)) this.syncPeers.push(other);
    if (!other.syncPeers.includes(this)) other.syncPeers.push(this);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(100, Math.round(rect.height));
    const sizeChanged = this.w !== w || this.h !== h;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    if (sizeChanged && this.scene && !this._userNavigated) {
      this.zoomExtents(true);
    } else {
      this.render();
    }
  }

  worldToScreen(wx, wy) {
    return [
      this.w / 2 + (wx - this.cx) * this.scale,
      this.h / 2 - (wy - this.cy) * this.scale
    ];
  }

  screenToWorld(sx, sy) {
    return [
      this.cx + (sx - this.w / 2) / this.scale,
      this.cy - (sy - this.h / 2) / this.scale
    ];
  }

  setPaperMode(flag) {
    this.paperMode = !!flag;
    this.render();
  }

  setOsnap(flag) {
    this.osnapEnabled = !!flag;
    this.render();
  }

  setSpaceOverride(space) {
    this.spaceOverride = space;
    this.zoomExtents();
  }

  setScene(scene, { fit = false, diff = null, beforeScene = null } = {}) {
    this.scene = scene;
    if (scene && Array.isArray(scene.selectedIds)) {
      this.selectedIds = new Set(scene.selectedIds);
    }
    if (diff) {
      const addedIds = new Set((diff.added || []).map(x => x.id));
      const modifiedIds = new Set((diff.modified || []).map(x => x.id));
      const deletedIds = new Set((diff.deleted || []).map(x => x.id));
      const deletedEntities = beforeScene
        ? (beforeScene.entities || []).filter(e => deletedIds.has(e.id))
        : [];
      this.diff = { addedIds, modifiedIds, deletedIds, deletedEntities };
    } else {
      this.diff = null;
    }
    if (fit) {
      this._userNavigated = false;
      this.zoomExtents(true);
    } else {
      this.render();
    }
  }

  setTransientGraphics(items) {
    this.transientGraphics = Array.isArray(items) ? items : [];
    this.render();
  }

  setInteractionMode(mode, { basePoint = null, rubberShape = null, onPick = null, onGrread = null } = {}) {
    this.mode = mode || 'idle';
    this.basePoint = basePoint;
    this.rubberShape = rubberShape;
    this.promptCallback = onPick;
    this.grreadCallback = onGrread;
    this.activeSnap = null;
    this.boxStartScreen = null;
    this.boxStartWorld = null;
    this.canvas.style.cursor =
      mode === 'pan' ? 'grab' :
      mode === 'pick_point' || mode === 'pick_corner' || mode === 'grread' ? 'crosshair' :
      mode === 'pick_entity' || mode === 'select_set' ? 'pointer' :
      'default';
    this.render();
  }

  _activeSpace() {
    if (this.spaceOverride) return this.spaceOverride;
    return this.scene?.space || 'Model';
  }

  _visibleEntities() {
    if (!this.scene) return [];
    const targetSpace = this._activeSpace();
    const layers = this.scene.layers || {};
    return (this.scene.entities || []).filter(ent => {
      const sp = ent.space || 'Model';
      if (sp.toUpperCase() !== targetSpace.toUpperCase()) return false;
      const layName = dxfVal(ent.dxf, 8, '0');
      const lay = layers[layName] || Object.values(layers).find(l => l.name.toUpperCase() === String(layName).toUpperCase());
      if (lay && (lay.off || lay.frozen)) return false;
      return true;
    });
  }

  _entityBounds(ent) {
    const t = dxfVal(ent.dxf, 0);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };
    if (t === 'LINE') {
      const p1 = dxfVal(ent.dxf, 10, [0, 0]);
      const p2 = dxfVal(ent.dxf, 11, [0, 0]);
      add(p1[0], p1[1]); add(p2[0], p2[1]);
    } else if (t === 'CIRCLE') {
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const r = Number(dxfVal(ent.dxf, 40, 1)) || 1;
      add(c[0] - r, c[1] - r); add(c[0] + r, c[1] + r);
    } else if (t === 'ARC') {
      // Group 50 & 51 are stored in RADIANS in DrawingDatabase (matching AutoCAD entget).
      // Compute tight bounding box of only the swept CCW arc (not the full circle).
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const r = Number(dxfVal(ent.dxf, 40, 1)) || 1;
      const TWO_PI = Math.PI * 2;
      const normRad = (a) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
      const a1 = normRad(Number(dxfVal(ent.dxf, 50, 0)));
      const a2 = normRad(Number(dxfVal(ent.dxf, 51, Math.PI / 2)));
      const sweep = a2 > a1 ? (a2 - a1) : (TWO_PI - a1 + a2);
      const addRad = (rad) => add(c[0] + r * Math.cos(rad), c[1] + r * Math.sin(rad));
      addRad(a1);
      addRad(a2);
      for (const card of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
        const rel = normRad(card - a1);
        if (rel > 1e-6 && rel < sweep - 1e-6) addRad(card);
      }
    } else if (t === 'ELLIPSE') {
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const m = dxfVal(ent.dxf, 11, [5, 0]);
      const r = Math.hypot(m[0], m[1]) || 5;
      add(c[0] - r, c[1] - r); add(c[0] + r, c[1] + r);
    } else if (t === 'LWPOLYLINE' || t === 'HATCH' || t === 'WIPEOUT') {
      const verts = extractLwVerts(ent.dxf);
      for (const v of verts) add(v.x, v.y);
    } else if (t === 'POLYLINE' && ent.subentities) {
      for (const s of ent.subentities) {
        if (dxfVal(s.dxf, 0) === 'VERTEX') {
          const p = dxfVal(s.dxf, 10, [0, 0]);
          add(p[0], p[1]);
        }
      }
    } else if (t === 'SPLINE') {
      for (const [c, v] of ent.dxf) {
        if ((c === 10 || c === 11) && Array.isArray(v)) add(v[0], v[1]);
      }
    } else if (t === 'TEXT' || t === 'MTEXT' || t === 'POINT') {
      const p = dxfVal(ent.dxf, 10, [0, 0]);
      const h = Number(dxfVal(ent.dxf, 40, 2.5)) || 2.5;
      const lines = stripMtextCodes(dxfVal(ent.dxf, 1, '')).split('\n');
      const maxLen = Math.max(4, ...lines.map(l => l.length));
      const estW = maxLen * h * 0.68;
      const estH = lines.length * h * 1.35;
      const rot = Number(dxfVal(ent.dxf, 50, 0)) || 0;
      const f71 = t === 'TEXT' ? (dxfVal(ent.dxf, 71, 0) || 0) : 0;
      const xMinL = (f71 & 2) ? -estW - h : -h * 0.8;
      const xMaxL = (f71 & 2) ? h * 0.8 : estW + h;
      const yMinL = (f71 & 4) ? -estH - h * 0.6 : -estH * 0.5 - h * 0.4;
      const yMaxL = (f71 & 4) ? h * 0.8 : estH + h * 0.6;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      for (const [lx, ly] of [[xMinL, yMinL], [xMaxL, yMinL], [xMaxL, yMaxL], [xMinL, yMaxL]]) {
        add(p[0] + lx * cr - ly * sr, p[1] + lx * sr + ly * cr);
      }
    } else if (t === 'MULTILEADER') {
      for (const code of [10, 11, 12]) {
        const p = dxfVal(ent.dxf, code);
        if (Array.isArray(p)) add(p[0], p[1]);
      }
    } else if (t === 'DIMENSION') {
      for (const code of [10, 11, 13, 14, 15]) {
        const p = dxfVal(ent.dxf, code);
        if (Array.isArray(p)) add(p[0], p[1]);
      }
    } else if (t === 'VIEWPORT') {
      const c = dxfVal(ent.dxf, 10, [10, 8]);
      const w = Number(dxfVal(ent.dxf, 40, 10)) / 2;
      const h = Number(dxfVal(ent.dxf, 41, 8)) / 2;
      add(c[0] - w, c[1] - h); add(c[0] + w, c[1] + h);
    } else if (t === 'INSERT') {
      const p = dxfVal(ent.dxf, 10, [0, 0]);
      add(p[0], p[1]);
      if (Array.isArray(ent.evaluatedEntities) && ent.evaluatedEntities.length > 0) {
        for (const sub of ent.evaluatedEntities) {
          const sb = this._entityBounds(sub);
          if (sb) { add(sb.minX, sb.minY); add(sb.maxX, sb.maxY); }
        }
        if (Array.isArray(ent.grips)) {
          for (const g of ent.grips) {
            if (Array.isArray(g.point)) add(g.point[0], g.point[1]);
          }
        }
      } else {
        const sx = Number(dxfVal(ent.dxf, 41, 1)) || 1;
        const sy = Number(dxfVal(ent.dxf, 42, 1)) || 1;
        const rot = Number(dxfVal(ent.dxf, 50, 0)) || 0; // stored in radians in DrawingDatabase
        const bname = dxfVal(ent.dxf, 2, '');
        const blk = this.scene?.blocks?.[bname] || this.scene?.blocks?.[ent.effectiveName];
        if (blk && blk.entities?.length) {
          for (const sub of blk.entities) {
            const sb = this._entityBounds(sub);
            if (sb) {
              for (const [bx, by] of [[sb.minX, sb.minY], [sb.maxX, sb.minY], [sb.maxX, sb.maxY], [sb.minX, sb.maxY]]) {
                const tp = transformPt([bx, by], p[0], p[1], sx, sy, rot);
                add(tp[0], tp[1]);
              }
            }
          }
        } else {
          add(p[0] - 4, p[1] - 4); add(p[0] + 4, p[1] + 4);
        }
      }
    } else if (t === 'SOLID' || t === '3DFACE' || t === 'TRACE') {
      for (const code of [10, 11, 12, 13]) {
        const p = dxfVal(ent.dxf, code);
        if (Array.isArray(p)) add(p[0], p[1]);
      }
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  }

  zoomExtents(silentSync = false) {
    const ents = this._visibleEntities();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of ents) {
      const b = this._entityBounds(e);
      if (!b) continue;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (this.diff?.deletedEntities) {
      for (const e of this.diff.deletedEntities) {
        if ((e.space || 'Model').toUpperCase() !== this._activeSpace().toUpperCase()) continue;
        const b = this._entityBounds(e);
        if (!b) continue;
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
      }
    }
    if (!Number.isFinite(minX)) {
      this.cx = 50; this.cy = 30; this.scale = 4;
    } else {
      const dx = Math.max(10, maxX - minX);
      const dy = Math.max(10, maxY - minY);
      this.cx = (minX + maxX) / 2;
      this.cy = (minY + maxY) / 2;
      const pad = 0.84;
      this.scale = Math.min((this.w * pad) / dx, (this.h * pad) / dy);
      this.scale = Math.max(0.02, Math.min(200, this.scale));
    }
    this.render();
    if (!silentSync) this._notifySync();
  }

  /**
   * Smoothly frame added, modified, and deleted entities after a command run
   * (with comfortable margin), falling back to zoomExtents if nothing changed.
   */
  zoomToChanged(diff, silentSync = false) {
    if (!diff || !this.scene) return this.zoomExtents(silentSync);
    const changedIds = new Set([
      ...((diff.added || []).map(x => x.id)),
      ...((diff.modified || []).map(x => x.id))
    ]);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (b) => {
      if (!b) return;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    };
    for (const e of this._visibleEntities()) {
      if (changedIds.has(e.id)) grow(this._entityBounds(e));
    }
    for (const e of this.diff?.deletedEntities || []) {
      if ((e.space || 'Model').toUpperCase() === this._activeSpace().toUpperCase()) {
        grow(this._entityBounds(e));
      }
    }
    if (!Number.isFinite(minX)) return this.zoomExtents(silentSync);
    const dx = Math.max(12, (maxX - minX) * 1.45);
    const dy = Math.max(12, (maxY - minY) * 1.45);
    this.cx = (minX + maxX) / 2;
    this.cy = (minY + maxY) / 2;
    const pad = 0.78;
    this.scale = Math.max(0.05, Math.min(180, Math.min((this.w * pad) / dx, (this.h * pad) / dy)));
    this._userNavigated = false;
    this.render();
    if (!silentSync) this._notifySync();
  }

  _hitTestDynamicGrip(sx, sy) {
    if (!this.scene) return null;
    for (const ent of this._visibleEntities()) {
      if (!Array.isArray(ent.grips) || !ent.grips.length) continue;
      for (const g of ent.grips) {
        if (!Array.isArray(g.point)) continue;
        const [gx, gy] = this.worldToScreen(g.point[0], g.point[1]);
        if (Math.hypot(gx - sx, gy - sy) <= 11) {
          return { ent, grip: g };
        }
      }
    }
    return null;
  }

  zoomBy(factor, screenX = this.w / 2, screenY = this.h / 2) {
    this._userNavigated = true;
    const [wx, wy] = this.screenToWorld(screenX, screenY);
    this.scale = Math.max(0.02, Math.min(500, this.scale * factor));
    this.cx = wx - (screenX - this.w / 2) / this.scale;
    this.cy = wy + (screenY - this.h / 2) / this.scale;
    this.render();
    this._notifySync();
  }

  setView(cx, cy, scale) {
    this.cx = cx;
    this.cy = cy;
    this.scale = scale;
    this.render();
  }

  _notifySync() {
    if (this._suppressSync) return;
    if (this.onViewChange) this.onViewChange({ cx: this.cx, cy: this.cy, scale: this.scale });
    for (const peer of this.syncPeers) {
      peer._suppressSync = true;
      peer.setView(this.cx, this.cy, this.scale);
      peer._suppressSync = false;
    }
  }

  _resolveColor(ent, parentColor = null) {
    const palette = this.paperMode ? ACI_PAPER : ACI_DARK;
    let c = dxfVal(ent.dxf, 62, 256);
    if (c === 0 && parentColor != null) c = parentColor;
    if (c === 256 || c == null) {
      const layName = dxfVal(ent.dxf, 8, '0');
      const layers = this.scene?.layers || {};
      const lay = layers[layName] || Object.values(layers).find(l => l.name.toUpperCase() === String(layName).toUpperCase());
      c = lay ? lay.color : 7;
    }
    return palette[Math.abs(c)] || palette[7];
  }

  _resolveDash(ent) {
    let lt = dxfVal(ent.dxf, 6, 'BYLAYER');
    if (!lt || lt.toUpperCase() === 'BYLAYER') {
      const layName = dxfVal(ent.dxf, 8, '0');
      const layers = this.scene?.layers || {};
      const lay = layers[layName] || Object.values(layers).find(l => l.name.toUpperCase() === String(layName).toUpperCase());
      lt = lay ? lay.linetype : 'Continuous';
    }
    const u = String(lt).toUpperCase();
    if (u.includes('DASH')) return [10, 6];
    if (u.includes('CENTER')) return [16, 4, 4, 4];
    if (u.includes('HIDDEN')) return [5, 4];
    if (u.includes('PHANTOM')) return [16, 4, 4, 4, 4, 4];
    return [];
  }

  _computeSnap(sx, sy) {
    if (!this.osnapEnabled || !this.scene) return null;
    const threshPx = 14;
    let best = null;
    let bestDist = threshPx;
    const check = (kind, wx, wy, priority = 0) => {
      const [px, py] = this.worldToScreen(wx, wy);
      const d = Math.hypot(px - sx, py - sy) - priority;
      if (d < bestDist) {
        bestDist = d;
        best = { kind, x: wx, y: wy };
      }
    };
    const [curWx, curWy] = this.screenToWorld(sx, sy);

    for (const ent of this._visibleEntities()) {
      const t = dxfVal(ent.dxf, 0);
      if (t === 'LINE') {
        const p1 = dxfVal(ent.dxf, 10, [0, 0]);
        const p2 = dxfVal(ent.dxf, 11, [0, 0]);
        check('END', p1[0], p1[1], 3);
        check('END', p2[0], p2[1], 3);
        check('MID', (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, 2);
        const near = pointSegDist(curWx, curWy, p1[0], p1[1], p2[0], p2[1]);
        check('NEA', near.nx, near.ny, 0);
      } else if (t === 'CIRCLE' || t === 'ARC') {
        const c = dxfVal(ent.dxf, 10, [0, 0]);
        const r = Number(dxfVal(ent.dxf, 40, 1));
        check('CEN', c[0], c[1], 3);
        if (t === 'ARC') {
          const a1 = Number(dxfVal(ent.dxf, 50, 0));
          const a2 = Number(dxfVal(ent.dxf, 51, Math.PI / 2));
          check('END', c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1), 3);
          check('END', c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2), 3);
        }
      } else if (t === 'LWPOLYLINE') {
        const verts = extractLwVerts(ent.dxf);
        const closed = ((dxfVal(ent.dxf, 70, 0) || 0) & 1) === 1;
        for (let i = 0; i < verts.length; i++) {
          check('END', verts[i].x, verts[i].y, 3);
          const j = i + 1 < verts.length ? i + 1 : (closed ? 0 : -1);
          if (j >= 0) {
            check('MID', (verts[i].x + verts[j].x) / 2, (verts[i].y + verts[j].y) / 2, 2);
            const near = pointSegDist(curWx, curWy, verts[i].x, verts[i].y, verts[j].x, verts[j].y);
            check('NEA', near.nx, near.ny, 0);
          }
        }
      } else if (t === 'INSERT' || t === 'TEXT' || t === 'MTEXT' || t === 'POINT') {
        const p = dxfVal(ent.dxf, 10, [0, 0]);
        check('INS', p[0], p[1], 2.5);
      }
    }
    return best;
  }

  hitTest(sx, sy) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    const tolWorld = 10 / this.scale;
    const ents = this._visibleEntities();
    let best = null;
    let bestDist = tolWorld;

    for (let i = ents.length - 1; i >= 0; i--) {
      const ent = ents[i];
      const t = dxfVal(ent.dxf, 0);
      let d = Infinity;
      if (t === 'LINE') {
        const p1 = dxfVal(ent.dxf, 10, [0, 0]);
        const p2 = dxfVal(ent.dxf, 11, [0, 0]);
        d = pointSegDist(wx, wy, p1[0], p1[1], p2[0], p2[1]).dist;
      } else if (t === 'CIRCLE' || t === 'ARC') {
        const c = dxfVal(ent.dxf, 10, [0, 0]);
        const r = Number(dxfVal(ent.dxf, 40, 1));
        d = Math.abs(Math.hypot(wx - c[0], wy - c[1]) - r);
      } else if (t === 'LWPOLYLINE') {
        const verts = extractLwVerts(ent.dxf);
        const closed = ((dxfVal(ent.dxf, 70, 0) || 0) & 1) === 1;
        for (let k = 0; k < verts.length; k++) {
          const j = k + 1 < verts.length ? k + 1 : (closed ? 0 : -1);
          if (j >= 0) {
            d = Math.min(d, pointSegDist(wx, wy, verts[k].x, verts[k].y, verts[j].x, verts[j].y).dist);
          }
        }
      } else {
        const b = this._entityBounds(ent);
        if (b && wx >= b.minX - tolWorld && wx <= b.maxX + tolWorld && wy >= b.minY - tolWorld && wy <= b.maxY + tolWorld) {
          d = tolWorld * 0.5;
        }
      }
      if (d < bestDist) {
        bestDist = d;
        best = ent;
      }
    }
    return best;
  }

  _bindEvents() {
    if (!this.interactive) return;

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      this.zoomBy(factor, sx, sy);
    }, { passive: false });

    this.canvas.addEventListener('mousedown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (e.button === 1 || this.mode === 'pan' || (e.button === 0 && e.shiftKey)) {
        this.isPanning = true;
        this.panStart = { sx, sy, cx: this.cx, cy: this.cy };
        this.canvas.style.cursor = 'grabbing';
        return;
      }

      if (e.button === 2) {
        // Right-click confirms selection set or cancels point pick
        if (this.mode === 'select_set' && this.promptCallback) {
          this.promptCallback({ confirm: true, ids: [...this.selectedIds] });
        }
        return;
      }

      if (e.button !== 0) return;

      const snap = this._computeSnap(sx, sy);
      const pt = snap ? [snap.x, snap.y, 0] : [...this.screenToWorld(sx, sy), 0];

      if (this.mode === 'pick_point' || this.mode === 'pick_corner') {
        if (this.promptCallback) this.promptCallback({ point: pt });
        return;
      }

      if (this.mode === 'grread') {
        if (this.grreadCallback) this.grreadCallback({ type: 3, point: pt });
        return;
      }

      if (this.mode === 'pick_entity') {
        const hit = this.hitTest(sx, sy);
        if (hit && this.promptCallback) {
          this.promptCallback({ entityId: hit.id, point: pt });
        }
        return;
      }

      if (this.mode === 'select_set') {
        const hit = this.hitTest(sx, sy);
        if (hit) {
          if (this.selectedIds.has(hit.id)) this.selectedIds.delete(hit.id);
          else this.selectedIds.add(hit.id);
          if (this.onSelectionChange) this.onSelectionChange([...this.selectedIds]);
          this.render();
        } else {
          this.boxStartScreen = [sx, sy];
          this.boxStartWorld = this.screenToWorld(sx, sy);
        }
        return;
      }

      // Idle mode: check dynamic block grips first, then entity select, else pan
      const gripHit = this._hitTestDynamicGrip(sx, sy);
      if (gripHit) {
        this.selectedIds.clear();
        this.selectedIds.add(gripHit.ent.id);
        if (this.onEntityClick) this.onEntityClick(gripHit.ent);
        if (this.onDynamicGripClick) this.onDynamicGripClick(gripHit.ent, gripHit.grip);
        if (this.onSelectionChange) this.onSelectionChange([...this.selectedIds]);
        this.render();
        return;
      }
      const hit = this.hitTest(sx, sy);
      if (hit) {
        if (!e.ctrlKey && !e.metaKey) this.selectedIds.clear();
        this.selectedIds.add(hit.id);
        if (this.onEntityClick) this.onEntityClick(hit);
        if (this.onSelectionChange) this.onSelectionChange([...this.selectedIds]);
        this.render();
      } else {
        this.isPanning = true;
        this.panStart = { sx, sy, cx: this.cx, cy: this.cy };
        this.canvas.style.cursor = 'grabbing';
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.cursorScreen = [sx, sy];
      this.cursorWorld = this.screenToWorld(sx, sy);

      if (this.isPanning && this.panStart) {
        this._userNavigated = true;
        this.cx = this.panStart.cx - (sx - this.panStart.sx) / this.scale;
        this.cy = this.panStart.cy + (sy - this.panStart.sy) / this.scale;
        this.render();
        this._notifySync();
        return;
      }

      const inside = sx >= 0 && sy >= 0 && sx <= this.w && sy <= this.h;
      if (!inside) return;

      if (this.mode === 'pick_point' || this.mode === 'pick_corner' || this.mode === 'grread') {
        this.activeSnap = this._computeSnap(sx, sy);
        const pt = this.activeSnap ? [this.activeSnap.x, this.activeSnap.y] : this.cursorWorld;
        if (this.onCoord) this.onCoord(pt[0], pt[1], this.activeSnap);
        if (this.mode === 'grread' && this.grreadCallback) {
          const now = performance.now();
          if (now - this.lastGrreadMs > 45) {
            this.lastGrreadMs = now;
            this.grreadCallback({ type: 5, point: [pt[0], pt[1], 0] });
          }
        }
        this.render();
      } else if (this.boxStartScreen) {
        this.render();
      } else {
        const gripHit = this._hitTestDynamicGrip(sx, sy);
        const gripChanged = (gripHit?.grip?.paramName !== this.hoverGrip?.grip?.paramName) || (gripHit?.ent?.id !== this.hoverGrip?.ent?.id);
        this.hoverGrip = gripHit;
        if (gripHit && this.mode === 'idle') {
          this.canvas.style.cursor = 'pointer';
        } else if (!this.isPanning && this.mode === 'idle') {
          this.canvas.style.cursor = 'default';
        }
        const hit = this.hitTest(sx, sy);
        const newHover = hit ? hit.id : null;
        if (this.onCoord) this.onCoord(this.cursorWorld[0], this.cursorWorld[1], null);
        if (newHover !== this.hoverEntityId || gripChanged) {
          this.hoverEntityId = newHover;
          this.render();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (this.isPanning) {
        this.isPanning = false;
        this.panStart = null;
        this.canvas.style.cursor = this.mode === 'pan' ? 'grab' : 'default';
      }
      if (this.boxStartScreen && this.boxStartWorld) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const endW = this.screenToWorld(sx, sy);
        const crossing = sx < this.boxStartScreen[0]; // right-to-left = crossing (green), left-to-right = window (blue)
        const minX = Math.min(this.boxStartWorld[0], endW[0]);
        const maxX = Math.max(this.boxStartWorld[0], endW[0]);
        const minY = Math.min(this.boxStartWorld[1], endW[1]);
        const maxY = Math.max(this.boxStartWorld[1], endW[1]);
        for (const ent of this._visibleEntities()) {
          const b = this._entityBounds(ent);
          if (!b) continue;
          const hit = crossing
            ? (b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY)
            : (b.minX >= minX && b.maxX <= maxX && b.minY >= minY && b.maxY <= maxY);
          if (hit) this.selectedIds.add(ent.id);
        }
        this.boxStartScreen = null;
        this.boxStartWorld = null;
        if (this.onSelectionChange) this.onSelectionChange([...this.selectedIds]);
        this.render();
      }
    });
  }

  _drawGrid(ctx) {
    const stepWorld = Math.pow(10, Math.floor(Math.log10(60 / this.scale)));
    const step = stepWorld * (60 / this.scale / stepWorld > 5 ? 5 : 60 / this.scale / stepWorld > 2 ? 2 : 1);
    const [wMinX, wMaxY] = this.screenToWorld(0, 0);
    const [wMaxX, wMinY] = this.screenToWorld(this.w, this.h);

    ctx.save();
    ctx.strokeStyle = this.paperMode ? 'rgba(0,36,46,0.06)' : 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const x0 = Math.floor(wMinX / step) * step;
    const y0 = Math.floor(wMinY / step) * step;
    ctx.beginPath();
    for (let x = x0; x <= wMaxX; x += step) {
      const [sx] = this.worldToScreen(x, 0);
      ctx.moveTo(sx, 0); ctx.lineTo(sx, this.h);
    }
    for (let y = y0; y <= wMaxY; y += step) {
      const [, sy] = this.worldToScreen(0, y);
      ctx.moveTo(0, sy); ctx.lineTo(this.w, sy);
    }
    ctx.stroke();

    // Origin / UCS axes (database.getUcs() returns { org, xdir, ydir, zdir })
    const rawUcs = this.scene?.ucs || {};
    const ucsOrg = rawUcs.org || rawUcs.origin || [0, 0, 0];
    const ucsX = rawUcs.xdir || rawUcs.xDir || [1, 0, 0];
    const ucsY = rawUcs.ydir || rawUcs.yDir || [0, 1, 0];
    const [ox, oy] = this.worldToScreen(ucsOrg[0], ucsOrg[1]);
    const axisLen = 28;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + ucsX[0] * axisLen, oy - ucsX[1] * axisLen);
    ctx.stroke();
    ctx.strokeStyle = '#22C55E';
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + ucsY[0] * axisLen, oy - ucsY[1] * axisLen);
    ctx.stroke();
    ctx.restore();
  }

  _drawScaleBar(ctx) {
    // Crisp CAD graphic scale bar at bottom-right (adapts to compact replay canvases too)
    const maxBar = Math.max(32, Math.min(110, Math.floor(this.w * 0.34)));
    const targetPx = Math.min(82, maxBar * 0.8);
    const rawUnits = targetPx / Math.max(0.01, this.scale);
    const pow = Math.pow(10, Math.floor(Math.log10(rawUnits)));
    const nice = [1, 2, 5, 10].find(m => m * pow >= rawUnits * 0.7) || 1;
    const units = nice * pow;
    const barPx = Math.max(24, Math.min(maxBar, units * this.scale));
    const x2 = this.w - 12;
    const x1 = x2 - barPx;
    const y = this.h - 14;

    ctx.save();
    ctx.fillStyle = this.paperMode ? 'rgba(255,255,255,0.85)' : 'rgba(0,36,46,0.82)';
    ctx.fillRect(x1 - 8, y - 18, barPx + 16, 24);
    ctx.strokeStyle = this.paperMode ? '#00242E' : '#D9F1D6';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y - 5); ctx.lineTo(x1, y);
    ctx.lineTo(x2, y); ctx.lineTo(x2, y - 5);
    ctx.stroke();
    ctx.fillStyle = this.paperMode ? '#00242E' : '#E2EEF1';
    ctx.font = '700 10px "Albert Sans", sans-serif';
    ctx.textAlign = 'center';
    const label = units >= 1 ? `${Number(units.toFixed(2))} ft` : `${units.toFixed(2)}`;
    ctx.fillText(label, (x1 + x2) / 2, y - 6);
    ctx.restore();
  }

  _drawEntity(ctx, ent, { overrideColor = null, ghost = false, haloColor = null, lineWidthBoost = 0, parentColor = null, xform = null } = {}) {
    const t = dxfVal(ent.dxf, 0);
    const color = overrideColor || this._resolveColor(ent, parentColor);
    const dash = ghost ? [5, 4] : this._resolveDash(ent);

    const pt = (p) => {
      let wx = p[0], wy = p[1];
      if (xform) {
        const tp = transformPt([wx, wy], xform.x, xform.y, xform.sx, xform.sy, xform.rot);
        wx = tp[0]; wy = tp[1];
      }
      return this.worldToScreen(wx, wy);
    };

    const strokePath = (drawFn, widthPx = 1.5) => {
      if (haloColor) {
        ctx.save();
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = widthPx + 5;
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        drawFn();
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx + lineWidthBoost;
      ctx.setLineDash(dash);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (ghost) ctx.globalAlpha = 0.65;
      ctx.beginPath();
      drawFn();
      ctx.stroke();
      ctx.restore();
    };

    if (t === 'LINE' || t === 'RAY' || t === 'XLINE') {
      const p1 = dxfVal(ent.dxf, 10, [0, 0]);
      let p2 = dxfVal(ent.dxf, 11, [10, 0]);
      if (t === 'RAY') p2 = [p1[0] + p2[0] * 500, p1[1] + p2[1] * 500];
      if (t === 'XLINE') {
        const dir = p2;
        const a = [p1[0] - dir[0] * 500, p1[1] - dir[1] * 500];
        const b = [p1[0] + dir[0] * 500, p1[1] + dir[1] * 500];
        strokePath(() => {
          const [x1, y1] = pt(a); const [x2, y2] = pt(b);
          ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        });
        return;
      }
      strokePath(() => {
        const [x1, y1] = pt(p1); const [x2, y2] = pt(p2);
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      });
    } else if (t === 'CIRCLE') {
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const r = Number(dxfVal(ent.dxf, 40, 1)) * (xform ? Math.abs(xform.sx) : 1);
      strokePath(() => {
        const [cx, cy] = pt(c);
        ctx.arc(cx, cy, Math.max(1, r * this.scale), 0, Math.PI * 2);
      });
    } else if (t === 'ARC') {
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const r = Number(dxfVal(ent.dxf, 40, 1)) * (xform ? Math.abs(xform.sx) : 1);
      const rot = xform ? xform.rot : 0;
      const a1 = Number(dxfVal(ent.dxf, 50, 0)) + rot;
      const a2 = Number(dxfVal(ent.dxf, 51, Math.PI / 2)) + rot;
      strokePath(() => {
        const [cx, cy] = pt(c);
        // Canvas Y is inverted so CCW CAD arc is anticlockwise=true with negated angles
        ctx.arc(cx, cy, Math.max(1, r * this.scale), -a1, -a2, true);
      });
    } else if (t === 'ELLIPSE') {
      const c = dxfVal(ent.dxf, 10, [0, 0]);
      const maj = dxfVal(ent.dxf, 11, [10, 0]);
      const ratio = Number(dxfVal(ent.dxf, 40, 0.5));
      const a = Math.hypot(maj[0], maj[1]) * (xform ? Math.abs(xform.sx) : 1);
      const b = a * ratio;
      const ang = Math.atan2(maj[1], maj[0]) + (xform ? xform.rot : 0);
      strokePath(() => {
        const [cx, cy] = pt(c);
        ctx.ellipse(cx, cy, Math.max(1, a * this.scale), Math.max(1, b * this.scale), -ang, 0, Math.PI * 2);
      });
    } else if (t === 'LWPOLYLINE' || t === 'HATCH' || t === 'WIPEOUT') {
      const verts = extractLwVerts(ent.dxf);
      if (!verts.length) return;
      const closed = t !== 'LWPOLYLINE' || (((dxfVal(ent.dxf, 70, 0) || 0) & 1) === 1);
      const constW = Number(dxfVal(ent.dxf, 43, 0)) || 0;
      const pxW = constW > 0 ? Math.max(1.5, Math.min(14, constW * this.scale)) : 1.6;
      const drawPoly = () => {
        const [x0, y0] = pt([verts[0].x, verts[0].y]);
        ctx.moveTo(x0, y0);
        const segCount = closed ? verts.length : verts.length - 1;
        for (let i = 0; i < segCount; i++) {
          const v1 = verts[i];
          const v2 = verts[(i + 1) % verts.length];
          if (Math.abs(v1.bulge) > 1e-6) {
            const arc = bulgeToArc(v1, v2, v1.bulge);
            if (arc) {
              const [cx, cy] = pt([arc.cx, arc.cy]);
              const rPx = arc.r * this.scale * (xform ? Math.abs(xform.sx) : 1);
              const rot = xform ? xform.rot : 0;
              ctx.arc(cx, cy, Math.max(0.5, rPx), -(arc.a1 + rot), -(arc.a2 + rot), arc.ccw);
              continue;
            }
          }
          const [x2, y2] = pt([v2.x, v2.y]);
          ctx.lineTo(x2, y2);
        }
        if (closed) ctx.closePath();
      };

      if (t === 'HATCH' || t === 'WIPEOUT') {
        ctx.save();
        ctx.beginPath();
        drawPoly();
        ctx.fillStyle = t === 'WIPEOUT'
          ? (this.paperMode ? '#FFFFFF' : '#1B2128')
          : (overrideColor || color) + '33';
        ctx.fill();
        ctx.restore();
      }
      strokePath(drawPoly, pxW);
    } else if (t === 'POLYLINE' && ent.subentities) {
      const pts = ent.subentities
        .filter(s => dxfVal(s.dxf, 0) === 'VERTEX')
        .map(s => dxfVal(s.dxf, 10, [0, 0]));
      if (pts.length < 2) return;
      const closed = ((dxfVal(ent.dxf, 70, 0) || 0) & 1) === 1;
      strokePath(() => {
        const [x0, y0] = pt(pts[0]);
        ctx.moveTo(x0, y0);
        for (let i = 1; i < pts.length; i++) {
          const [xi, yi] = pt(pts[i]);
          ctx.lineTo(xi, yi);
        }
        if (closed) ctx.closePath();
      });
    } else if (t === 'SPLINE') {
      const ctrl = ent.dxf.filter(([c]) => c === 10 || c === 11).map(([, v]) => v);
      if (ctrl.length < 2) return;
      strokePath(() => {
        const [x0, y0] = pt(ctrl[0]);
        ctx.moveTo(x0, y0);
        for (let i = 1; i < ctrl.length; i++) {
          const [xi, yi] = pt(ctrl[i]);
          ctx.lineTo(xi, yi);
        }
      });
    } else if (t === 'TEXT' || t === 'MTEXT') {
      const p = dxfVal(ent.dxf, 10, [0, 0]);
      const [sx, sy] = pt(p);
      const hWorld = Number(dxfVal(ent.dxf, 40, 2.5)) || 2.5;
      const fontPx = Math.max(9, Math.min(36, hWorld * this.scale));
      let rot = Number(dxfVal(ent.dxf, 50, 0)) || 0; // stored in radians in DrawingDatabase
      if (xform) rot += xform.rot;
      const raw = dxfVal(ent.dxf, 1, '');
      const lines = stripMtextCodes(raw).split('\n');
      const mask = t === 'MTEXT' && ((dxfVal(ent.dxf, 90, 0) || 0) & 1) === 1;
      const flipFlag = t === 'TEXT' ? (dxfVal(ent.dxf, 71, 0) || 0) : 0;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-rot);
      if (flipFlag & 4) ctx.scale(1, -1);
      if (flipFlag & 2) ctx.scale(-1, 1);
      ctx.font = `600 ${fontPx}px "Albert Sans", sans-serif`;
      ctx.textBaseline = t === 'MTEXT' ? 'top' : 'alphabetic';

      const maxW = Math.max(...lines.map(l => ctx.measureText(l).width), fontPx);
      const totalH = lines.length * fontPx * 1.25;
      if (mask || haloColor) {
        const topY = t === 'MTEXT' ? -2 : -fontPx;
        ctx.fillStyle = haloColor ? haloColor : (this.paperMode ? 'rgba(255,255,255,0.88)' : 'rgba(27,33,40,0.88)');
        ctx.fillRect(-3, topY, maxW + 6, totalH + 4);
        if (mask) {
          ctx.strokeStyle = this.paperMode ? 'rgba(0,87,74,0.35)' : 'rgba(107,214,136,0.45)';
          ctx.lineWidth = 1;
          ctx.strokeRect(-3, topY, maxW + 6, totalH + 4);
        }
      }
      ctx.fillStyle = color;
      if (ghost) ctx.globalAlpha = 0.6;
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, idx * fontPx * 1.25);
      });
      ctx.restore();
    } else if (t === 'MULTILEADER') {
      const tip = dxfVal(ent.dxf, 10, [0, 0]);
      const elbow = dxfVal(ent.dxf, 11, [tip[0] + 6, tip[1] + 6]);
      const land = dxfVal(ent.dxf, 12, [elbow[0] + 6, elbow[1]]);
      const txt = stripMtextCodes(dxfVal(ent.dxf, 304, dxfVal(ent.dxf, 1, 'CALLOUT')));
      strokePath(() => {
        const [x1, y1] = pt(tip);
        const [x2, y2] = pt(elbow);
        const [x3, y3] = pt(land);
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
      });
      // Arrowhead at tip
      const [tx, ty] = pt(tip);
      const [ex, ey] = pt(elbow);
      const ang = Math.atan2(ey - ty, ex - tx);
      ctx.save();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.cos(ang + 0.35) * 8, ty + Math.sin(ang + 0.35) * 8);
      ctx.lineTo(tx + Math.cos(ang - 0.35) * 8, ty + Math.sin(ang - 0.35) * 8);
      ctx.closePath();
      ctx.fill();
      const [lx, ly] = pt(land);
      ctx.font = `600 11px "Albert Sans", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(txt.split('\n')[0], lx + 5, ly);
      ctx.restore();
    } else if (t === 'DIMENSION') {
      const dimType = (Number(dxfVal(ent.dxf, 70, 0)) || 0) & 7;
      if (dimType === 3 || dimType === 4) {
        const p10 = dxfVal(ent.dxf, 10, [0, 0]);
        const p15 = dxfVal(ent.dxf, 15, [p10[0] + 4, p10[1]]);
        const p11 = dxfVal(ent.dxf, 11, p15);
        const meas = Number(dxfVal(ent.dxf, 42, Math.hypot(p15[0] - p10[0], p15[1] - p10[1])));
        const rawTxt = dxfVal(ent.dxf, 1, '');
        const prefix = dimType === 3 ? 'Ø' : 'R';
        const valStr = `${prefix}${meas.toFixed(1)}`;
        const txt = rawTxt ? rawTxt.replace('<>', valStr) : valStr;
        const [x0, y0] = pt(p10);
        const [x1, y1] = pt(p15);
        const [xt, yt] = pt(p11);
        strokePath(() => {
          ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
          if (Math.hypot(xt - x1, yt - y1) > 2) { ctx.moveTo(x1, y1); ctx.lineTo(xt, yt); }
        });
        // Crisp arrowhead pointing at rim point p15
        const ang = Math.atan2(y1 - y0, x1 - x0);
        const al = 7;
        strokePath(() => {
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - al * Math.cos(ang - 0.35), y1 - al * Math.sin(ang - 0.35));
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - al * Math.cos(ang + 0.35), y1 - al * Math.sin(ang + 0.35));
        });
        ctx.save();
        ctx.fillStyle = color;
        ctx.font = '600 10.5px "Albert Sans", sans-serif';
        ctx.textAlign = xt >= x0 ? 'left' : 'right';
        ctx.fillText(txt, xt + (xt >= x0 ? 4 : -4), yt - 4);
        ctx.restore();
      } else {
        const p1 = dxfVal(ent.dxf, 13, [0, 0]);
        const p2 = dxfVal(ent.dxf, 14, [10, 0]);
        const dl = dxfVal(ent.dxf, 10, [(p1[0] + p2[0]) / 2, Math.max(p1[1], p2[1]) + 4]);
        const meas = Number(dxfVal(ent.dxf, 42, Math.hypot(p2[0] - p1[0], p2[1] - p1[1])));
        const rawTxt = dxfVal(ent.dxf, 1, '');
        const txt = rawTxt ? rawTxt.replace('<>', `${meas.toFixed(1)}'`) : `${meas.toFixed(1)}'`;
        strokePath(() => {
          const [x1, y1] = pt(p1); const [x2, y2] = pt(p2); const [xd, yd] = pt(dl);
          ctx.moveTo(x1, y1); ctx.lineTo(x1, yd);
          ctx.moveTo(x2, y2); ctx.lineTo(x2, yd);
          ctx.moveTo(x1, yd); ctx.lineTo(x2, yd);
        });
        const [x1] = pt(p1); const [x2] = pt(p2); const [, yd] = pt(dl);
        ctx.save();
        ctx.fillStyle = color;
        ctx.font = '600 10.5px "Albert Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(txt, (x1 + x2) / 2, yd - 4);
        ctx.restore();
      }
    } else if (t === 'VIEWPORT') {
      const c = dxfVal(ent.dxf, 10, [10, 8]);
      const w = Number(dxfVal(ent.dxf, 40, 10));
      const h = Number(dxfVal(ent.dxf, 41, 8));
      const locked = ((dxfVal(ent.dxf, 90, 0) || 0) & 16384) !== 0;
      const [x1, y1] = pt([c[0] - w / 2, c[1] + h / 2]);
      const [x2, y2] = pt([c[0] + w / 2, c[1] - h / 2]);
      strokePath(() => { ctx.rect(x1, y1, x2 - x1, y2 - y1); }, 1.8);
      ctx.save();
      ctx.fillStyle = locked ? '#1B795A' : '#D97706';
      ctx.font = '700 10.5px "Albert Sans", sans-serif';
      ctx.fillText(locked ? 'VIEWPORT · LOCKED' : 'VIEWPORT · UNLOCKED', x1 + 6, y1 + 14);
      ctx.restore();
    } else if (t === 'INSERT') {
      const ins = dxfVal(ent.dxf, 10, [0, 0]);
      const selfColor = dxfVal(ent.dxf, 62, 256);
      if (Array.isArray(ent.evaluatedEntities) && ent.evaluatedEntities.length > 0) {
        // Real dynamic block geometry already evaluated into world coordinates
        for (const sub of ent.evaluatedEntities) {
          this._drawEntity(ctx, sub, {
            overrideColor,
            ghost,
            haloColor,
            lineWidthBoost,
            parentColor: selfColor === 256 ? null : selfColor,
            xform: null
          });
        }
      } else {
        const sx = Number(dxfVal(ent.dxf, 41, 1)) || 1;
        const sy = Number(dxfVal(ent.dxf, 42, 1)) || 1;
        const rot = Number(dxfVal(ent.dxf, 50, 0)) || 0; // stored in radians in DrawingDatabase
        const bname = dxfVal(ent.dxf, 2, '');
        const blk = this.scene?.blocks?.[bname] || this.scene?.blocks?.[ent.effectiveName];
        if (blk && blk.entities?.length) {
          for (const sub of blk.entities) {
            this._drawEntity(ctx, sub, {
              overrideColor,
              ghost,
              haloColor,
              lineWidthBoost,
              parentColor: selfColor === 256 ? null : selfColor,
              xform: { x: ins[0], y: ins[1], sx, sy, rot }
            });
          }
        } else {
          const [ix, iy] = pt(ins);
          strokePath(() => {
            ctx.rect(ix - 6, iy - 6, 12, 12);
            ctx.moveTo(ix - 6, iy - 6); ctx.lineTo(ix + 6, iy + 6);
          });
        }
      }
      // Draw ATTRIB subentities
      if (ent.subentities) {
        for (const sub of ent.subentities) {
          if (dxfVal(sub.dxf, 0) === 'ATTRIB') {
            this._drawEntity(ctx, { ...sub, dxf: [[0, 'TEXT'], ...sub.dxf.filter(([c]) => c !== 0)] }, { overrideColor, ghost, haloColor });
          }
        }
      }
    } else if (t === 'SOLID' || t === 'TRACE' || t === '3DFACE') {
      // DXF SOLID & TRACE use bowtie order (10,11,13,12); 3DFACE uses perimeter order (10,11,12,13)
      const order = t === '3DFACE' ? [10, 11, 12, 13] : [10, 11, 13, 12];
      const pts = order.map(c => dxfVal(ent.dxf, c)).filter(Boolean);
      if (pts.length >= 3) {
        ctx.save();
        ctx.fillStyle = (overrideColor || color) + (t === '3DFACE' ? '30' : '55');
        ctx.beginPath();
        const [x0, y0] = pt(pts[0]);
        ctx.moveTo(x0, y0);
        for (let i = 1; i < pts.length; i++) {
          const [xi, yi] = pt(pts[i]);
          ctx.lineTo(xi, yi);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (t === '3DFACE') {
          const fl = dxfVal(ent.dxf, 70, 0) || 0;
          strokePath(() => {
            for (let i = 0; i < pts.length; i++) {
              if (fl & (1 << i)) continue; // honor invisible-edge flag bits 1/2/4/8
              const [ax, ay] = pt(pts[i]);
              const [bx, by] = pt(pts[(i + 1) % pts.length]);
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
            }
          });
        }
      }
    } else if (t === 'POINT') {
      const [px, py] = pt(dxfVal(ent.dxf, 10, [0, 0]));
      strokePath(() => {
        ctx.moveTo(px - 4, py); ctx.lineTo(px + 4, py);
        ctx.moveTo(px, py - 4); ctx.lineTo(px, py + 4);
      });
    }
  }

  _drawSnapMarker(ctx, snap) {
    if (!snap) return;
    const [sx, sy] = this.worldToScreen(snap.x, snap.y);
    ctx.save();
    ctx.strokeStyle = '#6BD688';
    ctx.lineWidth = 2;
    const r = 6;
    ctx.beginPath();
    if (snap.kind === 'END') {
      ctx.rect(sx - r, sy - r, r * 2, r * 2);
    } else if (snap.kind === 'MID') {
      ctx.moveTo(sx, sy - r - 1);
      ctx.lineTo(sx - r - 1, sy + r);
      ctx.lineTo(sx + r + 1, sy + r);
      ctx.closePath();
    } else if (snap.kind === 'CEN') {
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
    } else {
      ctx.moveTo(sx - r, sy - r); ctx.lineTo(sx + r, sy + r);
      ctx.moveTo(sx + r, sy - r); ctx.lineTo(sx - r, sy + r);
    }
    ctx.stroke();

    // Label pill
    ctx.fillStyle = 'rgba(0, 36, 46, 0.9)';
    ctx.fillRect(sx + 10, sy - 18, 40, 16);
    ctx.fillStyle = '#6BD688';
    ctx.font = '700 10px "Albert Sans", sans-serif';
    ctx.fillText(snap.kind, sx + 15, sy - 7);
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.save();
    ctx.scale(this.dpr || 1, this.dpr || 1);

    // Background
    ctx.fillStyle = this.paperMode ? '#FAFBF9' : '#1B2128';
    ctx.fillRect(0, 0, this.w, this.h);

    this._drawGrid(ctx);

    if (this.scene) {
      // 1. Deleted ghosts (when showing diff)
      if (this.diff?.deletedEntities?.length) {
        const sp = this._activeSpace().toUpperCase();
        for (const ent of this.diff.deletedEntities) {
          if ((ent.space || 'Model').toUpperCase() !== sp) continue;
          this._drawEntity(ctx, ent, { overrideColor: '#DC2626', ghost: true });
        }
      }

      // 2. Active visible entities
      const ents = this._visibleEntities();
      for (const ent of ents) {
        const isAdded = this.diff?.addedIds?.has(ent.id);
        const isMod = this.diff?.modifiedIds?.has(ent.id);
        const isSel = this.selectedIds.has(ent.id);
        const isHover = ent.id === this.hoverEntityId;

        let overrideColor = null;
        let haloColor = null;
        let lineWidthBoost = 0;

        if (isAdded) {
          overrideColor = this.paperMode ? '#0E7A4B' : '#6BD688';
          haloColor = this.paperMode ? 'rgba(27,121,90,0.22)' : 'rgba(107,214,136,0.28)';
          lineWidthBoost = 1.0;
        } else if (isMod) {
          overrideColor = '#FF6622';
          haloColor = 'rgba(255,102,34,0.26)';
          lineWidthBoost = 1.0;
        }
        if (isSel) {
          haloColor = 'rgba(56,189,248,0.38)';
          lineWidthBoost = Math.max(lineWidthBoost, 1.2);
        } else if (isHover) {
          haloColor = haloColor || 'rgba(86,140,187,0.28)';
        }

        this._drawEntity(ctx, ent, { overrideColor, haloColor, lineWidthBoost });

        // Draw blue grips on selected entities
        if (isSel) {
          const b = this._entityBounds(ent);
          if (b) {
            const [gx, gy] = this.worldToScreen((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
            ctx.fillStyle = '#38BDF8';
            ctx.fillRect(gx - 3.5, gy - 3.5, 7, 7);
          }
        }

        // Draw live interactive dynamic block grips (always visible on dynamic blocks!)
        if (Array.isArray(ent.grips) && ent.grips.length) {
          for (const g of ent.grips) {
            if (!Array.isArray(g.point)) continue;
            const [gx, gy] = this.worldToScreen(g.point[0], g.point[1]);
            const isHot = this.hoverGrip && this.hoverGrip.ent.id === ent.id && this.hoverGrip.grip.paramName === g.paramName;
            ctx.save();
            ctx.fillStyle = isHot ? '#FF6622' : '#00B4D8';
            ctx.strokeStyle = this.paperMode ? '#00242E' : '#FFFFFF';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            if (g.type === 'VISIBILITY') {
              // AutoCAD downward visibility triangle + bar
              ctx.moveTo(gx - 6, gy - 4);
              ctx.lineTo(gx + 6, gy - 4);
              ctx.lineTo(gx, gy + 5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              ctx.fillRect(gx - 6, gy - 8, 12, 2.2);
            } else if (g.type === 'ROTATION') {
              ctx.arc(gx, gy, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else if (g.type === 'LINEAR') {
              ctx.moveTo(gx - 5, gy - 4);
              ctx.lineTo(gx + 7, gy);
              ctx.lineTo(gx - 5, gy + 4);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            } else if (g.type === 'FLIP') {
              ctx.moveTo(gx - 7, gy);
              ctx.lineTo(gx, gy - 5);
              ctx.lineTo(gx + 7, gy);
              ctx.lineTo(gx, gy + 5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            } else {
              ctx.rect(gx - 4.5, gy - 4.5, 9, 9);
              ctx.fill();
              ctx.stroke();
            }
            if (isHot) {
              const tip = g.type === 'VISIBILITY' ? `${g.paramName}: ${g.value || ''} (click)`
                : g.type === 'ROTATION' ? `${g.paramName}: ${Math.round(((g.value || 0) * 180) / Math.PI)}° (+45°)`
                : g.type === 'LINEAR' ? `${g.paramName}: ${Number(g.value || 0).toFixed(1)} (click)`
                : `${g.paramName}: ${g.value ? 'Flipped' : 'Normal'} (click)`;
              ctx.font = '700 10.5px "Albert Sans", sans-serif';
              const tw = ctx.measureText(tip).width + 12;
              ctx.fillStyle = 'rgba(0, 36, 46, 0.94)';
              ctx.fillRect(gx + 10, gy - 20, tw, 18);
              ctx.fillStyle = '#6BD688';
              ctx.fillText(tip, gx + 16, gy - 8);
            }
            ctx.restore();
          }
        }
      }
    }

    // 3. Transient grdraw / grvecs vectors
    if (this.transientGraphics.length) {
      const palette = this.paperMode ? ACI_PAPER : ACI_DARK;
      ctx.save();
      for (const g of this.transientGraphics) {
        if ((!g.kind || g.kind === 'LINE') && g.p1 && g.p2) {
          const [x1, y1] = this.worldToScreen(g.p1[0], g.p1[1]);
          const [x2, y2] = this.worldToScreen(g.p2[0], g.p2[1]);
          ctx.strokeStyle = palette[Math.abs(g.color || 3)] || '#6BD688';
          ctx.lineWidth = 1.6;
          ctx.setLineDash(g.highlight ? [6, 4] : []);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 4. Rubber-band line / corner box for GETPOINT / GETCORNER
    if ((this.mode === 'pick_point' || this.mode === 'pick_corner') && this.basePoint) {
      const [bx, by] = this.worldToScreen(this.basePoint[0], this.basePoint[1]);
      const target = this.activeSnap ? [this.activeSnap.x, this.activeSnap.y] : this.cursorWorld;
      const [tx, ty] = this.worldToScreen(target[0], target[1]);
      ctx.save();
      ctx.strokeStyle = '#FF6622';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (this.mode === 'pick_corner') {
        ctx.rect(Math.min(bx, tx), Math.min(by, ty), Math.abs(tx - bx), Math.abs(ty - by));
      } else if (this.rubberShape === 'circle') {
        const radPx = Math.hypot(tx - bx, ty - by);
        ctx.arc(bx, by, radPx, 0, Math.PI * 2);
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
      } else {
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
      }
      ctx.stroke();
      const dist = Math.hypot(target[0] - this.basePoint[0], target[1] - this.basePoint[1]);
      const ang = ((Math.atan2(target[1] - this.basePoint[1], target[0] - this.basePoint[0]) * 180 / Math.PI) + 360) % 360;
      const midX = (bx + tx) / 2;
      const midY = (by + ty) / 2;
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,36,46,0.92)';
      ctx.fillRect(midX + 6, midY - 22, 124, 19);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10.5px "Albert Sans", sans-serif';
      const hudTxt = this.rubberShape === 'circle'
        ? `R=${dist.toFixed(2)}`
        : `${dist.toFixed(2)}  ∠${ang.toFixed(1)}°`;
      ctx.fillText(hudTxt, midX + 12, midY - 9);
      ctx.restore();
    }

    // 5. Window / Crossing selection marquee
    if (this.boxStartScreen) {
      const [sx0, sy0] = this.boxStartScreen;
      const [sx1, sy1] = this.cursorScreen;
      const crossing = sx1 < sx0;
      ctx.save();
      ctx.fillStyle = crossing ? 'rgba(107,214,136,0.16)' : 'rgba(56,189,248,0.16)';
      ctx.strokeStyle = crossing ? '#6BD688' : '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash(crossing ? [6, 4] : []);
      ctx.fillRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      ctx.strokeRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      ctx.restore();
    }

    // 6. OSNAP marker & scale bar
    if (this.activeSnap) {
      this._drawSnapMarker(ctx, this.activeSnap);
    }
    this._drawScaleBar(ctx);

    ctx.restore();
  }
}
