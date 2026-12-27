#!/usr/bin/env node
/**
 * Portable AutoLISP CLI Runner (bundled inside Antigravity & Claude Code skill packages).
 * Zero external dependencies — runs with Node.js 18+ completely offline.
 *
 * Usage:
 *   node run-lisp.mjs <file.lsp> --cmd <COMMAND> [--fixture street-plan.dxf | --dxf <drawing.dxf>]
 *                     [--answers '[...]'] [--export-dxf out.dxf] [--step-limit 500000] [--json]
 *   node run-lisp.mjs --eval "(+ 1 2 3)"
 *   node run-lisp.mjs --list-fixtures
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from './engine/session.mjs';
import { DrawingDatabase } from './engine/database.mjs';
import { formatLisp } from './engine/types.mjs';
import { hydrateFixtureDb } from '../resources/fixtures/load-fixture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '..', 'resources', 'fixtures');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

function parseArgs(argv) {
  const opts = { files: [], fixture: 'street-plan.dxf', stepLimit: 500000, json: false, answers: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--cmd' && argv[i + 1]) opts.cmd = argv[++i];
    else if (a === '--fixture' && argv[i + 1]) opts.fixture = argv[++i];
    else if (a === '--dxf' && argv[i + 1]) opts.dxf = argv[++i];
    else if (a === '--answers' && argv[i + 1]) opts.answers = JSON.parse(argv[++i]);
    else if (a === '--export-dxf' && argv[i + 1]) opts.exportDxf = argv[++i];
    else if (a === '--step-limit' && argv[i + 1]) opts.stepLimit = Number(argv[++i]) || 500000;
    else if (a === '--eval' && argv[i + 1]) opts.evalExpr = argv[++i];
    else if (a === '--json') opts.json = true;
    else if (a === '--list-fixtures') opts.listFixtures = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('-')) opts.files.push(a);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.help || (!opts.files.length && !opts.evalExpr && !opts.listFixtures)) {
  console.log(`SDS AutoLISP Portable Runner (Emulated AutoCAD Environment)
Usage:
  node run-lisp.mjs <file.lsp> [--cmd NAME] [--fixture street-plan.dxf | --dxf custom.dxf]
                    [--answers '[{"entityIds":[1]},{"point":[10,20,0]}]']
                    [--export-dxf after.dxf] [--step-limit 500000] [--json]
  node run-lisp.mjs --eval "(mapcar '1+ '(1 2 3))"
  node run-lisp.mjs --list-fixtures`);
  process.exit(opts.help ? 0 : 1);
}

if (opts.listFixtures) {
  const list = fs.readdirSync(FIXTURES_DIR).filter(f => f.endsWith('.dxf')).sort();
  console.log(opts.json ? JSON.stringify(list, null, 2) : list.join('\n'));
  process.exit(0);
}

let db;
if (opts.dxf) {
  const dxfText = fs.readFileSync(path.resolve(opts.dxf), 'utf8');
  db = hydrateFixtureDb(dxfText, { name: path.basename(opts.dxf), clockMs: FIXED_CLOCK_MS });
} else if (opts.fixture && fs.existsSync(path.join(FIXTURES_DIR, opts.fixture))) {
  const dxfText = fs.readFileSync(path.join(FIXTURES_DIR, opts.fixture), 'utf8');
  db = hydrateFixtureDb(dxfText, { name: opts.fixture, clockMs: FIXED_CLOCK_MS });
} else {
  db = new DrawingDatabase({ name: 'Drawing1.dwg', clockMs: FIXED_CLOCK_MS });
}

const session = new AutoLispSession({ db, stepLimit: opts.stepLimit, clockMs: FIXED_CLOCK_MS });

if (opts.evalExpr) {
  const val = await session.evaluator.evalSource(opts.evalExpr, '<eval>');
  const out = { status: 'OK', value: formatLisp(val), transcript: session.transcript };
  console.log(opts.json ? JSON.stringify(out, null, 2) : `${session.transcript}${formatLisp(val)}`);
  process.exit(0);
}

for (const f of opts.files) {
  const full = path.resolve(f);
  await session.loadSource(fs.readFileSync(full, 'utf8'), path.basename(full));
}

const definedCmds = [];
for (const [k, v] of session.evaluator.env.bindings.entries()) {
  if (k.startsWith('C:') && v && (v.tag === 'USUBR' || v.tag === 'SUBR')) definedCmds.push(k.slice(2));
}

const targetCmd = opts.cmd || definedCmds[0];
if (!targetCmd) {
  const msg = { status: 'NOT_RUN', reason: 'No (defun c:...) command found and --cmd not specified.', definedCmds };
  console.log(opts.json ? JSON.stringify(msg, null, 2) : msg.reason);
  process.exit(1);
}

const res = await session.runCommand(targetCmd, opts.answers);
if (opts.exportDxf) {
  fs.writeFileSync(path.resolve(opts.exportDxf), session.exportDxf(), 'utf8');
}

const vfsFiles = [...session.vfs.files.values()].map(v => ({ path: v.path, size: (v.content || '').length }));
const report = {
  disclaimer: 'Ran in the SDS AutoLISP emulator (not native AutoCAD).',
  command: res.command,
  status: res.status === 'OK' && res.handledErrors.length === 0 && res.undoDepth === 0 ? 'PASS' :
          res.status === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'FAIL',
  engineStatus: res.status,
  error: res.error,
  handledErrors: res.handledErrors,
  steps: res.steps,
  durationMs: res.durationMs,
  undoDepth: res.undoDepth,
  diff: res.diff,
  output: res.output,
  definedCommands: definedCmds.sort(),
  vfsFiles
};

if (opts.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[${report.status}] ${report.command} (${report.steps} steps, ${report.durationMs} ms, undo=${report.undoDepth})`);
  console.log(`Changes: +${report.diff.added.length} added, ~${report.diff.modified.length} modified, -${report.diff.deleted.length} deleted, ${report.diff.layerChanges.length} layer changes`);
  if (report.error) console.log(`Error: ${report.error.message} (${report.error.file}:${report.error.line})`);
  if (report.output.trim()) console.log(`--- Command Line ---\n${report.output.trim()}`);
}

process.exit(report.status === 'PASS' ? 0 : report.status === 'UNSUPPORTED' ? 2 : 1);
