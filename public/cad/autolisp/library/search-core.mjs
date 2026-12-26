/**
 * Shared CAD-aware Search Tokenizer, Compound Word Splitter, Drafting Synonym Engine,
 * and Relevance Ranker used by both `build-library.mjs` and the browser app (`app.mjs`).
 *
 * Pure ES module (zero DOM / Node dependencies).
 * Ranking order (Brief R2 Item 5):
 *   1. Exact command match
 *   2. Command / split-command & filename match (name)
 *   3. Description / task / author match
 *   4. Functions-used keyword match
 */

// Curated CAD drafting roots sorted longest-first for splitting glued command names
// like VPLAYFRZ -> vp + lay + frz, TXTMRG -> txt + mrg, BLKROT -> blk + rot.
const CAD_ROOTS = [
  'lwpolyline', 'multileader', 'external', 'reference', 'dimension', 'attribute',
  'polyline', 'viewport', 'pviewport', 'paperspace', 'modelspace', 'vplayer',
  'centerline', 'crosswalk', 'elevation', 'coordinate', 'increment', 'duplicate',
  'renumber', 'overkill', 'boundary', 'schedule', 'linetype', 'pagesetup',
  'sheetset', 'titleblock', 'dynamic', 'explode', 'flatten', 'isolate', 'outline',
  'reverse', 'replace', 'stretch', 'chamber', 'station', 'profile', 'contour',
  'bearing', 'azimuth', 'azimuths', 'section', 'drainage', 'driveway', 'sidewalk',
  'parking', 'traffic', 'curb', 'freeze', 'unfreeze', 'unlock', 'attrib', 'attdef',
  'mleader', 'qleader', 'qselect', 'callout', 'polygon', 'rectang', 'ellipse',
  'chamfer', 'measure', 'inspect', 'convert', 'rebuild', 'redefine', 'restore',
  'connect', 'cleanup', 'segment', 'combine', 'extract', 'summary', 'replace',
  'numbers', 'numeric', 'counter', 'prefix', 'suffix', 'rotate', 'mirror', 'offset',
  'extend', 'fillet', 'divide', 'spline', 'circle', 'insert', 'export', 'import',
  'layout', 'vport', 'mview', 'layer', 'layers', 'block', 'blocks', 'hatch',
  'bhatch', 'mtext', 'dtext', 'rtext', 'table', 'excel', 'purge', 'audit',
  'count', 'select', 'filter', 'scale', 'align', 'break', 'split', 'merge',
  'clean', 'check', 'color', 'colour', 'style', 'point', 'points', 'coord',
  'slope', 'grade', 'curve', 'width', 'height', 'angle', 'length', 'radius',
  'chord', 'bulge', 'vertex', 'bound', 'spine', 'solid', 'pline', '3dpoly',
  '2dpoly', 'xrefs', 'xref', 'xbind', 'xclip', 'xload', 'xlist', 'xopen',
  'thaw', 'lock', 'copy', 'move', 'trim', 'join', 'plot', 'print', 'zoom',
  'text', 'line', 'poly', 'pipe', 'road', 'lane', 'gore', 'duct', 'beam',
  'rebar', 'stair', 'steel', 'grid', 'snap', 'clip', 'bind', 'mask', 'flip',
  'wrap', 'swap', 'pick', 'tick', 'dump', 'tree', 'list', 'find', 'sort',
  'caps', 'case', 'font', 'area', 'dist', 'elev', 'dims', 'dim', 'atts',
  'att', 'blks', 'blk', 'lays', 'lay', 'frz', 'thw', 'rot', 'txt', 'sel',
  'mrg', 'del', 'iso', 'off', 'num', 'inc', 'len', 'rad', 'ang', 'pts',
  'pt', 'vp', 'pl', 'xp', 'cp', 'sc', 'dwg', 'dxf', 'pdf', 'csv', 'xls',
  'dbx', 'dcl', 'dyn', 'vis', 'ren', 'chg', 'mod', 'upd', 'chk', 'fix',
  'clr', 'cln', 'sum', 'tot', 'avg', 'add', 'sub', 'ins', 'exp', 'imp',
  'bat', 'all', 'fit', 'tag', 'qty', 'set', 'get', 'put', 'new', 'old',
  'top', 'bot', 'mid', 'end', 'box', 'arc', 'ray', 'ucs', 'wcs', 'ctab'
].sort((a, b) => b.length - a.length);

