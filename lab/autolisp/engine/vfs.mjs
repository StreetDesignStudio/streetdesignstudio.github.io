/**
 * Isolated in-memory Virtual File System (VFS) for AutoLISP file operations.
 * Guarantees the emulator NEVER reads from or writes to the host/user disk.
 * Plain ES module, zero DOM or Node dependencies.
 */

export class VirtualFileSystem {
  constructor({ clockMs = null } = {}) {
    this.clockMs = clockMs; // optional deterministic timestamp function/number
    this.files = new Map(); // normalized lowercase path -> { path, content, mtimeMs }
    this.dirs = new Set(['c:\\', 'c:\\sds_vfs', 'c:\\sds_vfs\\temp', 'c:\\sds_vfs\\work', 'c:\\sds_vfs\\lisp', 'c:\\sds_vfs\\support']);
    this.dirNames = new Map([
      ['c:\\sds_vfs', 'SDS_VFS'],
      ['c:\\sds_vfs\\temp', 'TEMP'],
      ['c:\\sds_vfs\\work', 'WORK'],
      ['c:\\sds_vfs\\lisp', 'LISP'],
      ['c:\\sds_vfs\\support', 'SUPPORT']
    ]);
    this.openHandles = new Map(); // id -> { path, mode, lines, cursor, buffer, closed }
    this.nextHandleId = 1;
    this.searchPaths = ['C:\\SDS_VFS\\WORK', 'C:\\SDS_VFS\\LISP', 'C:\\SDS_VFS\\SUPPORT', 'C:\\SDS_VFS\\TEMP'];
  }

  nowMs() {
    if (typeof this.clockMs === 'function') return this.clockMs();
    if (typeof this.clockMs === 'number') return this.clockMs;
    return Date.now();
  }

  /**
   * Convert JS ms epoch to Windows OLE Automation Date (days since 1899-12-30 UTC/local).
   * Used by Scripting.FileSystemObject DateLastModified (e.g. LISPY.lsp).
   */
  msToOleDate(ms) {
    // Windows Scripting.FileSystemObject DateLastModified returns local OLE Automation time
    // matching AutoCAD's local CDATE system variable (25569 days between 1899-12-30 and 1970-01-01).
    const localMs = ms - new Date(ms).getTimezoneOffset() * 60000;
    return (localMs / 86400000) + 25569.0;
  }

  normalize(p) {
    let s = String(p || '').trim().replace(/\//g, '\\');
    if (!s) return 'C:\\SDS_VFS\\WORK';
    // Relative paths anchor under C:\SDS_VFS\WORK
    if (!/^[a-zA-Z]:\\/.test(s)) {
      if (s.startsWith('\\')) s = 'C:' + s;
      else s = 'C:\\SDS_VFS\\WORK\\' + s;
    }
    // Collapse redundant slashes and . / ..
    const drive = s.slice(0, 2).toUpperCase();
    const parts = s.slice(2).split('\\').filter(seg => seg !== '' && seg !== '.');
    const resolved = [];
    for (const seg of parts) {
      if (seg === '..') resolved.pop();
      else resolved.push(seg);
    }
    return drive + '\\' + resolved.join('\\');
  }

  key(p) {
    return this.normalize(p).toLowerCase();
  }

  ensureParentDirs(normPath) {
    const parts = normPath.split('\\');
    let cur = parts[0] + '\\';
    this.dirs.add(cur.toLowerCase());
    for (let i = 1; i < parts.length - 1; i++) {
      cur = (cur.endsWith('\\') ? cur : cur + '\\') + parts[i];
      const low = cur.toLowerCase();
      this.dirs.add(low);
      if (!this.dirNames.has(low)) this.dirNames.set(low, parts[i]);
    }
  }

  mkdir(p) {
    const norm = this.normalize(p);
    this.ensureParentDirs(norm + '\\_');
    const low = norm.toLowerCase();
    this.dirs.add(low);
    const segs = norm.replace(/\\+$/, '').split('\\');
    if (segs.length > 1) this.dirNames.set(low.replace(/\\+$/, ''), segs[segs.length - 1]);
    return true;
  }

  isDirectory(p) {
    const k = this.key(p).replace(/\\+$/, '');
    return this.dirs.has(k) || this.dirs.has(k + '\\');
  }

  exists(p) {
    return this.files.has(this.key(p));
  }

  writeFile(p, content, mtimeMs = null, opts = {}) {
    const norm = this.normalize(p);
    this.ensureParentDirs(norm);
    const isBytes = content instanceof Uint8Array || ArrayBuffer.isView(content);
    if (isBytes) {
      const bytes = new Uint8Array(content.buffer, content.byteOffset, content.byteLength).slice();
      this.files.set(norm.toLowerCase(), {
        path: norm,
        content: null,
        bytes,
        isBinary: true,
        readOnly: !!opts.readOnly,
        mtimeMs: mtimeMs ?? this.nowMs()
      });
    } else {
      const str = String(content);
      this.files.set(norm.toLowerCase(), {
        path: norm,
        content: str,
        bytes: null,
        isBinary: false,
        readOnly: !!opts.readOnly,
        mtimeMs: mtimeMs ?? this.nowMs()
      });
    }
    return norm;
  }

  writeBytes(p, bytes, mtimeMs = null, opts = {}) {
    const u8 = bytes instanceof Uint8Array ? bytes : (bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes));
    return this.writeFile(p, u8, mtimeMs, opts);
  }

