/**
 * AutoLISP tokenizer and S-expression reader with exact source locations (file, line, col).
 * Supports line comments (;), block comments (;||;), octal/standard string escapes,
 * dotted pairs, quotes, integers, reals, and case-folded symbols.
 */
import { LispError, NIL, sym, makeInt, makeReal, makeStr, cons } from './types.mjs';

export function tokenize(source, file = '<eval>') {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = source.length;

  // Strip UTF-8 BOM if present
  if (n > 0 && source.charCodeAt(0) === 0xfeff) {
    i = 1;
  }

  while (i < n) {
    const ch = source[i];
    // DOS Ctrl-Z (0x1A) EOF sentinel used in legacy AutoLISP archives
    if (ch === '\x1a') break;
    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      if (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n')) { line++; col = 1; } else { col++; }
      i++;
      continue;
    }
    // Block comment ;| ... |;
    if (ch === ';' && source[i + 1] === '|') {
      const startLine = line;
      i += 2; col += 2;
      let closed = false;
      while (i < n) {
        if (source[i] === '|' && source[i + 1] === ';') {
          i += 2; col += 2;
          closed = true;
          break;
        }
        if (source[i] === '\n' || (source[i] === '\r' && source[i + 1] !== '\n')) { line++; col = 1; } else { col++; }
        i++;
      }
      if (!closed) {
        throw new LispError('Unterminated block comment ;| ... |;', { file, line: startLine });
      }
      continue;
    }
    // Line comment ; ... (stops at LF or classic CR)
    if (ch === ';') {
      while (i < n && source[i] !== '\n' && source[i] !== '\r') { i++; col++; }
      continue;
    }
    // Delimiters
    if (ch === '(' || ch === ')' || ch === "'") {
      tokens.push({ type: ch, value: ch, line, col });
      i++; col++;
      continue;
    }
    // String literal with AutoLISP escapes (including octal \nnn)
    if (ch === '"') {
      const startLine = line, startCol = col;
      i++; col++;
      let out = '';
      let closed = false;
      while (i < n) {
        const c = source[i];
        if (c === '"') {
          i++; col++;
          closed = true;
          break;
        }
        if (c === '\\' && i + 1 < n) {
          const next = source[i + 1];
          if (next === 'n') { out += '\n'; i += 2; col += 2; }
          else if (next === 'r') { out += '\r'; i += 2; col += 2; }
          else if (next === 't') { out += '\t'; i += 2; col += 2; }
          else if (next === 'e') { out += '\x1b'; i += 2; col += 2; }
          else if (next === '"') { out += '"'; i += 2; col += 2; }
          else if (next === '\\') { out += '\\'; i += 2; col += 2; }
          else if (next === 'U' && source[i + 2] === '+') {
            const hex = source.slice(i + 3, i + 7);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              i += 7; col += 7;
            } else {
              out += '\\U+';
              i += 3; col += 3;
            }
          } else if (next >= '0' && next <= '7') {
            // Up to 3 octal digits (e.g., \010 = backspace in TXTMRG.lsp)
            let oct = next;
            let k = i + 2;
            while (k < n && oct.length < 3 && source[k] >= '0' && source[k] <= '7') {
              oct += source[k++];
            }
            out += String.fromCharCode(parseInt(oct, 8));
            col += (k - i);
            i = k;
          } else if (next === '\r' && source[i + 2] === '\n') {
            i += 3; line++; col = 1;
          } else if (next === '\r') {
            i += 2; line++; col = 1;
          } else if (next === '\n') {
            i += 2; line++; col = 1;
          } else {
            out += next;
            i += 2; col += 2;
          }
        } else {
          if (c === '\n' || (c === '\r' && source[i + 1] !== '\n')) { line++; col = 1; } else { col++; }
          out += c;
          i++;
        }
      }
      if (!closed) {
        throw new LispError('Unterminated string literal', { file, line: startLine });
      }
      tokens.push({ type: 'STR', value: out, line: startLine, col: startCol });
      continue;
    }

    // Atom (symbol, integer, real, or dot)
    const startLine = line, startCol = col;
    let raw = '';
    while (i < n) {
      const c = source[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v' ||
          c === '(' || c === ')' || c === '"' || c === ';' || c === "'") {
        break;
      }
      raw += c;
      i++; col++;
    }
    if (raw === '.') {
      tokens.push({ type: 'DOT', value: '.', line: startLine, col: startCol });
    } else if (/^[+-]?\d+$/.test(raw)) {
      const num = Number(raw);
      // AutoLISP promotes out-of-32-bit-int literals to real
      if (num > 2147483647 || num < -2147483648) {
        tokens.push({ type: 'REAL', value: num, raw, line: startLine, col: startCol });
      } else {
        tokens.push({ type: 'INT', value: num | 0, raw, line: startLine, col: startCol });
      }
    } else if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eEdD][+-]?\d+)?$|^[+-]?\d+[eEdD][+-]?\d+$/.test(raw)) {
      tokens.push({ type: 'REAL', value: parseFloat(raw.replace(/[dD]/, 'e')), raw, line: startLine, col: startCol });
    } else {
      tokens.push({ type: 'SYM', value: raw.toUpperCase(), raw, line: startLine, col: startCol });
    }
  }
  return tokens;
}