// Bidirectional drafting synonym groups (includes every group from Brief R2 Item 5)
export const SYNONYM_GROUPS = [
  ['freeze', 'frz', 'frozen'],
  ['thaw', 'thw', 'unfreeze', 'thawed'],
  ['viewport', 'vport', 'vp', 'mview', 'pviewport', 'mspace', 'pspace'],
  ['xref', 'xrefs', 'xreference', 'external', 'xbind', 'xclip', 'xreload', 'xdetach', 'xattach'],
  ['polyline', 'pline', 'lwpolyline', 'lwpline', 'pl', 'poly', '3dpoly', '2dpoly'],
  ['dimension', 'dimensions', 'dim', 'dims', 'dimstyle'],
  ['attribute', 'attributes', 'attrib', 'attribs', 'att', 'attdef'],
  ['layer', 'layers', 'lay', 'clayer'],
  ['text', 'txt', 'mtext', 'dtext', 'rtext'],
  ['block', 'blocks', 'blk', 'blks', 'insert', 'bref'],
  ['rotate', 'rotation', 'rot', 'spin', 'angle'],
  ['select', 'selection', 'sel', 'qselect', 'ssget', 'filter'],
  ['hatch', 'hatches', 'bhatch', 'fill', 'solidfill'],
  ['layout', 'layouts', 'tab', 'paperspace', 'pspace', 'ctab'],
  ['plot', 'plotting', 'print', 'pdf', 'publish', 'pagesetup'],
  ['leader', 'mleader', 'multileader', 'qleader', 'callout'],
  ['length', 'len', 'totlen', 'tlen', 'perimeter', 'perim'],
  ['number', 'num', 'increment', 'inc', 'renumber', 'count', 'counter'],
  ['delete', 'del', 'erase', 'remove', 'purge'],
  ['merge', 'mrg', 'join', 'combine', 'weld'],
  ['explode', 'xp', 'burst'],
  ['copy', 'cp', 'clone', 'duplicate'],
  ['mirror', 'flip', 'mir'],
  ['scale', 'sc', 'resize'],
  ['elevation', 'elev', 'level'],
  ['coordinate', 'coordinates', 'coord', 'coords', 'xyz', 'northing', 'easting'],
  ['color', 'colour', 'clr'],
  ['linetype', 'ltype'],
  ['rename', 'ren'],
  ['isolate', 'iso'],
  ['radius', 'rad'],
  ['outline', 'boundary', 'bound'],
  ['excel', 'xls', 'xlsx', 'csv', 'table', 'bom'],
  ['dynamic', 'dyn', 'visibility', 'vis']
];

const SYNONYM_MAP = new Map();
for (const grp of SYNONYM_GROUPS) {
  const set = new Set(grp);
  for (const w of grp) {
    if (!SYNONYM_MAP.has(w)) SYNONYM_MAP.set(w, new Set());
    for (const s of set) SYNONYM_MAP.get(w).add(s);
  }
}

const PHRASE_REWRITES = [
  [/\bexternal\s+references?\b/gi, 'xref'],
  [/\bpaper\s+space\b/gi, 'paperspace'],
  [/\bmodel\s+space\b/gi, 'modelspace'],
  [/\bline\s+type\b/gi, 'linetype'],
  [/\btitle\s+block\b/gi, 'titleblock'],
  [/\bsheet\s+set\b/gi, 'sheetset'],
  [/\bquick\s+select\b/gi, 'qselect'],
  [/\bdynamic\s+blocks?\b/gi, 'dyn block'],
  [/\bblock\s+attributes?\b/gi, 'block attrib'],
  [/\bviewport\s+layer\b/gi, 'vp layer']
];

/**
 * Splits a single identifier (command or filename stem) into lowercase words,
 * handling camelCase, punctuation, digit boundaries, and glued CAD compound names.
 */
export function splitIdentifier(raw) {
  const s = String(raw || '').replace(/\.lsp$/i, '').trim();
  if (!s) return [];
  const out = new Set();
  const baseChunks = s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  for (const chunk of baseChunks) {
    out.add(chunk);
    // Attempt greedy CAD compound segmentation for glued chunks >= 4 chars (e.g. vplayfrz, vpfrz, layiso, txtmrg)
    if (chunk.length >= 4 && /^[a-z]+$/.test(chunk)) {
      let pos = 0;
      const parts = [];
      while (pos < chunk.length) {
        let matched = null;
        for (const root of CAD_ROOTS) {
          if (root.length >= 2 && chunk.startsWith(root, pos)) {
            matched = root;
            break;
          }
        }
        if (matched) {
          parts.push(matched);
          pos += matched.length;
        } else {
          // Consume 1 char as unknown glue and keep scanning
          pos++;
        }
      }
      if (parts.length >= 2) {
        for (const p of parts) out.add(p);
      } else if (parts.length === 1 && parts[0].length >= 4) {
        out.add(parts[0]);
      }
    }
  }
  return [...out];
}

