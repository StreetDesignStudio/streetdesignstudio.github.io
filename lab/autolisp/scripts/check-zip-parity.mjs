#!/usr/bin/env node
/**
 * Byte-for-byte ZIP vs Git-blob & working-tree parity check for all SDS AutoLISP ZIPs.
 * Verifies every .lsp entry inside public/downloads/autolisp/*.zip and build-kit/dynamic/DYNBUILD.zip
 * matches both the repository working-tree file AND the committed git blob byte-for-byte (including LF/CRLF).
 * Pure Node.js (uses built-in zlib, zero external dependencies).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../../..');

function readZipEntries(zipBuf) {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOff = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65558); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) { eocdOff = i; break; }
  }
  if (eocdOff < 0) throw new Error('Invalid ZIP: EOCD not found');
  const cdCount = zipBuf.readUInt16LE(eocdOff + 10);
  let off = zipBuf.readUInt32LE(eocdOff + 16);
  const entries = [];
  for (let i = 0; i < cdCount; i++) {
    if (zipBuf.readUInt32LE(off) !== 0x02014b50) throw new Error('Invalid ZIP central directory header');
    const method = zipBuf.readUInt16LE(off + 10);
    const compSize = zipBuf.readUInt32LE(off + 20);
    const nameLen = zipBuf.readUInt16LE(off + 28);
    const extraLen = zipBuf.readUInt16LE(off + 30);
    const commentLen = zipBuf.readUInt16LE(off + 32);
    const lfhOff = zipBuf.readUInt32LE(off + 42);
    const name = zipBuf.subarray(off + 46, off + 46 + nameLen).toString('utf8');
    off += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lNameLen = zipBuf.readUInt16LE(lfhOff + 26);
    const lExtraLen = zipBuf.readUInt16LE(lfhOff + 28);
    const dataStart = lfhOff + 30 + lNameLen + lExtraLen;
    const raw = zipBuf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`Unsupported ZIP method ${method} for ${name}`);
    entries.push({ name, data });
  }
  return entries;
}

const repoLsp = new Map();
const walkLsp = (dir, prefix = '') => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, ent.name);
    if (ent.isDirectory()) walkLsp(fp, prefix);
    else if (ent.name.toLowerCase().endsWith('.lsp')) {
      const rel = path.relative(REPO, fp).replace(/\\/g, '/');
      repoLsp.set(prefix + ent.name.toUpperCase(), { rel, diskBytes: fs.readFileSync(fp) });
    }
  }
};
walkLsp(path.join(REPO, 'public/downloads/autolisp'), '');
walkLsp(path.join(REPO, 'build-kit/dynamic'), 'BUILDKIT:');

const zips = [
  ...fs.readdirSync(path.join(REPO, 'public/downloads/autolisp'))
    .filter(f => f.endsWith('.zip'))
    .map(f => `public/downloads/autolisp/${f}`),
  'build-kit/dynamic/DYNBUILD.zip'
];

const mismatches = [];
let checked = 0;

for (const zrel of zips) {
  const entries = readZipEntries(fs.readFileSync(path.join(REPO, zrel)));
  for (const e of entries) {
    if (!e.name.toLowerCase().endsWith('.lsp')) continue;
    const base = path.posix.basename(e.name).toUpperCase();
    const key = zrel.startsWith('build-kit/') ? `BUILDKIT:${base}` : base;
    const repoRec = repoLsp.get(key);
    if (!repoRec) {
      mismatches.push({ zip: zrel, entry: e.name, issue: 'NO_REPO_FILE' });
      continue;
    }
    checked++;
    const gitBlob = execFileSync('git', ['show', `HEAD:${repoRec.rel}`], { cwd: REPO });
    if (!e.data.equals(gitBlob)) {
      const zCrlf = (e.data.toString('latin1').match(/\r\n/g) || []).length;
      const gCrlf = (gitBlob.toString('latin1').match(/\r\n/g) || []).length;
      mismatches.push({
        zip: zrel, entry: e.name, repo: repoRec.rel, issue: 'ZIP_VS_GIT_BLOB_DIFF',
        zipLen: e.data.length, zipCrlf: zCrlf, gitLen: gitBlob.length, gitCrlf: gCrlf
      });
    }
    if (!repoRec.diskBytes.equals(gitBlob)) {
      const dCrlf = (repoRec.diskBytes.toString('latin1').match(/\r\n/g) || []).length;
      const gCrlf = (gitBlob.toString('latin1').match(/\r\n/g) || []).length;
      mismatches.push({
        zip: zrel, entry: e.name, repo: repoRec.rel, issue: 'WORKING_TREE_VS_GIT_BLOB_DIFF',
        diskLen: repoRec.diskBytes.length, diskCrlf: dCrlf, gitLen: gitBlob.length, gitCrlf: gCrlf
      });
    }
  }
}

console.log(`ZIP Byte-for-Byte Parity Check: ${checked} .lsp entries across ${zips.length} ZIPs, ${mismatches.length} mismatch(es)`);
for (const m of mismatches) console.log('  [FAIL]', JSON.stringify(m));
process.exit(mismatches.length ? 1 : 0);