/**
 * Parse AutoLISP source text into an array of tagged AST/datum expressions.
 * Every list node carries non-enumerable `_loc = { file, line, col }` so the
 * evaluator reports exact file & line in every error, call stack, and debugger step.
 */
export function parse(source, file = '<eval>') {
  const tokens = tokenize(source, file);
  let pos = 0;

  function withLoc(node, line, col) {
    if (node && typeof node === 'object' && !Object.isFrozen(node)) {
      node._loc = { file, line, col };
    }
    return node;
  }

  function readExpr() {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos++];
    if (tok.type === "'") {
      if (pos >= tokens.length) {
        throw new LispError("Unexpected EOF after quote (')", { file, line: tok.line });
      }
      const quoted = readExpr();
      return withLoc(cons(sym('QUOTE'), cons(quoted, NIL)), tok.line, tok.col);
    }
    if (tok.type === '(') {
      if (pos < tokens.length && tokens[pos].type === ')') {
        pos++;
        return NIL;
      }
      const items = [];
      let tail = NIL;
      let sawDot = false;
      while (pos < tokens.length && tokens[pos].type !== ')') {
        if (tokens[pos].type === 'DOT') {
          if (items.length === 0) {
            throw new LispError("Misplaced dot '.' at start of list", { file, line: tokens[pos].line });
          }
          pos++;
          if (pos >= tokens.length || tokens[pos].type === ')') {
            throw new LispError("Missing expression after '.'", { file, line: tok.line });
          }
          tail = readExpr();
          sawDot = true;
          break;
        }
        items.push(readExpr());
      }
      if (pos >= tokens.length || tokens[pos].type !== ')') {
        throw new LispError("Malformed list: missing closing ')'", { file, line: tok.line });
      }
      pos++;
      let list = tail;
      for (let i = items.length - 1; i >= 0; i--) {
        list = cons(items[i], list);
      }
      return withLoc(list, tok.line, tok.col);
    }
    if (tok.type === ')') {
      throw new LispError("Extra right parenthesis ')'", { file, line: tok.line });
    }
    if (tok.type === 'DOT') {
      throw new LispError("Unexpected dot '.' outside list", { file, line: tok.line });
    }
    if (tok.type === 'INT') return withLoc(makeInt(tok.value), tok.line, tok.col);
    if (tok.type === 'REAL') return withLoc(makeReal(tok.value), tok.line, tok.col);
    if (tok.type === 'STR') return withLoc(makeStr(tok.value), tok.line, tok.col);
    if (tok.type === 'SYM') return sym(tok.value);
    throw new LispError(`Unknown token ${tok.type}`, { file, line: tok.line });
  }

  const forms = [];
  while (pos < tokens.length) {
    forms.push(readExpr());
  }
  return forms;
}

/**
 * Parse a single datum for AutoLISP (read [string]).
 * Per Autodesk AutoLISP Reference, (read) stops immediately after reading the
 * first list or atom, so trailing text or malformed trailing tokens are ignored.
 */