/**
 * Extracts compact domain keywords from a manifest entry's `functionsUsed` list
 * (strictly from AutoLISP API function names — never reads LINK file source/comments).
 */
const STOP_FNS = new Set([
  'SETQ', 'DEFUN', 'IF', 'COND', 'PROGN', 'WHILE', 'FOREACH', 'REPEAT', 'AND', 'OR', 'NOT',
  'CAR', 'CDR', 'CADR', 'CADDR', 'CAAR', 'CDDR', 'CONS', 'LIST', 'APPEND', 'LENGTH', 'NTH',
  'MEMBER', 'ASSOC', 'SUBST', 'REVERSE', 'MAPCAR', 'APPLY', 'LAMBDA', 'FUNCTION', 'QUOTE',
  'PRINC', 'PRINT', 'PRIN1', 'PROMPT', 'STRCAT', 'STRLEN', 'SUBSTR', 'STRCASE', 'ITOA', 'ATOI',
  'ATOF', 'RTOS', 'ANGTOS', 'TYPE', 'NULL', 'EQ', 'EQUAL', 'ZEROP', 'MINUSP', 'NUMBERP', 'LISTP',
  'ATOM', 'BOUNDP', 'FIX', 'FLOAT', 'ABS', 'MIN', 'MAX', 'SIN', 'COS', 'ATAN', 'SQRT', 'EXPT',
  'COMMAND', 'COMMAND-S', 'VL-CMDF', 'VL-LOAD-COM', 'VLAX-ENAME->VLA-OBJECT', 'VLAX-GET-ACAD-OBJECT',
  'VLA-GET-ACTIVEDOCUMENT', 'VLAX-GET', 'VLAX-PUT', 'VLAX-INVOKE', 'VLAX-GET-PROPERTY', 'VLAX-PUT-PROPERTY',
  'VLAX-3D-POINT', 'VLAX-SAFEARRAY->LIST', 'VLAX-VARIANT-VALUE', 'VL-CATCH-ALL-APPLY', 'VL-CATCH-ALL-ERROR-P',
  'VLA-STARTUNDOMARK', 'VLA-ENDUNDOMARK', 'GETVAR', 'SETVAR', 'INITGET', 'GETPOINT', 'GETDIST',
  'GETREAL', 'GETINT', 'GETSTRING', 'GETKWORD', 'GETANGLE', 'ENTSEL', 'NENTSEL', 'SSLENGTH', 'SSNAME', 'SSADD'
]);

const RARE_DOMAIN_KW_SET = new Set([
  'viewport', 'pviewport', 'vport', 'vplayer', 'mspace', 'pspace', 'mview',
  'freeze', 'thaw', 'frozen', 'xref', 'xbind', 'xclip', 'hatch', 'bhatch',
  'attrib', 'attribute', 'attdef', 'dynamic', 'visibility', 'mleader', 'multileader', 'leader',
  'polyline', 'lwpolyline', 'pline', 'spline', 'ellipse', 'dimension', 'dimstyle',
  'layout', 'paperspace', 'plot', 'pagesetup', 'table', 'wblock', 'copyobjects',
  'objectdbx', 'dictsearch', 'dialog', 'grread', 'grdraw', 'ucs', 'bulge', 'offset',
  'intersectwith', 'explode', 'burst', 'purge', 'audit', 'rotate', 'mirror', 'scale', 'align',
  'elevation', 'coordinate', 'contour', 'profile', 'slope', 'curb', 'pipe', 'rebar', 'duct',
  'excel', 'csv', 'pdf', 'dwg', 'dxf', 'block', 'insert', 'mtext', 'dtext', 'layer', 'linetype'
]);

const HIGH_SIGNAL_KW_SET = new Set([
  ...RARE_DOMAIN_KW_SET,
  ...CAD_ROOTS,
  ...[...SYNONYM_MAP.keys()],
  'ssget', 'sssetfirst', 'entmake', 'entmakex', 'entmod', 'entdel', 'tblsearch', 'tblnext',
  'getfiled', 'boundbox', 'boundingbox'
]);

