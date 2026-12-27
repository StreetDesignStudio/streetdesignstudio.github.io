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
    this._seedStandardSupportFiles();
  }

  _seedStandardSupportFiles() {
    const t0 = this.nowMs();
    const put = (name, body) => this.writeFile(`C:\\SDS_VFS\\SUPPORT\\${name}`, body, t0);
    put('acad.lin', [
      ';; Standard Imperial Linetype Definitions (AutoCAD compatible)',
      '*BORDER,Border __ __ . __ __ . __ __ . __ __ . __ __ .',
      'A,.5,-.25,.5,-.25,0,-.25',
      '*CENTER,Center ____ _ ____ _ ____ _ ____ _ ____ _ ____',
      'A,1.25,-.25,.25,-.25',
      '*CENTER2,Center (.5x) ___ _ ___ _ ___ _ ___ _ ___ _ ___',
      'A,.75,-.125,.125,-.125',
      '*CENTERX2,Center (2x) ________  __  ________  __  _____',
      'A,2.5,-.5,.5,-.5',
      '*DASHDOT,Dash dot __ . __ . __ . __ . __ . __ . __ . __',
      'A,.5,-.25,0,-.25',
      '*DASHED,Dashed __ __ __ __ __ __ __ __ __ __ __ __ __ _',
      'A,.5,-.25',
      '*DASHED2,Dashed (.5x) _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _',
      'A,.25,-.125',
      '*DASHEDX2,Dashed (2x) ____  ____  ____  ____  ____  ___',
      'A,1.0,-.5',
      '*DIVIDE,Divide ____ . . ____ . . ____ . . ____ . . ____',
      'A,.5,-.25,0,-.25,0,-.25',
      '*DOT,Dot . . . . . . . . . . . . . . . . . . . . . . . .',
      'A,0,-.25',
      '*DOT2,Dot (.5x) ........................................',
      'A,0,-.125',
      '*HIDDEN,Hidden __ __ __ __ __ __ __ __ __ __ __ __ __ __',
      'A,.25,-.125',
      '*HIDDEN2,Hidden (.5x) _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _',
      'A,.125,-.0625',
      '*HIDDENX2,Hidden (2x) ____ ____ ____ ____ ____ ____ ____',
      'A,.5,-.25',
      '*PHANTOM,Phantom ______  __  __  ______  __  __  ______',
      'A,1.25,-.25,.25,-.25,.25,-.25',
      '*PHANTOM2,Phantom (.5x) ___ _ _ ___ _ _ ___ _ _ ___ _ _',
      'A,.625,-.125,.125,-.125,.125,-.125',
      '*PHANTOMX2,Phantom (2x) ____________    ____    ____   ',
      'A,2.5,-.5,.5,-.5,.5,-.5',
      ''
    ].join('\n'));
    put('acadiso.lin', [
      ';; Standard ISO Metric Linetype Definitions (AutoCAD compatible)',
      '*ACAD_ISO02W100,ISO dash __ __ __ __ __ __ __ __ __ __ __',
      'A,12,-3',
      '*ACAD_ISO03W100,ISO dash space __    __    __    __    __',
      'A,12,-18',
      '*ACAD_ISO04W100,ISO long-dash dot ____ . ____ . ____ . __',
      'A,24,-3,0,-3',
      '*ACAD_ISO07W100,ISO dot . . . . . . . . . . . . . . . . .',
      'A,0,-3',
      '*CENTER,Center ____ _ ____ _ ____ _ ____ _ ____ _ ____',
      'A,31.75,-6.35,6.35,-6.35',
      '*DASHED,Dashed __ __ __ __ __ __ __ __ __ __ __ __ __ _',
      'A,12.7,-6.35',
      '*HIDDEN,Hidden __ __ __ __ __ __ __ __ __ __ __ __ __ __',
      'A,6.35,-3.175',
      '*PHANTOM,Phantom ______  __  __  ______  __  __  ______',
      'A,31.75,-6.35,6.35,-6.35,6.35,-6.35',
      ''
    ].join('\n'));
    const stdPat = [
      ';; Standard AutoCAD Hatch Pattern Definitions',
      '*ANGLE,Angle steel',
      '0, 0,0, 0,.275, .2,-.075',
      '90, 0,0, 0,.275, .2,-.075',
      '*ANSI31,ANSI Iron, Brick, Stone masonry',
      '45, 0,0, 0,.125',
      '*ANSI32,ANSI Steel',
      '45, 0,0, 0,.375',
      '45, .176776695,0, 0,.375',
      '*ANSI37,ANSI Lead, Zinc, Magnesium, Sound/Heat/Elec Insulation',
      '45, 0,0, 0,.125',
      '135, 0,0, 0,.125',
      '*AR-CONC,Random dot and stone pattern',
      '50, 0,0, 8.21,11.89, 1,-19',
      '*CROSS,A series of crosses',
      '0, 0,0, 0,.25, .125,-.375',
      '90, .0625,-.0625, 0,.25, .125,-.375',
      '*DASH,Dashed lines',
      '0, 0,0, .125,.125, .125,-.125',
      '*DOTS,A series of dots',
      '0, 0,0, .03125,.0625, 0,-.0625',
      '*EARTH,Underground',
      '0, 0,0, .25,.25, .25,-.25',
      '90, 0,0, .25,.25, .25,-.25',
      '*HEX,Hexagons',
      '0, 0,0, .375,.216506351, .25,-.5',
      '*LINE,Parallel horizontal lines',
      '0, 0,0, 0,.125',
      '*NET,Horizontal / vertical grid',
      '0, 0,0, 0,.125',
      '90, 0,0, 0,.125',
      '*SQUARE,Small aligned squares',
      '0, 0,0, 0,.1875, .125,-.0625',
      '90, 0,0, 0,.1875, .125,-.0625',
      '*STEEL,Steel section',
      '45, 0,0, 0,.375',
      ''
    ].join('\n');
    put('acad.pat', stdPat);
    put('acadiso.pat', stdPat);
    put('acad.pgp', [
      ';; Standard AutoCAD Program Parameters (Command Aliases)',
      'A,         *ARC',
      'AA,        *AREA',
      'AR,        *ARRAY',
      'B,         *BLOCK',
      'BO,        *BOUNDARY',
      'BR,        *BREAK',
      'C,         *CIRCLE',
      'CHA,       *CHAMFER',
      'CO,        *COPY',
      'DI,        *DIST',
      'DT,        *TEXT',
      'E,         *ERASE',
      'EX,        *EXTEND',
      'F,         *FILLET',
      'H,         *HATCH',
      'I,         *INSERT',
      'IN,        *INTERSECT',
      'J,         *JOIN',
      'L,         *LINE',
      'LA,        *LAYER',
      'M,         *MOVE',
      'MA,        *MATCHPROP',
      'MI,        *MIRROR',
      'O,         *OFFSET',
      'P,         *PAN',
      'PE,        *PEDIT',
      'PL,        *PLINE',
      'PO,        *POINT',
      'POL,       *POLYGON',
      'PU,        *PURGE',
      'RE,        *REGEN',
      'REC,       *RECTANG',
      'REG,       *REGION',
      'RO,        *ROTATE',
      'S,         *STRETCH',
      'SC,        *SCALE',
      'SU,        *SUBTRACT',
      'T,         *MTEXT',
      'TR,        *TRIM',
      'UNI,       *UNION',
      'X,         *EXPLODE',
      'XL,        *XLINE',
      'Z,         *ZOOM',
      ''
    ].join('\n'));
    put('acad.unt', [
      ';; Standard AutoCAD Unit Conversion Database',
      '*inch,inches,in',
      'meter=0.0254',
      '*foot,feet,ft',
      'inch=12',
      '*mile,miles,mi',
      'foot=5280',
      '*millimeter,millimeters,mm',
      'meter=0.001',
      '*radian,radians,rad',
      'degree=57.29577951308232',
      ''
    ].join('\n'));
    put('base.dcl', [
      '// Standard AutoCAD Base DCL Definitions',
      'ok_only : retirement_button { key = "accept"; label = "OK"; is_default = true; is_cancel = true; }',
      'ok_cancel : row { : button { key = "accept"; label = "OK"; is_default = true; } : button { key = "cancel"; label = "Cancel"; is_cancel = true; } }',
      'errtile : text { key = "error"; width = 32; }',
      ''
    ].join('\n'));
    // Clean-room AutoCAD standard Support\ai_utils.lsp helper library (Autodesk documented public API)
    put('ai_utils.lsp', [
      ';; Clean-room AutoCAD Standard Support Utility Library (ai_utils.lsp)',
      '(defun ai_acadapp () T)',
      '(defun ai_beep () (princ))',
      '(defun ai_alert (msg) (alert (if (= (type msg) \'STR) msg (vl-princ-to-string msg))) nil)',
      '(defun ai_return (val) val)',
      '(defun ai_notrans () (if (= (logand (getvar "CMDACTIVE") 1) 1) (progn (princ "\\nCommand may not be invoked transparently.") nil) T))',
      '(defun ai_strltrim (s) (if (= (type s) \'STR) (vl-string-left-trim " \\t\\r\\n" s) ""))',
      '(defun ai_strrtrim (s) (if (= (type s) \'STR) (vl-string-right-trim " \\t\\r\\n" s) ""))',
      '(defun ai_strtrim (s) (if (= (type s) \'STR) (vl-string-trim " \\t\\r\\n" s) ""))',
      '(defun ai_rtos (val / u p) (setq u (getvar "LUNITS") p (getvar "LUPREC")) (rtos val u p))',
      '(defun ai_num (val err_msg bit / n)',
      '  (setq n (if (= (type val) \'STR) (distof val) val))',
      '  (cond',
      '    ((null n) (if err_msg (set_tile "error" err_msg)) nil)',
      '    ((and (= (logand (if bit bit 0) 2) 2) (= n 0.0)) (if err_msg (set_tile "error" err_msg)) nil)',
      '    ((and (= (logand (if bit bit 0) 4) 4) (< n 0.0)) (if err_msg (set_tile "error" err_msg)) nil)',
      '    (T n)))',
      '(defun ai_sysvar (vars / pair saved)',
      '  (if (null vars)',
      '    (progn',
      '      (foreach pair ai_se (if (and pair (car pair)) (vl-catch-all-apply \'setvar (list (car pair) (cdr pair)))))',
      '      (setq ai_se nil))',
      '    (progn',
      '      (setq saved nil)',
      '      (foreach pair vars',
      '        (if (and pair (car pair))',
      '          (progn',
      '            (setq saved (cons (cons (car pair) (getvar (car pair))) saved))',
      '            (vl-catch-all-apply \'setvar (list (car pair) (cdr pair))))))',
      '      (setq ai_se (append (reverse saved) ai_se))',
      '      ai_se)))',
      '(defun ai_undo_push (/ ctl)',
      '  (setq ctl (getvar "UNDOCTL"))',
      '  (setq ai_undo_pushed nil)',
      '  (if (and (= (logand ctl 1) 1) (/= (logand ctl 2) 2))',
      '    (progn (command "_.UNDO" "_GROUP") (setq ai_undo_pushed T)))',
      '  ai_undo_pushed)',
      '(defun ai_undo_pop ()',
      '  (if ai_undo_pushed (progn (command "_.UNDO" "_END") (setq ai_undo_pushed nil)))',
      '  nil)',
      '(defun ai_ssget (ss / i n out e lay lrec)',
      '  (if (or (null ss) (= (sslength ss) 0)) nil',
      '    (progn',
      '      (setq out (ssadd) i 0 n (sslength ss))',
      '      (while (< i n)',
      '        (setq e (ssname ss i) lay (cdr (assoc 8 (entget e))) lrec (tblsearch "LAYER" lay))',
      '        (if (or (null lrec) (= (logand (cdr (assoc 70 lrec)) 4) 0)) (ssadd e out))',
      '        (setq i (1+ i)))',
      '      (if (> (sslength out) 0) out nil))))',
      '(defun ai_table (tbl bit / rec out name flag)',
      '  (setq rec (tblnext tbl T) out nil)',
      '  (while rec',
      '    (setq name (cdr (assoc 2 rec)) flag (if (assoc 70 rec) (cdr (assoc 70 rec)) 0))',
      '    (if (or (null bit) (= bit 0) (= (logand flag bit) 0))',
      '      (if (and name (/= (substr name 1 1) "*")) (setq out (cons name out))))',
      '    (setq rec (tblnext tbl)))',
      '  (reverse out))',
      '(defun ai_dcl (fname / id)',
      '  (setq id (load_dialog fname))',
      '  (if (< id 0) (progn (ai_alert (strcat "Can\'t locate dialog file: " fname)) nil) id))',
      '(defun ai_abort (app msg)',
      '  (ai_sysvar nil)',
      '  (ai_undo_pop)',
      '  (if msg (princ (strcat "\\n" (if app (strcat app ": ") "") msg)))',
      '  (princ))',
      '(defun ai_propchk (ss) (ai_ssget ss))',
      '(defun ai_common_state () (list (getvar "CLAYER") (getvar "CECOLOR") (getvar "CELTYPE")))',
      '(princ)',
      ''
    ].join('\n'));
    // Standard AutoCAD Support fonts, font map, DCL resources, and plot styles (for findfile lookups in VFS)
    put('acad.dcl', '// Standard AutoCAD Dialog Control Language Definitions\nok_only : retirement_button { key = "accept"; label = "OK"; is_default = true; is_cancel = true; }\n');
    put('acad.fmp', 'simplex;simplex.shx\ntxt;txt.shx\nromans;romans.shx\n');
    for (const shx of ['txt.shx', 'romans.shx', 'simplex.shx', 'monotxt.shx', 'isocp.shx', 'gbcbig.shx']) {
      put(shx, 'AutoCAD-86 shapes 1.0\r\n');
    }
    for (const ttf of ['simsun.ttc', 'simsun.ttf', 'arial.ttf', 'times.ttf']) {
      put(ttf, new Uint8Array([0x00, 0x01, 0x00, 0x00]));
    }
    put('monochrome.ctb', '; AutoCAD Color-dependent Plot Style Table (monochrome)\n');
    put('acad.ctb', '; AutoCAD Color-dependent Plot Style Table (acad)\n');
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

  deleteDir(p) {
    const base = this.key(p).replace(/\\+$/, '');
    if (!base || /^[a-z]:$/.test(base)) return false;
    if (!this.isDirectory(base)) return false;
    const prefix = base + '\\';
    for (const fk of [...this.files.keys()]) {
      if (fk.startsWith(prefix)) this.files.delete(fk);
    }
    for (const dk of [...this.dirs]) {
      const clean = dk.replace(/\\+$/, '');
      if (clean === base || clean.startsWith(prefix)) {
        this.dirs.delete(dk);
        this.dirNames.delete(clean);
      }
    }
    return true;
  }

  copyDir(src, dst, overwrite = true) {
    const srcNorm = this.normalize(src).replace(/\\+$/, '');
    const dstNorm = this.normalize(dst).replace(/\\+$/, '');
    const srcKey = srcNorm.toLowerCase();
    if (!this.isDirectory(srcKey)) return false;
    if (!overwrite && this.isDirectory(dstNorm)) return false;
    this.mkdir(dstNorm);
    const prefix = srcKey + '\\';
    for (const dk of [...this.dirs]) {
      const clean = dk.replace(/\\+$/, '');
      if (clean.startsWith(prefix)) {
        const rel = clean.slice(prefix.length);
        if (rel) this.mkdir(`${dstNorm}\\${rel}`);
      }
    }
    for (const rec of [...this.files.values()]) {
      const low = rec.path.toLowerCase();
      if (low.startsWith(prefix)) {
        const rel = rec.path.slice(prefix.length);
        const target = `${dstNorm}\\${rel}`;
        this.copyFile(rec.path, target, false, overwrite);
      }
    }
    return true;
  }

  moveDir(src, dst) {
    if (!this.copyDir(src, dst, true)) return false;
    return this.deleteDir(src);
  }

  dirSize(p) {
    const base = this.key(p).replace(/\\+$/, '');
    const prefix = base + '\\';
    let total = 0;
    for (const rec of this.files.values()) {
      if (rec.path.toLowerCase().startsWith(prefix)) {
        total += rec.bytes ? rec.bytes.length : (rec.content ? rec.content.length : 0);
      }
    }
    return total;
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
