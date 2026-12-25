/**
 * AutoCAD DCL (Dialog Control Language) parser and runtime dialog controller.
 * Works headlessly (scripted test answers) and interactively (renders real HTML dialogs
 * in browser interfaces while executing action_tile AutoLISP expressions in caller's dynamic scope).
 * Plain ES module, zero DOM dependencies.
 */
import { LispError } from './types.mjs';

function tokenizeDcl(src) {
  const toks = [];
  let i = 0, n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if ('{}:;=;'.includes(ch)) {
      toks.push({ type: ch, value: ch });
      i++; continue;
    }
    if (ch === '"') {
      i++;
      let s = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < n) {
          const nx = src[i + 1];
          s += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
          i += 2;
        } else {
          s += src[i++];
        }
      }
      if (i < n) i++;
      toks.push({ type: 'STR', value: s });
      continue;
    }
    let raw = '';
    while (i < n && !/[\s{}:;=]/.test(src[i])) raw += src[i++];
    if (/^[+-]?\d+(?:\.\d+)?$/.test(raw)) {
      toks.push({ type: 'NUM', value: Number(raw) });
    } else if (raw === 'true' || raw === 'false') {
      toks.push({ type: 'BOOL', value: raw === 'true' });
    } else {
      toks.push({ type: 'ID', value: raw });
    }
  }
  return toks;
}

export function parseDcl(src) {
  const toks = tokenizeDcl(src);
  let pos = 0;
  const dialogs = new Map();

  function peek() { return toks[pos]; }
  function next() { return toks[pos++]; }

  function parseTileBody() {
    const attrs = {};
    const children = [];
    if (peek()?.type !== '{') return { attrs, children };
    next(); // {
    while (pos < toks.length && peek().type !== '}') {
      if (peek().type === ':') {
        next(); // :
        const type = next().value;
        const body = parseTileBody();
        children.push({ type, ...body });
      } else if (peek().type === 'ID') {
        const id = next().value;
        if (peek()?.type === '=') {
          next(); // =
          let val = next().value;
          // AutoCAD DCL concatenates adjacent string literals across whitespace/newlines
          while (typeof val === 'string' && peek()?.type === 'STR') {
            val += next().value;
          }
          if (peek()?.type === ';') next();
          attrs[id] = val;
        } else if (peek()?.type === ';') {
          next(); // shorthand tile like spacer; ok_cancel; ok_only;
          children.push({ type: id, attrs: {}, children: [] });
        } else if (peek()?.type === ':') {
          next();
          const type = next().value;
          const body = parseTileBody();
          children.push({ name: id, type, ...body });
        } else {
          children.push({ type: id, attrs: {}, children: [] });
        }
      } else {
        next();
      }
    }
    if (peek()?.type === '}') next();
    if (peek()?.type === ';') next();
    return { attrs, children };
  }

  while (pos < toks.length) {
    if (peek().type === 'ID') {
      const name = next().value;
      if (peek()?.type === ':') {
        next();
        const type = next().value;
        const body = parseTileBody();
        dialogs.set(name.toLowerCase(), { name, type, ...body });
      }
    } else {
      next();
    }
  }
  return dialogs;
}

export class DclManager {
  constructor() {
    this.nextId = 1;
    this.loaded = new Map(); // dcl_id -> { path, dialogs }
    this.active = null; // current open dialog state
  }

