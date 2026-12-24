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
          const val = next().value;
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
    const dialogs = parseDcl(src);
    const id = this.nextId++;
    this.loaded.set(id, { id, path: found, dialogs });
    return id;
  }

  newDialog(dlgName, dclId) {
    const rec = this.loaded.get(dclId);
    if (!rec) return false;
    const def = rec.dialogs.get(String(dlgName).toLowerCase());
    if (!def) return false;
    const tiles = new Map();
    const walk = (node) => {
      if (node.attrs && node.attrs.key) {
        tiles.set(node.attrs.key, {
          key: node.attrs.key,
          type: node.type,
          attrs: { ...node.attrs },
          value: node.attrs.value !== undefined ? String(node.attrs.value) : '',
          items: [],
          action: node.attrs.action || null,
          clientData: '',
          disabled: !!node.attrs.is_enabled === false && node.attrs.is_enabled !== undefined
        });
      }
      if (node.type === 'ok_cancel' || node.type === 'ok_only') {
        tiles.set('accept', { key: 'accept', type: 'button', attrs: { label: 'OK', is_default: true }, value: '', items: [], action: '(done_dialog 1)', clientData: '', disabled: false });
        if (node.type === 'ok_cancel') {
          tiles.set('cancel', { key: 'cancel', type: 'button', attrs: { label: 'Cancel', is_cancel: true }, value: '', items: [], action: '(done_dialog 0)', clientData: '', disabled: false });
        }
      }
      for (const ch of node.children || []) walk(ch);
    };
    walk(def);

    this.active = {
      dclId,
      name: def.name,
      definition: def,
      tiles,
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
    const tile = this.active.tiles.get(key);
    if (tile) tile.value = String(val);
    return String(val);
  }

  getTile(key) {
    if (!this.active) return '';
    const tile = this.active.tiles.get(key);
    return tile ? tile.value : '';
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
    if (!this.active) throw new LispError('start_dialog called without active new_dialog');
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
      const tile = this.active.tiles.get(actionKey);
      if (tile && tile.action) {
        await evalActionStr(tile.action, {
          $key: actionKey,
          $value: tile.value,
          $data: tile.clientData || '',
          $reason: response.reason || 1
        });
      } else if (actionKey === 'accept') {
        this.doneDialog(1);
      } else if (actionKey === 'cancel') {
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
