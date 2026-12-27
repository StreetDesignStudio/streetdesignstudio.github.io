#!/usr/bin/env node
/**
 * Minimal local-only static HTTP server for the SDS AutoLISP Test Lab.
 * Binds strictly to 127.0.0.1 (localhost), serves repo root with proper MIME types
 * for ES modules (.mjs), JSON, SVG, TTF, DXF, LSP, and HTML.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const PORT = Number(process.env.PORT || process.argv[2] || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.lsp': 'text/plain; charset=utf-8',
  '.dxf': 'text/plain; charset=utf-8',
  '.dcl': 'text/plain; charset=utf-8',
  '.zip': 'application/zip'
};

const server = http.createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];
  let rel = decodeURIComponent(rawUrl);
  if (rel === '/' || rel === '/lab/autolisp' || rel === '/lab/autolisp/') {
    rel = '/lab/autolisp/index.html';
  }
  const safePath = path.normalize(rel).replace(/^(\.\.[\/\\])+/, '');
  let fullPath = path.join(REPO_ROOT, safePath);

  if (!fullPath.startsWith(REPO_ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(fullPath, 'index.html');
  }

  if (!fs.existsSync(fullPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Not found: ${rel}`);
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`SDS AutoLISP Test Lab listening at http://127.0.0.1:${PORT}/lab/autolisp/`);
});
