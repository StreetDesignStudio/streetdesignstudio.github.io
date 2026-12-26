#!/usr/bin/env node
/**
 * Corpus inventory & coverage scanner for Street Design Studio AutoLISP files.
 * Uses a real AutoLISP tokenizer & S-expression parser so comments, strings,
 * escapes, and quoted forms are classified accurately.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');

// ---- Minimal accurate AutoLISP Tokenizer & Reader for static scanning ----
function tokenize(src, filePath) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = src.length;

  while (i < n) {
    const ch = src[i];
    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      if (ch === '\n') { line++; col = 1; } else { col++; }
      i++;
      continue;
    }
    // Block comment ;| ... |;
    if (ch === ';' && src[i + 1] === '|') {
      i += 2; col += 2;
      while (i < n && !(src[i] === '|' && src[i + 1] === ';')) {
        if (src[i] === '\n') { line++; col = 1; } else { col++; }
        i++;
      }
      if (i < n) { i += 2; col += 2; }
      continue;
    }
    // Line comment ; ...
    if (ch === ';') {
      while (i < n && src[i] !== '\n') { i++; col++; }
      continue;
    }
    // Delimiters
    if (ch === '(' || ch === ')' || ch === "'" ) {
      tokens.push({ type: ch, value: ch, line, col });
      i++; col++;
      continue;
    }
    // String literal
    if (ch === '"') {
      const startLine = line, startCol = col;
      i++; col++;
      let val = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < n) {
          const next = src[i + 1];
          if (next === 'n') val += '\n';
          else if (next === 'r') val += '\r';
          else if (next === 't') val += '\t';
          else if (next === 'e') val += '\x1b';
          else if (next === '"') val += '"';
          else if (next === '\\') val += '\\';
          else if (next === '\n') { line++; col = 0; }
          else val += '\\' + next;
          i += 2; col += 2;
        } else {
          if (src[i] === '\n') { line++; col = 1; } else { col++; }
          val += src[i++];
        }
      }
      if (i < n) { i++; col++; }
      tokens.push({ type: 'STRING', value: val, line: startLine, col: startCol });
      continue;
    }
    // Atom / symbol / number / dot
    const startLine = line, startCol = col;
    let raw = '';
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v' ||
          c === '(' || c === ')' || c === '"' || c === ';' || c === "'") break;
      raw += c;
      i++; col++;
    }
    if (raw === '.') {
      tokens.push({ type: 'DOT', value: '.', line: startLine, col: startCol });
    } else if (/^[+-]?\d+$/.test(raw)) {
      tokens.push({ type: 'INT', value: parseInt(raw, 10), raw, line: startLine, col: startCol });
    } else if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eEdD][+-]?\d+)?$|^[+-]?\d+[eEdD][+-]?\d+$/.test(raw)) {
      tokens.push({ type: 'REAL', value: parseFloat(raw.replace(/[dD]/, 'e')), raw, line: startLine, col: startCol });
    } else {
      tokens.push({ type: 'SYM', value: raw.toUpperCase(), raw, line: startLine, col: startCol });
    }
  }
  return tokens;
}

function parse(tokens, filePath) {
  let pos = 0;
  const errors = [];

  function readExpr() {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos++];
    if (tok.type === "'") {
      const inner = readExpr();
      return { kind: 'QUOTE', value: inner, line: tok.line };
    }
    if (tok.type === '(') {
      const items = [];
      let dotted = null;
      while (pos < tokens.length && tokens[pos].type !== ')') {
        if (tokens[pos].type === 'DOT') {
          pos++;
          dotted = readExpr();
          break;
        }
        items.push(readExpr());
      }
      if (pos < tokens.length && tokens[pos].type === ')') {
        pos++;
      } else {
        errors.push(`Unclosed '(' at ${filePath}:${tok.line}`);
      }
      return { kind: 'LIST', items, dotted, line: tok.line };
    }
    if (tok.type === ')') {
      errors.push(`Unexpected ')' at ${filePath}:${tok.line}`);
      return { kind: 'ERR', line: tok.line };
    }
    return { kind: tok.type, value: tok.value, raw: tok.raw, line: tok.line };
  }

  const forms = [];
  while (pos < tokens.length) {
    const f = readExpr();
    if (f) forms.push(f);
  }
  return { forms, errors };
}

// ---- Tracked .lsp files ----
const gitBin = process.platform === 'win32' && fs.existsSync('C:\\Program Files\\Git\\cmd\\git.exe')
  ? 'C:\\Program Files\\Git\\cmd\\git.exe'
  : 'git';

const gitLs = execFileSync(gitBin, ['ls-files', '*.lsp'], { cwd: REPO_ROOT, encoding: 'utf8' });
const lspFiles = gitLs.split(/\r?\n/).map(s => s.trim()).filter(Boolean).sort();
const headSha = execFileSync(gitBin, ['rev-parse', '--short', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();

function classifyFile(relPath) {
  if (relPath.startsWith('public/downloads/autolisp/commands/')) return 'command';
  if (relPath.startsWith('public/downloads/autolisp/')) return 'suite';
  if (relPath.startsWith('build-kit/') || relPath.startsWith('data/reference/')) return 'build-tool';
  if (relPath.startsWith('pipeline/')) return 'acceptance';
  return 'other';
}

// Aggregators
const fileRecords = [];
const allUserDefs = new Set(); // symbols defined via defun/defun-q anywhere in a file
const fnStats = new Map();     // sym -> { total, files: Set, commands: Set }
const cmdStats = new Map();    // autocad cmd -> { total, files: Set, rawExamples: Set }
const sysvarGetStats = new Map();
const sysvarSetStats = new Map();
const dxfTypeStats = new Map();
const dxfGroupStats = new Map();
const comObjectStats = new Map();
const specialForms = new Set([
  'DEFUN', 'DEFUN-Q', 'LAMBDA', 'SETQ', 'QUOTE', 'FUNCTION', 'COND', 'IF', 'PROGN',
  'WHILE', 'REPEAT', 'FOREACH', 'AND', 'OR', 'OR', 'VLAX-FOR'
]);

function bump(map, key, fileRel, extra) {
  let entry = map.get(key);
  if (!entry) {
    entry = { count: 0, files: new Set(), commandFiles: new Set(), extra: new Set() };
    map.set(key, entry);
  }
  entry.count++;
  entry.files.add(fileRel);
  if (fileRel.startsWith('public/downloads/autolisp/commands/')) {
    entry.commandFiles.add(path.basename(fileRel, '.lsp'));
  }
  if (extra) entry.extra.add(extra);
}

// First pass: parse every file and collect per-file user-defined functions & commands
const parsedFiles = [];
for (const rel of lspFiles) {
  const abs = path.join(REPO_ROOT, rel);
  const src = fs.readFileSync(abs, 'utf8');
  const lines = src.split(/\r?\n/).length;
  const tokens = tokenize(src, rel);
  const { forms, errors } = parse(tokens, rel);
  const localDefs = new Set();
  const commands = [];
  const helpers = [];

  function findDefs(node) {
    if (!node || node.kind !== 'LIST' || !node.items.length) return;
    const head = node.items[0];
    if (head && head.kind === 'SYM' && (head.value === 'DEFUN' || head.value === 'DEFUN-Q')) {
      const nameNode = node.items[1];
      if (nameNode && nameNode.kind === 'SYM') {
        localDefs.add(nameNode.value);
        allUserDefs.add(nameNode.value);
        if (nameNode.value.startsWith('C:')) {
          commands.push({ name: nameNode.value.slice(2), symbol: nameNode.value, line: nameNode.line });
        } else {
          helpers.push({ name: nameNode.value, line: nameNode.line });
        }
      }
    }
    for (const child of node.items) findDefs(child);
    if (node.dotted) findDefs(node.dotted);
  }
  for (const f of forms) findDefs(f);

  parsedFiles.push({
    rel,
    category: classifyFile(rel),
    lines,
    bytes: Buffer.byteLength(src, 'utf8'),
    errors,
    forms,
    localDefs,
    commands,
    helpers,
    hasDcl: /load_dialog|new_dialog|start_dialog/i.test(src)
  });
}

// Second pass: walk ASTs in evaluation position to collect exact built-in, ActiveX, command, sysvar, DXF usage
for (const pf of parsedFiles) {
  const rel = pf.rel;
  const fileBuiltins = new Set();
  const fileCommands = new Set();
  const fileSysvars = new Set();

  function walkDataForDxf(node) {
    if (!node) return;
    if (node.kind === 'QUOTE') { walkDataForDxf(node.value); return; }
    if (node.kind === 'LIST') {
      // Dotted pair like (0 . "LINE") or (10 0 0) or (8 . "0")
      if (node.items.length >= 1 && node.items[0] && node.items[0].kind === 'INT') {
        const code = node.items[0].value;
        if (code >= -5 && code <= 1071) {
          bump(dxfGroupStats, String(code), rel);
          if (code === 0 && node.dotted && node.dotted.kind === 'STRING') {
            for (const part of node.dotted.value.split(',')) {
              const t = part.trim().toUpperCase().replace(/^~/, '');
              if (t && /^[A-Z0-9_*?]+$/.test(t)) bump(dxfTypeStats, t, rel);
            }
          }
        }
      }
      for (const it of node.items) walkDataForDxf(it);
      if (node.dotted) walkDataForDxf(node.dotted);
    }
  }

  function walkEval(node, localParams) {
    if (!node) return;
    if (node.kind === 'QUOTE') {
      walkDataForDxf(node.value);
      return;
    }
    if (node.kind !== 'LIST' || node.items.length === 0) return;

    const head = node.items[0];
    if (head && head.kind === 'SYM') {
      const sym = head.value;
      if (sym === 'QUOTE') {
        if (node.items[1]) walkDataForDxf(node.items[1]);
        return;
      }
      if (sym === 'FUNCTION') {
        if (node.items[1] && node.items[1].kind === 'LIST') walkEval(node.items[1], localParams);
        else if (node.items[1] && node.items[1].kind === 'SYM') {
          const ref = node.items[1].value;
          if (!pf.localDefs.has(ref) && !localParams.has(ref) && !ref.startsWith('C:')) {
            bump(fnStats, ref, rel);
            fileBuiltins.add(ref);
          }
        }
        return;
      }
      if (sym === 'DEFUN' || sym === 'DEFUN-Q') {
        const nextLocals = new Set(localParams);
        const paramList = node.items[2];
        if (paramList && paramList.kind === 'LIST') {
          for (const p of paramList.items) {
            if (p && p.kind === 'SYM' && p.value !== '/') nextLocals.add(p.value);
          }
        }
        for (let k = 3; k < node.items.length; k++) walkEval(node.items[k], nextLocals);
        return;
      }
      if (sym === 'LAMBDA') {
        const nextLocals = new Set(localParams);
        const paramList = node.items[1];
        if (paramList && paramList.kind === 'LIST') {
          for (const p of paramList.items) {
            if (p && p.kind === 'SYM' && p.value !== '/') nextLocals.add(p.value);
          }
        }
        for (let k = 2; k < node.items.length; k++) walkEval(node.items[k], nextLocals);
        return;
      }
      if (sym === 'COND') {
        for (let k = 1; k < node.items.length; k++) {
          const clause = node.items[k];
          if (clause && clause.kind === 'LIST') {
            for (const expr of clause.items) walkEval(expr, localParams);
          }
        }
        return;
      }
      if (sym === 'FOREACH' || sym === 'VLAX-FOR') {
        bump(fnStats, sym, rel);
        fileBuiltins.add(sym);
        const nextLocals = new Set(localParams);
        if (node.items[1] && node.items[1].kind === 'SYM') nextLocals.add(node.items[1].value);
        if (node.items[2]) walkEval(node.items[2], localParams);
        for (let k = 3; k < node.items.length; k++) walkEval(node.items[k], nextLocals);
        return;
      }

      // Record call target if not local def / local param / C: command
      const isUserDef = pf.localDefs.has(sym) || localParams.has(sym) || sym.startsWith('C:') || sym.includes(':');
      if (!isUserDef) {
        bump(fnStats, sym, rel);
        fileBuiltins.add(sym);
      }

      // Inspect higher-order function targets in apply / mapcar / vl-catch-all-apply / vl-remove-if / vl-sort etc.
      if (['APPLY', 'MAPCAR', 'VL-CATCH-ALL-APPLY', 'VL-REMOVE-IF', 'VL-REMOVE-IF-NOT', 'VL-SOME', 'VL-EVERY', 'VL-SORT'].includes(sym)) {
        for (let k = 1; k < node.items.length; k++) {
          const arg = node.items[k];
          if (arg && arg.kind === 'QUOTE' && arg.value && arg.value.kind === 'SYM') {
            const ref = arg.value.value;
            if (!pf.localDefs.has(ref) && !localParams.has(ref) && !ref.startsWith('C:') && !ref.includes(':')) {
              bump(fnStats, ref, rel);
              fileBuiltins.add(ref);
            }
          }
        }
      }

      // Inspect command / command-s / vl-cmdf
      if (sym === 'COMMAND' || sym === 'COMMAND-S' || sym === 'VL-CMDF') {
        const firstArg = node.items[1];
        if (firstArg && firstArg.kind === 'STRING') {
          const rawCmd = firstArg.value;
          const norm = rawCmd.replace(/^[._]+/, '').toUpperCase();
          if (norm) {
            bump(cmdStats, norm, rel, rawCmd);
            fileCommands.add(norm);
          } else if (rawCmd === '') {
            bump(cmdStats, '<CANCEL/EMPTY>', rel, rawCmd);
          }
        } else if (firstArg) {
          bump(cmdStats, '<DYNAMIC>', rel);
        }
      }

      // Inspect getvar / setvar
      if (sym === 'GETVAR' && node.items[1] && node.items[1].kind === 'STRING') {
        const sv = node.items[1].value.toUpperCase();
        bump(sysvarGetStats, sv, rel);
        fileSysvars.add(sv);
      }
      if (sym === 'SETVAR' && node.items[1] && node.items[1].kind === 'STRING') {
        const sv = node.items[1].value.toUpperCase();
        bump(sysvarSetStats, sv, rel);
        fileSysvars.add(sv);
      }

      // Inspect assoc / cons DXF codes
      if ((sym === 'ASSOC' || sym === 'CONS') && node.items[1] && node.items[1].kind === 'INT') {
        const code = node.items[1].value;
        if (code >= -5 && code <= 1071) {
          bump(dxfGroupStats, String(code), rel);
          if (sym === 'CONS' && code === 0 && node.items[2] && node.items[2].kind === 'STRING') {
            for (const part of node.items[2].value.split(',')) {
              const t = part.trim().toUpperCase().replace(/^~/, '');
              if (t && /^[A-Z0-9_*?]+$/.test(t)) bump(dxfTypeStats, t, rel);
            }
          }
        }
      }

      // Inspect vlax-create-object / vlax-get-object / vlax-get-or-create-object / vla-getinterfaceobject
      if (['VLAX-CREATE-OBJECT', 'VLAX-GET-OBJECT', 'VLAX-GET-OR-CREATE-OBJECT'].includes(sym)) {
        const arg = node.items[1];
        bump(comObjectStats, arg && arg.kind === 'STRING' ? arg.value : `<${arg ? arg.kind : 'NONE'}>`, rel);
      }
      if (sym === 'VLA-GETINTERFACEOBJECT') {
        const arg = node.items[2];
        bump(comObjectStats, arg && arg.kind === 'STRING' ? arg.value : `<${arg ? arg.kind : 'NONE'}>`, rel);
      }

      // Inspect vlax-get / vlax-put / vlax-get-property / vlax-put-property / vlax-invoke / vlax-invoke-method
      if (['VLAX-GET', 'VLAX-PUT', 'VLAX-GET-PROPERTY', 'VLAX-PUT-PROPERTY', 'VLAX-INVOKE', 'VLAX-INVOKE-METHOD', 'VLAX-PROPERTY-AVAILABLE-P', 'VLAX-METHOD-APPLICABLE-P'].includes(sym)) {
        const propArg = node.items[2];
        let propName = null;
        if (propArg && propArg.kind === 'QUOTE' && propArg.value && propArg.value.kind === 'SYM') propName = propArg.value.value;
        else if (propArg && propArg.kind === 'STRING') propName = propArg.value.toUpperCase();
        if (propName) bump(fnStats, `${sym}:${propName}`, rel);
      }

      for (let k = 1; k < node.items.length; k++) walkEval(node.items[k], localParams);
    } else {
      for (const item of node.items) walkEval(item, localParams);
    }
    if (node.dotted) walkEval(node.dotted, localParams);
  }

  for (const form of pf.forms) walkEval(form, new Set());

  fileRecords.push({
    path: pf.rel,
    category: pf.category,
    lines: pf.lines,
    bytes: pf.bytes,
    parseErrors: pf.errors,
    commands: pf.commands.map(c => c.name),
    helperCount: pf.helpers.length,
    hasDcl: pf.hasDcl,
    builtins: [...fileBuiltins].sort(),
    acadCommands: [...fileCommands].sort(),
    sysvars: [...fileSysvars].sort()
  });
}

// Filter out known cross-file helper functions defined in suites/build tools from built-in table
const trulyBuiltins = new Map();
for (const [sym, data] of fnStats.entries()) {
  if (allUserDefs.has(sym) && !sym.startsWith('VL') && !sym.startsWith('ACET')) continue;
  trulyBuiltins.set(sym, data);
}

// Categorize built-ins
function categorizeBuiltin(sym) {
  if (sym.includes(':')) return 'activex-dynamic';
  if (sym.startsWith('VLAX-CURVE-')) return 'vlax-curve';
  if (sym.startsWith('VLA-GET-')) return 'vla-get';
  if (sym.startsWith('VLA-PUT-')) return 'vla-put';
  if (sym.startsWith('VLA-')) return 'vla-method';
  if (sym.startsWith('VLAX-')) return 'vlax';
  if (sym.startsWith('VLR-')) return 'vlr-reactor';
  if (sym.startsWith('VL-')) return 'vl';
  if (sym.startsWith('ACET-')) return 'express-acet';
  if (['LOAD_DIALOG', 'NEW_DIALOG', 'START_DIALOG', 'DONE_DIALOG', 'UNLOAD_DIALOG', 'ACTION_TILE', 'SET_TILE', 'GET_TILE', 'MODE_TILE', 'START_LIST', 'ADD_LIST', 'END_LIST', 'CLIENT_DATA_TILE', 'TERM_DIALOG', 'DIMX_TILE', 'DIMY_TILE', 'START_IMAGE', 'END_IMAGE', 'FILL_IMAGE', 'VECTOR_IMAGE', 'SLIDE_IMAGE'].includes(sym)) return 'dcl';
  if (['ENTGET', 'ENTMOD', 'ENTMAKE', 'ENTMAKEX', 'ENTDEL', 'ENTNEXT', 'ENTLAST', 'ENTUPD', 'HANDENT', 'TBLSEARCH', 'TBLNEXT', 'TBLOBJNAME', 'NAMEDOBJDICT', 'DICTSEARCH', 'DICTNEXT', 'DICTADD', 'DICTREMOVE', 'REGAPP', 'SNVALID', 'XDROOM', 'XDSIZE', 'TRANS'].includes(sym)) return 'database';
  if (['SSGET', 'SSLENGTH', 'SSNAME', 'SSADD', 'SSDEL', 'SSMEMB', 'SSSETFIRST', 'SSGETFIRST', 'SSNAMEX'].includes(sym)) return 'selection';
  if (['GETPOINT', 'GETCORNER', 'GETDIST', 'GETANGLE', 'GETORIENT', 'GETINT', 'GETREAL', 'GETSTRING', 'GETKWORD', 'INITGET', 'ENTSEL', 'NENTSEL', 'NENTSELP', 'GRREAD', 'GRDRAW', 'GRVECS', 'GRTEXT', 'GETFILED', 'ALERT', 'PROMPT', 'PRINC', 'PRIN1', 'PRINT', 'TERPRI', 'TEXTSCR', 'GRAPHSCR', 'REDRAW', 'COMMAND', 'COMMAND-S', 'VL-CMDF', 'PAUSE'].includes(sym)) return 'interaction';
  return 'core';
}

function mapToSortedArray(map) {
  return [...map.entries()]
    .map(([name, v]) => ({
      name,
      category: categorizeBuiltin(name),
      count: v.count,
      fileCount: v.files.size,
      commandFileCount: v.commandFiles.size,
      files: [...v.files].sort()
    }))
    .sort((a, b) => b.commandFileCount - a.commandFileCount || b.fileCount - a.fileCount || b.count - a.count || a.name.localeCompare(b.name));
}

const builtinsArr = mapToSortedArray(trulyBuiltins);
const acadCmdsArr = mapToSortedArray(cmdStats);
const sysvarGetArr = mapToSortedArray(sysvarGetStats);
const sysvarSetArr = mapToSortedArray(sysvarSetStats);
const dxfTypesArr = mapToSortedArray(dxfTypeStats);
const dxfGroupsArr = mapToSortedArray(dxfGroupStats);
const comObjArr = mapToSortedArray(comObjectStats);

// Count distinct commands across suites vs single files
const suiteCommands = new Map(); // cmd -> suite file
const singleCommands = new Map(); // cmd -> single file
const buildToolCommands = new Map();
const acceptanceCommands = new Map();

for (const fr of fileRecords) {
  for (const c of fr.commands) {
    if (fr.category === 'suite') {
      if (!suiteCommands.has(c)) suiteCommands.set(c, []);
      suiteCommands.get(c).push(fr.path);
    } else if (fr.category === 'command') {
      if (!singleCommands.has(c)) singleCommands.set(c, []);
      singleCommands.get(c).push(fr.path);
    } else if (fr.category === 'build-tool') {
      if (!buildToolCommands.has(c)) buildToolCommands.set(c, []);
      buildToolCommands.get(c).push(fr.path);
    } else if (fr.category === 'acceptance') {
      if (!acceptanceCommands.has(c)) acceptanceCommands.set(c, []);
      acceptanceCommands.get(c).push(fr.path);
    }
  }
}

// Parse SDS AutoLISP catalog from src/content/docs/cad/autolisp.md
const mdPath = path.join(REPO_ROOT, 'src/content/docs/cad/autolisp.md');
const md = fs.readFileSync(mdPath, 'utf8');
const catalogEntries = [];

function decodeHtml(s) {
  return s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim();
}

// Split by top-level section headers reliably (they do not nest with cad-more lisp-sec)
const secStarts = [...md.matchAll(/<details class="cad-more lisp-sec" id="([^"]+)" style="--g:([^"]+)">\s*<summary><i class="lisp-dot"><\/i>([^<]+)<span class="lisp-sub">([^<]+)<\/span><\/summary>\s*<div class="lisp-grid">/g)];
for (let si = 0; si < secStarts.length; si++) {
  const sm = secStarts[si];
  const [, groupId, groupColor, groupName, groupSub] = sm;
  const secStart = sm.index + sm[0].length;
  const secEnd = si + 1 < secStarts.length ? secStarts[si + 1].index : md.indexOf('<h2 id="suites">', secStart);
  const body = md.slice(secStart, secEnd);

  const cardStarts = [...body.matchAll(/<article class="lisp-card" data-lisp-row data-lisp-role="([^"]+)"(?:\s+data-lisp-parent="cmd-([^"]+)")?\s+id="cmd-([^"]+)">/g)];
  for (let idx = 0; idx < cardStarts.length; idx++) {
    const m = cardStarts[idx];
    // Find exact matching </article> using tag nesting depth
    const fullFromCard = body.slice(m.index);
    let depth = 0, cardHtml = fullFromCard;
    const tagRe = /<\/?article\b[^>]*>/g;
    let tm;
    while ((tm = tagRe.exec(fullFromCard)) !== null) {
      if (tm[0].startsWith('</')) depth--; else depth++;
      if (depth === 0) { cardHtml = fullFromCard.slice(0, tm.index + tm[0].length); break; }
    }
    // Strip nested alternates block for reading this card's own fields
    const ownHtml = cardHtml.replace(/<details class="lisp-alternates">[\s\S]*?<\/details>/g, '');
    const role = m[1];
    const parentCmd = m[2] ? m[2].toUpperCase() : null;
    const cmdId = m[3].toUpperCase();
    const imgMatch = ownHtml.match(/<img src="([^"]+)"/);
    const nameBlock = ownHtml.match(/<p class="lisp-name"><strong>([^<]+)<\/strong>(?:<span class="lisp-al">([^<]*)<\/span>)?<\/p>/);
    const labelMatch = ownHtml.match(/<p class="lisp-label">([\s\S]*?)<\/p>/);
    const descMatch = ownHtml.match(/<p class="lisp-label">[\s\S]*?<\/p>\s*<p>([\s\S]*?)<\/p>/);
    const usesBlock = ownHtml.match(/<ul class="lisp-uses">([\s\S]*?)<\/ul>/);
    const uses = usesBlock ? [...usesBlock[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(u => decodeHtml(u[1])) : [];
    const settingsMatch = ownHtml.match(/<p class="lisp-set"><b>Settings:\s*([^<]+)<\/b>([\s\S]*?)<\/p>/);
    const suiteMatch = ownHtml.match(/<span class="lisp-suite-tag">([^<]+)<\/span>/);
    const suite = suiteMatch ? suiteMatch[1].trim() : '';
    const aliases = nameBlock && nameBlock[2]
      ? nameBlock[2].split('·').map(a => a.trim().toUpperCase()).filter(Boolean)
      : [];

    catalogEntries.push({
      command: cmdId,
      aliases,
      role,
      parent: parentCmd,
      groupId,
      groupName: groupName.trim(),
      groupColor: groupColor.trim(),
      suite,
      label: labelMatch ? decodeHtml(labelMatch[1]) : '',
      description: descMatch ? decodeHtml(descMatch[1]) : '',
      uses,
      settings: settingsMatch ? { name: decodeHtml(settingsMatch[1]), text: decodeHtml(settingsMatch[2]) } : null,
      illustration: imgMatch ? imgMatch[1] : null,
      singleFile: `public/downloads/autolisp/commands/${cmdId}.lsp`,
      suiteFile: suite ? `public/downloads/autolisp/${suite}.lsp` : null
    });
  }
}

// Write outputs
fs.mkdirSync(path.join(LAB_ROOT, 'data'), { recursive: true });

const inventory = {
  repoCommit: headSha,
  generatedAt: new Date().toISOString(),
  summary: {
    totalFiles: fileRecords.length,
    byCategory: {
      command: fileRecords.filter(f => f.category === 'command').length,
      suite: fileRecords.filter(f => f.category === 'suite').length,
      'build-tool': fileRecords.filter(f => f.category === 'build-tool').length,
      acceptance: fileRecords.filter(f => f.category === 'acceptance').length,
      other: fileRecords.filter(f => f.category === 'other').length
    },
    parseErrorFiles: fileRecords.filter(f => f.parseErrors.length > 0).length,
    distinctSuiteCommands: suiteCommands.size,
    distinctSingleFileCommands: singleCommands.size,
    distinctBuildToolCommands: buildToolCommands.size,
    distinctAcceptanceCommands: acceptanceCommands.size,
    distinctCatalogEntries: catalogEntries.length,
    filesUsingDcl: fileRecords.filter(f => f.hasDcl).map(f => f.path),
    uniqueBuiltins: builtinsArr.length,
    uniqueAcadCommands: acadCmdsArr.length,
    uniqueSysvarsGet: sysvarGetArr.length,
    uniqueSysvarsSet: sysvarSetArr.length,
    uniqueDxfTypes: dxfTypesArr.length,
    uniqueDxfGroups: dxfGroupsArr.length,
    uniqueComObjects: comObjArr.length
  },
  files: fileRecords,
  suiteCommands: Object.fromEntries([...suiteCommands.entries()].sort()),
  singleCommands: Object.fromEntries([...singleCommands.entries()].sort()),
  builtins: builtinsArr,
  acadCommands: acadCmdsArr,
  sysvarsGet: sysvarGetArr,
  sysvarsSet: sysvarSetArr,
  dxfTypes: dxfTypesArr,
  dxfGroups: dxfGroupsArr,
  comObjects: comObjArr
};

fs.writeFileSync(path.join(LAB_ROOT, 'data/inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
fs.writeFileSync(path.join(LAB_ROOT, 'data/catalog.json'), JSON.stringify(catalogEntries, null, 2) + '\n');

// Build COVERAGE.md
const mdLines = [];
mdLines.push('# SDS AutoLISP Corpus Inventory & Coverage Table');
mdLines.push('');
mdLines.push(`- **Repository commit:** \`${headSha}\``);
mdLines.push(`- **Tracked \`.lsp\` files:** ${inventory.summary.totalFiles} (${inventory.summary.byCategory.command} single commands, ${inventory.summary.byCategory.suite} suites, ${inventory.summary.byCategory['build-tool']} build tools, ${inventory.summary.byCategory.acceptance} acceptance script, ${inventory.summary.byCategory.other} other)`);
mdLines.push(`- **Distinct \`c:\` commands & aliases across suites:** ${inventory.summary.distinctSuiteCommands}`);
mdLines.push(`- **Distinct \`c:\` commands & aliases across single files:** ${inventory.summary.distinctSingleFileCommands}`);
mdLines.push(`- **Distinct \`c:\` commands in build tools:** ${inventory.summary.distinctBuildToolCommands}`);
mdLines.push(`- **Distinct \`c:\` commands in acceptance harness:** ${inventory.summary.distinctAcceptanceCommands}`);
mdLines.push(`- **Parse errors across all 143 files:** ${inventory.summary.parseErrorFiles}`);
mdLines.push(`- **Files using DCL dialogs:** ${inventory.summary.filesUsingDcl.length}`);
mdLines.push('');

function renderTable(title, rows, limit = 200) {
  mdLines.push(`## ${title} (${rows.length} total)`);
  mdLines.push('');
  mdLines.push('| Name | Category | Single Cmd Files | All Files | Occurrences |');
  mdLines.push('|---|---|---:|---:|---:|');
  for (const r of rows.slice(0, limit)) {
    mdLines.push(`| \`${r.name}\` | ${r.category} | ${r.commandFileCount} | ${r.fileCount} | ${r.count} |`);
  }
  if (rows.length > limit) {
    mdLines.push(`| _...and ${rows.length - limit} more (see data/inventory.json)_ | | | | |`);
  }
  mdLines.push('');
}

const byCat = cat => builtinsArr.filter(b => b.category === cat);
renderTable('Core, Database, Selection & Interaction Built-ins', builtinsArr.filter(b => ['core', 'database', 'selection', 'interaction'].includes(b.category)), 300);
renderTable('Visual LISP (vl-*) Functions', byCat('vl'), 150);
renderTable('ActiveX / COM (vlax-*, vlax-curve-*, vla-*, dynamic properties/methods)', builtinsArr.filter(b => ['vlax', 'vlax-curve', 'vla-get', 'vla-put', 'vla-method', 'activex-dynamic', 'vlr-reactor'].includes(b.category)), 300);
renderTable('DCL Dialog Functions', byCat('dcl'), 50);
renderTable('Express Tools (acet-*) Functions', byCat('express-acet'), 50);
renderTable('AutoCAD Commands Invoked via command / command-s / vl-cmdf', acadCmdsArr, 200);
renderTable('System Variables Read (getvar)', sysvarGetArr, 200);
renderTable('System Variables Written (setvar)', sysvarSetArr, 200);
renderTable('DXF Entity Types Referenced (Group 0)', dxfTypesArr, 100);
renderTable('COM External Objects (vlax-create-object / vlax-get-object)', comObjArr, 50);

mdLines.push('## Files Using DCL Dialogs');
mdLines.push('');
for (const f of inventory.summary.filesUsingDcl) mdLines.push(`- \`${f}\``);
mdLines.push('');

fs.writeFileSync(path.join(LAB_ROOT, 'COVERAGE.md'), mdLines.join('\n'));

// Print concise summary to stdout
console.log(JSON.stringify({
  summary: inventory.summary,
  parseErrors: fileRecords.filter(f => f.parseErrors.length).map(f => ({ path: f.path, errors: f.parseErrors })),
  topBuiltinsByCmdFiles: builtinsArr.slice(0, 35).map(x => `${x.name}(${x.commandFileCount})`),
  acadCommands: acadCmdsArr.map(x => `${x.name}(${x.commandFileCount}/${x.fileCount})`),
  comObjects: comObjArr.map(x => `${x.name}(${x.fileCount})`),
  expressAcet: byCat('express-acet').map(x => `${x.name}(${x.fileCount})`),
  dclFns: byCat('dcl').map(x => `${x.name}(${x.fileCount})`),
  vlaxCurveFns: byCat('vlax-curve').map(x => `${x.name}(${x.fileCount})`),
  vlaFnsCount: builtinsArr.filter(b => b.category.startsWith('vla')).length,
  sysvarsGet: sysvarGetArr.map(x => `${x.name}(${x.fileCount})`),
  sysvarsSet: sysvarSetArr.map(x => `${x.name}(${x.fileCount})`),
  dxfTypes: dxfTypesArr.map(x => `${x.name}(${x.fileCount})`)
}, null, 2));