export function extractFunctionKeywords(functionsUsed) {
  const tier1 = new Set(); // Specific AutoCAD domain verbs/objects (never truncated by generic tokens!)
  const tier2 = new Set(); // Other CAD / VLA tokens
  const tier3 = new Set(); // Fallback identifiers
  for (const rawFn of (functionsUsed || [])) {
    const fn = String(rawFn || '').toUpperCase();
    if (!fn || STOP_FNS.has(fn) || fn.length < 3 || /^[*+\-/<>=?!~.&$%@#]+$/.test(fn)) continue;
    const isVla = /^(?:VLA-|VLAX-CURVE-|ACET-)/.test(fn);
    const stripped = fn
      .replace(/^(?:VLA-GET-|VLA-PUT-|VLA-ADD|VLA-|VLAX-CURVE-|VLAX-|VL-|ACET-)/i, '')
      .toLowerCase();
    for (const w of splitIdentifier(stripped)) {
      if (w.length < 2 || /^(?:get|put|set|add|obj|var|str|lst|val|ent|all|item|name|count|object|active|document|modelspace|utility|true|false|nil|data|info|flag|type|mode|code|end|list|sort|find|new|old|for)$/.test(w)) {
        continue;
      }
      if (RARE_DOMAIN_KW_SET.has(w)) tier1.add(w);
      else if (HIGH_SIGNAL_KW_SET.has(w) || isVla) tier2.add(w);
      else tier3.add(w);
    }
  }
  return [...tier1, ...tier2, ...tier3].slice(0, 32).join(' ');
}

/**
 * Expands a user search query into normalized concepts (each concept has a literal term
 * plus its drafting synonyms).
 */
export function parseSearchQuery(rawQuery) {
  let q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return { raw: '', glued: '', concepts: [] };
  for (const [rx, repl] of PHRASE_REWRITES) q = q.replace(rx, repl);

  const rawTokens = q.split(/[^a-z0-9_+#-]+/).filter(Boolean);
  const concepts = [];
  const seen = new Set();
  for (const tok of rawTokens) {
    if (seen.has(tok)) continue;
    seen.add(tok);
    const syns = new Set([tok]);
    if (SYNONYM_MAP.has(tok)) {
      for (const s of SYNONYM_MAP.get(tok)) syns.add(s);
    }
    // Also expand split pieces of a compound query (e.g. searching "vpfrz" finds "viewport freeze"!)
    const splitPieces = splitIdentifier(tok);
    if (splitPieces.length >= 2) {
      for (const piece of splitPieces) {
        if (piece === tok) continue;
        if (seen.has(piece)) continue;
        seen.add(piece);
        const pSyns = new Set([piece]);
        if (SYNONYM_MAP.has(piece)) for (const s of SYNONYM_MAP.get(piece)) pSyns.add(s);
        concepts.push({ literal: piece, terms: [...pSyns] });
      }
    } else {
      concepts.push({ literal: tok, terms: [...syns] });
    }
  }
  const glued = rawTokens.join('').replace(/[^a-z0-9]/g, '');
  return { raw: q, glued, concepts };
}

function tokenMatchQuality(concept, tokenSet, rawText) {
  // 3 = exact literal token, 2 = literal prefix/substring or exact synonym token, 1 = synonym prefix, 0 = none
  if (tokenSet.has(concept.literal)) return 3;
  for (const t of concept.terms) {
    if (t !== concept.literal && tokenSet.has(t)) return 2;
  }
  if (concept.literal.length >= 3 && rawText.includes(concept.literal)) return 2;
  for (const t of concept.terms) {
    if (t.length >= 3 && rawText.includes(t)) return 1;
  }
  return 0;
}

/**
 * Scores a searchable item against a parsed query.
 * Returns 0 if not all query concepts match; otherwise returns a positive relevance score
 * ordered strictly:
 *   exact command (10000+) > command tokens (6000+) > filename/name (3000+) > description/task/author (1200+) > functions (400+).
 *
 * `item` expects pre-extracted lowercase fields:
 *   cmdsRaw (array of lowercase command names), cmdTokens (Set), nameTokens (Set), nameRaw (string),
 *   descTokens (Set), descRaw (string), fnTokens (Set), fnRaw (string), isSds (bool), isHost (bool), isPass (bool).
 */
export function scoreSearchItem(item, parsedQuery) {
  const { concepts, raw, glued } = parsedQuery;
  if (!concepts || concepts.length === 0) return 1;

  // Check exact literal command match & single-command full-concept match!
  let exactCmd = false;
  let bestSingleCmdScore = 0;
  for (let ci = 0; ci < item.cmdsRaw.length; ci++) {
    const c = item.cmdsRaw[ci];
    if (c === raw || (glued.length >= 2 && c.replace(/[^a-z0-9]/g, '') === glued)) {
      exactCmd = true;
      break;
    }
    if (item.perCmdTokens && item.perCmdTokens[ci]) {
      const cSet = item.perCmdTokens[ci];
      let singleQual = 0;
      let singleAll = true;
      for (const concept of concepts) {
        const q = tokenMatchQuality(concept, cSet, c);
        if (q === 0) { singleAll = false; break; }
        singleQual += q;
      }
      if (singleAll) {
        // Favor tighter command names (e.g. VPFREEZE over long unrelated compound)
        const tightness = Math.max(0, 20 - c.length) * 15;
        bestSingleCmdScore = Math.max(bestSingleCmdScore, 8500 + singleQual * 180 + tightness);
      }
    }
  }

  let cmdAllHit = true;
  let nameAllHit = true;
  let descAllHit = true;
  let cmdQualSum = 0;
  let nameQualSum = 0;
  let descQualSum = 0;
  let fnQualSum = 0;

  for (const concept of concepts) {
    const cq = tokenMatchQuality(concept, item.cmdTokens, item.cmdsJoined);
    const nq = cq > 0 ? cq : tokenMatchQuality(concept, item.nameTokens, item.nameRaw);
    const dq = nq > 0 ? nq : tokenMatchQuality(concept, item.descTokens, item.descRaw);
    const fq = dq > 0 ? dq : tokenMatchQuality(concept, item.fnTokens, item.fnRaw);

    if (fq === 0) return 0; // All concepts must match somewhere!
    if (cq === 0) cmdAllHit = false;
    if (nq === 0) nameAllHit = false;
    if (dq === 0) descAllHit = false;

    cmdQualSum += cq;
    nameQualSum += nq;
    descQualSum += dq;
    fnQualSum += fq;
  }

  let score = 0;
  if (exactCmd) {
    score = 12000 + cmdQualSum * 100;
  } else if (bestSingleCmdScore > 0) {
    score = bestSingleCmdScore;
  } else if (cmdAllHit && item.cmdsRaw.length > 0) {
    score = 6000 + cmdQualSum * 150;
  } else if (nameAllHit) {
    score = 3000 + nameQualSum * 120 + cmdQualSum * 60;
  } else if (descAllHit) {
    score = 1200 + descQualSum * 80 + nameQualSum * 40;
  } else {
    score = 400 + fnQualSum * 50 + descQualSum * 30;
  }

  // Gentle quality tie-breakers within same relevance tier (never overrides tier ordering!)
  if (item.isSds) score += 45;
  else if (item.isHost) score += 25;
  if (item.isPass) score += 15;
  return score;
}

/**
 * Prepares a compact row/index tuple into a fast reusable search entry in the browser.
 */
export function prepareSearchable(rowObj) {
  const cmdsRaw = (rowObj.cmds || []).map(c => String(c).toLowerCase());
  const cmdTokens = new Set();
  const perCmdTokens = [];
  for (const c of cmdsRaw) {
    const cSet = new Set([c]);
    cmdTokens.add(c);
    for (const w of splitIdentifier(c)) {
      cmdTokens.add(w);
      cSet.add(w);
    }
    perCmdTokens.push(cSet);
  }
  const nameRaw = `${cmdsRaw.join(' ')} ${String(rowObj.fn || '').toLowerCase()}`;
  const nameTokens = new Set(cmdTokens);
  for (const w of splitIdentifier(rowObj.fn || '')) nameTokens.add(w);

  const descRaw = `${String(rowObj.desc || '').toLowerCase()} ${String(rowObj.taskLabel || '').toLowerCase()} ${String(rowObj.au || '').toLowerCase()}`;
  const descTokens = new Set();
  for (const w of descRaw.split(/[^a-z0-9]+/)) if (w.length >= 2) descTokens.add(w);

  const fnRaw = String(rowObj.kw || '').toLowerCase();
  const fnTokens = new Set();
  for (const w of fnRaw.split(/\s+/)) if (w.length >= 2) fnTokens.add(w);

  return {
    cmdsRaw,
    cmdsJoined: cmdsRaw.join(' '),
    cmdTokens,
    perCmdTokens,
    nameRaw,
    nameTokens,
    descRaw,
    descTokens,
    fnRaw,
    fnTokens,
    isSds: !!rowObj.sds,
    isHost: rowObj.lc === 'HOST',
    isPass: rowObj.emu === 'PASS'
  };
}
