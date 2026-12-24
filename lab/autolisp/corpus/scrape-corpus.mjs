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
const MAX_PER_REPO = 25;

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
  s = s.replace(new RegExp('\\b(' + (process.env.LAB_PRIVATE_NAMES || '$^') + ')\\b', 'gi'), 'author-redacted');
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

async function ingestCandidate({ url, rawUrl, sourceHost, repo, filePath, author, license, date }) {
  if (entries.length >= MAX_TOTAL_FILES) return false;
  if (seenUrls.has(url)) return false;
  if (FORBIDDEN_EXT_RX.test(filePath || rawUrl)) return false;
  if (!/\.lsp$/i.test(filePath || rawUrl)) return false;

  // Reject startup malware filenames BEFORE downloading!
  if (MALWARE_FILENAME_RX.test(filePath || rawUrl)) {
    malwareExcluded.push({ url, reason: 'excluded-acad-startup-filename' });
    stats.malwareExcluded++;
    seenUrls.add(url);
    return false;
  }

  stats.attempted++;
  try {
    const resp = await politeFetch(rawUrl, {
      minDelayMs: rawUrl.includes('raw.githubusercontent.com') ? 150 : 900,
      timeoutMs: 10000,
      as: 'buffer'
    });
    if (!resp.ok || !resp.buffer) { stats.errors++; return false; }
    const buf = resp.buffer;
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
  console.log('[GitHub] Searching public AutoLISP repositories...');
  const queries = [
    'autolisp in:name,description,topics',
    'autocad lisp in:name,description,topics',
    'autocad lsp block OR layer OR text in:name,description',
    'autocad dcl OR vlisp OR visual-lisp in:name,description,topics',
    'autocad routines OR utilities OR tools lisp in:name,description',
    'bricscad OR zwcad OR civil3d OR survey lisp in:name,description',
    'topic:autolisp',
    'topic:autocad lisp'
  ];
  const repos = new Map();
  let searchCalls = 0;
  let coreCalls = 0;

  for (const q of queries) {
    if (searchCalls >= 9) break;
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=30`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 1200, accept: 'application/vnd.github+json', as: 'json' });
      searchCalls++;
      const rem = Number(resp.headers.get('x-ratelimit-remaining') ?? 5);
      if (!resp.ok) {
        console.log(`[GitHub] Search status ${resp.status} (remaining=${rem})`);
        if (rem <= 1) break;
        continue;
      }
      const data = resp.data;
      for (const r of (data.items || [])) {
        // Skip our own repo & obvious non-AutoLISP runtimes
        if (/streetdesignstudio|femtolisp/i.test(r.full_name)) continue;
        if (!repos.has(r.full_name)) {
          const lang = String(r.language || '');
          const desc = String(r.description || '');
          // Score repos by likelihood of containing pure AutoLISP .lsp files!
          let lispScore = 0;
          if (/lisp/i.test(lang)) lispScore += 50;
          if (/autolisp|vlisp|\.lsp/i.test(r.full_name + ' ' + desc)) lispScore += 30;
          if (/autocad|bricscad|zwcad|civil|cad/i.test(r.full_name + ' ' + desc)) lispScore += 20;
          if (/C#|Python|TypeScript|JavaScript|C\+\+|Rust|Go|Java/i.test(lang) && !/autolisp/i.test(r.full_name)) lispScore -= 25;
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

  // Skip repos we already collected >= 12 files from so we maximize author diversity!
  const repoExistingCounts = new Map();
  for (const e of entries) if (e.repo) repoExistingCounts.set(e.repo, (repoExistingCounts.get(e.repo) || 0) + 1);

  const sortedRepos = [...repos.values()]
    .filter(r => r.lispScore >= 20 && (repoExistingCounts.get(r.fullName) || 0) < 12)
    .sort((a, b) => b.lispScore - a.lispScore || b.stars - a.stars);
  console.log(`[GitHub] Discovered ${repos.size} repos; ${sortedRepos.length} high-signal new AutoLISP repos to inspect...`);
  stats.sourcesQueried.github = { candidateRepos: repos.size, collected: stats.sourcesQueried.github?.collected || 0 };

  for (const repo of sortedRepos) {
    if (entries.length >= MAX_TOTAL_FILES || coreCalls >= 36) break;
    const treeUrl = `https://api.github.com/repos/${repo.fullName}/git/trees/${encodeURIComponent(repo.branch)}?recursive=1`;
    try {
      const resp = await politeFetch(treeUrl, { minDelayMs: 600, accept: 'application/vnd.github+json', as: 'json' });
      coreCalls++;
      const rem = Number(resp.headers.get('x-ratelimit-remaining') ?? 20);
      if (!resp.ok) {
        if (rem <= 2) break;
        continue;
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
      for (const item of lspItems) {
        if (entries.length >= MAX_TOTAL_FILES || repoCount >= MAX_PER_REPO) break;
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
        }
      }
      if (repoCount > 0) {
        console.log(`  [GitHub] ${repo.fullName} (${repo.license}): +${repoCount} unique .lsp (total=${entries.length})`);
        saveManifest();
      }
      if (rem <= 3) {
        console.log('[GitHub] Rate-limit buffer reached; stopping GitHub API politely.');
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
  console.log('[GitLab] Searching public AutoLISP projects...');
  const queries = ['autolisp', 'autocad', 'bricscad', 'cad lisp', 'vlisp'];
  const projects = new Map();

  for (const q of queries) {
    const url = `https://gitlab.com/api/v4/projects?search=${encodeURIComponent(q)}&visibility=public&per_page=25`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 1100, accept: 'application/json', as: 'json' });
      if (!resp.ok) continue;
      const list = resp.data;
      for (const p of (Array.isArray(list) ? list : [])) {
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

  console.log(`[GitLab] Discovered ${projects.size} candidate projects.`);
  stats.sourcesQueried.gitlab = { candidateProjects: projects.size, collected: 0 };

  for (const p of projects.values()) {
    if (entries.length >= MAX_TOTAL_FILES) break;
    try {
      const treeUrl = `https://gitlab.com/api/v4/projects/${p.id}/repository/tree?recursive=true&per_page=100`;
      const resp = await politeFetch(treeUrl, { minDelayMs: 900, accept: 'application/json', as: 'json' });
      if (!resp.ok) continue;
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
  console.log('[Codeberg] Searching public AutoLISP repositories...');
  const queries = ['autolisp', 'autocad', 'lisp cad'];
  const repos = new Map();

  for (const q of queries) {
    const url = `https://codeberg.org/api/v1/repos/search?q=${encodeURIComponent(q)}&limit=25`;
    try {
      const resp = await politeFetch(url, { minDelayMs: 1100, accept: 'application/json', as: 'json' });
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
  stats.sourcesQueried.codeberg = { candidateRepos: repos.size, collected: 0 };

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
    const pages = [...pageLinks].slice(0, 75); // Polite cap of 75 diverse public program pages
    console.log(`[LeeMac] Found ${pageLinks.size} program pages; politely sampling up to ${pages.length}...`);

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
async function collectFromAfraLisp() {
  const indexUrls = [
    'https://www.afralisp.net/autolisp/tutorials/index.php',
    'https://www.afralisp.net/visual-lisp/tutorials/index.php'
  ];
  stats.sourcesQueried.afralisp = { robotsAllowed: true, collected: 0 };
  for (const idxUrl of indexUrls) {
    if (entries.length >= MAX_TOTAL_FILES) break;
    const chk = await checkRobotsAllowed(idxUrl);
    if (!chk.allowed) { stats.sourcesQueried.afralisp.robotsAllowed = false; continue; }
    try {
      const resp = await politeFetch(idxUrl, { minDelayMs: Math.max(1100, chk.delayMs), as: 'text' });
      if (!resp.ok || !resp.text) continue;
      const lspLinks = [...resp.text.matchAll(/href=["']([^"']+\.lsp)["']/gi)].map(m => new URL(m[1], idxUrl).href);
      for (const rawUrl of new Set(lspLinks).values()) {
        if (entries.length >= MAX_TOTAL_FILES) break;
        const fChk = await checkRobotsAllowed(rawUrl);
        if (!fChk.allowed) continue;
        const ok = await ingestCandidate({
          url: rawUrl,
          rawUrl,
          sourceHost: 'www.afralisp.net',
          repo: 'afralisp-tutorials',
          filePath: new URL(rawUrl).pathname,
          author: 'AfraLISP',
          license: 'Tutorial-CacheOnly',
          date: null
        });
        if (ok) stats.sourcesQueried.afralisp.collected++;
      }
    } catch { /* ignore */ }
  }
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

async function main() {
  console.log(`=== SDS AUTOLISP ONLINE CORPUS COLLECTOR (cap=${MAX_TOTAL_FILES}, existing=${entries.length}) ===`);
  const skipGh = process.argv.includes('--skip-github');
  const skipWeb = process.argv.includes('--skip-web');
  if (!skipGh) await collectFromGitHub();
  await collectFromGitLab();
  await collectFromCodeberg();
  if (!skipWeb) {
    await collectFromBitbucket();
    await collectFromLeeMac();
    await collectFromAfraLisp();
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