  readBytes(p) {
    const rec = this.files.get(this.key(p));
    if (!rec) return null;
    if (rec.bytes) return rec.bytes.slice();
    return new TextEncoder().encode(rec.content || '');
  }

  readFile(p) {
    const rec = this.files.get(this.key(p));
    if (!rec) return null;
    if (rec.content !== null && rec.content !== undefined) return rec.content;
    if (rec.bytes) return new TextDecoder('utf-8', { fatal: false }).decode(rec.bytes);
    return '';
  }

  setReadOnly(p, flag = true) {
    const rec = this.files.get(this.key(p));
    if (!rec) return false;
    rec.readOnly = !!flag;
    return true;
  }

  isReadOnly(p) {
    const rec = this.files.get(this.key(p));
    return !!(rec && rec.readOnly);
  }

  stat(p) {
    const rec = this.files.get(this.key(p));
    if (!rec) return null;
    return {
      ...rec,
      size: rec.bytes ? rec.bytes.length : (rec.content ? rec.content.length : 0)
    };
  }

  deleteFile(p) {
    return this.files.delete(this.key(p));
  }

  copyFile(src, dst, append = false, overwrite = false) {
    const rec = this.files.get(this.key(src));
    if (!rec) return null;
    if (!append && !overwrite && this.exists(dst)) return null;
    if (rec.isBinary && rec.bytes) {
      if (append && this.exists(dst)) {
        const prevBytes = this.readBytes(dst) || new Uint8Array(0);
        const merged = new Uint8Array(prevBytes.length + rec.bytes.length);
        merged.set(prevBytes, 0);
        merged.set(rec.bytes, prevBytes.length);
        this.writeBytes(dst, merged);
        return rec.bytes.length;
      }
      this.writeBytes(dst, rec.bytes);
      return rec.bytes.length;
    }
    const srcText = this.readFile(src) || '';
    const prev = append ? (this.readFile(dst) || '') : '';
    const content = prev + srcText;
    this.writeFile(dst, content);
    return srcText.length;
  }

  renameFile(src, dst) {
    const rec = this.files.get(this.key(src));
    if (!rec || this.exists(dst)) return false;
    if (rec.isBinary && rec.bytes) {
      this.writeBytes(dst, rec.bytes, rec.mtimeMs, { readOnly: rec.readOnly });
    } else {
      this.writeFile(dst, rec.content, rec.mtimeMs, { readOnly: rec.readOnly });
    }
    this.files.delete(this.key(src));
    return true;
  }

