#!/usr/bin/env node
/**
 * Polite, robots.txt-compliant multi-source open-source AutoLISP corpus collector.
 *
 * Sources (public APIs & public pages only — zero logins, paywalls, or CAPTCHA workarounds):
 *   1. GitHub public REST API (repo search + recursive git tree + raw.githubusercontent.com)
 *   2. GitLab public REST API v4 (public projects + repository tree + raw file API)
 *   3. Codeberg public Forgejo API v1 (public repos + git tree + raw file endpoint)
 *   4. Bitbucket public API v2 (public AutoLISP repositories)
 *   5. Public open AutoLISP author sites (e.g., Lee Mac, AfraLISP) strictly obeying robots.txt
 *
 * Security & Hygiene:
 *   - Source text (.lsp) ONLY: never downloads .fas, .vlx, .arx, .dll, .exe, or installers.
 *   - Rejects binary files, oversized files (>512 KB), non-AutoLISP Lisp dialects (Emacs/Common Lisp).
 *   - Excludes known AutoLISP malware (acad.lsp / acaddoc.lsp self-copiers & shell droppers).
 *   - Deduplicates by both raw SHA-256 and comment/whitespace-normalized SHA-256.
 *   - Stores all downloaded third-party source strictly in gitignored lab/autolisp/corpus/.cache/.
 *   - Indexes clean metadata (no personal emails) in lab/autolisp/corpus/manifest.json with a
 *     deterministic seeded 20% heldOut flag (never inspected during engine tuning!).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse } from '../engine/reader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_DIR = __dirname;
const CACHE_DIR = path.join(CORPUS_DIR, '.cache');
const MANIFEST_PATH = path.join(CORPUS_DIR, 'manifest.json');

fs.mkdirSync(CACHE_DIR, { recursive: true });

const USER_AGENT = 'SDS-AutoLISP-Test-Lab/1.0 (+https://github.com/StreetDesignStudio/streetdesignstudio.github.io; polite research crawler)';
const MAX_FILE_BYTES = 512 * 1024;
const MIN_FILE_BYTES = 45;
const MAX_TOTAL_FILES = Number(process.argv.find(a => a.startsWith('--max='))?.split('=')[1] || 500);
const WAVE = Number(process.argv.find(a => a.startsWith('--wave='))?.split('=')[1] || 1);
const DEEP_REPOS = process.argv.includes('--deep-repos');
const MEGA_REPOS = process.argv.includes('--mega-repos');
const SUPER_MEGA = process.argv.includes('--super-mega');
const MAX_PER_REPO = Number(process.argv.find(a => a.startsWith('--max-per-repo='))?.split('=')[1] || (SUPER_MEGA ? 800 : (MEGA_REPOS ? 400 : (DEEP_REPOS ? 90 : (WAVE >= 4 ? 35 : (WAVE >= 3 ? 30 : 25))))));

// Polite per-host rate limiter (strictly 1 request at a time per host!)
const hostLastReq = new Map();
const robotsCache = new Map();

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function politeFetch(url, { minDelayMs = 1000, accept = '*/*', timeoutMs = 12000, as = 'text' } = {}) {
  const u = new URL(url);
  const host = u.host.toLowerCase();
  const prev = hostLastReq.get(host) || 0;
  const wait = Math.max(0, prev + minDelayMs - Date.now());
  if (wait > 0) await sleep(wait);
  hostLastReq.set(host, Date.now());

  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': accept
      },
      redirect: 'follow',
      signal: ac.signal
    });
    const out = { ok: resp.ok, status: resp.status, headers: resp.headers };
    if (!resp.ok) {
      try { await resp.body?.cancel(); } catch {}
      return out;
    }
    if (as === 'buffer') {
      out.buffer = Buffer.from(await resp.arrayBuffer());
    } else if (as === 'json') {
      out.data = await resp.json();
    } else {
      out.text = await resp.text();
    }
    return out;
  } finally {
    clearTimeout(t);
    hostLastReq.set(host, Date.now());
  }
}

async function checkRobotsAllowed(url) {
  const u = new URL(url);
  const origin = u.origin;
  if (!robotsCache.has(origin)) {
    const rules = { disallow: [], crawlDelayMs: 1100 };
    try {
      const resp = await politeFetch(`${origin}/robots.txt`, { minDelayMs: 500, timeoutMs: 8000, as: 'text' });
      if (resp.ok && resp.text) {
        const text = resp.text;
        let active = false;
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.replace(/#.*$/, '').trim();
          if (!line) continue;
          const [kRaw, ...rest] = line.split(':');
          if (!rest.length) continue;
          const k = kRaw.trim().toLowerCase();
          const v = rest.join(':').trim();
          if (k === 'user-agent') {
            active = (v === '*' || /sds-autolisp/i.test(v));
          } else if (active && k === 'disallow' && v) {
            rules.disallow.push(v);
          } else if (active && k === 'crawl-delay') {
            const sec = Number(v);
            if (Number.isFinite(sec) && sec > 0) rules.crawlDelayMs = Math.max(1100, Math.min(10000, sec * 1000));
          }
        }
      }
    } catch {
      // Conservative default if robots.txt unavailable
    }
    robotsCache.set(origin, rules);
  }
  const rules = robotsCache.get(origin);
  const p = u.pathname + (u.search || '');
  for (const dis of rules.disallow) {
    if (dis === '/' || p.startsWith(dis)) return { allowed: false, delayMs: rules.crawlDelayMs };
  }
  return { allowed: true, delayMs: rules.crawlDelayMs };
}

// ---------------------------------------------------------------------------
// Security, Malware, and AutoLISP Dialect Filtering
// ---------------------------------------------------------------------------
const FORBIDDEN_EXT_RX = /\.(fas|vlx|arx|dbx|dll|exe|msi|com|bat|cmd|ps1|vbs|zip|rar|7z|tar|gz|cab|bin|scr|cuix)$/i;
const MALWARE_FILENAME_RX = /(?:^|\/)(acad|acaddoc|acadapp|acadapq|acadiso|acaddoc2000|acad2000doc|acadapq)\.lsp$/i;

function detectMalware(fileName, text) {
  if (MALWARE_FILENAME_RX.test(fileName)) {
    // Check if it looks like a self-copier or startup infector (or exclude generically per brief)
    return 'excluded-acad-startup-filename';
  }
  const lower = text.toLowerCase();
  if ((lower.includes('acad.lsp') || lower.includes('acaddoc.lsp') || lower.includes('acadapp.lsp')) &&
      (lower.includes('vl-file-copy') || lower.includes('write-line') || lower.includes('acad.mnl') || lower.includes('base.dcl'))) {
    return 'self-copier-signature';
  }
  if (/wscript\.shell/i.test(text) && /(powershell|cmd\.exe|regwrite|curl\s+http|wget\s+http|certutil)/i.test(text)) {
    return 'shell-dropper-signature';
  }
  if (/startapp\s+"(?:cmd|powershell|wscript|cscript|mshta)/i.test(text)) {
    return 'suspicious-startapp-shell';
  }
  return null;
}

function isBinaryBuffer(buf) {
  let nonPrint = 0;
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    const b = buf[i];
    if (b === 0) return true;
    if (b < 9 || (b > 13 && b < 32 && b !== 27)) nonPrint++;
  }
  return (nonPrint / Math.max(1, checkLen)) > 0.05;
}

