/**
 * Full ADODB.Stream ActiveX emulation over VirtualFileSystem (zero host disk access).
 * Supports Binary (Type=1) and Text (Type=2) modes, Charsets (UTF-8, UTF-16LE, UTF-16BE,
 * ASCII, ISO-8859-1, Windows-1252), BOM handling, Position/Size/EOS/State, LoadFromFile,
 * Read, Write, ReadText, WriteText, SaveToFile (modes 1=NotExist & 2=OverWrite), SetEOS, Flush, Close.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, VLAX_TRUE, VLAX_FALSE, makeInt, makeStr, makeVariant, makeSafearray,
  arrayToList, listToArray, isNum, numVal, strVal, LispError
} from './types.mjs';

function normalizeCharset(cs) {
  const s = String(cs || 'unicode').trim().toLowerCase();
  if (s === 'utf-8' || s === 'utf8') return 'utf-8';
  if (s === 'unicode' || s === 'utf-16' || s === 'utf-16le' || s === 'utf16le') return 'utf-16le';
  if (s === 'utf-16be' || s === 'utf16be') return 'utf-16be';
  if (s === 'ascii' || s === 'us-ascii') return 'ascii';
  if (s === 'iso-8859-1' || s === 'latin1' || s === 'windows-1252' || s === 'cp1252') return 'iso-8859-1';
  return 'utf-8';
}

function encodeTextBytes(text, charset, includeBom = false) {
  const cs = normalizeCharset(charset);
  const str = String(text ?? '');
  if (cs === 'utf-8') {
    const body = new TextEncoder().encode(str);
    if (!includeBom) return body;
    const out = new Uint8Array(3 + body.length);
    out[0] = 0xEF; out[1] = 0xBB; out[2] = 0xBF;
    out.set(body, 3);
    return out;
  }
  if (cs === 'utf-16le' || cs === 'utf-16be') {
    const le = cs === 'utf-16le';
    const offset = includeBom ? 2 : 0;
    const out = new Uint8Array(offset + str.length * 2);
    if (includeBom) {
      out[0] = le ? 0xFF : 0xFE;
      out[1] = le ? 0xFE : 0xFF;
    }
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (le) {
        out[offset + i * 2] = code & 0xFF;
        out[offset + i * 2 + 1] = (code >> 8) & 0xFF;
      } else {
        out[offset + i * 2] = (code >> 8) & 0xFF;
        out[offset + i * 2 + 1] = code & 0xFF;
      }
    }
    return out;
  }
  // ASCII / ISO-8859-1 single-byte
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & (cs === 'ascii' ? 0x7F : 0xFF);
  }
  return out;
}

function decodeTextBytes(bytes, charset) {
  if (!bytes || bytes.length === 0) return '';
  const cs = normalizeCharset(charset);
  // Strip BOM matching charset
  let view = bytes;
  if (cs === 'utf-8' && view.length >= 3 && view[0] === 0xEF && view[1] === 0xBB && view[2] === 0xBF) {
    view = view.subarray(3);
  } else if (cs === 'utf-16le' && view.length >= 2 && view[0] === 0xFF && view[1] === 0xFE) {
    view = view.subarray(2);
  } else if (cs === 'utf-16be' && view.length >= 2 && view[0] === 0xFE && view[1] === 0xFF) {
    view = view.subarray(2);
  }
  if (cs === 'utf-8') {
    return new TextDecoder('utf-8', { fatal: false }).decode(view);
  }
  if (cs === 'utf-16le') {
    let s = '';
    for (let i = 0; i + 1 < view.length; i += 2) {
      s += String.fromCharCode(view[i] | (view[i + 1] << 8));
    }
    return s;
  }
  if (cs === 'utf-16be') {
    let s = '';
    for (let i = 0; i + 1 < view.length; i += 2) {
      s += String.fromCharCode((view[i] << 8) | view[i + 1]);
    }
    return s;
  }
  let s = '';
  for (let i = 0; i < view.length; i++) s += String.fromCharCode(view[i]);
  return s;
}

export class AdodbStream {
  constructor() {
    this.type = 2;             // 1 = adTypeBinary, 2 = adTypeText (ADODB default is 2)
    this.charset = 'unicode';  // ADODB default is Unicode (UTF-16LE with BOM)
    this.mode = 3;             // adModeReadWrite
    this.state = 0;            // 0 = adStateClosed, 1 = adStateOpen
    this.lineSeparator = -1;   // adCRLF (-1), adLF (10), adCR (13)
    this.buffer = new Uint8Array(0);
    this.position = 0;
  }

  _requireOpen(op) {
    if (this.state !== 1) throw new LispError(`ADODB.Stream.${op}: Operation is not allowed when the object is closed`);
  }

  open() {
    this.state = 1;
    this.buffer = new Uint8Array(0);
    this.position = 0;
  }

  close() {
    this.state = 0;
    this.buffer = new Uint8Array(0);
    this.position = 0;
  }

  loadFromFile(vfs, filePath) {
    this._requireOpen('LoadFromFile');
    if (!vfs.exists(filePath)) {
      throw new LispError(`ADODB.Stream.LoadFromFile: File could not be opened: ${filePath}`);
    }
    this.buffer = vfs.readBytes(filePath);
    this.position = 0;
  }

  saveToFile(vfs, filePath, saveOptions = 1) {
    this._requireOpen('SaveToFile');
    // 1 = adSaveCreateNotExist, 2 = adSaveCreateOverWrite
    if (saveOptions === 1 && vfs.exists(filePath)) {
      throw new LispError(`ADODB.Stream.SaveToFile: File already exists (mode=1 adSaveCreateNotExist): ${filePath}`);
    }
    vfs.writeBytes(filePath, this.buffer);
  }

  read(numBytes = -1) {
    this._requireOpen('Read');
    if (this.type !== 1) throw new LispError('ADODB.Stream.Read: Operation not allowed on Text stream (set Type = 1)');
    const avail = Math.max(0, this.buffer.length - this.position);
    const take = (numBytes === -1 || numBytes === undefined || numBytes === null) ? avail : Math.min(avail, Math.max(0, Math.trunc(numBytes)));
    const slice = this.buffer.subarray(this.position, this.position + take);
    this.position += take;
    return slice.slice();
  }

  write(bytes) {
    this._requireOpen('Write');
    if (this.type !== 1) throw new LispError('ADODB.Stream.Write: Operation not allowed on Text stream (set Type = 1)');
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this._writeBytesAtPosition(u8);
  }

  readText(numChars = -1) {
    this._requireOpen('ReadText');
    if (this.type !== 2) throw new LispError('ADODB.Stream.ReadText: Operation not allowed on Binary stream (set Type = 2)');
    const rem = this.buffer.subarray(this.position);
    const full = decodeTextBytes(rem, this.charset);
    if (numChars === -1 || numChars === undefined || numChars === null) {
      this.position = this.buffer.length;
      return full;
    }
    if (numChars === -2) {
      // adReadLine respecting LineSeparator (-1=adCRLF, 10=adLF, 13=adCR)
      let line = full, consumed = full;
      if (this.lineSeparator === 13) {
        const cr = full.indexOf('\r');
        if (cr >= 0) { line = full.slice(0, cr); consumed = full.slice(0, cr + 1); }
      } else if (this.lineSeparator === 10) {
        const lf = full.indexOf('\n');
        if (lf >= 0) { line = full.slice(0, lf); consumed = full.slice(0, lf + 1); }
      } else {
        const crlf = full.indexOf('\r\n');
        const lf = full.indexOf('\n');
        if (crlf >= 0 && (lf < 0 || crlf <= lf)) { line = full.slice(0, crlf); consumed = full.slice(0, crlf + 2); }
        else if (lf >= 0) { line = full.slice(0, lf).replace(/\r$/, ''); consumed = full.slice(0, lf + 1); }
      }
      const encLen = encodeTextBytes(consumed, this.charset, false).length;
      const bomLen = this.position === 0 ? this._detectBomLen() : 0;
      this.position = Math.min(this.buffer.length, this.position + bomLen + encLen);
      return line;
    }
    const n = Math.max(0, Math.trunc(numChars));
    const slice = full.slice(0, n);
    const bomLen = this.position === 0 ? this._detectBomLen() : 0;
    const encLen = encodeTextBytes(slice, this.charset, false).length;
    this.position = Math.min(this.buffer.length, this.position + bomLen + encLen);
    return slice;
  }

  writeText(str, options = 0) {
    this._requireOpen('WriteText');
    if (this.type !== 2) throw new LispError('ADODB.Stream.WriteText: Operation not allowed on Binary stream (set Type = 2)');
    const eol = options === 1 ? (this.lineSeparator === 10 ? '\n' : this.lineSeparator === 13 ? '\r' : '\r\n') : '';
    const includeBom = this.position === 0 && this.buffer.length === 0 && ['utf-8', 'utf-16le', 'utf-16be'].includes(normalizeCharset(this.charset));
    const bytes = encodeTextBytes(String(str ?? '') + eol, this.charset, includeBom);
    this._writeBytesAtPosition(bytes);
  }

  setEOS() {
    this._requireOpen('SetEOS');
    this.buffer = this.buffer.subarray(0, this.position).slice();
  }

  _detectBomLen() {
    const cs = normalizeCharset(this.charset);
    if (cs === 'utf-8' && this.buffer.length >= 3 && this.buffer[0] === 0xEF && this.buffer[1] === 0xBB && this.buffer[2] === 0xBF) return 3;
    if (cs === 'utf-16le' && this.buffer.length >= 2 && this.buffer[0] === 0xFF && this.buffer[1] === 0xFE) return 2;
    if (cs === 'utf-16be' && this.buffer.length >= 2 && this.buffer[0] === 0xFE && this.buffer[1] === 0xFF) return 2;
    return 0;
  }

  _writeBytesAtPosition(u8) {
    const end = this.position + u8.length;
    if (end > this.buffer.length) {
      const next = new Uint8Array(end);
      next.set(this.buffer, 0);
      this.buffer = next;
    }
    this.buffer.set(u8, this.position);
    this.position = end;
  }
}

function extractByteArrayArg(arg) {
  let a = arg;
  if (a && a.tag === 'VARIANT') a = a.value;
  if (a && a.tag === 'SAFEARRAY') return new Uint8Array(a.data.map(x => (typeof x === 'number' ? x : numVal(x)) & 0xFF));
  if (a && a.tag === 'CONS') return new Uint8Array(listToArray(a).map(x => numVal(x) & 0xFF));
  if (a && a.tag === 'STR') return new TextEncoder().encode(a.value);
  return new Uint8Array(0);
}

export function adodbGetProperty(session, streamObj, prop, rawMode = false) {
  const stm = session.adodbStreams.get(streamObj.ref);
  if (!stm) throw new LispError('ADODB.Stream object has been released');
  const boolVal = (b) => rawMode ? makeInt(b ? -1 : 0) : (b ? VLAX_TRUE : VLAX_FALSE);
  switch (prop) {
    case 'TYPE': return makeInt(stm.type);
    case 'CHARSET': return makeStr(stm.charset);
    case 'MODE': return makeInt(stm.mode);
    case 'STATE': return makeInt(stm.state);
    case 'POSITION': return makeInt(stm.position);
    case 'SIZE': return makeInt(stm.buffer.length);
    case 'EOS': return boolVal(stm.position >= stm.buffer.length);
    case 'LINESEPARATOR': return makeInt(stm.lineSeparator);
    default: throw new LispError(`ADODB.Stream: unknown property ${prop}`);
  }
}

export function adodbPutProperty(session, streamObj, prop, val) {
  const stm = session.adodbStreams.get(streamObj.ref);
  if (!stm) throw new LispError('ADODB.Stream object has been released');
  switch (prop) {
    case 'TYPE':
      stm.type = Math.trunc(numVal(val));
      return NIL;
    case 'CHARSET':
      stm.charset = strVal(val);
      return NIL;
    case 'MODE':
      stm.mode = Math.trunc(numVal(val));
      return NIL;
    case 'POSITION':
      stm.position = Math.max(0, Math.min(stm.buffer.length, Math.trunc(numVal(val))));
      return NIL;
    case 'LINESEPARATOR':
      stm.lineSeparator = Math.trunc(numVal(val));
      return NIL;
    default:
      throw new LispError(`ADODB.Stream: cannot set property ${prop}`);
  }
}

export function adodbInvokeMethod(session, streamObj, method, args, rawMode = false) {
  const stm = session.adodbStreams.get(streamObj.ref);
  if (!stm) throw new LispError('ADODB.Stream object has been released');
  switch (method) {
    case 'OPEN':
      stm.open();
      return NIL;
    case 'CLOSE':
      stm.close();
      return NIL;
    case 'LOADFROMFILE':
      stm.loadFromFile(session.vfs, strVal(args[0]));
      return NIL;
    case 'SAVETOFILE':
      stm.saveToFile(session.vfs, strVal(args[0]), args[1] ? Math.trunc(numVal(args[1])) : 1);
      return NIL;
    case 'READ': {
      const n = args.length > 0 && isNum(args[0]) ? args[0].value : -1;
      const bytes = stm.read(n);
      const nums = Array.from(bytes);
      // Note: ADODB.Stream.Read returns a VARIANT wrapping a Byte SAFEARRAY (even via vlax-invoke in AutoLISP:
      // see DSTTREE.lsp line 191: (vlax-safearray->list (vlax-variant-value (vlax-invoke stm 'Read -1))))!
      return makeVariant(8209, makeSafearray(17, [nums.length], nums));
    }
    case 'WRITE':
      stm.write(extractByteArrayArg(args[0]));
      return NIL;
    case 'READTEXT': {
      const n = args.length > 0 && isNum(args[0]) ? args[0].value : -1;
      return makeStr(stm.readText(n));
    }
    case 'WRITETEXT':
      stm.writeText(strVal(args[0]), args[1] ? Math.trunc(numVal(args[1])) : 0);
      return NIL;
    case 'SETEOS':
      stm.setEOS();
      return NIL;
    case 'FLUSH':
      return NIL;
    case 'SKIPLINE':
      stm.readText(-2);
      return NIL;
    case 'COPYTO': {
      stm._requireOpen('CopyTo');
      const destObj = args[0];
      const dest = destObj?.kind === 'ADODB_STREAM' ? session.adodbStreams.get(destObj.ref) : null;
      if (!dest) throw new LispError('ADODB.Stream.CopyTo: destination must be an ADODB.Stream');
      dest._requireOpen('CopyTo');
      const count = args[1] && isNum(args[1]) ? args[1].value : -1;
      const rem = stm.buffer.subarray(stm.position);
      const slice = count < 0 ? rem : rem.subarray(0, count);
      dest._writeBytesAtPosition(slice);
      stm.position += slice.length;
      return NIL;
    }
    default:
      throw new LispError(`ADODB.Stream: unknown method ${method}`);
  }
}