  systime(p) {
    const rec = this.files.get(this.key(p));
    if (!rec) return null;
    const d = new Date(rec.mtimeMs);
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDay(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()];
  }

  findFile(name) {
    const norm = this.normalize(name);
    if (this.exists(norm)) return this.files.get(norm.toLowerCase()).path;
    // Also check relative names and subpaths across support search paths (per AutoCAD findfile spec)
    if (!/^[a-zA-Z]:[\\/]/.test(name)) {
      const cleanRel = String(name).replace(/^[\\/]+/, '');
      for (const dir of this.searchPaths) {
        const cand = this.normalize(dir + '\\' + cleanRel);
        if (this.exists(cand)) return this.files.get(cand.toLowerCase()).path;
      }
    }
    return null;
  }

  /**
   * AutoLISP (vl-directory-files [directory pattern directories])
   * directories: -1 = dirs only, 0 = files & dirs, 1 = files only
   */
  listDirectory(dirPath, pattern = '*', mode = 0, matchFn = null) {
    const base = this.key(dirPath).replace(/\\+$/, '');
    if (!this.isDirectory(base)) return null;
    const prefix = base + '\\';
    const results = [];
    const seen = new Set();

    if (mode <= 0) {
      // Subdirectories directly under base
      for (const d of this.dirs) {
        const clean = d.replace(/\\+$/, '');
        if (clean.startsWith(prefix)) {
          const rest = clean.slice(prefix.length);
          if (rest && !rest.includes('\\')) {
            const display = this._originalDirCase(clean) || rest;
            if (!seen.has(display.toLowerCase())) {
              seen.add(display.toLowerCase());
              if (!pattern || !matchFn || matchFn(display, pattern)) results.push(display);
            }
          }
        }
      }
    }
    if (mode >= 0) {
      for (const rec of this.files.values()) {
        const low = rec.path.toLowerCase();
        if (low.startsWith(prefix)) {
          const rest = rec.path.slice(prefix.length);
          if (rest && !rest.includes('\\')) {
            if (!pattern || !matchFn || matchFn(rest, pattern)) results.push(rest);
          }
        }
      }
    }
    return results.sort((a, b) => a.localeCompare(b));
  }

  _originalDirCase(lowerPath) {
    if (this.dirNames.has(lowerPath)) return this.dirNames.get(lowerPath);
    const prefix = lowerPath + '\\';
    for (const rec of this.files.values()) {
      if (rec.path.toLowerCase().startsWith(prefix)) {
        const segs = rec.path.slice(0, lowerPath.length).split('\\');
        return segs[segs.length - 1];
      }
    }
    const segs = lowerPath.split('\\');
    return segs[segs.length - 1];
  }

  open(filePath, mode, encoding = null) {
    const m = String(mode || 'r').toLowerCase();
    const norm = this.normalize(filePath);
    if (m === 'r') {
      const rec = this.files.get(norm.toLowerCase());
      if (!rec) return null;
      const id = this.nextHandleId++;
      const raw = this.readFile(norm) ?? '';
      this.openHandles.set(id, { id, path: norm, mode: 'r', encoding, raw, charPos: 0, closed: false });
      return id;
    }
    if (m === 'w' || m === 'a') {
      const existingRec = this.files.get(norm.toLowerCase());
      if (existingRec && existingRec.readOnly) return null;
      this.ensureParentDirs(norm);
      const id = this.nextHandleId++;
      if (m === 'a' && existingRec && existingRec.isBinary) {
        // Opening a binary file in append mode (e.g. XRLA writability probe) must NOT corrupt bytes if nothing is written!
        this.openHandles.set(id, { id, path: norm, mode: m, encoding, buffer: '', dirty: false, binaryProbe: true, closed: false });
        return id;
      }
      const existing = m === 'a' ? (this.readFile(norm) || '') : '';
      this.openHandles.set(id, { id, path: norm, mode: m, encoding, buffer: existing, dirty: m === 'w', binaryProbe: false, closed: false });
      if (m === 'w' || !existingRec) {
        this.writeFile(norm, existing);
      }
      return id;
    }
    return null;
  }

