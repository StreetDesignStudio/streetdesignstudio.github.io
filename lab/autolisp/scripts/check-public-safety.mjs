#!/usr/bin/env node
/**
 * Public-repository safety gate run before every hourly push to antigravity/autolisp-test-lab.
 * Fails (exit 1) if any tracked/non-ignored file under lab/autolisp/ contains:
 * - User home paths (C:\Users\..., C:/Users/..., /Users/..., /home/...)
 * - Personal username or names
 * - Email addresses (outside SIL OFL font license OFL.txt)
 * - API keys, tokens, or private keys
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

const CHECKS = [
  { id: 'USER_PATH_WIN', rx: /[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`<>)]+/gi },
  { id: 'USER_PATH_UNIX', rx: /(?:\B\/Users\/|\B\/home\/)[A-Za-z0-9._-]+/g },
  { id: 'PERSONAL_NAME', rx: new RegExp('\\b(' + (process.env.LAB_PRIVATE_NAMES || '$^') + ')\\b', 'gi') },
  { id: 'EMAIL', rx: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { id: 'SECRET_KEY', rx: /(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/g }
];

const IGNORE_DIRS = new Set(['.cache', 'node_modules', '.git']);
const TEXT_EXT = /\.(mjs|js|cjs|json|md|txt|html|css|dxf|lsp|dcl|patch|csv|yml|yaml|ps1|sh|py)$/i;

const findings = [];

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (IGNORE_DIRS.has(name)) continue;
      walk(full);
      continue;
    }
    if (!TEXT_EXT.test(name)) continue;
    if (name === 'OFL.txt') continue; // Standard SIL Open Font License text
    if (full === fileURLToPath(import.meta.url)) continue; // Skip scanner regexes themselves

    const text = fs.readFileSync(full, 'utf8');
    const rel = path.relative(LAB_ROOT, full).replace(/\\/g, '/');
    for (const chk of CHECKS) {
      chk.rx.lastIndex = 0;
      const matches = text.match(chk.rx);
      if (matches) {
        // Allow benign non-personal placeholder emails like user@example.com if any
        const filtered = chk.id === 'EMAIL'
          ? matches.filter(m => !/@example\.(com|org|net)$/i.test(m))
          : matches;
        if (filtered.length > 0) {
          findings.push({ file: rel, check: chk.id, count: filtered.length, sample: filtered.slice(0, 3) });
        }
      }
    }
  }
}

walk(LAB_ROOT);

if (findings.length > 0) {
  console.error(`PUBLIC SAFETY CHECK FAILED: ${findings.length} violation(s) found under lab/autolisp/:`);
  for (const f of findings) {
    console.error(`  [${f.check}] ${f.file} (${f.count}x): ${JSON.stringify(f.sample)}`);
  }
  process.exit(1);
}

console.log('PUBLIC SAFETY CHECK PASSED: 0 user paths, 0 personal names, 0 emails, 0 keys under lab/autolisp/.');