export function readOne(source, file = '<read>') {
  const s = String(source || '');
  const n = s.length;
  let i = (n > 0 && s.charCodeAt(0) === 0xfeff) ? 1 : 0;
  let line = 1;

  function skipWsAndComments() {
    while (i < n) {
      const ch = s[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
        if (ch === '\n') line++;
        i++;
        continue;
      }
      if (ch === ';' && s[i + 1] === '|') {
        const startLine = line;
        i += 2;
        let closed = false;
        while (i < n) {
          if (s[i] === '|' && s[i + 1] === ';') { i += 2; closed = true; break; }
          if (s[i] === '\n') line++;
          i++;
        }
        if (!closed) throw new LispError('Unterminated block comment ;| ... |;', { file, line: startLine });
        continue;
      }
      if (ch === ';') {
        while (i < n && s[i] !== '\n') i++;
        continue;
      }
      break;
    }
  }

  function nextToken() {
    skipWsAndComments();
    if (i >= n) return null;
    const ch = s[i];
    if (ch === '(' || ch === ')' || ch === "'") {
      i++;
      return { type: ch, value: ch, line };
    }
    if (ch === '"') {
      const startLine = line;
      i++;
      let out = '';
      let closed = false;
      while (i < n) {
        const c = s[i];
        if (c === '"') { i++; closed = true; break; }
        if (c === '\\' && i + 1 < n) {
          const next = s[i + 1];
          if (next === 'n') { out += '\n'; i += 2; }
          else if (next === 'r') { out += '\r'; i += 2; }
          else if (next === 't') { out += '\t'; i += 2; }
          else if (next === 'e') { out += '\x1b'; i += 2; }
          else if (next === '"') { out += '"'; i += 2; }
          else if (next === '\\') { out += '\\'; i += 2; }
          else if (next === 'U' && s[i + 2] === '+') {
            const hex = s.slice(i + 3, i + 7);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 7; }
            else { out += '\\U+'; i += 3; }
          } else if (next >= '0' && next <= '7') {
            let oct = next;
            let k = i + 2;
            while (k < n && oct.length < 3 && s[k] >= '0' && s[k] <= '7') oct += s[k++];
            out += String.fromCharCode(parseInt(oct, 8));
            i = k;
          } else if (next === '\r' && s[i + 2] === '\n') { i += 3; line++; }
          else if (next === '\n') { i += 2; line++; }
          else { out += next; i += 2; }
        } else {
          if (c === '\n') line++;
          out += c;
          i++;
        }
      }
      if (!closed) throw new LispError('Unterminated string literal', { file, line: startLine });
      return { type: 'STR', value: out, line: startLine };
    }
    const startLine = line;
    let raw = '';
    while (i < n) {
      const c = s[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v' ||
          c === '(' || c === ')' || c === '"' || c === ';' || c === "'") break;
      raw += c;
      i++;
    }
    if (raw === '.') return { type: 'DOT', value: '.', line: startLine };
    if (/^[+-]?\d+$/.test(raw)) {
      const num = Number(raw);
      return (num > 2147483647 || num < -2147483648)
        ? { type: 'REAL', value: num, line: startLine }
        : { type: 'INT', value: num | 0, line: startLine };
    }
    if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eEdD][+-]?\d+)?$|^[+-]?\d+[eEdD][+-]?\d+$/.test(raw)) {
      return { type: 'REAL', value: parseFloat(raw.replace(/[dD]/, 'e')), line: startLine };
    }
    return { type: 'SYM', value: raw.toUpperCase(), line: startLine };
  }

  let peeked = null;
  const peek = () => (peeked ?? (peeked = nextToken()));
  const take = () => { const t = peek(); peeked = null; return t; };

  function readDatum() {
    const tok = take();
    if (!tok) return null;
    if (tok.type === "'") {
      const q = readDatum();
      if (q === null) throw new LispError("Unexpected EOF after quote (')", { file, line: tok.line });
      return cons(sym('QUOTE'), cons(q, NIL));
    }
    if (tok.type === '(') {
      if (peek()?.type === ')') { take(); return NIL; }
      const items = [];
      let tail = NIL;
      while (peek() && peek().type !== ')') {
        if (peek().type === 'DOT') {
          if (items.length === 0) throw new LispError("Misplaced dot '.' at start of list", { file, line: peek().line });
          take();
          if (!peek() || peek().type === ')') throw new LispError("Missing expression after '.'", { file, line: tok.line });
          tail = readDatum();
          break;
        }
        items.push(readDatum());
      }
      if (!peek() || peek().type !== ')') throw new LispError("Malformed list: missing closing ')'", { file, line: tok.line });
      take();
      let list = tail;
      for (let k = items.length - 1; k >= 0; k--) list = cons(items[k], list);
      return list;
    }
    if (tok.type === ')') throw new LispError("Extra right parenthesis ')'", { file, line: tok.line });
    if (tok.type === 'DOT') throw new LispError("Unexpected dot '.' outside list", { file, line: tok.line });
    if (tok.type === 'INT') return makeInt(tok.value);
    if (tok.type === 'REAL') return makeReal(tok.value);
    if (tok.type === 'STR') return makeStr(tok.value);
    return sym(tok.value);
  }

  const datum = readDatum();
  return datum === null ? NIL : datum;
}