  readLine(handleId) {
    const h = this.openHandles.get(handleId);
    if (!h || h.closed || h.mode !== 'r') return null;
    if (h.charPos >= h.raw.length) return null;
    let line = '';
    while (h.charPos < h.raw.length) {
      const ch = h.raw[h.charPos++];
      if (ch === '\n') break;
      if (ch === '\r') {
        if (h.charPos < h.raw.length && h.raw[h.charPos] === '\n') h.charPos++;
        break;
      }
      line += ch;
    }
    return line;
  }

  writeLine(handleId, str) {
    const h = this.openHandles.get(handleId);
    if (!h || h.closed || (h.mode !== 'w' && h.mode !== 'a')) return false;
    h.buffer += String(str) + '\n';
    h.dirty = true;
    this.writeFile(h.path, h.buffer);
    return true;
  }

  writeRaw(handleId, str) {
    const h = this.openHandles.get(handleId);
    if (!h || h.closed || (h.mode !== 'w' && h.mode !== 'a')) return false;
    h.buffer += String(str);
    h.dirty = true;
    this.writeFile(h.path, h.buffer);
    return true;
  }

  readChar(handleId) {
    const h = this.openHandles.get(handleId);
    if (!h || h.closed || h.mode !== 'r') return null;
    if (h.charPos >= h.raw.length) return null;
    return h.raw.charCodeAt(h.charPos++);
  }

  writeChar(charCode, handleId) {
    const h = this.openHandles.get(handleId);
    if (!h || h.closed || (h.mode !== 'w' && h.mode !== 'a')) return false;
    h.buffer += String.fromCharCode(charCode);
    h.dirty = true;
    this.writeFile(h.path, h.buffer);
    return true;
  }

  close(handleId) {
    const h = this.openHandles.get(handleId);
    if (!h) return false;
    if (!h.closed && (h.mode === 'w' || h.mode === 'a') && h.dirty && !h.binaryProbe) {
      this.writeFile(h.path, h.buffer);
    }
    h.closed = true;
    return true;
  }

  mktemp(pattern = 'tmp', dir = 'C:\\SDS_VFS\\TEMP', ext = '.tmp') {
    const base = this.normalize(dir || 'C:\\SDS_VFS\\TEMP').replace(/\\+$/, '');
    this.mkdir(base);
    const cleanExt = ext ? (ext.startsWith('.') ? ext : '.' + ext) : '';
    for (let i = 1; i < 100000; i++) {
      const cand = `${base}\\${pattern}${String(i).padStart(4, '0')}${cleanExt}`;
      if (!this.exists(cand)) return cand;
    }
    return `${base}\\${pattern}${Date.now()}${cleanExt}`;
  }

  listAllFiles() {
    return [...this.files.values()].map(f => ({
      path: f.path,
      size: f.bytes ? f.bytes.length : (f.content ? f.content.length : 0),
      isBinary: !!f.isBinary,
      readOnly: !!f.readOnly,
      mtimeMs: f.mtimeMs
    }));
  }

  clone() {
    const copy = new VirtualFileSystem({ clockMs: this.clockMs });
    copy.dirs = new Set(this.dirs);
    copy.dirNames = new Map(this.dirNames);
    copy.searchPaths = [...this.searchPaths];
    for (const [k, v] of this.files.entries()) {
      copy.files.set(k, { ...v, bytes: v.bytes ? v.bytes.slice() : null });
    }
    return copy;
  }
}

export function filenameDirectory(p) {
  const s = String(p || '');
  const idx = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  if (idx < 0) return '';
  return s.slice(0, idx);
}

export function filenameBase(p) {
  const s = String(p || '');
  const slash = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  const name = slash >= 0 ? s.slice(slash + 1) : s;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function filenameExtension(p) {
  const s = String(p || '');
  const slash = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  const name = slash >= 0 ? s.slice(slash + 1) : s;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : null;
}