function looksLikeAutoLisp(text) {
  // Reject obvious Emacs Lisp, Common Lisp, Scheme, FemtoLisp, Clojure, Racket
  if (/(?:-\*-\s*(?:scheme|emacs-lisp|common-lisp|racket)\s*-\*-)/i.test(text)) return false;
  if (/\((?:provide\s+'|require\s+'|defpackage\b|in-package\b|defmacro\b|defvar\b|define-syntax\b|define\s+\(|defun\s+\S+\s+\(&(?:optional|rest|key)|define-minor-mode|ns\s+[a-z]|module\s+|use-package\b)/i.test(text)) {
    return false;
  }
  // Require positive AutoLISP / Visual LISP signals
  const signals = [
    /\(defun\s+c:/i,
    /\(vl-load-com\)/i,
    /\((?:ssget|entget|entmod|entmake|entmakex|entnext|entlast|entdel|tblsearch|tblnext|getvar|setvar|getpoint|getdist|getkword|getstring|getint|getreal|entsel|nentsel|initget|command|command-s|vl-cmdf|grread|grdraw|sslength|ssname|ssadd|sssetfirst|vlax-|vla-|vla-get-|vla-put-|load_dialog|new_dialog|start_dialog)\b/i
  ];
  let hits = 0;
  for (const rx of signals) if (rx.test(text)) hits++;
  return hits >= 1;
}

// Comment/whitespace-normalized source hash for near-duplicate removal
function normalizeLispSource(text) {
  let out = '';
  let inStr = false;
  let inBlock = false;
  let inLine = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1] || '';
    if (inLine) {
      if (c === '\n') { inLine = false; out += ' '; }
      continue;
    }
    if (inBlock) {
      if (c === '|' && n === ';') { inBlock = false; i++; out += ' '; }
      continue;
    }
    if (inStr) {
      out += c;
      if (c === '\\' && i + 1 < text.length) { out += n; i++; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === ';') {
      if (n === '|') { inBlock = true; i++; }
      else { inLine = true; }
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (/\s/.test(c)) {
      if (out.length && !out.endsWith(' ')) out += ' ';
      continue;
    }
    out += c.toUpperCase();
  }
  return out.trim();
}

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

// Deterministic seeded 20% held-out assignment based on sha256
function assignHeldOut(hashHex) {
  const h = crypto.createHash('sha256').update(`heldout-seed-20261223:${hashHex}`).digest();
  const num = h.readUInt32BE(0) % 100;
  return num < 20;
}

function sanitizeAuthor(author) {
  if (!author) return 'unknown';
  let s = String(author).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted]');
  s = s.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]+/gi, '[path-redacted]');
  return s.trim().slice(0, 80) || 'unknown';
}

// Static AST extraction using our real AutoLISP reader
function analyzeLispStatic(source, filename) {
  const commands = new Set();
  const functionsUsed = new Set();
  const localDefuns = new Set();
  let parsedOk = false;
  let parseError = null;

  try {
    const forms = parse(source, filename);
    parsedOk = true;

    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.tag === 'CONS') {
        const elems = [];
        let cur = node;
        while (cur && cur.tag === 'CONS') {
          elems.push(cur.car);
          cur = cur.cdr;
        }
        if (elems.length > 0 && elems[0]?.tag === 'SYM') {
          const head = elems[0].name.toUpperCase();
          if (head === 'DEFUN' || head === 'DEFUN-Q') {
            if (elems[1]?.tag === 'SYM') {
              const fnName = elems[1].name.toUpperCase();
              localDefuns.add(fnName);
              if (fnName.startsWith('C:') && fnName.length > 2) {
                commands.add(fnName.slice(2));
              }
            }
            // Visit body (skip param list at index 2)
            for (let i = 3; i < elems.length; i++) visit(elems[i]);
            return;
          }
          if (head === 'QUOTE') return;
          if (!head.startsWith(':') && /^[A-Z0-9_*+\-/<>=?!~.&$%@#]+$/i.test(head)) {
            functionsUsed.add(head);
          }
          for (let i = 1; i < elems.length; i++) visit(elems[i]);
        } else {
          for (const e of elems) visit(e);
        }
        if (cur && cur.tag !== 'NIL') visit(cur);
      }
    };

    for (const f of forms) visit(f);
  } catch (err) {
    parsedOk = false;
    parseError = String(err?.message || err).slice(0, 180);
    // Fallback regex extraction for unparsed files
    for (const m of source.matchAll(/\(defun\s+c:([A-Za-z0-9_\-]+)/gi)) {
      commands.add(m[1].toUpperCase());
    }
  }

  // Remove locally defined helpers from external functionsUsed
  const extFuncs = [...functionsUsed].filter(f => !localDefuns.has(f)).sort();

  return {
    parsedOk,
    parseError,
    commands: [...commands].sort(),
    functionsUsed: extFuncs,
    localDefunCount: localDefuns.size
  };
}

// ---------------------------------------------------------------------------
// Load existing manifest if resuming/expanding incrementally
// ---------------------------------------------------------------------------
const existing = fs.existsSync(MANIFEST_PATH)
  ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
  : { entries: [], malwareExcluded: [], stats: {} };

const entries = [...(existing.entries || [])];
const malwareExcluded = [...(existing.malwareExcluded || [])];
const seenSha = new Set(entries.map(e => e.sha256));
const seenNorm = new Set(entries.map(e => e.normHash));
const seenUrls = new Set(entries.map(e => e.url));

const stats = {
  attempted: existing.stats?.attempted || 0,
  collected: entries.length,
  duplicatesSkipped: existing.stats?.duplicatesSkipped || 0,
  nonAutoLispSkipped: existing.stats?.nonAutoLispSkipped || 0,
  malwareExcluded: malwareExcluded.length,
  errors: existing.stats?.errors || 0,
  sourcesQueried: existing.stats?.sourcesQueried || {}
};

function saveManifest() {
  const devCount = entries.filter(e => !e.heldOut).length;
  const heldOutCount = entries.filter(e => e.heldOut).length;
  const parsedCount = entries.filter(e => e.parsedOk).length;
  const byHost = {};
  for (const e of entries) byHost[e.sourceHost] = (byHost[e.sourceHost] || 0) + 1;

  const doc = {
    generatedAt: new Date().toISOString(),
    splitSeed: 20261223,
    policy: {
      sourceTextOnly: true,
      cacheDirGitignored: 'lab/autolisp/corpus/.cache/',
      robotsTxtRespected: true,
      untrustedDataOnly: true
    },
    summary: {
      totalCollectedRaw: stats.attempted,
      uniqueFiles: entries.length,
      devSplit80: devCount,
      heldOutSplit20: heldOutCount,
      parsedCount,
      duplicatesSkipped: stats.duplicatesSkipped,
      nonAutoLispSkipped: stats.nonAutoLispSkipped,
      malwareExcluded: malwareExcluded.length,
      byHost
    },
    stats,
    malwareExcluded: malwareExcluded.slice(0, 100),
    entries
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(doc, null, 2), 'utf8');
}

async function ingestCandidate({ url, rawUrl, sourceHost, repo, filePath, author, license, date, preloadedText = null }) {
  if (entries.length >= MAX_TOTAL_FILES) return false;
  if (seenUrls.has(url)) return false;
  if (FORBIDDEN_EXT_RX.test(filePath || rawUrl)) return false;
  if (!preloadedText && !/\.lsp$/i.test(filePath || rawUrl)) return false;

  // Reject startup malware filenames BEFORE downloading!
  if (MALWARE_FILENAME_RX.test(filePath || rawUrl)) {
    malwareExcluded.push({ url, reason: 'excluded-acad-startup-filename' });
    stats.malwareExcluded++;
    seenUrls.add(url);
    return false;
  }

  stats.attempted++;
  try {
    let buf;
    if (preloadedText !== null) {
      buf = Buffer.from(preloadedText, 'utf8');
    } else {
      const resp = await politeFetch(rawUrl, {
        minDelayMs: rawUrl.includes('raw.githubusercontent.com') ? 150 : 900,
        timeoutMs: 10000,
        as: 'buffer'
      });
      if (!resp.ok || !resp.buffer) { stats.errors++; return false; }
      buf = resp.buffer;
    }
    if (buf.byteLength < MIN_FILE_BYTES || buf.byteLength > MAX_FILE_BYTES) return false;
    if (isBinaryBuffer(buf)) return false;

    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const malwareReason = detectMalware(filePath || rawUrl, text);
    if (malwareReason) {
      malwareExcluded.push({ url, reason: malwareReason });
      stats.malwareExcluded++;
      seenUrls.add(url);
      return false;
    }
    if (!looksLikeAutoLisp(text)) {
      stats.nonAutoLispSkipped++;
      seenUrls.add(url);
      return false;
    }

    const hash = sha256(text);
    const norm = sha256(normalizeLispSource(text));
    if (seenSha.has(hash) || seenNorm.has(norm)) {
      stats.duplicatesSkipped++;
      seenUrls.add(url);
      return false;
    }

    const analysis = analyzeLispStatic(text, path.basename(filePath || 'file.lsp'));
    const heldOut = assignHeldOut(hash);
    const cacheFile = `${hash.slice(0, 16)}.lsp`;
    fs.writeFileSync(path.join(CACHE_DIR, cacheFile), text, 'utf8');

    const safeLicense = String(license || 'unknown').trim();
    const redistributable = /^(MIT|Unlicense|CC0-1\.0|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|ISC|0BSD)$/i.test(safeLicense);

    entries.push({
      id: hash.slice(0, 16),
      cacheFile,
      url,
      sourceHost,
      repo: repo || null,
      fileName: path.basename(filePath || 'unknown.lsp'),
      author: sanitizeAuthor(author),
      license: safeLicense,
      redistributable,
      date: date || null,
      bytes: buf.byteLength,
      lines: text.split('\n').length,
      sha256: hash,
      normHash: norm,
      heldOut,
      parsedOk: analysis.parsedOk,
      parseError: analysis.parseError,
      commands: analysis.commands,
      functionsUsed: analysis.functionsUsed
    });

    seenSha.add(hash);
    seenNorm.add(norm);
    seenUrls.add(url);
    stats.collected = entries.length;
    return true;
  } catch {
    stats.errors++;
    return false;
  }
}

// ---------------------------------------------------------------------------
// Source 1: GitHub Public REST API (careful unauthenticated quota budget <= 48 calls)
// ---------------------------------------------------------------------------
async function collectFromGitHub() {
  console.log(`[GitHub] Searching public AutoLISP repositories (wave=${WAVE})...`);
  const waveQueries = {
    1: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 1 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 1 },
      { q: 'autocad lsp block OR layer OR text in:name,description', sort: 'stars', page: 1 },
      { q: 'autocad dcl OR vlisp OR visual-lisp in:name,description,topics', sort: 'stars', page: 1 },
      { q: 'autocad routines OR utilities OR tools lisp in:name,description', sort: 'stars', page: 1 },
      { q: 'bricscad OR zwcad OR civil3d OR survey lisp in:name,description', sort: 'stars', page: 1 },
      { q: 'topic:autolisp', sort: 'stars', page: 1 },
      { q: 'topic:autocad lisp', sort: 'stars', page: 1 }
    ],
    3: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 2 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 2 },
      { q: 'topic:autolisp', sort: 'stars', page: 2 },
      { q: 'autolisp survey OR civil OR topo OR road OR gis', sort: 'stars', page: 1 },
      { q: 'autolisp electrical OR mep OR hvac OR piping OR structural', sort: 'stars', page: 1 },
      { q: 'autolisp block OR attribute OR dynamic OR xref OR layout', sort: 'stars', page: 1 },
      { q: 'autolisp dimension OR text OR mtext OR table OR hatch', sort: 'stars', page: 1 },
      { q: 'autolisp polyline OR curve OR layer OR plot OR dcl', sort: 'stars', page: 1 },
      { q: 'lsp autocad in:name,description', sort: 'updated', page: 1 }
    ],
    4: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 3 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 3 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 1 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 2 },
      { q: 'visual lisp autocad', sort: 'stars', page: 1 },
      { q: 'cad lisp routines OR scripts OR tools', sort: 'stars', page: 1 },
      { q: 'autocad dcl dialog', sort: 'stars', page: 1 },
      { q: 'zwcad OR gstarcad OR nanocad OR progecad lisp', sort: 'stars', page: 1 },
      { q: 'acad lisp in:name,description', sort: 'stars', page: 1 }
    ],
    5: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 4 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 4 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 1 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 2 },
      { q: 'lsp cad in:name,description', sort: 'stars', page: 1 },
      { q: 'lisp dwg OR dxf in:name,description', sort: 'stars', page: 1 },
      { q: 'vlisp OR "visual-lisp" in:name,description,topics', sort: 'stars', page: 1 },
      { q: 'civil3d OR autocad-civil OR topography lisp', sort: 'stars', page: 1 },
      { q: 'autocad blocks OR layers OR text OR hatch lisp', sort: 'updated', page: 1 }
    ],
    6: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 5 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 5 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 3 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 3 },
      { q: 'autocad survey OR gis OR road OR pipe OR drainage lisp', sort: 'stars', page: 1 },
      { q: 'autocad architecture OR structural OR rebar OR steel lisp', sort: 'stars', page: 1 },
      { q: 'autocad mep OR electrical OR hvac OR duct lisp', sort: 'stars', page: 1 },
      { q: 'autocad dimension OR annotation OR polyline OR table lisp', sort: 'stars', page: 1 },
      { q: 'bricscad OR draftSight OR intellicad lisp', sort: 'stars', page: 1 }
    ],
    9: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 6 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 6 },
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 1 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 1 },
      { q: 'autolisp license:mit', sort: 'stars', page: 1 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 1 },
      { q: 'autocad lisp license:apache-2.0', sort: 'stars', page: 1 },
      { q: 'autolisp traffic OR street OR highway OR landscape OR site', sort: 'stars', page: 1 },
      { q: 'autolisp mechanical OR cnc OR laser OR sheetmetal OR weld', sort: 'stars', page: 1 }
    ],
    10: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 7 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 7 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 4 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 4 },
      { q: 'autolisp license:mit', sort: 'updated', page: 1 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 1 },
      { q: 'lisp autocad cad in:readme', sort: 'stars', page: 1 },
      { q: 'defun autocad in:readme', sort: 'stars', page: 1 },
      { q: 'vl-load-com in:readme', sort: 'stars', page: 1 }
    ],
    15: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 8 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 8 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 5 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 5 },
      { q: 'entmake autocad in:readme', sort: 'stars', page: 1 },
      { q: 'ssget autocad in:readme', sort: 'stars', page: 1 },
      { q: 'entget autocad in:readme', sort: 'stars', page: 1 },
      { q: 'vla-get-modelspace in:readme', sort: 'stars', page: 1 },
      { q: 'defun autocad lisp in:readme', sort: 'updated', page: 1 }
    ],
    16: [
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 9 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 9 },
      { q: 'autolisp in:name,description,topics', sort: 'stars', page: 10 },
      { q: 'autocad lisp in:name,description,topics', sort: 'stars', page: 10 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 6 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 6 },
      { q: 'autocad lisp license:apache-2.0', sort: 'updated', page: 1 },
      { q: 'autocad lisp license:bsd-3-clause', sort: 'stars', page: 1 },
      { q: 'autocad lisp license:unlicense', sort: 'stars', page: 1 }
    ],
    17: [
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 7 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 7 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 8 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 8 },
      { q: 'autolisp license:mit', sort: 'stars', page: 2 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 2 },
      { q: 'autolisp license:mit', sort: 'updated', page: 2 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 2 },
      { q: 'lisp autocad dwg in:readme', sort: 'updated', page: 1 }
    ],
    18: [
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 2 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 2 },
      { q: 'autolisp "vlax-" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "entmod" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "tblsearch" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "getpoint" in:readme', sort: 'stars', page: 1 },
      { q: 'bricscad lisp in:name,description,topics', sort: 'updated', page: 1 },
      { q: 'zwcad lisp in:name,description,topics', sort: 'updated', page: 1 },
      { q: 'civil3d lisp in:name,description,topics', sort: 'updated', page: 1 }
    ],
    19: [
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 9 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 9 },
      { q: 'autolisp in:name,description,topics', sort: 'updated', page: 10 },
      { q: 'autocad lisp in:name,description,topics', sort: 'updated', page: 10 },
      { q: 'autolisp license:mit', sort: 'stars', page: 3 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 3 },
      { q: 'autocad "vl-load-com" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad "ssget" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad "entmake" in:readme', sort: 'updated', page: 1 }
    ],
    20: [
      { q: 'autolisp license:apache-2.0', sort: 'stars', page: 1 },
      { q: 'autolisp license:gpl-3.0', sort: 'stars', page: 1 },
      { q: 'autocad lisp license:gpl-3.0', sort: 'stars', page: 1 },
      { q: 'autolisp "dcl" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "setvar" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "entsel" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "defun c:" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "defun c:" in:readme', sort: 'updated', page: 1 },
      { q: 'gstarcad lisp in:name,description,topics', sort: 'updated', page: 1 }
    ],
    21: [
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 1 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 1 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 2 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 2 },
      { q: 'autolisp license:mit', sort: 'updated', page: 3 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 3 },
      { q: 'autocad "vla-get-activedocument" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "command" lisp in:readme', sort: 'stars', page: 1 },
      { q: 'dwg autolisp in:name,description', sort: 'updated', page: 1 }
    ],
    22: [
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 3 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 3 },
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 3 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 3 },
      { q: 'autolisp "vlax-ename->vla-object" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "entnext" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "getkword" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "tblnext" in:readme', sort: 'stars', page: 1 },
      { q: 'lsp autocad in:name,description', sort: 'stars', page: 2 }
    ],
    23: [
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 4 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 4 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 5 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 5 },
      { q: 'autocad "vl-load-com" in:readme', sort: 'stars', page: 2 },
      { q: 'autocad "entget" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad "sslength" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vla-addline" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vlax-curve" in:readme', sort: 'stars', page: 1 }
    ],
    24: [
      { q: 'autolisp license:mit', sort: 'created', page: 1 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 1 },
      { q: 'autolisp license:apache-2.0', sort: 'updated', page: 1 },
      { q: 'autocad "entmake" in:readme', sort: 'stars', page: 2 },
      { q: 'autocad "ssget" in:readme', sort: 'stars', page: 2 },
      { q: 'autocad "defun c:" in:readme', sort: 'stars', page: 2 },
      { q: 'autocad "load_dialog" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vla-insertblock" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "tblsearch" in:readme', sort: 'updated', page: 1 }
    ],
    31: [
      { q: 'autolisp survey OR surveying OR topo OR gis OR coordinate', sort: 'stars', page: 1 },
      { q: 'autolisp architecture OR architectural OR bim OR floorplan', sort: 'stars', page: 1 },
      { q: 'autolisp structural OR steel OR rebar OR concrete OR beam', sort: 'stars', page: 1 },
      { q: 'autolisp electrical OR hvac OR plumbing OR mep OR piping', sort: 'stars', page: 1 },
      { q: 'autocad lisp civil OR road OR drainage OR sewer OR profile', sort: 'stars', page: 1 },
      { q: 'autolisp license:apache-2.0', sort: 'stars', page: 2 },
      { q: 'autolisp license:mit', sort: 'stars', page: 4 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 4 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 6 }
    ],
    32: [
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 6 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 7 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 7 },
      { q: 'autocad "vlax-get-acad-object" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vla-get-layers" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "entdel" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "acet-" in:readme', sort: 'stars', page: 1 },
      { q: 'draftsight OR nanCAD OR progecad lisp in:name,description', sort: 'stars', page: 1 },
      { q: 'autolisp license:gpl-3.0', sort: 'updated', page: 1 }
    ],
    33: [
      { q: 'autolisp "vlax-curve-get" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "entmakex" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "objectdbx" OR "axdbdocument" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "start_dialog" OR "load_dialog" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad lisp topo OR topografia OR curvas OR parcelas', sort: 'stars', page: 1 },
      { q: 'autocad lisp planimetria OR catastro OR urbanismo OR obra', sort: 'stars', page: 1 },
      { q: 'autocad lisp geodezja OR konstrukcja OR architektura', sort: 'stars', page: 1 },
      { q: 'autocad lisp harita OR mimari OR insaat OR statik', sort: 'stars', page: 1 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 8 }
    ],
    34: [
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 8 },
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 9 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 9 },
      { q: 'autolisp license:mit', sort: 'stars', page: 5 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 5 },
      { q: 'autolisp license:apache-2.0', sort: 'stars', page: 3 },
      { q: 'autolisp license:bsd-3-clause', sort: 'stars', page: 1 },
      { q: 'autolisp license:unlicense', sort: 'stars', page: 1 },
      { q: 'autocad "vl-filename" OR "vl-directory-files" in:readme', sort: 'stars', page: 1 }
    ],
    35: [
      { q: 'autolisp in:name,description,topics', sort: 'created', page: 10 },
      { q: 'autocad lisp in:name,description,topics', sort: 'created', page: 10 },
      { q: 'autolisp license:mit', sort: 'updated', page: 4 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 4 },
      { q: 'autolisp license:gpl-2.0', sort: 'stars', page: 1 },
      { q: 'autocad lisp license:gpl-2.0', sort: 'stars', page: 1 },
      { q: 'autocad "acet-ss-" OR "acet-geom-" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vlr-" OR "vlax-ldata" in:readme', sort: 'stars', page: 1 },
      { q: 'lisp cad dwg dxf in:name,description', sort: 'updated', page: 1 }
    ],
    36: [
      { q: 'autolisp license:mit', sort: 'stars', page: 6 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 6 },
      { q: 'autolisp license:mit', sort: 'updated', page: 5 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 5 },
      { q: 'autolisp "getpoint" OR "getdist" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "entmod" OR "entdel" in:readme', sort: 'updated', page: 1 },
      { q: 'autolisp "vla-addpolyline" OR "vla-addtext" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad lisp block OR attribute OR layer in:description', sort: 'updated', page: 1 },
      { q: 'autocad lisp polyline OR hatch OR dimension in:description', sort: 'updated', page: 1 }
    ],
    37: [
      { q: 'autolisp license:apache-2.0', sort: 'updated', page: 2 },
      { q: 'autocad lisp license:apache-2.0', sort: 'updated', page: 2 },
      { q: 'autolisp license:bsd-2-clause', sort: 'stars', page: 1 },
      { q: 'autolisp license:isc', sort: 'stars', page: 1 },
      { q: 'autocad "sssetfirst" OR "ssnamex" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vlax-curve-getpointatdist" OR "vlax-curve-getclosestpointto" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "dictsearch" OR "namedobjdict" in:readme', sort: 'stars', page: 1 },
      { q: 'bricscad OR zwcad OR gstarcad lisp in:description', sort: 'stars', page: 1 },
      { q: 'autolisp automation OR workflow OR productivity in:description', sort: 'updated', page: 1 }
    ],
    38: [
      { q: 'autolisp license:mit', sort: 'stars', page: 7 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 7 },
      { q: 'autolisp license:mit', sort: 'updated', page: 6 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 6 },
      { q: 'autolisp survey OR topography OR gis OR coordinate in:description', sort: 'updated', page: 1 },
      { q: 'autolisp architecture OR structural OR rebar OR steel in:description', sort: 'updated', page: 1 },
      { q: 'autolisp electrical OR hvac OR plumbing OR mep in:description', sort: 'updated', page: 1 },
      { q: 'autocad "vlax-get-acad-object" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad "tblnext" OR "entnext" in:readme', sort: 'stars', page: 1 }
    ],
    39: [
      { q: 'autolisp license:mit', sort: 'created', page: 1 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 1 },
      { q: 'autolisp license:mit', sort: 'created', page: 2 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 2 },
      { q: 'autolisp "command-s" OR "vl-cmdf" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "initget" OR "getkword" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "entmakex" OR "entmake" in:readme', sort: 'updated', page: 1 },
      { q: 'lisp "autocad" block OR xref OR layout in:description', sort: 'stars', page: 1 },
      { q: 'autolisp toolbox OR toolkit OR utilities OR library in:description', sort: 'updated', page: 1 }
    ],
    40: [
      { q: 'autolisp license:mit', sort: 'stars', page: 8 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 8 },
      { q: 'autolisp license:mit', sort: 'updated', page: 7 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 7 },
      { q: 'autocad "vl-load-com" "vla-get-blocks" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "defun c:" "ssget" in:readme', sort: 'updated', page: 1 },
      { q: 'autolisp civil OR road OR drainage OR pipe OR grading in:description', sort: 'updated', page: 1 },
      { q: 'autolisp text OR mtext OR table OR excel OR csv in:description', sort: 'updated', page: 1 },
      { q: 'autolisp plot OR print OR pdf OR layout OR viewport in:description', sort: 'updated', page: 1 }
    ],
    41: [
      { q: 'autolisp license:mit', sort: 'created', page: 3 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 3 },
      { q: 'autolisp license:apache-2.0', sort: 'stars', page: 4 },
      { q: 'autocad lisp license:apache-2.0', sort: 'stars', page: 4 },
      { q: 'autolisp "grread" OR "grdraw" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "entmake" "LWPOLYLINE" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad lisp "dcl" OR "dialog" in:description', sort: 'updated', page: 1 },
      { q: 'autocad lisp "dynamic block" OR "attribute" in:description', sort: 'updated', page: 1 },
      { q: 'autolisp cad automation in:name,description,topics', sort: 'updated', page: 1 }
    ],
    42: [
      { q: 'autolisp license:mit', sort: 'stars', page: 9 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 9 },
      { q: 'autolisp license:mit', sort: 'updated', page: 8 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 8 },
      { q: 'autocad "vl-file-copy" OR "vl-mkdir" OR "vl-directory-files" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vla-addcircle" OR "vla-addline" OR "vla-addtext" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "wcmatch" OR "tblsearch" in:readme', sort: 'updated', page: 1 },
      { q: 'autolisp drafting OR drawing OR cad in:description', sort: 'updated', page: 1 },
      { q: 'lisp "bricsCAD" OR "zwcad" OR "autocad" in:readme', sort: 'updated', page: 1 }
    ],
    43: [
      { q: 'autolisp license:mit', sort: 'stars', page: 10 },
      { q: 'autocad lisp license:mit', sort: 'stars', page: 10 },
      { q: 'autolisp license:mit', sort: 'updated', page: 9 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 9 },
      { q: 'autolisp license:gpl-3.0', sort: 'updated', page: 1 },
      { q: 'autocad lisp license:gpl-3.0', sort: 'updated', page: 1 },
      { q: 'autocad "vl-catch-all-apply" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vlax-invoke" OR "vlax-get" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp block OR layer OR text OR polyline in:name,description', sort: 'updated', page: 2 }
    ],
    44: [
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 4 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 4 },
      { q: 'autolisp license:mit', sort: 'updated', page: 10 },
      { q: 'autocad lisp license:mit', sort: 'updated', page: 10 },
      { q: 'autolisp license:apache-2.0', sort: 'updated', page: 3 },
      { q: 'autocad lisp license:apache-2.0', sort: 'updated', page: 3 },
      { q: 'autocad "vlax-curve-getarea" OR "vlax-curve-getendparam" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vla-startundomark" OR "vla-endundomark" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "acad.dcl" OR "load_dialog" in:readme', sort: 'stars', page: 1 }
    ],
    45: [
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 5 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 5 },
      { q: 'autolisp license:bsd-3-clause', sort: 'updated', page: 1 },
      { q: 'autocad lisp license:bsd-3-clause', sort: 'updated', page: 1 },
      { q: 'autolisp license:gpl-3.0', sort: 'stars', page: 2 },
      { q: 'autocad lisp license:gpl-3.0', sort: 'stars', page: 2 },
      { q: 'autocad "entmake" "TEXT" OR "MTEXT" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "defun c:" "command" in:readme', sort: 'stars', page: 2 },
      { q: 'autolisp tools OR scripts OR commands in:name,description', sort: 'stars', page: 1 }
    ],
    46: [
      { q: 'autolisp license:mit', sort: 'created', page: 4 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 4 },
      { q: 'autolisp license:mit', sort: 'created', page: 5 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 5 },
      { q: 'autolisp "vla-addlightweightpolyline" OR "vla-insertblock" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vl-registry-read" OR "vl-registry-write" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "vlax-ldata-get" OR "vlax-ldata-put" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "objectdbx" OR "axdbdocument" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp plugin OR macro OR cad in:description', sort: 'updated', page: 1 }
    ],
    47: [
      { q: 'autolisp topografia OR engenharia OR arquitetura OR projeto in:name,description', sort: 'stars', page: 1 },
      { q: 'autolisp planos OR ingenieria OR topografia OR dibujo in:name,description', sort: 'stars', page: 1 },
      { q: 'autocad lisp topografia OR cadastro OR loteamento in:name,description', sort: 'updated', page: 1 },
      { q: 'autocad lisp "vlax-curve-" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad lisp "vla-addtable" OR "vla-addhatch" OR "vla-addmleader" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "bparameter" OR "bedit" OR "dynamic block" lisp in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "acet-" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp geometry OR math OR curve OR polyline in:description', sort: 'stars', page: 1 },
      { q: 'autocad "lsp" routine OR routines OR script OR scripts in:description', sort: 'updated', page: 1 }
    ],
    48: [
      { q: 'autolisp "vl-sort" OR "vl-remove-if" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "entnext" OR "tblobjname" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "dictadd" OR "xrecord" OR "xdata" in:readme', sort: 'stars', page: 1 },
      { q: 'autolisp "new_dialog" OR "start_dialog" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad lisp "xref" OR "layout" OR "viewport" in:description', sort: 'updated', page: 1 },
      { q: 'autocad lisp "dimension" OR "leader" OR "annotation" in:description', sort: 'updated', page: 1 },
      { q: 'autolisp steel OR concrete OR rebar OR bridge OR tunnel in:description', sort: 'stars', page: 1 },
      { q: 'autolisp gis OR shp OR kml OR geojson OR gml in:description', sort: 'stars', page: 1 },
      { q: 'autolisp cnc OR dxf OR cam OR nesting OR laser in:description', sort: 'stars', page: 1 }
    ],
    49: [
      { q: 'autolisp in:name,description,topics', sort: 'forks', page: 6 },
      { q: 'autocad lisp in:name,description,topics', sort: 'forks', page: 6 },
      { q: 'autolisp license:gpl-3.0', sort: 'updated', page: 2 },
      { q: 'autocad lisp license:gpl-3.0', sort: 'updated', page: 2 },
      { q: 'autolisp license:mit', sort: 'created', page: 6 },
      { q: 'autocad lisp license:mit', sort: 'created', page: 6 },
      { q: 'autocad lisp "table" OR "schedule" OR "bom" OR "quantity" in:description', sort: 'updated', page: 1 },
      { q: 'autocad lisp "label" OR "tag" OR "numbering" OR "increment" in:description', sort: 'updated', page: 1 },
      { q: 'autocad lisp "export" OR "import" OR "csv" OR "coordinates" in:description', sort: 'updated', page: 1 }
    ],
    50: [
      { q: 'topic:autolisp', sort: 'stars', page: 1 },
      { q: 'topic:autolisp', sort: 'stars', page: 2 },
      { q: 'topic:autolisp', sort: 'stars', page: 3 },
      { q: 'topic:autolisp', sort: 'updated', page: 1 },
      { q: 'topic:autolisp', sort: 'updated', page: 2 },
      { q: 'topic:autocad lisp', sort: 'stars', page: 1 },
      { q: 'topic:autocad lisp', sort: 'stars', page: 2 },
      { q: 'topic:autocad lisp', sort: 'updated', page: 1 },
      { q: 'topic:autocad-lisp', sort: 'stars', page: 1 }
    ],
    51: [
      { q: 'topic:autolisp', sort: 'updated', page: 3 },
      { q: 'topic:autolisp', sort: 'updated', page: 4 },
      { q: 'topic:autocad lisp', sort: 'updated', page: 2 },
      { q: 'topic:autocad lisp', sort: 'updated', page: 3 },
      { q: 'topic:cad lisp', sort: 'stars', page: 1 },
      { q: 'topic:cad lisp', sort: 'updated', page: 1 },
      { q: 'topic:bricscad OR topic:zwcad OR topic:civil3d lisp', sort: 'stars', page: 1 },
      { q: 'CAD lisp 插件 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 插件 in:name,description,readme', sort: 'updated', page: 1 }
    ],
    52: [
      { q: 'topic:vlisp OR topic:visual-lisp OR topic:visuallisp', sort: 'stars', page: 1 },
      { q: 'topic:dcl autocad OR autolisp', sort: 'stars', page: 1 },
      { q: 'cad autolisp in:readme', sort: 'created', page: 1 },
      { q: 'cad autolisp in:readme', sort: 'created', page: 2 },
      { q: 'autocad lsp in:name,description', sort: 'stars', page: 1 },
      { q: 'autocad lsp in:name,description', sort: 'stars', page: 2 },
      { q: 'autocad lsp in:name,description', sort: 'updated', page: 1 },
      { q: 'autocad lsp in:name,description', sort: 'updated', page: 2 },
      { q: 'autocad lsp in:name,description', sort: 'created', page: 1 }
    ],
    53: [
      { q: 'CAD 工具箱 lisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD 工具 lisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'CAD 插件 lsp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'CAD 插件 lsp in:name,description,readme', sort: 'updated', page: 1 },
      { q: '中望CAD OR 浩辰CAD OR 建筑CAD lisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD LISP ツール OR コマンド in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD rotina lisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD comando lisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 캐드 OR 리습 in:name,description,readme', sort: 'stars', page: 1 }
    ],
    54: [
      { q: 'CAD lisp 插件 in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'CAD lisp 插件 in:name,description,readme', sort: 'stars', page: 2 },
      { q: 'AutoCAD lisp 标注 OR 图层 OR 多段线 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 统计 OR 面积 OR 坐标 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 批量 OR 打印 OR 图块 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp чертеж OR слои OR блоки in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp komut OR cizim in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp nakladka OR rysunek in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp Werkzeug OR Zeichnung in:name,description,readme', sort: 'stars', page: 1 }
    ],
    55: [
      { q: 'autocad lsp in:name,description', sort: 'stars', page: 3 },
      { q: 'autocad lsp in:name,description', sort: 'updated', page: 3 },
      { q: 'cad lsp in:name,description', sort: 'stars', page: 1 },
      { q: 'cad lsp in:name,description', sort: 'updated', page: 1 },
      { q: 'dwg lsp in:name,description', sort: 'stars', page: 1 },
      { q: 'dwg lsp in:name,description', sort: 'updated', page: 1 },
      { q: 'vlisp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'vlisp in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'visual-lisp in:name,description,readme', sort: 'stars', page: 1 }
    ],
    56: [
      { q: 'AutoCAD lisp 钢筋 OR 结构 OR 桥梁 OR 道路 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 暖通 OR 给排水 OR 电气 OR 机电 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 测绘 OR 地形 OR 宗地 OR 规划 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'CAD 工具箱 lsp in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'CAD 插件 autolisp in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'AutoCAD lisp 批量打印 OR 批量修改 OR 图框 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 文字 OR 表格 OR 块属性 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'AutoCAD lisp 曲线 OR 坐标标注 OR 面积统计 in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'CAD lisp 工具 in:name,description', sort: 'updated', page: 1 }
    ],
    57: [
      { q: 'autocad lsp in:name,description', sort: 'stars', page: 4 },
      { q: 'autocad lsp in:name,description', sort: 'updated', page: 4 },
      { q: 'cad lsp in:name,description', sort: 'stars', page: 2 },
      { q: 'cad lsp in:name,description', sort: 'updated', page: 2 },
      { q: 'autolisp in:name,description', sort: 'stars', page: 11 },
      { q: 'autocad lisp in:name,description', sort: 'stars', page: 11 },
      { q: 'bricscad lsp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'zwcad lsp in:name,description,readme', sort: 'stars', page: 1 },
      { q: 'gstarcad lsp in:name,description,readme', sort: 'stars', page: 1 }
    ],
    58: [
      { q: 'autolisp created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2025-01-01..2026-12-31', sort: 'updated', page: 2 },
      { q: 'autolisp created:2024-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2024-01-01..2024-12-31', sort: 'updated', page: 2 },
      { q: 'autolisp created:2023-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2023-01-01..2023-12-31', sort: 'updated', page: 2 },
      { q: 'autolisp created:2022-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2020-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2010-01-01..2019-12-31', sort: 'updated', page: 1 }
    ],
    59: [
      { q: 'autocad lisp created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2025-01-01..2026-12-31', sort: 'updated', page: 2 },
      { q: 'autocad lisp created:2024-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2024-01-01..2024-12-31', sort: 'updated', page: 2 },
      { q: 'autocad lisp created:2023-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2022-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2020-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2017-01-01..2019-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2008-01-01..2016-12-31', sort: 'updated', page: 1 }
    ],
    60: [
      { q: 'autolisp created:2021-01-01..2021-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp created:2020-01-01..2020-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp created:2019-01-01..2019-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp created:2018-01-01..2018-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp created:2015-01-01..2017-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lsp created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lsp created:2021-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lsp created:2015-01-01..2020-12-31', sort: 'updated', page: 1 },
      { q: 'cad lisp created:2023-01-01..2026-12-31', sort: 'updated', page: 1 }
    ],
    61: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dwg OR dxf', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" bricscad OR zwcad OR civil3d', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" polyline OR layer OR block', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" survey OR architecture OR drafting', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 1 }
    ],
    62: [
      { q: 'autolisp created:2026-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2025-07-01..2025-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2025-01-01..2025-06-30', sort: 'updated', page: 1 },
      { q: 'autolisp created:2024-07-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp created:2024-01-01..2024-06-30', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2026-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2025-07-01..2025-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2025-01-01..2025-06-30', sort: 'updated', page: 1 },
      { q: 'autocad lisp created:2024-07-01..2024-12-31', sort: 'updated', page: 1 }
    ],
    63: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dxf', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "defun c:"', sort: 'stars', page: 1 }
    ],
    64: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" "ssget" OR "entmake" OR "vl-load-com"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "command" autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" civil OR road OR rebar OR hvac', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" text OR block OR hatch OR dim', sort: 'stars', page: 1 }
    ],
    65: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 4 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" layer OR mtext OR hatch', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" xref OR viewport OR layout', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" attribute OR table OR spline', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" dimension OR leader OR annotation', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" dcl OR dialog autocad', sort: 'stars', page: 1 }
    ],
    66: [
      { q: 'language:"Common Lisp" autocad license:mit', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" cad license:mit', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autolisp license:mit', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:apache-2.0', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" cad license:apache-2.0', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:gpl-3.0', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:bsd-3-clause', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" dwg license:mit', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" lisp license:mit autocad', sort: 'updated', page: 1 }
    ],
    67: [
      { q: 'CAD 리습', sort: 'stars', page: 1 },
      { q: 'AutoCAD 리습', sort: 'updated', page: 1 },
      { q: 'lisp cad vietnam OR tieng OR ban ve', sort: 'stars', page: 1 },
      { q: 'autolisp автокад OR чертеж OR геодезия', sort: 'stars', page: 1 },
      { q: 'autolisp türkçe OR çizim OR mimari OR harita', sort: 'stars', page: 1 },
      { q: 'autolisp vermessung OR bauwesen OR zeichnung', sort: 'stars', page: 1 },
      { q: 'autolisp geometre OR plan OR dessin OR reseau', sort: 'stars', page: 1 },
      { q: 'autolisp 测量 OR 地形 OR 管线 OR 钢筋 OR 建筑', sort: 'stars', page: 1 },
      { q: 'CAD lisp 插件', sort: 'updated', page: 2 }
    ],
    68: [
      { q: 'autolisp created:2010-01-01..2014-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lisp created:2014-01-01..2018-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lisp created:2019-01-01..2020-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lisp created:2021-01-01..2021-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lisp created:2022-01-01..2022-12-31', sort: 'stars', page: 1 },
      { q: 'autocad lisp created:2023-01-01..2023-12-31', sort: 'stars', page: 1 },
      { q: 'vlisp created:2015-01-01..2026-12-31', sort: 'stars', page: 1 },
      { q: 'bricscad lisp', sort: 'stars', page: 1 },
      { q: 'zwcad lisp', sort: 'stars', page: 1 }
    ],
    69: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 5 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 5 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 4 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" bricscad OR zwcad OR gstarcad OR nanocad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" mep OR piping OR electrical OR structural', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" landscape OR survey OR gis OR contour', sort: 'stars', page: 1 }
    ],
    70: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 6 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 6 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 5 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 5 },
      { q: 'language:"Common Lisp" "defun c:"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "vl-load-com"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "entmake" OR "entmod" OR "ssget"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" lisp created:2024-01-01..2026-12-31 autocad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" lisp created:2020-01-01..2023-12-31 autocad', sort: 'stars', page: 1 }
    ],
    71: [
      { q: 'language:"NewLisp" autocad', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" cad', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" autolisp', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" dwg OR dxf', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" lisp autocad OR cad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 7 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 7 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 6 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 6 }
    ],
    72: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 8 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 8 },
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 9 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 9 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 7 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 7 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" dwg', sort: 'stars', page: 2 }
    ],
    73: [
      { q: 'language:"Common Lisp" autocad license:mit', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" cad license:mit', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autolisp license:mit', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad license:unlicense', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:isc', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:bsd-2-clause', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" bricscad OR zwcad OR gstarcad license:mit', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" civil3d OR survey OR gis license:mit', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" architectural OR structural OR mep license:mit', sort: 'updated', page: 1 }
    ],
    74: [
      { q: 'language:"Common Lisp" autocad created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad created:2023-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad created:2021-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad created:2018-01-01..2020-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad created:2012-01-01..2017-12-31', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" cad created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad created:2023-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad created:2021-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad created:2015-01-01..2020-12-31', sort: 'stars', page: 1 }
    ],
    75: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 10 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 10 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 8 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 8 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 9 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 9 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 4 },
      { q: 'language:"Common Lisp" dxf', sort: 'stars', page: 1 }
    ],
    76: [
      { q: 'language:"Common Lisp" autocad license:mit', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" autocad license:mit', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" cad license:mit', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" cad license:mit', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" autocad license:apache-2.0', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" cad license:apache-2.0', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:bsd-3-clause', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad license:gpl-3.0', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp license:mit', sort: 'created', page: 1 }
    ],
    77: [
      { q: 'language:"Common Lisp" block OR layer OR text OR polyline', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" block OR layer OR text OR polyline', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" hatch OR dimension OR viewport OR xref', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" survey OR civil OR topo OR rebar OR steel', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" architectural OR electrical OR hvac OR pipe', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" drawing OR drafting OR plot OR print', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" dcl OR dialog OR vlisp OR acad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" bricscad OR zwcad OR draftsight OR nanocad', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" lisp cad OR dwg OR dxf OR block', sort: 'stars', page: 1 }
    ],
    78: [
      { q: 'language:"Common Lisp" created:2026-01-01..2026-12-31 autocad OR cad OR lisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" created:2024-01-01..2024-12-31 autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" created:2022-01-01..2022-12-31 autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" created:2020-01-01..2020-12-31 autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" created:2018-01-01..2019-12-31 autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" created:2015-01-01..2017-12-31 autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'forks', page: 1 },
      { q: 'language:"Common Lisp" cad', sort: 'forks', page: 1 },
      { q: 'language:"Common Lisp" autolisp', sort: 'forks', page: 1 }
    ],
    79: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 11 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 10 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 5 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 5 },
      { q: 'language:"Common Lisp" dwg OR dxf OR acaddoc', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" polyline OR hatch OR mtext OR block', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" layer OR xref OR viewport OR layout', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dimension OR leader OR table OR attrib', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit cad OR dwg OR block OR layer', sort: 'updated', page: 1 }
    ],
    80: [
      { q: 'language:"Common Lisp" civil OR road OR pipe OR drainage OR grading', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" rebar OR concrete OR steel OR beam OR truss', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" arch OR floor OR wall OR door OR stair', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" topo OR survey OR gis OR coord OR elevation', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" electric OR hvac OR duct OR cable OR lighting', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 autocad OR cad OR autolisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:bsd-3-clause autocad OR cad OR autolisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:unlicense autocad OR cad OR autolisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:isc autocad OR cad OR autolisp', sort: 'updated', page: 1 }
    ],
    81: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 3 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 4 },
      { q: 'language:"Common Lisp" dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dxf', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" bricscad OR zwcad OR gstarcad OR nanocad', sort: 'stars', page: 1 }
    ],
    82: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 3 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 4 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 3 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 4 },
      { q: 'language:"Common Lisp" lsp autocad OR cad OR dwg', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" lsp autocad OR cad OR dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" vlisp OR visual-lisp OR activex', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" civil3d OR map3d OR plant3d OR mep', sort: 'stars', page: 1 },
      { q: 'language:"NewLisp" autolisp OR autocad OR dwg OR dxf', sort: 'updated', page: 1 }
    ],
    83: [
      { q: 'language:"Common Lisp" license:mit autocad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:mit cad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:mit dwg OR dxf OR lsp', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:mit polyline OR block OR layer OR text', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 autocad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:gpl-3.0 autocad', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:bsd-2-clause autocad OR cad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:cc0-1.0 autocad OR cad OR lisp', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:0bsd autocad OR cad OR lisp', sort: 'stars', page: 1 }
    ],
    84: [
      { q: 'language:"Common Lisp" 建筑 OR 施工 OR 图纸 OR 管线 OR 地形', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" 插件 OR 工具箱 OR 坐标 OR 面积 OR 标注', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" topografia OR curvas OR parcelas OR planos', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" geodezja OR konstrukcja OR rysunek OR warstwa', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" plan OR dessin OR calque OR bloc OR reseau', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" чертеж OR геодезия OR слой OR блок OR автокад', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" çizim OR harita OR katman OR mimari', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" 리습 OR 캐드 OR 도면 OR 레이어', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" CAD 図面 OR レイヤー OR ブロック', sort: 'stars', page: 1 }
    ],
    85: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 5 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 6 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 5 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 6 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 5 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 6 },
      { q: 'language:"Common Lisp" dwg', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" dxf', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" "defun c:"', sort: 'stars', page: 2 }
    ],
    86: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 7 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 8 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 7 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 8 },
      { q: 'language:"Common Lisp" "entmake" OR "entmod" OR "entget"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "ssget" OR "entsel" OR "tblsearch"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "vla-" OR "vlax-"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "command" autocad OR cad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "dcl" autocad OR cad OR lisp', sort: 'stars', page: 1 }
    ],
    87: [
      { q: 'language:"Common Lisp" license:mit', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit cad OR dwg OR autocad OR lisp', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:mit block OR layer OR text OR dim', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit hatch OR table OR viewport OR plot', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 cad OR dwg OR block OR layer', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:gpl-3.0 cad OR dwg OR block OR layer', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:gpl-2.0 autocad OR cad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:bsd-3-clause cad OR dwg OR block', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:unlicense cad OR dwg OR block', sort: 'stars', page: 1 }
    ],
    88: [
      { q: 'autolisp in:readme license:mit', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme license:mit', sort: 'created', page: 1 },
      { q: 'autocad lisp in:readme license:mit', sort: 'created', page: 1 },
      { q: 'autocad lisp in:readme license:apache-2.0', sort: 'updated', page: 1 },
      { q: 'autocad "defun c:" in:readme', sort: 'created', page: 1 },
      { q: 'autocad "vl-load-com" in:readme', sort: 'created', page: 1 },
      { q: 'autocad "ssget" in:readme', sort: 'created', page: 1 },
      { q: 'autocad "entmake" in:readme', sort: 'created', page: 1 },
      { q: 'bricscad OR zwcad OR gstarcad OR nanocad "defun" in:readme', sort: 'updated', page: 1 }
    ],
    89: [
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 9 },
      { q: 'language:"Common Lisp" autocad', sort: 'created', page: 10 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 9 },
      { q: 'language:"Common Lisp" cad', sort: 'created', page: 10 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 7 },
      { q: 'language:"Common Lisp" autolisp', sort: 'created', page: 8 },
      { q: 'language:"Common Lisp" dwg', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" dxf', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" "vl-load-com" OR "vla-get-"', sort: 'updated', page: 1 }
    ],
    90: [
      { q: 'language:"Common Lisp" license:mit autocad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:mit autocad', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" license:mit cad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:mit cad', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" license:apache-2.0 autocad OR cad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:gpl-3.0 autocad OR cad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:mit block OR hatch OR polyline', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:mit text OR layer OR dim', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:bsd-3-clause lisp OR cad', sort: 'updated', page: 1 }
    ],
    91: [
      { q: 'autocad lisp in:description,name created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp in:description,name created:2021-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp in:description,name created:2018-01-01..2020-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp in:description,name created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:description,name created:2021-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:description,name created:2015-01-01..2020-12-31', sort: 'stars', page: 1 },
      { q: 'visuallisp OR vlisp in:description,name,readme', sort: 'updated', page: 1 },
      { q: 'acad lisp in:description,name', sort: 'updated', page: 1 },
      { q: 'lsp autocad in:description,name', sort: 'updated', page: 1 }
    ],
    92: [
      { q: 'language:"Common Lisp" 工程 OR 建筑 OR 暖通 OR 给排水 OR 电气', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" 道路 OR 桥梁 OR 结构 OR 市政 OR 测绘', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" 钢筋 OR 门窗 OR 表格 OR 统计 OR 批量', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad OR cad in:topics', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autolisp in:topics', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" lsp in:topics', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" dcl OR entmake OR ssget', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" civil OR survey OR parcel OR contour', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" piping OR structural OR mechanical OR mep', sort: 'stars', page: 1 }
    ],
    93: [
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 11 },
      { q: 'language:"Common Lisp" autocad', sort: 'updated', page: 12 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 11 },
      { q: 'language:"Common Lisp" cad', sort: 'updated', page: 12 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 6 },
      { q: 'language:"Common Lisp" autolisp', sort: 'updated', page: 7 },
      { q: 'language:"Common Lisp" dwg', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" dxf', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" "vlax-curve" OR "vlax-ename->vla-object"', sort: 'updated', page: 1 }
    ],
    94: [
      { q: 'language:"Common Lisp" license:mit autocad', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" license:mit cad', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" license:mit dwg OR dxf', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit polyline OR spline OR arc', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 lisp cad OR dwg', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" license:gpl-3.0 dwg OR dxf OR autocad', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" license:mit viewport OR layout OR xref', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit text OR mtext OR attrib', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:bsd-3-clause dwg OR dxf OR autolisp', sort: 'created', page: 1 }
    ],
    95: [
      { q: 'language:"Common Lisp" "setq" "entget" OR "entmod" OR "ssget"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "defun" "getpoint" OR "entsel" OR "princ"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "command" "layer" OR "pline" OR "insert"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "bricscad" OR "zwcad" OR "gstarcad"', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" "cad" created:2025-06-01..2026-12-31', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" "autocad" created:2025-06-01..2026-12-31', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" "lisp" created:2025-06-01..2026-12-31 cad OR dwg', sort: 'created', page: 1 },
      { q: 'language:"NewLisp" autocad OR autolisp OR bricscad', sort: 'updated', page: 1 },
      { q: 'autocad autolisp in:topics created:2023-01-01..2026-12-31', sort: 'updated', page: 1 }
    ],
    96: [
      { q: 'language:"Common Lisp" topografia OR agrimensura OR catastro OR lotes', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" arquitectura OR ingenieria OR planos OR obras', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" geodesia OR cartografia OR curvas OR perfiles', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" vermessung OR bauwesen OR zeichnung OR lageplan', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" geometre OR voirie OR reseaux OR cadastre', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" rilievo OR catasto OR disegno OR tavola', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" projeto OR planta OR prancha OR topografia', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" геодезия OR генплан OR автокад OR лисп', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" 测量 OR 地形图 OR 断面 OR 放样 OR 坐标', sort: 'updated', page: 1 }
    ],
    97: [
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 12 },
      { q: 'language:"Common Lisp" autocad', sort: 'stars', page: 13 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 11 },
      { q: 'language:"Common Lisp" cad', sort: 'stars', page: 12 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 6 },
      { q: 'language:"Common Lisp" autolisp', sort: 'stars', page: 7 },
      { q: 'language:"Common Lisp" dwg', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" dxf', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" "vl-load-com" license:mit', sort: 'stars', page: 1 }
    ],
    98: [
      { q: 'language:"Common Lisp" license:mit autocad', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" license:mit cad', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" license:mit autolisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 autolisp OR autocad', sort: 'stars', page: 3 },
      { q: 'language:"Common Lisp" license:bsd-3-clause autolisp OR autocad', sort: 'stars', page: 2 },
      { q: 'language:"Common Lisp" license:gpl-3.0 autolisp', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit "defun"', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit "ssget" OR "entget"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" license:unlicense lisp cad OR dwg', sort: 'stars', page: 1 }
    ],
    99: [
      { q: 'language:"Common Lisp" "vla-get-" OR "vla-put-" OR "vlax-invoke"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "tblsearch" OR "entmod" OR "entmakex"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "getpoint" OR "getdist" OR "getkword"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "command" "pline" OR "text" OR "block"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "dcl" "dialog" OR "load_dialog"', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "xref" OR "viewport" OR "layout" autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "hatch" OR "dimension" OR "leader" autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "attrib" OR "block" OR "layer" autocad', sort: 'stars', page: 1 },
      { q: 'language:"Common Lisp" "polyline" OR "spline" OR "ellipse" autocad', sort: 'stars', page: 1 }
    ],
    100: [
      { q: 'autocad lisp in:description created:2010-01-01..2017-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp in:description created:2010-01-01..2017-12-31', sort: 'stars', page: 1 },
      { q: 'autolisp in:readme created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme created:2021-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme created:2018-01-01..2020-12-31', sort: 'stars', page: 1 },
      { q: 'autocad "appload" in:readme', sort: 'updated', page: 1 },
      { q: 'autocad "appload" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad "acaddoc" OR "acad.lsp" in:readme', sort: 'stars', page: 1 },
      { q: 'autocad ".lsp" in:readme license:mit', sort: 'updated', page: 1 }
    ],
    101: [
      { q: 'language:"Common Lisp" autolisp stars:0 created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp stars:0 created:2022-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp stars:0 created:2019-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp stars:0 created:2012-01-01..2018-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2024-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2023-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2022-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2020-01-01..2021-12-31', sort: 'updated', page: 1 }
    ],
    102: [
      { q: 'language:"Common Lisp" autocad stars:0 created:2018-01-01..2019-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:0 created:2010-01-01..2017-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:1 created:2022-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:1 created:2012-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:2..5 created:2022-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad stars:2..5 created:2012-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:0 created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:0 created:2024-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:0 created:2023-01-01..2023-12-31', sort: 'updated', page: 1 }
    ],
    103: [
      { q: 'language:"Common Lisp" cad stars:0 created:2022-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:0 created:2020-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:0 created:2015-01-01..2019-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:1 created:2022-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad stars:2..5 created:2022-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" lisp autocad stars:0', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" lisp autocad stars:0', sort: 'created', page: 2 },
      { q: 'language:"Common Lisp" lisp cad stars:0', sort: 'created', page: 1 },
      { q: 'language:"Common Lisp" lisp cad stars:0', sort: 'created', page: 2 }
    ],
    104: [
      { q: 'autolisp in:name stars:0 created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:name stars:0 created:2022-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:name stars:0 created:2018-01-01..2021-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:name stars:1..5', sort: 'updated', page: 1 },
      { q: 'autocad-lisp OR autocad_lisp OR acad-lisp OR cad-lisp in:name', sort: 'updated', page: 1 },
      { q: 'autocad-lisp OR autocad_lisp OR acad-lisp OR cad-lisp in:name', sort: 'created', page: 1 },
      { q: 'lisp-autocad OR lisp_autocad OR lsp-autocad OR cad-lsp in:name', sort: 'updated', page: 1 },
      { q: 'bricscad OR zwcad OR gstarcad OR nanocad lisp in:name,description', sort: 'updated', page: 1 },
      { q: 'civil3d OR map3d OR plant3d autolisp OR lisp in:name,description', sort: 'updated', page: 1 }
    ],
    113: [
      { q: 'topic:autolisp', sort: 'updated', page: 2 },
      { q: 'topic:autolisp', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" dwg OR dxf OR dcl', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" vlisp OR bricscad OR zwcad OR civil3d', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" topografia OR arquitectura OR ingenieria OR planos', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad OR cad', sort: 'stars', page: 4 },
      { q: 'language:"Common Lisp" autocad OR cad', sort: 'stars', page: 5 },
      { q: '"AutoLISP" OR "Visual LISP" in:description stars:0..10', sort: 'updated', page: 2 },
      { q: '"AutoLISP" OR "Visual LISP" in:description stars:0..10', sort: 'updated', page: 3 }
    ],
    116: [
      { q: 'autolisp OR vlisp in:name,description stars:0 created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp OR vlisp in:name,description stars:0 created:2023-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'lisp autocad OR dwg in:name created:2015-01-01..2022-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp in:name,description created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autocad lisp in:name,description created:2024-01-01..2024-12-31', sort: 'updated', page: 1 },
      { q: 'CAD lisp OR AutoCAD lisp in:name,description language:"Common Lisp"', sort: 'updated', page: 2 },
      { q: 'CAD lisp OR AutoCAD lisp in:name,description language:"Common Lisp"', sort: 'updated', page: 3 },
      { q: 'topografia OR arquitectura OR ingenieria OR geodezja lisp autocad', sort: 'updated', page: 1 },
      { q: 'bricscad OR zwcad OR nanocad OR draftsight lisp', sort: 'updated', page: 1 }
    ],
    117: [
      { q: 'language:"Common Lisp" autocad created:2025-06-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad created:2025-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dwg OR dxf created:2018-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" dcl OR vlisp OR acad created:2015-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" civil OR survey OR topo OR pipe OR hvac OR arch OR elec', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" bim OR revit OR bricscad OR zwcad OR gstarcad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" layer OR polyline OR block OR hatch OR dimension', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" lisp in:name autocad OR cad OR dwg', sort: 'updated', page: 1 }
    ],
    118: [
      { q: 'language:"Common Lisp" autocad created:2024-01-01..2025-05-31', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" rebar OR steel OR concrete OR beam OR structural', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" road OR highway OR bridge OR alignment OR profile', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" electrical OR lighting OR cable OR panel OR mep', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" drafting OR drawing OR blueprint OR sheet OR layout', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp created:2020-01-01..2024-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad created:2020-01-01..2023-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" cad created:2022-01-01..2024-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" acad OR vlisp OR dcl OR lsp', sort: 'updated', page: 2 }
    ],
    119: [
      { q: 'autolisp in:readme stars:0 created:2024-01-01..2026-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme stars:0 created:2024-01-01..2026-12-31', sort: 'updated', page: 2 },
      { q: 'autolisp in:readme stars:0 created:2020-01-01..2023-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme stars:0 created:2020-01-01..2023-12-31', sort: 'updated', page: 2 },
      { q: 'autolisp in:readme stars:0 created:2012-01-01..2019-12-31', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme stars:1..10', sort: 'updated', page: 1 },
      { q: 'autolisp in:readme stars:1..10', sort: 'updated', page: 2 },
      { q: '"defun c:" in:readme', sort: 'updated', page: 1 },
      { q: '"vl-load-com" in:readme', sort: 'updated', page: 1 }
    ],
    120: [
      { q: 'language:"Common Lisp" autocad created:2010-01-01..2018-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad created:2019-01-01..2021-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad created:2022-01-01..2023-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autocad created:2024-01-01..2026-12-31', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" autolisp stars:0', sort: 'updated', page: 3 },
      { q: 'language:"Common Lisp" autolisp stars:0', sort: 'updated', page: 4 },
      { q: 'language:"Common Lisp" cad stars:0', sort: 'updated', page: 3 },
      { q: '"AutoCAD" ".lsp" in:readme language:"Common Lisp"', sort: 'updated', page: 1 },
      { q: '"AutoCAD" ".lsp" in:readme language:"Common Lisp"', sort: 'updated', page: 2 }
    ],
    121: [
      { q: '"defun c:" in:readme', sort: 'updated', page: 2 },
      { q: '"vl-load-com" in:readme', sort: 'updated', page: 2 },
      { q: '"ssget" autocad in:readme', sort: 'updated', page: 1 },
      { q: '"entmake" autocad in:readme', sort: 'updated', page: 1 },
      { q: '"vla-get-" in:readme', sort: 'updated', page: 1 },
      { q: 'autolisp rebar OR steel OR concrete OR bridge in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'autolisp survey OR topo OR parcel OR contour in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'autolisp hvac OR duct OR pipe OR plumbing in:name,description,readme', sort: 'updated', page: 1 },
      { q: 'autolisp electrical OR lighting OR cable OR panel in:name,description,readme', sort: 'updated', page: 1 }
    ],
    122: [
      { q: 'topic:autolisp', sort: 'updated', page: 1 },
      { q: 'topic:autolisp', sort: 'updated', page: 2 },
      { q: 'topic:autolisp', sort: 'updated', page: 3 },
      { q: 'topic:autolisp', sort: 'updated', page: 4 },
      { q: 'topic:autocad-lisp', sort: 'updated', page: 1 },
      { q: 'topic:vlisp OR topic:bricscad OR topic:zwcad', sort: 'updated', page: 1 },
      { q: 'autocad-lisp in:name', sort: 'updated', page: 1 },
      { q: 'cad-lisp in:name', sort: 'updated', page: 1 },
      { q: 'lisp-autocad OR lisp-cad in:name', sort: 'updated', page: 1 }
    ],
    123: [
      { q: 'topic:autolisp', sort: 'stars', page: 5 },
      { q: 'topic:autolisp', sort: 'stars', page: 6 },
      { q: 'topic:autolisp', sort: 'stars', page: 7 },
      { q: 'topic:autolisp', sort: 'stars', page: 8 },
      { q: 'topic:autocad language:"Common Lisp"', sort: 'updated', page: 1 },
      { q: 'topic:autocad language:"Common Lisp"', sort: 'updated', page: 2 },
      { q: 'topic:cad language:"Common Lisp"', sort: 'updated', page: 1 },
      { q: 'topic:lisp autocad', sort: 'updated', page: 1 },
      { q: 'acad-lisp OR acadlisp OR cadlisp in:name,description', sort: 'updated', page: 1 }
    ],
    124: [
      { q: 'language:"Common Lisp" autocad size:>100', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad size:20..100', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad size:1..19', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp size:>50', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autolisp size:1..50', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad size:>100', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" cad size:10..100', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:mit size:>20 autocad OR cad OR lisp OR dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" pushed:>=2025-01-01 autocad OR autolisp OR cad OR dwg', sort: 'updated', page: 1 }
    ],
    125: [
      { q: 'language:"Common Lisp" lsp size:>20', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" lsp size:1..20', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" acad OR vlisp OR dcl', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" autocad', sort: 'forks', page: 1 },
      { q: 'language:"Common Lisp" autolisp', sort: 'forks', page: 1 },
      { q: 'language:"Common Lisp" cad', sort: 'forks', page: 1 },
      { q: 'language:"Common Lisp" pushed:2023-01-01..2024-12-31 autocad OR cad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" pushed:2020-01-01..2022-12-31 autocad OR cad', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" pushed:2012-01-01..2019-12-31 autocad OR cad', sort: 'updated', page: 1 }
    ],
    126: [
      { q: 'autocad lsp stars:0..3 size:>20', sort: 'updated', page: 1 },
      { q: 'autolisp stars:0..3 size:>50', sort: 'updated', page: 1 },
      { q: 'cad lisp stars:0..3 size:>50', sort: 'updated', page: 1 },
      { q: 'dwg lisp OR dxf lisp size:>20', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" license:apache-2.0 OR license:bsd-3-clause OR license:isc cad OR autocad OR dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" "defun" autocad OR cad OR dwg', sort: 'updated', page: 1 },
      { q: 'language:"Common Lisp" polyline OR block OR layer OR hatch OR text', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" survey OR civil OR arch OR structural OR mep', sort: 'updated', page: 2 },
      { q: 'language:"Common Lisp" pushed:>=2026-01-01 lisp OR cad OR dwg', sort: 'updated', page: 1 }
    ],
    127: [
      { q: 'autolisp', sort: 'updated', page: 2 },
      { q: 'autolisp', sort: 'updated', page: 3 },
      { q: 'autolisp', sort: 'updated', page: 4 },
      { q: 'autolisp', sort: 'stars', page: 2 },
      { q: 'autolisp', sort: 'stars', page: 3 },
      { q: 'autocad lisp', sort: 'updated', page: 2 },
      { q: 'autocad lisp', sort: 'updated', page: 3 },
      { q: 'autocad lisp', sort: 'stars', page: 2 },
      { q: 'autocad lisp', sort: 'stars', page: 3 }
    ],
    128: [
      { q: 'autolisp', sort: 'updated', page: 5 },
      { q: 'autolisp', sort: 'updated', page: 6 },
      { q: 'autocad lisp', sort: 'updated', page: 4 },
      { q: 'autocad lisp', sort: 'updated', page: 5 },
      { q: 'autocad lsp', sort: 'updated', page: 1 },
      { q: 'autocad lsp', sort: 'updated', page: 2 },
      { q: 'language:"NewLisp" cad OR autocad OR autolisp OR dwg OR lisp', sort: 'updated', page: 1 },
      { q: 'language:"NewLisp" autocad OR cad OR block OR layer', sort: 'stars', page: 1 },
      { q: 'vlisp OR "visual lisp" OR "defun c:"', sort: 'updated', page: 1 }
    ]
  };
  const queries = waveQueries[WAVE] || waveQueries[1];
  const discoveryCachePath = path.join(CACHE_DIR, 'gh-discovered-repos.json');
  const repos = new Map();
  if (fs.existsSync(discoveryCachePath)) {
    try {
      for (const r of JSON.parse(fs.readFileSync(discoveryCachePath, 'utf8'))) {
        if (r?.fullName) repos.set(r.fullName, r);
      }
    } catch { /* ignore */ }
  }
  let searchCalls = 0;
  let coreCalls = 0;
  const skipSearch = process.argv.includes('--skip-search');

  for (const item of (skipSearch ? [] : queries)) {
    if (searchCalls >= 9) break;
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(item.q)}&sort=${item.sort}&per_page=100&page=${item.page}`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 5500, accept: 'application/vnd.github+json', as: 'json' });
      searchCalls++;
      const rem = Number(resp.headers.get('x-ratelimit-remaining') ?? 5);
      if (!resp.ok) {
        console.log(`[GitHub] Search status ${resp.status} (remaining=${rem})`);
        if (rem <= 1) break;
        continue;
      }
      const data = resp.data;
      for (const r of (data.items || [])) {
        // Skip our own repo, mirrors of SDS Easy AutoLISP Toolkit, & obvious non-AutoLISP runtimes
        if (/streetdesignstudio|easy-autolisp-toolkit|drzkid96|femtolisp/i.test(r.full_name)) continue;
        if (!repos.has(r.full_name)) {
          const lang = String(r.language || '');
          const desc = String(r.description || '');
          // Score repos by likelihood of containing pure AutoLISP .lsp files!
          let lispScore = 0;
          if (/lisp/i.test(lang)) lispScore += 50;
          if (/autolisp|vlisp|\.lsp|\blsp\b|リ습|리습|插件.*lisp|lisp.*插件/i.test(r.full_name + ' ' + desc)) lispScore += 30;
          if (/autocad|bricscad|zwcad|gstarcad|civil|cad|dcl|dwg/i.test(r.full_name + ' ' + desc)) lispScore += 20;
          if (/C#|Python|TypeScript|JavaScript|C\+\+|Rust|Go|Java/i.test(lang) && !/autolisp|\blsp\b/i.test(r.full_name)) lispScore -= 25;
          repos.set(r.full_name, {
            fullName: r.full_name,
            owner: r.owner?.login || 'unknown',
            branch: r.default_branch || 'main',
            license: r.license?.spdx_id || 'unknown',
            pushedAt: r.pushed_at || r.updated_at || null,
            stars: r.stargazers_count || 0,
            lang,
            lispScore
          });
        }
      }
      if (rem <= 1) break;
    } catch (e) {
      console.log(`[GitHub] Search error: ${e.message}`);
    }
  }
  try { fs.writeFileSync(discoveryCachePath, JSON.stringify([...repos.values()], null, 2), 'utf8'); } catch {}

  // Also track repos we already scanned (even if they had 0 .lsp files) so we never re-spend core API calls on empty repos!
  const scannedCachePath = path.join(CACHE_DIR, 'gh-scanned-repos.json');
  const scannedRepos = new Set(fs.existsSync(scannedCachePath) ? JSON.parse(fs.readFileSync(scannedCachePath, 'utf8')) : []);
  const repoExistingCounts = new Map();
  for (const e of entries) if (e.repo) repoExistingCounts.set(e.repo, (repoExistingCounts.get(e.repo) || 0) + 1);

  const PERM_LIC = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'Unlicense', 'ISC', 'CC0-1.0', '0BSD']);
  const deepScannedPath = path.join(CACHE_DIR, 'gh-deep-scanned.json');
  const deepScanned = new Set(fs.existsSync(deepScannedPath) ? JSON.parse(fs.readFileSync(deepScannedPath, 'utf8')) : []);
  const megaScannedPath = path.join(CACHE_DIR, 'gh-mega-scanned.json');
  const megaScanned = new Set(fs.existsSync(megaScannedPath) ? JSON.parse(fs.readFileSync(megaScannedPath, 'utf8')) : []);
  const superMegaPath = path.join(CACHE_DIR, 'gh-super-mega-scanned.json');
  const superMegaScanned = new Set(fs.existsSync(superMegaPath) ? JSON.parse(fs.readFileSync(superMegaPath, 'utf8')) : []);
  const rankScore = (r) => {
    if (/emacs/i.test(r.lang || '')) return -100;
    const isLispLang = /lisp/i.test(r.lang || '');
    const explicitAutoLisp = /autolisp|vlisp|\blsp\b|acadlisp|cadlisp|autocad.*lisp|lisp.*autocad|cad.*lisp|lisp.*cad|acad.*lisp|lisp.*acad|civil3d|autocad_helper|autocad-hatch|flange.*lisp/i.test(r.fullName);
    if (!isLispLang && !explicitAutoLisp) return r.lispScore - 30;
    let s = r.lispScore + (r.lispScore >= 70 && PERM_LIC.has(r.license) ? 5 : 0);
    if (explicitAutoLisp) s += (!r.lang ? 45 : 20);
    else if (isLispLang && /autocad|acad|bricscad|zwcad|gstarcad|draftsight|dwg|dxf|cad/i.test(r.fullName)) s += 15;
    if (/common-?lisp|sbcl|clisp|quicklisp|emacs|elisp|scheme|clojure|racket|roswell|asdf|objvlisp|smalltalk/i.test(r.fullName + ' ' + (r.lang || ''))) s -= 45;
    return s;
  };
  const isSdsMirror = (r) => /streetdesignstudio|easy-autolisp-toolkit/i.test(r.fullName || '');
  const MIN_SCORE = Number(process.argv.find(a => a.startsWith('--min-score='))?.split('=')[1] || '65');
  const ONLY_REPO = process.argv.find(a => a.startsWith('--only-repo='))?.split('=')[1] || '';
  const sortedRepos = ONLY_REPO
    ? [...repos.values()].filter(r => r.fullName.toLowerCase() === ONLY_REPO.toLowerCase())
    : SUPER_MEGA
    ? [...repos.values()]
        .filter(r => !isSdsMirror(r) && !superMegaScanned.has(r.fullName) && (repoExistingCounts.get(r.fullName) || 0) >= 40 && (repoExistingCounts.get(r.fullName) || 0) < MAX_PER_REPO)
        .sort((a, b) => (repoExistingCounts.get(b.fullName) || 0) - (repoExistingCounts.get(a.fullName) || 0) || b.stars - a.stars)
    : MEGA_REPOS
    ? [...repos.values()]
        .filter(r => !isSdsMirror(r) && !megaScanned.has(r.fullName) && (repoExistingCounts.get(r.fullName) || 0) >= 100 && (repoExistingCounts.get(r.fullName) || 0) < MAX_PER_REPO)
        .sort((a, b) => (repoExistingCounts.get(b.fullName) || 0) - (repoExistingCounts.get(a.fullName) || 0) || b.stars - a.stars)
    : DEEP_REPOS
    ? [
        ...[...repos.values()]
          .filter(r => !isSdsMirror(r) && !deepScanned.has(r.fullName) && (repoExistingCounts.get(r.fullName) || 0) >= 10 && (repoExistingCounts.get(r.fullName) || 0) < MAX_PER_REPO)
          .sort((a, b) => (PERM_LIC.has(b.license) ? 1 : 0) - (PERM_LIC.has(a.license) ? 1 : 0) || (repoExistingCounts.get(b.fullName) || 0) - (repoExistingCounts.get(a.fullName) || 0) || b.stars - a.stars),
        ...[...repos.values()]
          .filter(r => !isSdsMirror(r) && rankScore(r) >= MIN_SCORE && !scannedRepos.has(r.fullName) && (repoExistingCounts.get(r.fullName) || 0) < 12)
          .sort((a, b) => rankScore(b) - rankScore(a) || b.stars - a.stars)
      ]
    : [...repos.values()]
        .filter(r => !isSdsMirror(r) && rankScore(r) >= MIN_SCORE && !scannedRepos.has(r.fullName) && (repoExistingCounts.get(r.fullName) || 0) < 12)
        .sort((a, b) => rankScore(b) - rankScore(a) || b.stars - a.stars);
  console.log(`[GitHub] Discovered ${repos.size} repos; ${sortedRepos.length} ${MEGA_REPOS ? 'mega AutoLISP repos (>=100 files) to harvest up to ' + MAX_PER_REPO : (DEEP_REPOS ? 'capped proven AutoLISP repos to deep-harvest' : 'high-signal unscanned AutoLISP repos to inspect')}...`);
  stats.sourcesQueried.github = { candidateRepos: repos.size, collected: stats.sourcesQueried.github?.collected || 0 };

  for (const repo of sortedRepos) {
    if (entries.length >= MAX_TOTAL_FILES || coreCalls >= 54) break;
    const treeUrl = `https://api.github.com/repos/${repo.fullName}/git/trees/${encodeURIComponent(repo.branch)}?recursive=1`;
    try {
      const resp = await politeFetch(treeUrl, { minDelayMs: 600, accept: 'application/vnd.github+json', as: 'json' });
      coreCalls++;
      const rawRem = resp.headers.get('x-ratelimit-remaining');
      const rem = (rawRem !== null && rawRem !== '' && Number.isFinite(Number(rawRem))) ? Number(rawRem) : 20;
      if (!resp.ok) {
        if (rem <= 2) break;
        if (resp.status === 404 || resp.status === 409) {
          scannedRepos.add(repo.fullName);
          try { fs.writeFileSync(scannedCachePath, JSON.stringify([...scannedRepos]), 'utf8'); } catch {}
          if (DEEP_REPOS) { deepScanned.add(repo.fullName); try { fs.writeFileSync(deepScannedPath, JSON.stringify([...deepScanned]), 'utf8'); } catch {} }
        }
        continue;
      }
      scannedRepos.add(repo.fullName);
      try { fs.writeFileSync(scannedCachePath, JSON.stringify([...scannedRepos]), 'utf8'); } catch {}
      if (DEEP_REPOS) {
        deepScanned.add(repo.fullName);
        try { fs.writeFileSync(deepScannedPath, JSON.stringify([...deepScanned]), 'utf8'); } catch {}
      }
      if (MEGA_REPOS) {
        megaScanned.add(repo.fullName);
        try { fs.writeFileSync(megaScannedPath, JSON.stringify([...megaScanned]), 'utf8'); } catch {}
      }
      if (SUPER_MEGA) {
        superMegaScanned.add(repo.fullName);
        try { fs.writeFileSync(superMegaPath, JSON.stringify([...superMegaScanned]), 'utf8'); } catch {}
      }
      const tree = resp.data;
      const lspItems = (tree.tree || []).filter(item =>
        item.type === 'blob' &&
        /\.lsp$/i.test(item.path) &&
        !FORBIDDEN_EXT_RX.test(item.path) &&
        (item.size || 100) >= MIN_FILE_BYTES &&
        (item.size || 100) <= MAX_FILE_BYTES
      );
      let repoCount = 0;
      const repoStart = Date.now();
      const MAX_REPO_MS = ONLY_REPO ? 300000 : 120000;
      for (const item of lspItems) {
        if (entries.length >= MAX_TOTAL_FILES || repoCount >= MAX_PER_REPO) break;
        if (Date.now() - repoStart > MAX_REPO_MS) {
          console.log(`  [GitHub] ${repo.fullName}: per-repo time cap (${MAX_REPO_MS / 1000}s) reached after +${repoCount} files; moving on.`);
          break;
        }
        const encodedPath = item.path.split('/').map(encodeURIComponent).join('/');
        const rawUrl = `https://raw.githubusercontent.com/${repo.fullName}/${encodeURIComponent(repo.branch)}/${encodedPath}`;
        const htmlUrl = `https://github.com/${repo.fullName}/blob/${encodeURIComponent(repo.branch)}/${encodedPath}`;
        const ok = await ingestCandidate({
          url: htmlUrl,
          rawUrl,
          sourceHost: 'github.com',
          repo: repo.fullName,
          filePath: item.path,
          author: repo.owner,
          license: repo.license,
          date: repo.pushedAt
        });
        if (ok) {
          repoCount++;
          stats.sourcesQueried.github.collected++;
          if (repoCount % 80 === 0) saveManifest();
        }
      }
      if (repoCount > 0) {
        console.log(`  [GitHub] ${repo.fullName} (${repo.license}): +${repoCount} unique .lsp (total=${entries.length})`);
        saveManifest();
      } else {
        console.log(`  [GitHub] ${repo.fullName} (${repo.license}): +0 new (${lspItems.length} .lsp blobs)`);
      }
      if (rem <= 3) {
        console.log(`[GitHub] Rate-limit buffer reached (rem=${rem}, coreCalls=${coreCalls}); stopping GitHub API politely.`);
        break;
      }
    } catch {
      // Skip failing repo
    }
  }
}

// ---------------------------------------------------------------------------
// Source 2: GitLab Public API v4
// ---------------------------------------------------------------------------
async function collectFromGitLab() {
  console.log(`[GitLab] Searching public AutoLISP projects (wave=${WAVE})...`);
  const queries = WAVE >= 7
    ? ['autolisp', 'autocad lisp', 'vlisp', 'acad lisp', 'cad lisp', 'autocad', 'bricscad', 'zwcad', 'civil3d', 'draftsight', 'autocad_lisp', 'autocad-lisp', 'lisp', 'dwg', 'dcl', 'nanocad', 'entmake', 'defun', 'topografia', 'geodezja']
    : WAVE >= 3
      ? ['autolisp', 'autocad', 'bricscad', 'lisp', 'dwg', 'dcl']
      : ['autolisp', 'autocad', 'bricscad', 'cad lisp', 'vlisp'];
  const topics = ['autolisp', 'autocad', 'vlisp', 'bricscad', 'zwcad'];
  const pages = WAVE >= 7 ? [1, 2, 3] : (WAVE >= 3 ? [1, 2] : [1]);
  const perPage = WAVE >= 7 ? 50 : 25;
  const projects = new Map();

  for (const t of topics) {
    const url = `https://gitlab.com/api/v4/projects?topic=${encodeURIComponent(t)}&visibility=public&per_page=50&page=1`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 900, accept: 'application/json', as: 'json' });
      if (resp.ok && Array.isArray(resp.data)) {
        for (const p of resp.data) {
          if (!projects.has(p.id)) {
            projects.set(p.id, {
              id: p.id, fullName: p.path_with_namespace, branch: p.default_branch || 'main',
              author: p.namespace?.path || 'unknown', webUrl: p.web_url, date: p.last_activity_at || null
            });
          }
        }
      }
    } catch { /* ignore */ }
  }

  for (const q of queries) {
    for (const page of pages) {
      const url = `https://gitlab.com/api/v4/projects?search=${encodeURIComponent(q)}&visibility=public&per_page=${perPage}&page=${page}`;
      try {
        const resp = await politeFetch(url, { minDelayMs: 900, accept: 'application/json', as: 'json' });
        if (!resp.ok) {
          if (resp.status === 429) break;
          continue;
        }
        const list = resp.data;
        if (!Array.isArray(list) || list.length === 0) break;
        for (const p of list) {
          if (!projects.has(p.id)) {
            projects.set(p.id, {
              id: p.id,
              fullName: p.path_with_namespace,
              branch: p.default_branch || 'main',
              author: p.namespace?.path || 'unknown',
              webUrl: p.web_url,
              date: p.last_activity_at || null
            });
          }
        }
      } catch { /* ignore */ }
    }
  }

  const glScannedPath = path.join(CACHE_DIR, 'gl-scanned-projects.json');
  const glScanned = new Set(fs.existsSync(glScannedPath) ? JSON.parse(fs.readFileSync(glScannedPath, 'utf8')) : []);
  const repoExistingCounts = new Map();
  for (const e of entries) if (e.repo) repoExistingCounts.set(e.repo, (repoExistingCounts.get(e.repo) || 0) + 1);
  const newProjects = [...projects.values()].filter(p => !glScanned.has(p.fullName) && (repoExistingCounts.get(p.fullName) || 0) < 12);

  console.log(`[GitLab] Discovered ${projects.size} candidate projects (${newProjects.length} new to scan).`);
  stats.sourcesQueried.gitlab = { candidateProjects: projects.size, collected: stats.sourcesQueried.gitlab?.collected || 0 };

  let glChecked = 0;
  const MAX_GL_PER_WAVE = 120;
  for (const p of newProjects) {
    if (entries.length >= MAX_TOTAL_FILES || glChecked >= MAX_GL_PER_WAVE) break;
    glChecked++;
    try {
      const treeUrl = `https://gitlab.com/api/v4/projects/${p.id}/repository/tree?recursive=true&per_page=100`;
      const resp = await politeFetch(treeUrl, { minDelayMs: 700, accept: 'application/json', as: 'json' });
      if (!resp.ok) continue;
      glScanned.add(p.fullName);
      try { fs.writeFileSync(glScannedPath, JSON.stringify([...glScanned]), 'utf8'); } catch {}
      const items = resp.data;
      const lsps = (Array.isArray(items) ? items : []).filter(it => it.type === 'blob' && /\.lsp$/i.test(it.path));
      let cnt = 0;
      for (const it of lsps) {
        if (entries.length >= MAX_TOTAL_FILES || cnt >= MAX_PER_REPO) break;
        const rawUrl = `https://gitlab.com/api/v4/projects/${p.id}/repository/files/${encodeURIComponent(it.path)}/raw?ref=${encodeURIComponent(p.branch)}`;
        const webUrl = `${p.webUrl}/-/blob/${encodeURIComponent(p.branch)}/${it.path}`;
        const ok = await ingestCandidate({
          url: webUrl,
          rawUrl,
          sourceHost: 'gitlab.com',
          repo: p.fullName,
          filePath: it.path,
          author: p.author,
          license: 'unknown',
          date: p.date
        });
        if (ok) { cnt++; stats.sourcesQueried.gitlab.collected++; }
      }
      if (cnt > 0) {
        console.log(`  [GitLab] ${p.fullName}: +${cnt} unique .lsp (total=${entries.length})`);
        saveManifest();
      }
    } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Source 3: Codeberg Public API v1 (Forgejo/Gitea)
// ---------------------------------------------------------------------------
async function collectFromCodeberg() {
  console.log(`[Codeberg] Searching public AutoLISP repositories (wave=${WAVE})...`);
  const queries = WAVE >= 3
    ? ['autolisp', 'autocad', 'bricscad', 'lsp', 'dwg', 'dxf', 'cad', 'dcl']
    : ['autolisp', 'autocad', 'lisp cad'];
  const repos = new Map();

  for (const q of queries) {
    const url = `https://codeberg.org/api/v1/repos/search?q=${encodeURIComponent(q)}&limit=25`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 950, accept: 'application/json', as: 'json' });
      if (!resp.ok) continue;
      const body = resp.data;
      for (const r of (body.data || [])) {
        if (!repos.has(r.full_name)) {
          repos.set(r.full_name, {
            fullName: r.full_name,
            owner: r.owner?.login || 'unknown',
            branch: r.default_branch || 'main',
            date: r.updated_at || null
          });
        }
      }
    } catch { /* ignore */ }
  }

  console.log(`[Codeberg] Discovered ${repos.size} candidate repos.`);
  stats.sourcesQueried.codeberg = { candidateRepos: repos.size, collected: stats.sourcesQueried.codeberg?.collected || 0 };

  for (const r of repos.values()) {
    if (entries.length >= MAX_TOTAL_FILES) break;
    try {
      const treeUrl = `https://codeberg.org/api/v1/repos/${r.fullName}/git/trees/${encodeURIComponent(r.branch)}?recursive=true`;
      const resp = await politeFetch(treeUrl, { minDelayMs: 900, accept: 'application/json', as: 'json' });
      if (!resp.ok) continue;
      const tree = resp.data;
      const lsps = (tree.tree || []).filter(it => it.type === 'blob' && /\.lsp$/i.test(it.path));
      let cnt = 0;
      for (const it of lsps) {
        if (entries.length >= MAX_TOTAL_FILES || cnt >= MAX_PER_REPO) break;
        const enc = it.path.split('/').map(encodeURIComponent).join('/');
        const rawUrl = `https://codeberg.org/${r.fullName}/raw/branch/${encodeURIComponent(r.branch)}/${enc}`;
        const webUrl = `https://codeberg.org/${r.fullName}/src/branch/${encodeURIComponent(r.branch)}/${enc}`;
        const ok = await ingestCandidate({
          url: webUrl,
          rawUrl,
          sourceHost: 'codeberg.org',
          repo: r.fullName,
          filePath: it.path,
          author: r.owner,
          license: 'unknown',
          date: r.date
        });
        if (ok) { cnt++; stats.sourcesQueried.codeberg.collected++; }
      }
      if (cnt > 0) {
        console.log(`  [Codeberg] ${r.fullName}: +${cnt} unique .lsp (total=${entries.length})`);
        saveManifest();
      }
    } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Source 4: Public Author Archive (Lee Mac Programming — strictly obeying robots.txt!)
// Cached locally only (redistributable: false) per author's terms.
// ---------------------------------------------------------------------------
async function collectFromLeeMac() {
  const indexUrl = 'https://www.lee-mac.com/programs.html';
  const chk = await checkRobotsAllowed(indexUrl);
  if (!chk.allowed) {
    console.log('[LeeMac] Disallowed by robots.txt — skipping.');
    stats.sourcesQueried.leemac = { robotsAllowed: false, collected: 0 };
    return;
  }
  console.log(`[LeeMac] robots.txt allows crawl (delay=${chk.delayMs}ms). Fetching program directory...`);
  stats.sourcesQueried.leemac = { robotsAllowed: true, collected: 0 };

  try {
    const resp = await politeFetch(indexUrl, { minDelayMs: chk.delayMs, as: 'text' });
    if (!resp.ok || !resp.text) return;
    const html = resp.text;
    const pageLinks = new Set();
    for (const m of html.matchAll(/href=["']([a-z0-9_-]+\.html)["']/gi)) {
      const rel = m[1];
      if (/^(index|programs|tutorials|contact|about|donate|links|faqs|customprograms)/i.test(rel)) continue;
      pageLinks.add(`https://www.lee-mac.com/${rel}`);
    }
    const lmStart = process.argv.includes('--leemac-tail') ? 75 : 0;
    const pages = [...pageLinks].slice(lmStart, lmStart ? pageLinks.size : 75); // Polite slice of public program pages
    console.log(`[LeeMac] Found ${pageLinks.size} program pages; politely sampling ${lmStart}..${lmStart + pages.length}...`);

    for (const pgUrl of pages) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pChk = await checkRobotsAllowed(pgUrl);
      if (!pChk.allowed) continue;
      try {
        const pResp = await politeFetch(pgUrl, { minDelayMs: Math.max(1000, pChk.delayMs), as: 'text' });
        if (!pResp.ok || !pResp.text) continue;
        const pHtml = pResp.text;
        const lspMatch = pHtml.match(/href=["']([^"']*(?:^|\/)lisp\/[^"']+\.lsp)["']/i)
          || pHtml.match(/href=["']([^"']+\.lsp)["']/i);
        if (!lspMatch) continue;
        const rawUrl = new URL(lspMatch[1], pgUrl).href;
        const fChk = await checkRobotsAllowed(rawUrl);
        if (!fChk.allowed) continue;
        const ok = await ingestCandidate({
          url: rawUrl,
          rawUrl,
          sourceHost: 'www.lee-mac.com',
          repo: 'lee-mac-programs',
          filePath: new URL(rawUrl).pathname,
          author: 'Lee Mac',
          license: 'Author-Copyright-CacheOnly',
          date: null
        });
        if (ok) {
          stats.sourcesQueried.leemac.collected++;
          if (stats.sourcesQueried.leemac.collected % 10 === 0) {
            console.log(`  [LeeMac] +${stats.sourcesQueried.leemac.collected} unique .lsp (total=${entries.length})`);
            saveManifest();
          }
        }
      } catch { /* ignore individual page error */ }
    }
    saveManifest();
  } catch (e) {
    console.log(`[LeeMac] Error: ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// Source 6: Public Tutorial Archive (AfraLISP — strictly obeying robots.txt!)
// ---------------------------------------------------------------------------
function decodeHtmlEntities(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

async function collectFromAfraLisp() {
  const sitemapUrl = 'https://www.afralisp.net/sitemap.xml';
  stats.sourcesQueried.afralisp = { robotsAllowed: true, collected: 0 };
  const smChk = await checkRobotsAllowed(sitemapUrl);
  if (!smChk.allowed) { stats.sourcesQueried.afralisp.robotsAllowed = false; return; }
  console.log('[AfraLISP] Reading public sitemap.xml (robots.txt allowed, polite 1100ms delay)...');
  try {
    const smResp = await politeFetch(sitemapUrl, { minDelayMs: Math.max(1100, smChk.delayMs), as: 'text' });
    if (!smResp.ok || !smResp.text) return;
    const pageUrls = [...smResp.text.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map(m => m[1].replace(/^http:\/\//i, 'https://'))
      .filter(u => /\/(autolisp|visual-lisp|tips-and-tricks)\//i.test(u) && !/index\.php/i.test(u));
    console.log(`[AfraLISP] Found ${pageUrls.length} tutorial pages; politely extracting complete AutoLISP routines...`);
    for (const pgUrl of pageUrls) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pChk = await checkRobotsAllowed(pgUrl);
      if (!pChk.allowed) continue;
      try {
        const resp = await politeFetch(pgUrl, { minDelayMs: Math.max(1100, pChk.delayMs), as: 'text' });
        if (!resp.ok || !resp.text) continue;
        const slug = pgUrl.split('/').filter(Boolean).pop().replace(/\.php$/i, '');
        let blockIdx = 0;
        for (const m of resp.text.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)) {
          const code = decodeHtmlEntities(m[1]).trim();
          if (code.length < 180 || !/\(defun\s+/i.test(code)) continue;
          blockIdx++;
          const candUrl = `${pgUrl}#lisp-${blockIdx}`;
          const ok = await ingestCandidate({
            url: candUrl,
            rawUrl: candUrl,
            sourceHost: 'www.afralisp.net',
            repo: 'afralisp-tutorials',
            filePath: `${slug}-${blockIdx}.lsp`,
            author: 'AfraLISP',
            license: 'Tutorial-CacheOnly',
            date: null,
            preloadedText: code
          });
          if (ok) {
            stats.sourcesQueried.afralisp.collected++;
            if (stats.sourcesQueried.afralisp.collected % 10 === 0) {
              console.log(`  [AfraLISP] collected=${stats.sourcesQueried.afralisp.collected} (corpus=${entries.length})`);
              saveManifest();
            }
          }
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  if (stats.sourcesQueried.afralisp.collected > 0) {
    console.log(`  [AfraLISP] +${stats.sourcesQueried.afralisp.collected} unique .lsp (total=${entries.length})`);
    saveManifest();
  }
}

// ---------------------------------------------------------------------------
// Source 5: Bitbucket Public Repositories API v2
// ---------------------------------------------------------------------------
async function collectFromBitbucket() {
  console.log('[Bitbucket] Checking public AutoLISP repositories...');
  stats.sourcesQueried.bitbucket = { candidateRepos: 0, collected: 0 };
  try {
    const url = 'https://api.bitbucket.org/2.0/repositories?q=name~%22lisp%22+OR+description~%22autolisp%22&pagelen=20';
    const resp = await politeFetch(url, { minDelayMs: 1100, accept: 'application/json', as: 'json' });
    if (!resp.ok) {
      console.log(`[Bitbucket] Public search returned ${resp.status} (skipping politely).`);
      return;
    }
    const data = resp.data;
    const list = data.values || [];
    stats.sourcesQueried.bitbucket.candidateRepos = list.length;
    for (const r of list) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const slug = r.full_name;
      const branch = r.mainbranch?.name || 'master';
      try {
        const srcUrl = `https://api.bitbucket.org/2.0/repositories/${slug}/src/${encodeURIComponent(branch)}/?pagelen=50`;
        const sResp = await politeFetch(srcUrl, { minDelayMs: 1000, accept: 'application/json', as: 'json' });
        if (!sResp.ok) continue;
        const sData = sResp.data;
        const lsps = (sData.values || []).filter(f => f.type === 'commit_file' && /\.lsp$/i.test(f.path));
        for (const f of lsps.slice(0, MAX_PER_REPO)) {
          const rawUrl = `https://api.bitbucket.org/2.0/repositories/${slug}/src/${encodeURIComponent(branch)}/${f.path}`;
          const webUrl = `https://bitbucket.org/${slug}/src/${encodeURIComponent(branch)}/${f.path}`;
          const ok = await ingestCandidate({
            url: webUrl,
            rawUrl,
            sourceHost: 'bitbucket.org',
            repo: slug,
            filePath: f.path,
            author: r.workspace?.slug || 'unknown',
            license: 'unknown',
            date: r.updated_on || null
          });
          if (ok) stats.sourcesQueried.bitbucket.collected++;
        }
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.bitbucket.collected > 0) saveManifest();
  } catch (e) {
    console.log(`[Bitbucket] Skipped: ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// Source 7: JTB World Public AutoLISP Freeware Directory (strictly obeying robots.txt!)
// Cached locally only (redistributable: false) per author's terms.
// ---------------------------------------------------------------------------
async function collectFromJtbWorld() {
  const indexUrl = 'https://jtbworld.com/autolisp-visual-lisp';
  const chk = await checkRobotsAllowed(indexUrl);
  if (!chk.allowed) {
    console.log('[JTBWorld] Disallowed by robots.txt — skipping.');
    stats.sourcesQueried.jtbworld = { robotsAllowed: false, collected: 0 };
    return;
  }
  console.log(`[JTBWorld] robots.txt allows crawl (delay=${chk.delayMs}ms). Fetching AutoLISP directory...`);
  stats.sourcesQueried.jtbworld = { robotsAllowed: true, collected: stats.sourcesQueried.jtbworld?.collected || 0 };
  try {
    const resp = await politeFetch(indexUrl, { minDelayMs: Math.max(1100, chk.delayMs), as: 'text' });
    if (!resp.ok || !resp.text) return;
    const directLsps = new Set([...resp.text.matchAll(/href=["']([^"']+\.lsp)["']/gi)].map(m => new URL(m[1], indexUrl).href));
    // Also check linked JTB World AutoLISP freeware sub-pages politely (cap 20)
    const subPages = new Set(
      [...resp.text.matchAll(/href=["'](\/[a-z0-9-]+)["']/gi)]
        .map(m => new URL(m[1], indexUrl).href)
        .filter(u => !/\/(contact|about|blog|shop|cart|login|search|autolisp-visual-lisp)/i.test(u))
    );
    for (const rawUrl of directLsps) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const fChk = await checkRobotsAllowed(rawUrl);
      if (!fChk.allowed) continue;
      const ok = await ingestCandidate({
        url: rawUrl,
        rawUrl,
        sourceHost: 'jtbworld.com',
        repo: 'jtbworld-freeware',
        filePath: new URL(rawUrl).pathname,
        author: 'JTB World',
        license: 'Freeware-CacheOnly',
        date: null
      });
      if (ok) stats.sourcesQueried.jtbworld.collected++;
    }
    const jtbStart = process.argv.includes('--jtb-tail') ? 85 : 0;
    const jtbSlice = [...subPages].slice(jtbStart, 150);
    console.log(`[JTBWorld] Scanning subpages ${jtbStart}..${jtbStart + jtbSlice.length} of ${subPages.size}...`);
    for (const pg of jtbSlice) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pChk = await checkRobotsAllowed(pg);
      if (!pChk.allowed) continue;
      try {
        const pr = await politeFetch(pg, { minDelayMs: Math.max(1100, pChk.delayMs), as: 'text' });
        if (!pr.ok || !pr.text) continue;
        const found = [...new Set([...pr.text.matchAll(/href=["']([^"']+\.lsp)["']/gi)].map(m => new URL(m[1], pg).href))];
        for (const rawUrl of found.slice(0, 3)) {
          if (entries.length >= MAX_TOTAL_FILES) break;
          const fChk = await checkRobotsAllowed(rawUrl);
          if (!fChk.allowed) continue;
          const ok = await ingestCandidate({
            url: rawUrl,
            rawUrl,
            sourceHost: 'jtbworld.com',
            repo: 'jtbworld-freeware',
            filePath: new URL(rawUrl).pathname,
            author: 'JTB World',
            license: 'Freeware-CacheOnly',
            date: null
          });
          if (ok) {
            stats.sourcesQueried.jtbworld.collected++;
            if (stats.sourcesQueried.jtbworld.collected % 10 === 0) {
              console.log(`  [JTBWorld] total from JTB=${stats.sourcesQueried.jtbworld.collected} (corpus=${entries.length})`);
              saveManifest();
            }
          }
        }
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.jtbworld.collected > 0) {
      console.log(`  [JTBWorld] +${stats.sourcesQueried.jtbworld.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[JTBWorld] Error: ${e.message}`);
  }
}

async function collectFromAutoCadTips1() {
  const sitemapUrl = 'https://autocadtips1.com/sitemap.xml';
  stats.sourcesQueried.autocadtips1 = { robotsAllowed: true, collected: stats.sourcesQueried.autocadtips1?.collected || 0 };
  const smChk = await checkRobotsAllowed(sitemapUrl);
  if (!smChk.allowed) { stats.sourcesQueried.autocadtips1.robotsAllowed = false; return; }
  console.log('[AutoCADTips1] Reading public sitemap.xml (robots.txt allowed, polite 1100ms delay)...');
  try {
    const smResp = await politeFetch(sitemapUrl, { minDelayMs: Math.max(1100, smChk.delayMs), as: 'text' });
    if (!smResp.ok || !smResp.text) return;
    const pageUrls = [...smResp.text.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map(m => m[1].trim())
      .filter(u => /lisp|autolisp|vlisp|routine/i.test(u));
    console.log(`[AutoCADTips1] Found ${pageUrls.length} AutoLISP pages; politely extracting routines...`);
    const decodeEntities = (s) => s
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;/g, "'")
      .replace(/&#8220;|&#8221;/g, '"').replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    let pagesScanned = 0;
    for (const pgUrl of pageUrls) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pChk = await checkRobotsAllowed(pgUrl);
      if (!pChk.allowed) continue;
      pagesScanned++;
      try {
        const resp = await politeFetch(pgUrl, { minDelayMs: Math.max(1100, pChk.delayMs), as: 'text' });
        if (!resp.ok || !resp.text) continue;
        const blocks = [
          ...[...resp.text.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1]),
          ...[...resp.text.matchAll(/<textarea[^>]*>([\s\S]*?)<\/textarea>/gi)].map(m => m[1])
        ];
        const slug = pgUrl.replace(/\/+$/, '').split('/').pop() || `tip-${pagesScanned}`;
        let idx = 0;
        for (const rawBlock of blocks) {
          const text = decodeEntities(rawBlock).trim();
          if (text.length < 80 || !/\(\s*defun\s+/i.test(text)) continue;
          idx++;
          const ok = await ingestCandidate({
            url: `${pgUrl}#lisp-${idx}`,
            rawUrl: `${pgUrl}#lisp-${idx}`,
            sourceHost: 'autocadtips1.com',
            repo: 'autocadtips1-public',
            filePath: `${slug}-${idx}.lsp`,
            author: 'AutoCAD Tips Blog',
            license: 'PublicBlog-CacheOnly',
            date: null,
            preloadedText: text
          });
          if (ok) {
            stats.sourcesQueried.autocadtips1.collected++;
            if (stats.sourcesQueried.autocadtips1.collected % 15 === 0) {
              console.log(`  [AutoCADTips1] collected=${stats.sourcesQueried.autocadtips1.collected} (pages=${pagesScanned}/${pageUrls.length}, corpus=${entries.length})`);
              saveManifest();
            }
          }
        }
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.autocadtips1.collected > 0) {
      console.log(`  [AutoCADTips1] +${stats.sourcesQueried.autocadtips1.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[AutoCADTips1] Error: ${e.message}`);
  }
}

async function collectFromCadNotes() {
  const sitemaps = [
    'https://www.cad-notes.com/sitemap-post-type-post.xml',
    'https://www.cad-notes.com/sitemap-post-type-post-2.xml'
  ];
  stats.sourcesQueried.cadnotes = { robotsAllowed: true, collected: stats.sourcesQueried.cadnotes?.collected || 0 };
  const smChk = await checkRobotsAllowed(sitemaps[0]);
  if (!smChk.allowed) { stats.sourcesQueried.cadnotes.robotsAllowed = false; return; }
  console.log('[CAD-Notes] Reading public sitemaps (robots.txt allowed, polite 1100ms delay)...');
  const pageUrls = new Set();
  for (const sm of sitemaps) {
    try {
      const r = await politeFetch(sm, { minDelayMs: 1100, as: 'text' });
      if (!r.ok || !r.text) continue;
      for (const m of r.text.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        if (/lisp|autolisp|vlisp/i.test(m[1])) pageUrls.add(m[1].trim());
      }
    } catch { /* ignore */ }
  }
  // Also query public WordPress REST API for posts containing "(defun" (finds Lisp tutorials whose URL slug doesn't contain "lisp")
  try {
    for (const q of ['defun', 'vl-load-com', 'entmake']) {
      const apiResp = await politeFetch(`https://www.cad-notes.com/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=50`, { minDelayMs: 1100, accept: 'application/json', as: 'json' });
      if (apiResp.ok && Array.isArray(apiResp.data)) {
        for (const post of apiResp.data) {
          if (post.link) pageUrls.add(post.link);
        }
      }
    }
  } catch { /* ignore */ }
  const decodeEntities = (s) => s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  console.log(`[CAD-Notes] Found ${pageUrls.size} AutoLISP pages; politely extracting routines...`);
  let pagesScanned = 0;
  for (const pgUrl of pageUrls) {
    if (entries.length >= MAX_TOTAL_FILES) break;
    const pChk = await checkRobotsAllowed(pgUrl);
    if (!pChk.allowed) continue;
    pagesScanned++;
    try {
      const resp = await politeFetch(pgUrl, { minDelayMs: Math.max(1100, pChk.delayMs), as: 'text' });
      if (!resp.ok || !resp.text) continue;
      const blocks = [
        ...[...resp.text.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1]),
        ...[...resp.text.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)].map(m => m[1])
      ];
      const slug = pgUrl.replace(/\/+$/, '').split('/').pop() || `cn-${pagesScanned}`;
      let idx = 0;
      for (const rawBlock of blocks) {
        const text = decodeEntities(rawBlock).trim();
        if (text.length < 80 || !/\(\s*defun\s+/i.test(text)) continue;
        idx++;
        const ok = await ingestCandidate({
          url: `${pgUrl}#lisp-${idx}`,
          rawUrl: `${pgUrl}#lisp-${idx}`,
          sourceHost: 'www.cad-notes.com',
          repo: 'cad-notes-tutorials',
          filePath: `${slug}-${idx}.lsp`,
          author: 'CAD Notes',
          license: 'PublicBlog-CacheOnly',
          date: null,
          preloadedText: text
        });
        if (ok) stats.sourcesQueried.cadnotes.collected++;
      }
    } catch { /* ignore */ }
  }
  if (stats.sourcesQueried.cadnotes.collected > 0) {
    console.log(`  [CAD-Notes] +${stats.sourcesQueried.cadnotes.collected} unique .lsp (total=${entries.length})`);
    saveManifest();
  }
}

async function collectFromAllAboutCad() {
  const apiUrl = 'https://allaboutcad.com/wp-json/wp/v2/posts?per_page=50&search=defun';
  stats.sourcesQueried.allaboutcad = { robotsAllowed: true, collected: stats.sourcesQueried.allaboutcad?.collected || 0 };
  const chk = await checkRobotsAllowed('https://allaboutcad.com/');
  if (!chk.allowed) { stats.sourcesQueried.allaboutcad.robotsAllowed = false; return; }
  console.log('[AllAboutCAD] Reading public WordPress REST API (robots.txt allowed, polite 1100ms delay)...');
  const decodeWp = (s) => s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;/g, "'").replace(/&#8216;/g, "'")
    .replace(/&#8220;|&#8221;|[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'")
    .replace(/&#8230;/g, '...').replace(/&#8211;|&#8212;/g, '-').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  try {
    const resp = await politeFetch(apiUrl, { minDelayMs: Math.max(1100, chk.delayMs), accept: 'application/json', as: 'json' });
    if (!resp.ok || !Array.isArray(resp.data)) return;
    for (const post of resp.data) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const html = post.content?.rendered || '';
      const slug = post.slug || `aac-${post.id}`;
      const link = post.link || `https://allaboutcad.com/${slug}/`;
      const blocks = [
        ...[...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1]),
        ...[...html.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)].map(m => m[1])
      ];
      const candidates = [];
      for (const b of blocks) {
        const text = decodeWp(b).trim();
        if (text.length >= 60 && /\(\s*defun\s+/i.test(text)) candidates.push(text);
      }
      if (candidates.length === 0 && /\(\s*defun\s+/i.test(html)) {
        // Extract contiguous (defun ... ) top-level forms from decoded prose
        const plain = decodeWp(html);
        const start = plain.search(/\(\s*defun\s+/i);
        if (start >= 0) {
          let depth = 0, inStr = false, end = -1;
          for (let i = start; i < plain.length; i++) {
            const ch = plain[i];
            if (ch === '"' && plain[i - 1] !== '\\') inStr = !inStr;
            else if (!inStr) {
              if (ch === '(') depth++;
              else if (ch === ')') { depth--; if (depth === 0) { end = i + 1; break; } }
            }
          }
          if (end > start + 60) candidates.push(plain.slice(start, end));
        }
      }
      let idx = 0;
      for (const text of candidates) {
        idx++;
        const ok = await ingestCandidate({
          url: `${link}#lisp-${idx}`,
          rawUrl: `${link}#lisp-${idx}`,
          sourceHost: 'allaboutcad.com',
          repo: 'allaboutcad-tutorials',
          filePath: `${slug}-${idx}.lsp`,
          author: 'AllAboutCAD',
          license: 'PublicBlog-CacheOnly',
          date: post.date_gmt || null,
          preloadedText: text
        });
        if (ok) stats.sourcesQueried.allaboutcad.collected++;
      }
    }
  if (stats.sourcesQueried.allaboutcad.collected > 0) {
    console.log(`  [AllAboutCAD] +${stats.sourcesQueried.allaboutcad.collected} unique .lsp (total=${entries.length})`);
    saveManifest();
  }
  } catch (e) {
    console.log(`[AllAboutCAD] Error: ${e.message}`);
  }
}

async function collectFromBloggerFeeds() {
  const blogs = [
    {
      key: 'jtbblog',
      host: 'blog.jtbworld.com',
      repo: 'jtbworld-blog',
      author: 'JTB World Blog',
      feeds: [
        'https://blog.jtbworld.com/feeds/posts/default/-/LISP?alt=json&max-results=150&start-index=1',
        'https://blog.jtbworld.com/feeds/posts/default/-/LISP?alt=json&max-results=150&start-index=151'
      ]
    },
    {
      key: 'rkmcswain',
      host: 'rkmcswain.blogspot.com',
      repo: 'rkmcswain-blog',
      author: 'R.K. McSwain',
      feeds: [
        'https://rkmcswain.blogspot.com/feeds/posts/default?alt=json&max-results=150&start-index=1',
        'https://rkmcswain.blogspot.com/feeds/posts/default?alt=json&max-results=150&start-index=151'
      ]
    },
    {
      key: 'cadlispblog',
      host: 'cad-lisp.blogspot.com',
      repo: 'cad-lisp-blog',
      author: 'CAD-LISP Blog',
      feeds: [
        'https://cad-lisp.blogspot.com/feeds/posts/default?alt=json&max-results=150&start-index=1'
      ]
    }
  ];
  const decodeHtml = (s) => s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;|&#8216;|[\u2018\u2019]/g, "'")
    .replace(/&#8220;|&#8221;|[\u201C\u201D]/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  for (const blog of blogs) {
    stats.sourcesQueried[blog.key] = { robotsAllowed: true, collected: stats.sourcesQueried[blog.key]?.collected || 0 };
    const chk = await checkRobotsAllowed(`https://${blog.host}/`);
    if (!chk.allowed) { stats.sourcesQueried[blog.key].robotsAllowed = false; continue; }
    console.log(`[${blog.author}] Reading official Blogger JSON feed (robots.txt allowed, polite 1100ms delay)...`);
    for (const feedUrl of blog.feeds) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      try {
        const resp = await politeFetch(feedUrl, { minDelayMs: Math.max(1100, chk.delayMs), accept: 'application/json', as: 'json' });
        if (!resp.ok || !resp.data?.feed?.entry) continue;
        for (const item of resp.data.feed.entry) {
          if (entries.length >= MAX_TOTAL_FILES) break;
          const html = item.content?.$t || '';
          if (!/\(\s*defun\s+/i.test(html)) continue;
          const altLink = (item.link || []).find(l => l.rel === 'alternate')?.href || `https://${blog.host}/`;
          const slug = altLink.replace(/\.html$/i, '').split('/').pop() || 'post';
          const blocks = [
            ...[...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1]),
            ...[...html.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)].map(m => m[1])
          ];
          const candidates = [];
          for (const b of blocks) {
            const text = decodeHtml(b).trim();
            if (text.length >= 60 && /\(\s*defun\s+/i.test(text)) candidates.push(text);
          }
          if (candidates.length === 0) {
            const plain = decodeHtml(html);
            const start = plain.search(/\(\s*defun\s+/i);
            if (start >= 0) {
              let depth = 0, inStr = false, end = -1;
              for (let i = start; i < plain.length; i++) {
                const ch = plain[i];
                if (ch === '"' && plain[i - 1] !== '\\') inStr = !inStr;
                else if (!inStr) {
                  if (ch === '(') depth++;
                  else if (ch === ')') { depth--; if (depth === 0) { end = i + 1; break; } }
                }
              }
              if (end > start + 60) candidates.push(plain.slice(start, end));
            }
          }
          let idx = 0;
          for (const text of candidates) {
            idx++;
            const ok = await ingestCandidate({
              url: `${altLink}#lisp-${idx}`,
              rawUrl: `${altLink}#lisp-${idx}`,
              sourceHost: blog.host,
              repo: blog.repo,
              filePath: `${slug}-${idx}.lsp`,
              author: blog.author,
              license: 'PublicBlog-CacheOnly',
              date: item.published?.$t || null,
              preloadedText: text
            });
            if (ok) stats.sourcesQueried[blog.key].collected++;
          }
        }
      } catch (e) {
        console.log(`[${blog.author}] Feed error: ${e.message}`);
      }
    }
    if (stats.sourcesQueried[blog.key].collected > 0) {
      console.log(`  [${blog.author}] +${stats.sourcesQueried[blog.key].collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  }
}

async function collectFromRosettaCode() {
  const catUrl = 'https://rosettacode.org/wiki/Category:AutoLISP';
  stats.sourcesQueried.rosettacode = { robotsAllowed: true, collected: stats.sourcesQueried.rosettacode?.collected || 0 };
  const chk = await checkRobotsAllowed(catUrl);
  if (!chk.allowed) { stats.sourcesQueried.rosettacode.robotsAllowed = false; return; }
  console.log('[RosettaCode] Reading Category:AutoLISP (robots.txt allowed for /wiki/, polite 1200ms delay)...');
  const decodeHtml = (s) => s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  try {
    const resp = await politeFetch(catUrl, { minDelayMs: Math.max(1200, chk.delayMs), as: 'text' });
    if (!resp.ok || !resp.text) return;
    const mwPages = resp.text.indexOf('id="mw-pages"');
    const slice = mwPages >= 0 ? resp.text.slice(mwPages) : resp.text;
    const links = [...new Set([...slice.matchAll(/href="(\/wiki\/[^":#?]+)"/gi)].map(m => m[1]))]
      .filter(p => !/^\/wiki\/(Rosetta_Code|Main_Page|Lisp)$/i.test(p))
      .slice(0, 40);
    console.log(`[RosettaCode] Found ${links.length} AutoLISP task pages; politely extracting AutoLISP sections...`);
    for (const rel of links) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pgUrl = `https://rosettacode.org${rel}`;
      const pChk = await checkRobotsAllowed(pgUrl);
      if (!pChk.allowed) continue;
      try {
        const pr = await politeFetch(pgUrl, { minDelayMs: Math.max(1200, pChk.delayMs), as: 'text' });
        if (!pr.ok || !pr.text) continue;
        // Find the AutoLISP heading section only
        const secMatch = pr.text.match(/id="AutoLISP"[\s\S]*?(?=<h2\b|<div class="printfooter"|$)/i);
        if (!secMatch) continue;
        const pres = [...secMatch[0].matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => decodeHtml(m[1]).trim());
        const slug = decodeURIComponent(rel.replace(/^\/wiki\//, '')).replace(/[^a-zA-Z0-9_-]+/g, '_');
        let idx = 0;
        for (const text of pres) {
          if (text.length < 40 || !/\(/.test(text)) continue;
          idx++;
          const ok = await ingestCandidate({
            url: `${pgUrl}#AutoLISP-${idx}`,
            rawUrl: `${pgUrl}#AutoLISP-${idx}`,
            sourceHost: 'rosettacode.org',
            repo: 'rosettacode-autolisp',
            filePath: `${slug}-${idx}.lsp`,
            author: 'Rosetta Code Contributors',
            license: 'CC-BY-SA-4.0',
            date: null,
            preloadedText: text
          });
          if (ok) stats.sourcesQueried.rosettacode.collected++;
        }
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.rosettacode.collected > 0) {
      console.log(`  [RosettaCode] +${stats.sourcesQueried.rosettacode.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[RosettaCode] Error: ${e.message}`);
  }
}

async function collectFromDraftspersonBlog() {
  const llmsUrl = 'https://blog.draftsperson.net/llms-full.txt';
  stats.sourcesQueried.draftsperson = { robotsAllowed: true, collected: stats.sourcesQueried.draftsperson?.collected || 0 };
  const chk = await checkRobotsAllowed(llmsUrl);
  if (!chk.allowed) { stats.sourcesQueried.draftsperson.robotsAllowed = false; return; }
  console.log('[DraftspersonBlog] Reading llms-full.txt (robots.txt explicitly welcomes AI crawlers, polite 1050ms delay)...');
  const decodeHtml = (s) => s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  try {
    const resp = await politeFetch(llmsUrl, { minDelayMs: Math.max(1050, chk.delayMs), as: 'text' });
    if (!resp.ok || !resp.text) return;
    const allUrls = [...new Set([...resp.text.matchAll(/https:\/\/blog\.draftsperson\.net\/[^\s)]+/gi)].map(m => m[0].replace(/[.,;]+$/, '')))]
      .filter(u => /lisp|autolisp/i.test(u) && !/[?&#]/.test(u));
    // Prioritize actual routines over intro lessons
    allUrls.sort((a, b) => (/lesson-/i.test(a) ? 1 : 0) - (/lesson-/i.test(b) ? 1 : 0));
    const maxPages = Number(process.argv.find(a => a.startsWith('--dp-pages='))?.split('=')[1] || 220);
    const todo = allUrls.slice(0, maxPages);
    console.log(`[DraftspersonBlog] ${allUrls.length} AutoLISP pages discovered; politely inspecting ${todo.length}...`);
    let pageCount = 0;
    for (const pgUrl of todo) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const pChk = await checkRobotsAllowed(pgUrl);
      if (!pChk.allowed) continue;
      pageCount++;
      try {
        const pr = await politeFetch(pgUrl, { minDelayMs: Math.max(1050, pChk.delayMs), as: 'text' });
        if (!pr.ok || !pr.text) continue;
        const slug = pgUrl.replace(/^https?:\/\/[^/]+\//, '').replace(/\/$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || `dp_${pageCount}`;
        const rawBlocks = [...pr.text.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => decodeHtml(m[1]).trim());
        const defunBlocks = rawBlocks.filter(t => t.length >= 60 && /\(defun\s+/i.test(t));
        let idx = 0;
        for (const text of defunBlocks) {
          idx++;
          const ok = await ingestCandidate({
            url: `${pgUrl}#lisp-${idx}`,
            rawUrl: `${pgUrl}#lisp-${idx}`,
            sourceHost: 'blog.draftsperson.net',
            repo: 'draftsperson-blog-autolisp',
            filePath: `${slug}-${idx}.lsp`,
            author: 'Draftsperson.net',
            license: 'public-web-unspecified',
            date: null,
            preloadedText: text
          });
          if (ok) stats.sourcesQueried.draftsperson.collected++;
        }
        if (pageCount % 25 === 0) {
          console.log(`  [DraftspersonBlog] scanned ${pageCount}/${todo.length} pages -> +${stats.sourcesQueried.draftsperson.collected} unique .lsp (total=${entries.length})`);
          saveManifest();
        }
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.draftsperson.collected > 0) {
      console.log(`  [DraftspersonBlog] DONE: +${stats.sourcesQueried.draftsperson.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[DraftspersonBlog] Error: ${e.message}`);
  }
}

async function collectFromJefferyPSanders() {
  const url = 'https://www.jefferypsanders.com/autolisp_examp.html';
  stats.sourcesQueried.jefferypsanders = { robotsAllowed: true, collected: stats.sourcesQueried.jefferypsanders?.collected || 0 };
  const chk = await checkRobotsAllowed(url);
  if (!chk.allowed) { stats.sourcesQueried.jefferypsanders.robotsAllowed = false; return; }
  console.log('[JefferyPSanders] Reading autolisp_examp.html (robots.txt allowed, polite 1200ms delay)...');
  const decodeHtml = (s) => s
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ');
  try {
    const pr = await politeFetch(url, { minDelayMs: Math.max(1200, chk.delayMs), as: 'text' });
    if (!pr.ok || !pr.text) return;
    const plain = decodeHtml(pr.text);
    // Extract balanced top-level (defun ...) expressions
    const rx = /\(defun\s+[^\s()]+/gi;
    let m;
    let idx = 0;
    while ((m = rx.exec(plain)) !== null) {
      const start = m.index;
      let depth = 0, inStr = false, inSemi = false, end = -1;
      for (let i = start; i < plain.length; i++) {
        const ch = plain[i];
        if (inSemi) { if (ch === '\n') inSemi = false; continue; }
        if (inStr) { if (ch === '\\') { i++; continue; } if (ch === '"') inStr = false; continue; }
        if (ch === ';') { inSemi = true; continue; }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth === 0) { end = i + 1; break; } }
      }
      if (end > start + 60) {
        const text = plain.slice(start, end).trim();
        rx.lastIndex = end;
        idx++;
        const fnMatch = text.match(/\(defun\s+(?:c:)?([a-z0-9_-]+)/i);
        const nm = fnMatch ? fnMatch[1].replace(/[^a-zA-Z0-9_-]/g, '') : `ex_${idx}`;
        const ok = await ingestCandidate({
          url: `${url}#${nm}-${idx}`,
          rawUrl: `${url}#${nm}-${idx}`,
          sourceHost: 'www.jefferypsanders.com',
          repo: 'jefferypsanders-autolisp',
          filePath: `jps_${nm}_${idx}.lsp`,
          author: 'Jeffery P. Sanders',
          license: 'public-web-unspecified',
          date: null,
          preloadedText: text
        });
        if (ok) stats.sourcesQueried.jefferypsanders.collected++;
      }
    }
    if (stats.sourcesQueried.jefferypsanders.collected > 0) {
      console.log(`  [JefferyPSanders] +${stats.sourcesQueried.jefferypsanders.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[JefferyPSanders] Error: ${e.message}`);
  }
}

async function collectFromGileCad() {
  const idxUrl = 'https://gilecad.azurewebsites.net/LISP.aspx';
  stats.sourcesQueried.gilecad = { robotsAllowed: true, collected: stats.sourcesQueried.gilecad?.collected || 0 };
  const chk = await checkRobotsAllowed(idxUrl);
  if (!chk.allowed) { stats.sourcesQueried.gilecad.robotsAllowed = false; return; }
  console.log('[GileCAD] Reading LISP.aspx (polite 1100ms delay, plain .lsp source only)...');
  try {
    const resp = await politeFetch(idxUrl, { minDelayMs: Math.max(1100, chk.delayMs), as: 'text' });
    if (!resp.ok || !resp.text) return;
    const rawHrefs = [...new Set([...resp.text.matchAll(/href=["']([^"']*\.lsp)["']/gi)].map(m => m[1].replace(/&amp;/g, '&')))];
    console.log(`[GileCAD] Found ${rawHrefs.length} direct .lsp links...`);
    for (const rel of rawHrefs) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const fileUrl = new URL(rel, 'https://gilecad.azurewebsites.net/').href;
      const fChk = await checkRobotsAllowed(fileUrl);
      if (!fChk.allowed) continue;
      try {
        const fr = await politeFetch(fileUrl, { minDelayMs: Math.max(1100, fChk.delayMs), as: 'text' });
        if (!fr.ok || !fr.text) continue;
        const fname = decodeURIComponent(rel.split('/').pop() || 'gile.lsp');
        const ok = await ingestCandidate({
          url: fileUrl,
          rawUrl: fileUrl,
          sourceHost: 'gilecad.azurewebsites.net',
          repo: 'gilecad-autolisp',
          filePath: fname,
          author: 'Gilles Chanteau (gileCAD)',
          license: 'public-web-unspecified',
          date: null,
          preloadedText: fr.text
        });
        if (ok) stats.sourcesQueried.gilecad.collected++;
      } catch { /* ignore */ }
    }
    if (stats.sourcesQueried.gilecad.collected > 0) {
      console.log(`  [GileCAD] +${stats.sourcesQueried.gilecad.collected} unique .lsp (total=${entries.length})`);
      saveManifest();
    }
  } catch (e) {
    console.log(`[GileCAD] Error: ${e.message}`);
  }
}

async function collectFromCadPanacea() {
  const baseCheck = 'https://cadpanacea.com/wp/?rest_route=/wp/v2/posts&search=defun&per_page=50&page=1';
  stats.sourcesQueried.cadpanacea = { robotsAllowed: true, collected: stats.sourcesQueried.cadpanacea?.collected || 0 };
  const chk = await checkRobotsAllowed(baseCheck);
  if (!chk.allowed) { stats.sourcesQueried.cadpanacea.robotsAllowed = false; return; }
  console.log('[CadPanacea] Reading official WP REST API (robots.txt allowed, polite 1100ms delay)...');
  const decodeHtml = (s) => String(s || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"').replace(/&#8211;|&#8212;/g, '-').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const seenPosts = new Set();
  for (const term of ['defun', 'autolisp', 'vl-load-com', 'ssget', 'entget']) {
    for (let page = 1; page <= 2; page++) {
      if (entries.length >= MAX_TOTAL_FILES) break;
      const apiUrl = `https://cadpanacea.com/wp/?rest_route=/wp/v2/posts&search=${encodeURIComponent(term)}&per_page=50&page=${page}`;
      try {
        const resp = await politeFetch(apiUrl, { minDelayMs: Math.max(1100, chk.delayMs), accept: 'application/json', as: 'json' });
        if (!resp.ok || !Array.isArray(resp.data) || resp.data.length === 0) break;
        for (const post of resp.data) {
          if (entries.length >= MAX_TOTAL_FILES) break;
          if (seenPosts.has(post.id)) continue;
          seenPosts.add(post.id);
          const html = post.content?.rendered || '';
          const link = post.link || `https://cadpanacea.com/wp/?p=${post.id}`;
          const slug = String(post.slug || `post_${post.id}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
          const blocks = [
            ...[...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => decodeHtml(m[1]).trim()),
            ...[...html.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)].map(m => decodeHtml(m[1]).trim())
          ];
          const good = [];
          const seenTxt = new Set();
          for (const b of blocks) {
            if (b.length >= 60 && /\(defun\s+/i.test(b) && !seenTxt.has(b)) {
              seenTxt.add(b);
              good.push(b);
            }
          }
          let idx = 0;
          for (const text of good) {
            idx++;
            const ok = await ingestCandidate({
              url: `${link}#lisp-${idx}`,
              rawUrl: `${link}#lisp-${idx}`,
              sourceHost: 'cadpanacea.com',
              repo: 'cadpanacea-autolisp',
              filePath: `cp_${slug}_${idx}.lsp`,
              author: 'CAD Panacea',
              license: 'public-web-unspecified',
              date: post.date || null,
              preloadedText: text
            });
            if (ok) stats.sourcesQueried.cadpanacea.collected++;
          }
        }
        if (resp.data.length < 50) break;
      } catch { break; }
    }
  }
  if (stats.sourcesQueried.cadpanacea.collected > 0) {
    console.log(`  [CadPanacea] +${stats.sourcesQueried.cadpanacea.collected} unique .lsp (total=${entries.length})`);
    saveManifest();
  }
}

async function main() {
  console.log(`=== SDS AUTOLISP ONLINE CORPUS COLLECTOR (cap=${MAX_TOTAL_FILES}, existing=${entries.length}) ===`);
  const skipGh = process.argv.includes('--skip-github');
  const skipGl = process.argv.includes('--skip-gitlab');
  const skipCb = process.argv.includes('--skip-codeberg');
  const skipWeb = process.argv.includes('--skip-web');
  const onlyJtb = process.argv.includes('--only-jtb');
  const onlyAfra = process.argv.includes('--only-afralisp');
  const onlyGl = process.argv.includes('--only-gitlab');
  const onlyBb = process.argv.includes('--only-bitbucket');
  const onlyTips1 = process.argv.includes('--only-autocadtips1');
  const onlyCadNotes = process.argv.includes('--only-cadnotes');
  const onlyAllAboutCad = process.argv.includes('--only-allaboutcad');
  const onlyBlogger = process.argv.includes('--only-blogger');
  const onlyRosetta = process.argv.includes('--only-rosetta');
  const onlyDraftsperson = process.argv.includes('--only-draftsperson');
  const onlySanders = process.argv.includes('--only-sanders');
  const onlyGile = process.argv.includes('--only-gilecad');
  const onlyCadPanacea = process.argv.includes('--only-cadpanacea');
  const onlyLeeMac = process.argv.includes('--only-leemac');
  if (onlyJtb) {
    await collectFromJtbWorld();
  } else if (onlyLeeMac) {
    await collectFromLeeMac();
  } else if (onlyAfra) {
    await collectFromAfraLisp();
  } else if (onlyGl) {
    await collectFromGitLab();
  } else if (onlyBb) {
    await collectFromBitbucket();
  } else if (onlyTips1) {
    await collectFromAutoCadTips1();
  } else if (onlyCadNotes) {
    await collectFromCadNotes();
  } else if (onlyAllAboutCad) {
    await collectFromAllAboutCad();
  } else if (onlyBlogger) {
    await collectFromBloggerFeeds();
  } else if (onlyRosetta) {
    await collectFromRosettaCode();
  } else if (onlyDraftsperson) {
    await collectFromDraftspersonBlog();
  } else if (onlySanders) {
    await collectFromJefferyPSanders();
  } else if (onlyGile) {
    await collectFromGileCad();
  } else if (onlyCadPanacea) {
    await collectFromCadPanacea();
  } else {
    if (!skipGh) await collectFromGitHub();
    if (!skipGl) await collectFromGitLab();
    if (!skipCb) await collectFromCodeberg();
    if (!skipWeb) {
      await collectFromBitbucket();
      await collectFromLeeMac();
      await collectFromAfraLisp();
      await collectFromJtbWorld();
      await collectFromAutoCadTips1();
      await collectFromCadNotes();
      await collectFromAllAboutCad();
      await collectFromBloggerFeeds();
      await collectFromRosettaCode();
      await collectFromDraftspersonBlog();
      await collectFromJefferyPSanders();
      await collectFromGileCad();
      await collectFromCadPanacea();
    }
  }
  saveManifest();

  const dev = entries.filter(e => !e.heldOut).length;
  const ho = entries.filter(e => e.heldOut).length;
  const parsed = entries.filter(e => e.parsedOk).length;
  console.log('\n=== SCRAPE COMPLETE ===');
  console.log(`Unique .lsp files: ${entries.length} (dev 80%: ${dev}, held-out 20%: ${ho})`);
  console.log(`Parsed OK: ${parsed}/${entries.length} | Duplicates skipped: ${stats.duplicatesSkipped} | Non-AutoLISP skipped: ${stats.nonAutoLispSkipped} | Malware excluded: ${malwareExcluded.length}`);
  console.log('By source:', JSON.stringify(stats.sourcesQueried));
}

main().catch(e => { console.error(e); process.exit(1); });