  loadDialog(vfs, filePath) {
    let found = vfs.findFile(filePath);
    if (!found && !filePath.toLowerCase().endsWith('.dcl')) {
      found = vfs.findFile(filePath + '.dcl');
    }
    if (!found) return -1;
    const src = vfs.readFile(found);
    if (src === null) return -1;
    // Resolve recursive @include "file.dcl" directives against VFS cleanly
    const seen = new Set([found.toUpperCase()]);
    const expandIncludes = (text, depth = 0) => {
      if (depth > 8) return text;
      return text.replace(/@include\s+"([^"]+)"/gi, (_m, incName) => {
        if (/^base\.dcl$/i.test(incName)) return '';
        let incFound = vfs.findFile(incName) || (!incName.toLowerCase().endsWith('.dcl') ? vfs.findFile(incName + '.dcl') : null);
        if (!incFound || seen.has(incFound.toUpperCase())) return '';
        seen.add(incFound.toUpperCase());
        const incSrc = vfs.readFile(incFound);
        return incSrc ? expandIncludes(incSrc, depth + 1) : '';
      });
    };
    const dialogs = parseDcl(expandIncludes(src));
    const id = this.nextId++;
    this.loaded.set(id, { id, path: found, dialogs });
    return id;
  }

  newDialog(dlgName, dclId, defaultAction = null) {
    const rec = this.loaded.get(dclId);
    if (!rec) return false;
    const def = rec.dialogs.get(String(dlgName).toLowerCase());
    if (!def) return false;
    const tiles = new Map();
    const radioClusters = new Map(); // clusterKey -> [btnKey, ...]
    const radioParent = new Map();   // btnKey -> clusterKey
    const isRadioCluster = (t) => ['radio_column', 'radio_row', 'boxed_radio_column', 'boxed_radio_row'].includes(t);

    const resolveNode = (node, depth = 0) => {
      if (depth > 16 || !node) return node;
      const proto = rec.dialogs.get(String(node.type || '').toLowerCase());
      if (!proto || proto === node) {
        return { ...node, children: (node.children || []).map(ch => resolveNode(ch, depth + 1)) };
      }
      const base = resolveNode(proto, depth + 1);
      return {
        ...base,
        name: node.name || base.name,
        attrs: { ...(base.attrs || {}), ...(node.attrs || {}) },
        children: [
          ...(base.children || []),
          ...(node.children || []).map(ch => resolveNode(ch, depth + 1))
        ]
      };
    };
    const resolvedDef = {
      ...def,
      children: (def.children || []).map(ch => resolveNode(ch, 0))
    };

    const walk = (node, activeClusterKey = null) => {
      let curCluster = activeClusterKey;
      if (node.attrs && node.attrs.key) {
        const k = node.attrs.key;
        const initialItems = typeof node.attrs.list === 'string' && node.attrs.list.length > 0
          ? node.attrs.list.split(/\r?\n/)
          : [];
        const tile = {
          key: k,
          type: node.type,
          attrs: { ...node.attrs },
          value: node.attrs.value !== undefined ? String(node.attrs.value) : '',
          items: initialItems,
          action: node.attrs.action || null,
          clientData: '',
          disabled: node.attrs.is_enabled === false
        };
        tiles.set(k, tile);
        if (isRadioCluster(node.type)) {
          curCluster = k;
          if (!radioClusters.has(k)) radioClusters.set(k, []);
        } else if (node.type === 'radio_button' && curCluster) {
          radioClusters.get(curCluster).push(k);
          radioParent.set(k, curCluster);
          if (tile.value === '1') {
            const p = tiles.get(curCluster);
            if (p) p.value = k;
          }
        }
      }
      if (['ok_cancel', 'ok_only', 'ok_cancel_help', 'ok_cancel_help_info', 'ok_cancel_help_errtile', 'ok_cancel_err'].includes(node.type)) {
        tiles.set('accept', { key: 'accept', type: 'button', attrs: { label: 'OK', is_default: true }, value: '', items: [], action: '(done_dialog 1)', clientData: '', disabled: false });
        if (node.type !== 'ok_only') {
          tiles.set('cancel', { key: 'cancel', type: 'button', attrs: { label: 'Cancel', is_cancel: true }, value: '', items: [], action: '(done_dialog 0)', clientData: '', disabled: false });
        }
        if (node.type.includes('help')) {
          tiles.set('help', { key: 'help', type: 'button', attrs: { label: 'Help' }, value: '', items: [], action: null, clientData: '', disabled: false });
        }
        if (node.type.includes('info')) {
          tiles.set('info', { key: 'info', type: 'button', attrs: { label: 'Info...' }, value: '', items: [], action: null, clientData: '', disabled: false });
        }
        if (node.type.includes('err')) {
          tiles.set('error', { key: 'error', type: 'text', attrs: { label: '' }, value: '', items: [], action: null, clientData: '', disabled: false });
        }
      } else if (node.type === 'errtile') {
        tiles.set('error', { key: 'error', type: 'text', attrs: { label: '' }, value: '', items: [], action: null, clientData: '', disabled: false });
      }
      for (const ch of node.children || []) walk(ch, curCluster);
    };
    walk(resolvedDef, null);

    // Ensure every radio cluster with no explicit initial value defaults to its first radio_button
    for (const [ck, btns] of radioClusters.entries()) {
      const cTile = tiles.get(ck);
      if (cTile && !cTile.value && btns.length > 0) {
        cTile.value = btns[0];
        const b0 = tiles.get(btns[0]);
        if (b0) b0.value = '1';
      }
    }

    this.active = {
      dclId,
      name: resolvedDef.name,
      definition: resolvedDef,
      tiles,
      radioClusters,
      radioParent,
      defaultAction: defaultAction ? String(defaultAction) : null,
      activeListKey: null,
      done: false,
      exitStatus: 0
    };
    return true;
  }

  unloadDialog(dclId) {
    this.loaded.delete(dclId);
    if (this.active && this.active.dclId === dclId) {
      this.active = null;
    }
    return true;
  }

  startList(key, operation = 3, index = 0) {
    if (!this.active) return null;
    const tile = this.active.tiles.get(key);
    if (!tile) return null;
    if (operation === 3) tile.items = [];
    this.active.activeListKey = { key, operation, index };
    return key;
  }

  addList(str) {
    if (!this.active || !this.active.activeListKey) return null;
    const { key, operation, index } = this.active.activeListKey;
    const tile = this.active.tiles.get(key);
    if (!tile) return null;
    if (operation === 1 && index >= 0 && index < tile.items.length) {
      tile.items[index] = String(str);
      this.active.activeListKey.index++;
    } else {
      tile.items.push(String(str));
    }
    return String(str);
  }

  endList() {
    if (this.active) this.active.activeListKey = null;
    return null;
  }

  actionTile(key, expr) {
    if (!this.active) return false;
    let tile = this.active.tiles.get(key);
    if (!tile) {
      tile = { key, type: 'button', attrs: {}, value: '', items: [], action: expr, clientData: '', disabled: false };
      this.active.tiles.set(key, tile);
    } else {
      tile.action = String(expr);
    }
    return true;
  }

  setTile(key, val) {
    if (!this.active) return '';
    const sVal = String(val);
    const tile = this.active.tiles.get(key);
    if (tile) {
      tile.value = sVal;
      // Bidirectional radio cluster <-> radio_button sync per AutoCAD DCL spec
      if (this.active.radioClusters?.has(key)) {
        for (const bk of this.active.radioClusters.get(key)) {
          const bt = this.active.tiles.get(bk);
          if (bt) bt.value = (bk === sVal) ? '1' : '0';
        }
      } else if (this.active.radioParent?.has(key) && sVal === '1') {
        const ck = this.active.radioParent.get(key);
        const ct = this.active.tiles.get(ck);
        if (ct) ct.value = key;
        for (const bk of (this.active.radioClusters.get(ck) || [])) {
          if (bk !== key) {
            const bt = this.active.tiles.get(bk);
            if (bt) bt.value = '0';
          }
        }
      }
    }
    return sVal;
  }

  getTile(key) {
    if (!this.active) return '';
    const tile = this.active.tiles.get(key);
    return tile ? tile.value : '';
  }

  getAttr(key, attrName) {
    if (!this.active) return '';
    const tile = this.active.tiles.get(key);
    if (!tile) return '';
    const k = String(attrName || '').toLowerCase();
    if (k === 'key') return String(tile.key ?? '');
    if (k === 'value') return String(tile.value ?? '');
    if (k === 'is_enabled') return tile.disabled ? 'false' : 'true';
    const raw = tile.attrs?.[attrName] ?? tile.attrs?.[k];
    if (raw === undefined || raw === null) return '';
    return String(raw);
  }

  modeTile(key, mode) {
    if (!this.active) return null;
    const tile = this.active.tiles.get(key);
    if (tile) {
      if (mode === 0) tile.disabled = false;
      else if (mode === 1) tile.disabled = true;
    }
    return null;
  }

  clientDataTile(key, data) {
    if (!this.active) return null;
    const tile = this.active.tiles.get(key);
    if (tile) tile.clientData = String(data);
    return null;
  }

  doneDialog(status = 0) {
    if (this.active) {
      this.active.done = true;
      this.active.exitStatus = Number(status) | 0;
    }
    return [0, 0];
  }

  termDialog() {
    if (this.active) {
      this.active.done = true;
      this.active.exitStatus = 0;
    }
    return null;
  }

  /**
   * Serialize active dialog for browser HTML rendering or test driver inspection.
   */
  serializeActive() {
    if (!this.active) return null;
    const tilesObj = {};
    for (const [k, t] of this.active.tiles.entries()) {
      tilesObj[k] = {
        key: t.key, type: t.type, attrs: t.attrs, value: t.value,
        items: [...t.items], disabled: t.disabled, hasAction: !!t.action
      };
    }
    return {
      name: this.active.name,
      title: this.active.definition.attrs?.label || this.active.name,
      definition: this.active.definition,
      tiles: tilesObj
    };
  }

  /**
   * Execute start_dialog by delegating to host.runDialog(dialogSpec, callbacks).
   * Host returns { actionKey, tileValues } (e.g. { actionKey: 'accept', tileValues: { lyrlist: '0 2' } })
   * or iterates actions until done_dialog is called.
   */
  async startDialog(host, evalActionStr) {
    if (!this.active) return -1;
    this.active.done = false;
    this.active.exitStatus = 0;

    while (!this.active.done) {
      const spec = this.serializeActive();
      const response = await host.prompt({ kind: 'DCL_DIALOG', dialog: spec });
      if (!response || response.cancelled) {
        const cancelTile = this.active.tiles.get('cancel');
        if (cancelTile && cancelTile.action) {
          await evalActionStr(cancelTile.action, { $key: 'cancel', $value: '', $data: cancelTile.clientData || '', $reason: 1 });
        }
        if (!this.active.done) this.doneDialog(0);
        break;
      }
      // Update tile values returned by user/script
      if (response.tileValues) {
        for (const [k, v] of Object.entries(response.tileValues)) {
          this.setTile(k, v);
        }
      }
      const actionKey = response.actionKey || (response.accept === false ? 'cancel' : 'accept');
      if (response.value !== undefined && actionKey) {
        this.setTile(actionKey, response.value);
      }
      const tile = this.active.tiles.get(actionKey);
      let actionExpr = tile?.action || null;
      let fireKey = actionKey;
      let fireValue = tile?.value || '';
      let fireData = tile?.clientData || '';
      // Per AutoCAD DCL spec: clicking a radio_button with no action bubbles to its parent radio cluster action
      if (!actionExpr && this.active.radioParent?.has(actionKey)) {
        const ck = this.active.radioParent.get(actionKey);
        const cTile = this.active.tiles.get(ck);
        if (cTile?.action) {
          actionExpr = cTile.action;
          fireKey = ck;
          fireValue = cTile.value || actionKey;
          fireData = cTile.clientData || '';
        }
      }
      if (!actionExpr && actionKey !== 'accept' && actionKey !== 'cancel') {
        actionExpr = this.active.defaultAction;
      }
      if (actionExpr) {
        await evalActionStr(actionExpr, {
          $key: fireKey,
          $value: fireValue,
          $data: fireData,
          $reason: response.reason || 1,
          $x: response.x ?? 0,
          $y: response.y ?? 0
        });
      } else if (actionKey === 'accept' || tile?.attrs?.is_default === true || tile?.attrs?.is_default === 'true') {
        this.doneDialog(1);
      } else if (actionKey === 'cancel' || tile?.attrs?.is_cancel === true || tile?.attrs?.is_cancel === 'true') {
        this.doneDialog(0);
      } else {
        // Non-closing tile click without done_dialog; break if scripted single response
        if (response.singleShot) {
          this.doneDialog(response.exitStatus ?? 1);
        }
      }
    }
    return this.active.exitStatus;
  }
}
