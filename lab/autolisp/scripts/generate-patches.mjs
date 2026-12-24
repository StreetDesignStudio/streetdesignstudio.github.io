#!/usr/bin/env node
/**
 * Generate standard git-apply-compatible unified diff patch files in lab/autolisp/patches/
 * for all 8 verified SDS AutoLISP findings (covering BOTH single command file AND suite copy).
 * NEVER modifies any tracked source file under public/!
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const PATCH_DIR = path.join(LAB_ROOT, 'patches');
fs.mkdirSync(PATCH_DIR, { recursive: true });

function makeUnifiedHunk(oldLines, newLines, ctx = 3) {
  // Compute minimal changed line spans and emit standard unified diff hunks
  const hunks = [];
  // Simple LCS-free replacement matcher: find first & last differing index for each changed block
  // Since each replacement is localized, we track explicit edit ranges instead.
  return hunks;
}

function buildFilePatch(relPath, edits) {
  const raw = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const origLines = raw.split(/\r?\n/);

  // Locate each edit in origLines (exact substring match on joined lines)
  const located = [];
  for (const ed of edits) {
    const targetLines = ed.target.split('\n');
    const replLines = ed.replacement.split('\n');
    let foundIdx = -1;
    let searchFrom = ed.afterLine ? ed.afterLine : 0;
    for (let i = searchFrom; i <= origLines.length - targetLines.length; i++) {
      let ok = true;
      for (let j = 0; j < targetLines.length; j++) {
        if (origLines[i + j] !== targetLines[j]) { ok = false; break; }
      }
      if (ok) { foundIdx = i; break; }
    }
    if (foundIdx < 0) {
      throw new Error(`Patch target not found in ${relPath}: ${targetLines[0]}`);
    }
    located.push({ start: foundIdx, oldLen: targetLines.length, oldLines: targetLines, newLines: replLines });
  }
  located.sort((a, b) => a.start - b.start);

  const out = [`--- a/${relPath}`, `+++ b/${relPath}`];
  let lineDelta = 0;
  for (const h of located) {
    const ctxBeforeStart = Math.max(0, h.start - 3);
    const ctxAfterEnd = Math.min(origLines.length, h.start + h.oldLen + 3);
    const before = origLines.slice(ctxBeforeStart, h.start);
    const after = origLines.slice(h.start + h.oldLen, ctxAfterEnd);

    const oldStart = ctxBeforeStart + 1;
    const oldCount = before.length + h.oldLen + after.length;
    const newStart = ctxBeforeStart + 1 + lineDelta;
    const newCount = before.length + h.newLines.length + after.length;

    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const l of before) out.push(` ${l}`);
    for (const l of h.oldLines) out.push(`-${l}`);
    for (const l of h.newLines) out.push(`+${l}`);
    for (const l of after) out.push(` ${l}`);

    lineDelta += h.newLines.length - h.oldLen;
  }
  return out.join('\n') + '\n';
}

const PATCH_SPECS = [
  {
    name: 'SUPERBREAK',
    finding: 'Finding #1',
    files: ['public/downloads/autolisp/commands/SUPERBREAK.lsp', 'public/downloads/autolisp/EASYEDIT.lsp'],
    edits: [
      {
        target: `      (if (boundp '*bac:piece-collector*)\n        (setq *bac:piece-collector* (cons result *bac:piece-collector*))\n      )`,
        replacement: `      (if *bac:piece-collector-active*\n        (setq *bac:piece-collector* (cons result *bac:piece-collector*))\n      )`
      },
      {
        afterLine: 340,
        target: `      (if (boundp '*bac:piece-collector*)\n        (setq *bac:piece-collector* (cons result *bac:piece-collector*))\n      )`,
        replacement: `      (if *bac:piece-collector-active*\n        (setq *bac:piece-collector* (cons result *bac:piece-collector*))\n      )`
      },
      {
        target: `      (setq *bac:piece-collector* '())`,
        replacement: `      (setq *bac:piece-collector-active* T *bac:piece-collector* '())`
      },
      {
        target: `      (setq surviving-corner (append surviving-corner *bac:piece-collector*))`,
        replacement: `      (setq surviving-corner (append surviving-corner *bac:piece-collector*)\n            *bac:piece-collector-active* nil)`
      }
    ]
  },
  {
    name: 'CAPP',
    finding: 'Finding #2',
    files: ['public/downloads/autolisp/commands/CAPP.lsp', 'public/downloads/autolisp/EASYTEXT.lsp'],
    edits: [
      {
        target: `    ((= etype "TEXT")\n      (setq content (car lines))`,
        replacement: `    ((= etype "TEXT")\n      (setq content (car lines))\n      (foreach ln (cdr lines) (setq content (strcat content " " ln)))`
      }
    ]
  },
  {
    name: 'CHORD',
    finding: 'Finding #3',
    files: ['public/downloads/autolisp/commands/CHORD.lsp', 'public/downloads/autolisp/EASYEDIT.lsp'],
    edits: [
      {
        target: `        (if (= (vlax-get obj 'Closed) :vlax-true)`,
        replacement: `        (if (= (vla-get-Closed obj) :vlax-true)`
      }
    ]
  },
  {
    name: 'LQSELA',
    finding: 'Finding #4',
    files: ['public/downloads/autolisp/commands/LQSELA.lsp', 'public/downloads/autolisp/EASYSELECT.lsp'],
    edits: [
      {
        target: `(defun ES:layer-selectable-p (lname)\n  (and (ES:layer-visible-p lname) (not (ES:layer-is-xref-p lname)))\n)`,
        replacement: `(defun ES:layer-selectable-p (lname / ltab)\n  (setq ltab (tblobjname "LAYER" lname))\n  (and (ES:layer-visible-p lname)\n       (not (ES:layer-is-xref-p lname))\n       (or (not ltab) (= (logand (cdr (assoc 70 (entget ltab))) 4) 0)))\n)`
      }
    ]
  },
  {
    name: 'PLOUTLINE',
    finding: 'Finding #5',
    files: ['public/downloads/autolisp/commands/PLOUTLINE.lsp', 'public/downloads/autolisp/EASYEDIT.lsp'],
    edits: [
      {
        target: `(defun c:PLOUTLINE ( / *error* oldce ss i e w res ok bad doc)\n  (vl-load-com)\n  (setq oldce (getvar "CMDECHO") doc (vla-get-ActiveDocument (vlax-get-acad-object)))\n  (defun *error* (msg)\n    (if oldce (setvar "CMDECHO" oldce))\n    (vla-EndUndoMark doc)`,
        replacement: `(defun c:PLOUTLINE ( / *error* oldce ss i e w res ok bad doc undo-open)\n  (vl-load-com)\n  (setq oldce (getvar "CMDECHO") doc (vla-get-ActiveDocument (vlax-get-acad-object)) undo-open nil)\n  (defun *error* (msg)\n    (if oldce (setvar "CMDECHO" oldce))\n    (if undo-open (progn (vla-EndUndoMark doc) (setq undo-open nil)))`
      },
      {
        target: `      (vla-StartUndoMark doc)\n      (setq i 0 ok 0 bad 0)`,
        replacement: `      (vla-StartUndoMark doc)\n      (setq undo-open T i 0 ok 0 bad 0)`
      },
      {
        target: `      (vla-EndUndoMark doc)\n      (princ (strcat "\\nPLOUTLINE: " (itoa ok) " outlined"`,
        replacement: `      (vla-EndUndoMark doc)\n      (setq undo-open nil)\n      (princ (strcat "\\nPLOUTLINE: " (itoa ok) " outlined"`
      }
    ]
  },
  {
    name: 'PSFR',
    finding: 'Finding #6',
    files: ['public/downloads/autolisp/commands/PSFR.lsp', 'public/downloads/autolisp/EASYTEXT.lsp'],
    edits: [
      {
        target: `              (if changed\n                (vla-put-TextString obj newval)\n              )`,
        replacement: `              (if changed\n                (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-TextString (list obj newval)))\n                  (setq changed nil)\n                )\n              )`
      }
    ]
  },
  {
    name: 'RADLEN',
    finding: 'Finding #7',
    files: ['public/downloads/autolisp/commands/RADLEN.lsp', 'public/downloads/autolisp/EASYANNO.lsp'],
    edits: [
      {
        target: `          (setq srt (vl-sort lens '<)`,
        replacement: `          (setq srt (mapcar '(lambda (k) (nth k lens)) (vl-sort-i lens '<))`
      }
    ]
  },
  {
    name: 'TXTMRG',
    finding: 'Finding #8',
    files: ['public/downloads/autolisp/commands/TXTMRG.lsp', 'public/downloads/autolisp/EASYTEXT.lsp'],
    edits: [
      {
        target: `(defun TXTMRG:defaults ()\n  (if (null *txtmrg:delete*) (setq *txtmrg:delete* T))\n  (princ)\n)`,
        replacement: `(defun TXTMRG:defaults ()\n  (if (not *txtmrg:init*)\n    (setq *txtmrg:delete* T *txtmrg:init* T)\n  )\n  (princ)\n)\n(TXTMRG:defaults)`
      }
    ]
  }
];

for (const spec of PATCH_SPECS) {
  const chunks = [];
  for (const relPath of spec.files) {
    // For SUPERBREAK in EASYEDIT.lsp, second occurrence is after line 580
    const edits = spec.edits.map(e => {
      if (spec.name === 'SUPERBREAK' && e.afterLine && relPath.endsWith('EASYEDIT.lsp')) {
        return { ...e, afterLine: 575 };
      }
      return e;
    });
    chunks.push(buildFilePatch(relPath, edits));
  }
  const outPath = path.join(PATCH_DIR, `${spec.name}.patch`);
  fs.writeFileSync(outPath, chunks.join(''), 'utf8');
  console.log(`Wrote ${path.relative(REPO_ROOT, outPath)} (${spec.finding}, ${spec.files.length} files)`);
}
